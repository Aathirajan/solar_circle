'use server';
/**
 * CRM server actions — the ONLY writer path to CRM data. Every mutation goes
 * through `requireOrgRole` -> session actor id from `getViewer()` -> service-
 * role RPC (12 mutation RPCs, 09 convert/merge RPCs). No direct table writes
 * from actions, ever. CRM reads use the authenticated user client
 * (`authClient()`, RLS-enforced); `db()` is reserved for the protected
 * mutation RPCs (which execute as `crm_owner` regardless).
 *
 * Trust boundary: the action proves WHO called (session userId, never
 * FormData); the RPC authorizes and attributes (membership + role lookup by
 * actor id, audit email resolved from the members row). An action that
 * cannot prove who called it fails closed before any RPC invocation.
 *
 * RPC signatures mirror supabase/sql/12_crm_mutations.sql and the frozen
 * 09b originals. The 09 convert/merge RPCs predate the actor convention and
 * take NO actor parameter — enforcement for those lives in the action layer
 * (`requireOrgRole` owner/admin) plus in-RPC org checks. If an RPC is
 * absent (migration not applied), the call errors and the action throws:
 * fail closed, never else-branch into a direct write.
 */
import { revalidatePath } from 'next/cache';
import { getViewer } from '../../lib/viewer';
import { crmViewer } from '../../lib/workspace';
import { requireLeadAccess } from '../../lib/lead-access';
import { requireOrgRole, audit } from '../../lib/authz';
import { db } from '../../lib/supabase/admin';
import { authClient } from '../../lib/supabase/server';
import { convertLeadGate, statusNeeds } from '../../lib/crm-stages';
import { bucketFollowup } from './_components/activity/followups';
import {
  parseSaveOpportunityInput,
  parseWorkTarget,
  parseChangeStatusInput,
  parseSetLeadStageInput,
  parseAssignLeadInput,
  parseLogActivityInput,
  parseLinkContactInput,
  parseCreateContactInput,
  parseArchiveRecordInput,
  parseConvertLeadToProjectInput,
  parseMergeContactsInput,
  parseSetDealInput,
  parseCompleteActivityInput,
  parseLogCallInput,
  parseSetSolarInput,
} from '../../lib/crm-input';

/** Stands in for ids while a form is checked before its lead exists. */
const BLANK_ID = '00000000-0000-4000-8000-000000000000';
const TEAMMATE = 'a teammate is working on this lead, ask them or an admin';
/** A copy of the form about one known lead. */
function withIds(f: FormData, orgId: string, leadId: string): FormData {
  const out = new FormData();
  for (const [k, v] of f.entries()) out.append(k, v);
  out.set('org_id', orgId);
  out.set('lead_id', leadId);
  return out;
}

/** Session actor + role gate. Throws when signed out or out of role. */
async function actorInOrg(orgId: string, roles: ('owner' | 'admin' | 'buyer')[]) {
  const v = await getViewer();
  if (!v.userId) throw new Error('sign in first');
  const { role } = await requireOrgRole(orgId, roles);
  return { actorId: v.userId as string, role };
}

/**
 * Buyer scoping pre-check (friendly error before the RPC's own enforcement):
 * the lead must be assigned to the caller. Reads through the authenticated
 * client so RLS applies; any read failure or missing row fails closed.
 */
async function assertBuyerOwnsLead(orgId: string, actorId: string, leadId: string): Promise<void> {
  const client = await authClient();
  const { data, error } = await client
    .from('crm_leads')
    .select('owner_id')
    .eq('id', leadId)
    .eq('org_id', orgId)
    .is('archived_at', null)
    .maybeSingle();
  if (error) {
    // eslint-disable-next-line no-console
    console.error(`CRM ownership check failed: ${error.message}`);
    throw new Error('Could not verify assignment. Try again later.');
  }
  const ownerId = (data as { owner_id: string | null } | null)?.owner_id;
  if (!ownerId || ownerId !== actorId) {
    throw new Error(TEAMMATE);
  }
}

