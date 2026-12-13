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
import { convertLeadGate } from '../../lib/crm-stages';
import {
  parseSaveOpportunityInput,
  parseSetLeadStageInput,
  parseAssignLeadInput,
  parseLogActivityInput,
  parseLinkContactInput,
  parseCreateContactInput,
  parseArchiveRecordInput,
  parseConvertOpportunityInput,
  parseConvertLeadToProjectInput,
  parseMergeContactsInput,
  parseSetDealInput,
  parseCompleteActivityInput,
  parseLogCallInput,
  parseSetSolarInput,
} from '../../lib/crm-input';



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
    throw new Error('buyers may only move their assigned leads');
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

/**
 * Save button entry point: finds (or opens) the caller's workspace and assigns
 * the opportunity to them. Returns errors instead of throwing, because thrown
 * messages are hidden from the browser in production builds.
 */
export async function saveLead(leadId: number): Promise<{ ok: true; created: boolean } | { ok: false; error: string }> {
  try {
    const v = await crmViewer();
    if (!v.userId) throw new Error('sign in first');
    if (!v.orgId) throw new Error('your CRM could not be opened, try again');
    const f = new FormData();
    f.set('org_id', v.orgId);
    f.set('facility_lead_id', String(leadId));
    f.set('assigned_to', v.userId);
    const r = await saveOpportunity(f);
    return { ok: true, created: r.created };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'save failed' };
  }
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
  revalidatePath('/crm', 'layout');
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
  revalidatePath('/crm', 'layout');
  return { moved: !!data?.moved };
}

/** Save electricity, site and step details. Only the fields in the form change. Buyers: assigned leads only. */
export async function setSolar(f: FormData) {
  const input = parseSetSolarInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  await callRpc('crm_set_solar', { p_org_id: input.orgId, p_actor_user_id: actorId, p_lead_id: input.leadId, p_fields: input.fields });
  revalidatePath('/crm', 'layout');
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
  revalidatePath('/crm', 'layout');
}

/** Advance (or owner/admin-correct) a lead stage. `won` is never issued here. */
export async function setLeadStage(f: FormData) {
  const input = parseSetLeadStageInput(f);
  const { actorId, role } = await actorInOrg(input.orgId, ['owner', 'admin', 'buyer']);
  if (input.stage === 'lost' && role !== 'owner' && role !== 'admin') {
    throw new Error('only owners or admins set lost');
  }
  if (role === 'buyer') await assertBuyerOwnsLead(input.orgId, actorId, input.leadId);
  const data = await callRpc<{ lead_id: string; stage: string }>('crm_set_stage', {
    p_org_id: input.orgId,
    p_actor_user_id: actorId,
    p_lead_id: input.leadId,
    p_stage: input.stage,
    p_lost_reason: input.lostReason,
  });
  revalidatePath('/crm');
  revalidatePath('/crm/pipeline');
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
  revalidatePath('/crm');
  revalidatePath('/crm/tasks');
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
  revalidatePath('/crm');
  revalidatePath('/crm/activities');
  revalidatePath('/crm/tasks');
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
  revalidatePath('/crm');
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

/**
 * Owner/admin-only: convert an opportunity to a lead (09 RPC, no actor
 * parameter by design — the session gate above plus in-RPC org checks are
 * the enforcement). Wrapper `audit()` after success (best-effort; the 09
 * RPCs predate in-transaction audit).
 */
export async function convertOpportunity(f: FormData) {
  const input = parseConvertOpportunityInput(f);
  await actorInOrg(input.orgId, ['owner', 'admin']);
  const data = await callRpc<{ lead_id: string; created: boolean; archived: boolean }>(
    'crm_convert_opportunity',
    {
      p_org_id: input.orgId,
      p_opportunity_id: input.opportunityId,
      p_owner_id: input.ownerId,
      p_contact_id: input.contactId,
      p_idempotency_key: input.idempotencyKey,
    },
  );
  await audit('opportunity.converted', { orgId: input.orgId, target: input.opportunityId });
  revalidatePath('/crm');
  revalidatePath('/crm/pipeline');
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
