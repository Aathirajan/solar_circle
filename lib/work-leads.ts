import 'server-only';
import { cache } from 'react';
import { getOrgMembership } from './authz';
import { crmName, facilityId, type OppEmbed } from './crm-names';
import { oneSolar, summarizeCalls, type CallRow, type CrmSolar } from './crm-solar';
import type { CrmMe } from './crm-stages';
import { leadsWithPhone, rowPhones, storedPhones, type Phone } from './lead-phones';
import { db } from './supabase/admin';
import { authClient } from './supabase/server';
import type { Viewer } from './viewer';
import { canSeePincode } from './viewer';
import { mergeLeads, seatNotices, type CrmLead, type PinLead, type SavedLead, type SeatNotice, type WorkLead } from './work-leads-pure';
import { todayIST } from './seats-pure';

type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;
/** The API returns at most 1000 rows a call; this reads them all, up to a limit no customer is near. */
async function all<T>(what: string, page: (from: number, to: number) => Page, max = 10_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(`${what}: ${error.message}`);
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

/** Role in the CRM. Someone without a company is the manager of their own workspace. */
export const crmMe = cache(async (userId: string, orgId: string | null): Promise<CrmMe> => {
  const role = orgId ? await getOrgMembership(userId, orgId) : 'owner';
  return { userId, manager: role === 'owner' || role === 'admin' };
});

type LeadRow = { id: string; stage: string; owner_id: string | null; contact_id: string | null; expected_value_inr: number | null; expected_close_on: string | null; created_at: string | null;
  contacts: { display_name: string | null; phone: string | null } | null; opportunities: OppEmbed | OppEmbed[] | null; crm_solar: { interest: string | null } | { interest: string | null }[] | null };
const LEAD_COLS = 'id, stage, owner_id, contact_id, expected_value_inr, expected_close_on, created_at, contacts(display_name, phone), opportunities!opportunity_id(facility_lead_id, snapshot), crm_solar(interest)';
const snapPin = (o: OppEmbed | OppEmbed[] | null) => (Array.isArray(o) ? o[0] : o)?.snapshot?.pincode ?? null;

/**
 * Every lead this person can work: the pincodes they hold plus everything in their CRM.
 * CRM rows are read as the signed-in user, so the database's own tenant rules apply.
 * Throws when a read fails: a page must show an error, never a list with leads missing.
 */
export async function loadWork(v: Viewer, only?: string): Promise<WorkLead[]> {
  const pins = only ? (canSeePincode(v, only) ? [only] : []) : [...v.pincodes];
  const client = await authClient();
  const org = v.orgId;
  const [pinRows, leadRows, acts, saved] = await Promise.all([
    pins.length === 0 ? [] : all<PinLead>('pincode leads', (a, b) => db().from('app_leads')
      .select('lead_id, enterprise_name, pincode, corporation, planning_kwp, roof_sqft, satellite_grade, google_status').in('pincode', pins).order('lead_id').range(a, b)),
    !org ? [] : all<LeadRow>('crm leads', (a, b) => client.from('crm_leads').select(LEAD_COLS).eq('org_id', org).is('archived_at', null).order('id').range(a, b)),
    !org ? [] : all<CallRow & { type: string; due_at: string | null }>('crm activity', (a, b) => client.from('crm_activities').select('lead_id, type, outcome, occurred_at, due_at')
      .eq('org_id', org).is('archived_at', null).not('lead_id', 'is', null).or('type.eq.call,and(type.eq.followup,done_at.is.null)').order('id').range(a, b), 50_000),
    !org ? [] : all<{ id: string; facility_lead_id: number | null; snapshot: OppEmbed['snapshot']; assigned_to: string | null }>('saved leads', (a, b) => client.from('opportunities')
      .select('id, facility_lead_id, snapshot, assigned_to').eq('org_id', org).in('status', ['saved', 'pursuing']).is('archived_at', null).order('id').range(a, b)),
  ]);
  const due = new Map<string, string>();
  for (const a of acts) if (a.type === 'followup' && a.lead_id && a.due_at && a.due_at < (due.get(a.lead_id) ?? '~')) due.set(a.lead_id, a.due_at);
  const crm: CrmLead[] = leadRows.map((r) => ({ id: r.id, facilityId: facilityId(r.opportunities), name: crmName(r.opportunities, r.id), pincode: snapPin(r.opportunities), stage: r.stage, ownerId: r.owner_id,
    hasContact: !!r.contact_id, contactName: r.contacts?.display_name ?? null, contactPhone: r.contacts?.phone ?? null, value: r.expected_value_inr, closeOn: r.expected_close_on,
    interest: oneSolar(r.crm_solar)?.interest ?? null, createdAt: r.created_at }));
  const savedLeads: SavedLead[] = saved.filter((s) => s.facility_lead_id != null).map((s) => ({ facilityId: Number(s.facility_lead_id), name: crmName(s, s.id), pincode: snapPin(s), assignedTo: s.assigned_to }));
  const list = mergeLeads(pinRows, crm, savedLeads, summarizeCalls(acts.filter((a) => a.type === 'call')), due, await leadsWithPhone(pinRows.map((p) => Number(p.lead_id))));
  return only ? list.filter((l) => l.pincode === only) : list;
}

/** Numbers for the rows on screen. Ours only for pincodes the viewer holds; a contact they saved is always theirs. */
export async function phonesFor(v: Viewer, leads: WorkLead[]): Promise<Map<string, Phone[]>> {
  const ids = leads.filter((l) => l.facilityId != null && l.pincode && canSeePincode(v, l.pincode)).map((l) => l.facilityId!);
  const stored = ids.length ? await storedPhones([...new Set(ids)]) : new Map<number, Phone[]>();
  return new Map(leads.map((l) => [l.key, rowPhones({ name: l.contactName, phone: l.contactPhone }, l.facilityId != null ? stored.get(l.facilityId) : undefined)]));
}

/** Where a lead opens: its full page, or just its history once the seat has ended. */
export const leadHref = (v: Viewer, l: Pick<WorkLead, 'facilityId' | 'leadId' | 'pincode'>) =>
  l.facilityId != null && l.pincode && canSeePincode(v, l.pincode) ? `/leads/${l.facilityId}` : l.leadId ? `/crm/leads/${l.leadId}` : null;

/** Teammates by user id, for owner names. Empty for someone working alone. */
export const teamNames = cache(async (orgId: string | null, personal: boolean | undefined): Promise<Record<string, string>> => {
  if (!orgId || personal) return {};
  const { data, error } = await (await authClient()).from('members').select('user_id, email').eq('org_id', orgId).limit(500);
  if (error) console.error(`team list failed: ${error.message}`);
  return Object.fromEntries((data || []).filter((m) => m.user_id).map((m) => [m.user_id as string, String(m.email || 'Teammate').split('@')[0]]));
});

export async function loadSeatNotices(orgId: string | null): Promise<SeatNotice[]> {
  if (!orgId) return [];
  const { data, error } = await db().from('subscriptions').select('pincode, ends_on, price_monthly').eq('org_id', orgId).eq('status', 'active').limit(500);
  if (error) { console.error(`seat reminder lookup failed: ${error.message}`); return []; }
  return seatNotices(data || [], todayIST());
}

export type LeadActivity = { id: string; type: string; outcome: string | null; body: string; occurred_at: string | null; due_at: string | null; done_at: string | null };
type ContactRow = { id: string; display_name: string; phone: string | null; email: string | null; company_name: string | null };
export type LeadRecord = {
  id: string; stage: string; owner_id: string | null; contact_id: string | null; lost_reason: string | null; expected_value_inr: number | null; expected_close_on: string | null;
  contact: ContactRow | null; solar: CrmSolar | null; facilityId: number | null; name: string; pincode: string | null; activities: LeadActivity[];
};
const RECORD_COLS = (join: '' | '!inner') => `id, stage, owner_id, contact_id, lost_reason, expected_value_inr, expected_close_on, contacts(id, display_name, phone, email, company_name), opportunities!opportunity_id${join}(facility_lead_id, snapshot), crm_solar(*)`;

/** One CRM lead with its history, by its own id or by company. Null when it is not in this CRM. Throws when a read fails. */
export async function loadRecord(orgId: string, by: { leadId: string } | { facilityId: number }): Promise<LeadRecord | null> {
  const client = await authClient();
  const base = client.from('crm_leads').select(RECORD_COLS('leadId' in by ? '' : '!inner')).eq('org_id', orgId).is('archived_at', null);
  const { data, error } = await ('leadId' in by ? base.eq('id', by.leadId) : base.eq('opportunities.facility_lead_id', by.facilityId)).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`crm lead: ${error.message}`);
  if (!data) return null;
  const r = data as unknown as Omit<LeadRecord, 'contact' | 'solar'> & { contacts: ContactRow | null; opportunities: OppEmbed; crm_solar: CrmSolar | CrmSolar[] | null };
  const { data: acts, error: actErr } = await client.from('crm_activities').select('id, type, outcome, body, occurred_at, due_at, done_at').eq('org_id', orgId).eq('lead_id', r.id)
    .is('archived_at', null).order('occurred_at', { ascending: false }).limit(300);
  if (actErr) throw new Error(`crm lead history: ${actErr.message}`);
  return { ...r, contact: r.contacts, solar: oneSolar(r.crm_solar), facilityId: facilityId(r.opportunities), name: crmName(r.opportunities, r.id), pincode: snapPin(r.opportunities), activities: (acts || []) as LeadActivity[] };
}

/** Who saved this company before anyone started it. Undefined when nobody did. */
export async function savedOwner(orgId: string, facility: number): Promise<string | null | undefined> {
  const { data, error } = await (await authClient()).from('opportunities').select('assigned_to').eq('org_id', orgId).eq('facility_lead_id', facility).is('archived_at', null).limit(1).maybeSingle();
  if (error) throw new Error(`saved lead: ${error.message}`);
  return data ? (data as { assigned_to: string | null }).assigned_to : undefined;
}

export async function orgContacts(orgId: string): Promise<ContactRow[]> {
  const { data, error } = await (await authClient()).from('contacts').select('id, display_name, phone, email, company_name').eq('org_id', orgId).is('archived_at', null).order('display_name').limit(500);
  if (error) console.error(`contacts read failed: ${error.message}`);
  return (data || []) as ContactRow[];
}