/**
 * Contract error vocabulary: these prefixes originate in OUR code
 * (validators, actions, SQL RAISE messages) and are safe to surface.
 * Anything else (PostgREST internals, constraint names, SQLSTATE text)
 * is logged server-side and replaced with a generic message.
 */
const SAFE_RPC_ERROR = /^(not a member|unknown organization|sign in|record belongs|assignee is not|buyers may|only owners|stage|contact|qualified|proposal|negotiation|lost|archived|idempotency|repeat_confirmation|duplicate|invalid|required|unknown stage|direct won|already archived|won leads are terminal|lost leads may only|facility lead|estimate|role|owner|admin|buyer|role must be|month|Too many|Daily quota|Could not|repeat project|Converted|Converted opportunity|not subscribed)/i;

/** Single RPC invocation. Fail closed: throws on any RPC error, mapping unknown DB internals to a generic message. */
async function callRpc<T>(fn: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, params);
  if (error) {
    const raw = (error.message || 'request failed').split('\n')[0].slice(0, 200);
    // eslint-disable-next-line no-console
    console.error(`CRM RPC ${fn} failed: ${raw}`);
    if (SAFE_RPC_ERROR.test(raw)) throw new Error(raw);
    throw new Error('Request failed. Try again later.');
  }
  return data as T;
}



/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/** S2: save a verified facility lead as an org opportunity. Buyers may only self-assign. */
export async function saveOpportunity(f: FormData) {
  const input = parseSaveOpportunityInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer' && input.assignedTo !== actorId) {
    throw new Error('buyers may only save opportunities assigned to themselves');
  }
  await requireLeadAccess(await getViewer(), input.facilityLeadId);
  const data = await callRpc<{ opportunity_id: string; created: boolean }>('crm_save_opportunity', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_facility_lead_id: input.facilityLeadId,
    p_assigned_to: input.assignedTo,
    p_est_kwp: input.estKwp,
    p_est_value_inr: input.estValueInr,
  });
  revalidatePath('/crm');
  return { ok: true, ...data };
}

/** Pages that show a lead's calls or status. */
function refreshWork() {
  revalidatePath('/crm', 'layout');
  revalidatePath('/leads/[id]', 'page');
  revalidatePath('/p/[pincode]', 'page');
}

/**
 * Put a pincode lead in the caller's CRM, or find the record it already has. Both
 * RPCs return the existing row when repeated, so a double tap still gives one lead.
 * The lead goes to whoever saved it first, otherwise to the caller.
 */
async function ensureLead(orgId: string, facilityLeadId: number): Promise<string> {
  const { actorId, role } = await actorInOrg(orgId, ['owner', 'admin', 'buyer']);
  const save = new FormData();
  save.set('org_id', orgId); save.set('facility_lead_id', String(facilityLeadId)); save.set('assigned_to', actorId);
  const opp = await saveOpportunity(save);
  let owner: string | null = actorId;
  if (!opp.created) {
    const { data, error } = await (await authClient()).from('opportunities').select('assigned_to').eq('id', opp.opportunity_id).eq('org_id', orgId).maybeSingle();
    if (error) {
      console.error(`CRM saved lead read failed: ${error.message}`);
      throw new Error('could not open this lead, try again');
    }
    owner = (data as { assigned_to: string | null } | null)?.assigned_to ?? null;
    if (role === 'buyer' && owner !== actorId) throw new Error(TEAMMATE);
  }
  const lead = await callRpc<{ lead_id: string; created: boolean; archived: boolean }>('crm_convert_opportunity', {
    p_org_id: orgId, p_opportunity_id: opp.opportunity_id, p_owner_id: owner ?? actorId, p_contact_id: null, p_idempotency_key: `lead-for:${opp.opportunity_id}`,
  });
  if (lead.archived) throw new Error('lead is archived');
  if (lead.created) await audit('opportunity.converted', { orgId, target: opp.opportunity_id });
  return lead.lead_id;
}

/** The lead a work form is about. Forms send `lead_id` once it is in the CRM, `facility_lead_id` before; the workspace always comes from the session. */
async function workLead(f: FormData): Promise<{ orgId: string; leadId: string }> {
  const v = await crmViewer();
  if (!v.userId) throw new Error('sign in first');
  if (!v.orgId) throw new Error('your CRM could not be opened, try again');
  const target = parseWorkTarget(f);
  return { orgId: v.orgId, leadId: 'leadId' in target ? target.leadId : await ensureLead(v.orgId, target.facilityLeadId) };
}

/** One call from any list or page. Starts the lead if needed, and ticks off the follow-ups this call answers. */
export async function recordCall(f: FormData): Promise<{ moved: boolean; followUpAt: string | null }> {
  // Checked before the lead is started: a form with a mistake must not leave a record behind.
  const { followUpAt } = parseLogCallInput(withIds(f, BLANK_ID, BLANK_ID));
  const { orgId, leadId } = await workLead(f);
  const form = withIds(f, orgId, leadId);
  const { data: open, error } = await (await authClient()).from('crm_activities').select('id, body, due_at')
    .eq('org_id', orgId).eq('lead_id', leadId).eq('type', 'followup').is('done_at', null).is('archived_at', null).limit(50);
  if (error) console.error(`CRM open follow-ups read failed: ${error.message}`);
  const { moved } = await logCall(form);
  const answered = ((open || []) as { id: string; body: string; due_at: string | null }[])
    .filter((a) => ['overdue', 'due-today'].includes(bucketFollowup(a.due_at)) || (followUpAt && a.body === 'Call again'));
  const { actorId } = await actorInOrg(orgId, ['owner', 'admin', 'buyer']);
  for (const a of answered) {
    // The call is already saved. A follow-up left open stays visible in Today and can be ticked off there.
    await callRpc('crm_complete_activity', { p_org_id: orgId, p_actor_user_id: actorId, p_activity_id: a.id }).catch(() => undefined);
  }
  refreshWork();
  return { moved, followUpAt };
}

/**
 * Change a lead's status from any list or page, saving what that status needs on the way:
 * contact, then deal, then status. Each step is kept if a later one fails, so a second try
 * asks only for what is still missing.
 */
export async function changeStatus(f: FormData): Promise<{ stage: string }> {
  const input = parseChangeStatusInput(f);
  const { orgId, leadId } = await workLead(f);
  const { actorId, role } = await actorInOrg(orgId, ['owner', 'admin', 'buyer']);
  const manager = role !== 'buyer';
  if (input.stage === 'won' && !manager) throw new Error('only owners or admins can mark a lead as won');
  const { data, error } = await (await authClient()).from('crm_leads').select('stage, contact_id, expected_value_inr, expected_close_on, owner_id')
    .eq('id', leadId).eq('org_id', orgId).is('archived_at', null).maybeSingle();
  if (error || !data) throw new Error('lead not found, reload the page');
  const lead = data as { stage: string; contact_id: string | null; expected_value_inr: number | null; expected_close_on: string | null; owner_id: string | null };
  if (!manager && lead.owner_id !== actorId) throw new Error(TEAMMATE);
  if (lead.stage === input.stage) return { stage: lead.stage };
  const ids = { p_org_id: orgId, p_actor_user_id: actorId, p_lead_id: leadId };
  const needs = statusNeeds(input.stage, { hasContact: !!lead.contact_id, hasDeal: lead.expected_value_inr != null && !!lead.expected_close_on });
  if (needs.includes('contact') && !input.contact) throw new Error('contact name is required, with a phone number or an email');
  if (needs.includes('deal') && !input.deal) throw new Error('required: the expected value and the expected date');
  if (needs.includes('contact') && input.contact) {
    await callRpc('crm_add_lead_contact', { ...ids, p_display_name: input.contact.name, p_phone: input.contact.phone, p_email: input.contact.email });
  }
  if (needs.includes('deal') && input.deal) await callRpc('crm_set_deal', { ...ids, p_value_inr: input.deal.valueInr, p_close_on: input.deal.closeOn });
  if (!lead.owner_id && manager && (input.stage === 'negotiation' || input.stage === 'won')) await callRpc('crm_assign_lead', { ...ids, p_owner_id: actorId });
  if (input.stage === 'won') {
    const won = withIds(new FormData(), orgId, leadId);
    won.set('stage', 'negotiation'); won.set('idempotency_key', `project-for:${leadId}`);
    if (lead.stage !== 'negotiation') await setLeadStage(won);
    await convertLeadToProject(won);
  } else {
    const move = withIds(new FormData(), orgId, leadId);
    move.set('stage', input.stage); move.set('lost_reason', input.lostReason ?? '');
    await setLeadStage(move);
  }
  refreshWork();
  return { stage: input.stage };
}

/** Deal value and expected close date (both needed before the Proposal stage). Buyers: assigned leads only. */
export async function setDeal(f: FormData) {
  const input = parseSetDealInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  await callRpc('crm_set_deal', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_lead_id: input.leadId,
    p_value_inr: input.valueInr,
    p_close_on: input.closeOn,
  });
  refreshWork();
}

/** Record a call: its result, their interest and an optional follow-up, in one step. Buyers: assigned leads only. */
export async function logCall(f: FormData): Promise<{ moved: boolean }> {
  const input = parseLogCallInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  const data = await callRpc<{ moved: boolean }>('crm_log_call', {
    p_org_id: input.orgId, p_actor_user_id: actorId, p_lead_id: input.leadId, p_outcome: input.outcome,
    p_interest: input.interest, p_note: input.note, p_follow_up_at: input.followUpAt,
  });
  refreshWork();
  return { moved: !!data?.moved };
}

/** Save electricity, site and step details. Only the fields in the form change. Buyers: assigned leads only. */
export async function setSolar(f: FormData) {
  const input = parseSetSolarInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  await callRpc('crm_set_solar', { p_org_id: input.orgId, p_actor_user_id: actorId, p_lead_id: input.leadId, p_fields: input.fields });
  refreshWork();
}

/** Tick off a follow-up. The RPC limits buyers to their own. */
export async function completeFollowup(f: FormData) {
  const input = parseCompleteActivityInput(f);
  const { actorId } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  await callRpc('crm_complete_activity', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_activity_id: input.activityId,
  });
  refreshWork();
}

/** Advance (or owner/admin-correct) a lead stage. `won` is never issued here. */
export async function setLeadStage(f: FormData) {
  const input = parseSetLeadStageInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  const data = await callRpc<{ lead_id: string; stage: string }>('crm_set_stage', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_lead_id: input.leadId,
    p_stage: input.stage,
    p_lost_reason: input.lostReason,
  });
  refreshWork();
  return { ok: true, ...data };
}

/** Owner/admin-only: assign or reassign a lead. Buyers can never assign (not even self). */
export async function assignLead(f: FormData) {
  const input = parseAssignLeadInput(f);
  const { actorId } = await actorInOrg(input.orgId, ['owner', 'admin']);
  const data = await callRpc<{ lead_id: string; owner_id: string }>('crm_assign_lead', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_lead_id: input.leadId,
    p_owner_id: input.ownerId,
  });
  refreshWork();
  return { ok: true, ...data };
}

/** Log an activity or schedule a follow-up on exactly one parent. Buyers: assigned leads only. */
export async function logActivity(f: FormData) {
  const input = parseLogActivityInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer' && input.leadId) await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  const data = await callRpc<{ activity_id: string }>('crm_log_activity', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_lead_id: input.leadId,
    p_opportunity_id: input.opportunityId,
    p_type: input.type,
    p_body: input.body,
    p_due_at: input.dueAt,
    p_occurred_at: input.occurredAt,
  });
  refreshWork();
  return { ok: true, ...data };
}

/** Link an existing same-org contact to a lead. Buyers: assigned leads only. */
export async function linkContact(f: FormData) {
  const input = parseLinkContactInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  const data = await callRpc<{ lead_id: string; contact_id: string }>('crm_link_contact', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_lead_id: input.leadId,
    p_contact_id: input.contactId,
  });
  refreshWork();
  return { ok: true, ...data };
}

/** Owner/admin-only: create a contact (buyers link existing contacts instead). */
export async function createContact(f: FormData) {
  const input = parseCreateContactInput(f);
  const { actorId } = await actorInOrg(input.orgId, ['owner', 'admin']);
  const data = await callRpc<{ contact_id: string }>('crm_create_contact', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_display_name: input.displayName,
    p_phone: input.phone,
    p_email: input.email,
    p_company_name: input.companyName,
    p_source: input.source,
  });
  revalidatePath('/crm');
  revalidatePath('/crm/contacts');
  return { ok: true, ...data };
}

/** Owner/admin-only: archive a lead, contact, or opportunity (history preserved). */
export async function archiveRecord(f: FormData) {
  const input = parseArchiveRecordInput(f);
  const { actorId } = await actorInOrg(input.orgId, ['owner', 'admin']);
  const data = await callRpc<{ record_id: string; archived: boolean }>('crm_archive_record', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_kind: input.kind,
    p_record_id: input.recordId,
  });
  revalidatePath('/crm');
  return { ok: true, ...data };
}

/** Owner/admin-only: convert a lead to a project, marking it `won` (09 RPC, same enforcement note as above). */
export async function convertLeadToProject(f: FormData) {
  const input = parseConvertLeadToProjectInput(f);
  await actorInOrg(input.orgId, ['owner', 'admin']);
  // Convert gate (contract §5): the frozen 09 RPC takes no stage preconditions,
  // so the action enforces negotiation-stage + all pipeline field gates here.
  {
    const client = await authClient();
    const { data: leadRow, error: leadErr } = await client
      .from('crm_leads')
      .select('stage, contact_id, expected_value_inr, expected_close_on, owner_id')
      .eq('id', input.leadId)
      .eq('org_id', input.orgId)
      .is('archived_at', null)
      .maybeSingle();
    if (leadErr || !leadRow) throw new Error('lead not found in this organization');
    const row = leadRow as {
      stage: string | null; contact_id: string | null;
      expected_value_inr: number | null; expected_close_on: string | null;
      owner_id: string | null;
    };
    const blocked = convertLeadGate({
      stage: row.stage, contactId: row.contact_id,
      expectedValueInr: row.expected_value_inr, expectedCloseOn: row.expected_close_on,
      ownerId: row.owner_id,
    });
    if (blocked) throw new Error(blocked);
  }
  const data = await callRpc<{ project_id: string; created: boolean }>('crm_convert_lead_to_project', {
    p_org_id: input.orgId,
    p_lead_id: input.leadId,
    p_idempotency_key: input.idempotencyKey,
    p_confirm_repeat: input.confirmRepeat,
    p_est_kwp: input.estKwp,
    p_est_value_inr: input.estValueInr,
    p_expected_close_on: input.expectedCloseOn,
  });
  await audit('lead.converted_to_project', { orgId: input.orgId, target: input.leadId });
  revalidatePath('/crm');
  revalidatePath('/crm/pipeline');
  return { ok: true, ...data };
}

/** Owner/admin-only: merge a duplicate contact into a survivor (09 RPC,same enforcement note as above). */
export async function mergeContacts(f: FormData) {
  const input = parseMergeContactsInput(f);
  await actorInOrg(input.orgId, ['owner', 'admin']);
  const data = await callRpc<{ merged_leads: number }>('crm_merge_contacts', {
    p_org_id: input.orgId,
    p_survivor: input.survivorId,
    p_duplicate: input.duplicateId,
  });
  await audit('contacts.merged', { orgId: input.orgId, target: input.survivorId, detail: input.duplicateId });
  revalidatePath('/crm');
  revalidatePath('/crm/contacts');
  return { ok: true, ...data };
}
