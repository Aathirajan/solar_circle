import 'server-only';
import { randomBytes } from 'node:crypto';
import { db } from './supabase/admin';
import { allPincodes, pincode as getPincode, type PinStat } from './data';
import { isPincode, isUniqueViolation } from './authz-pure';
import { liveFilter } from './seats-pure';
import {
  PUBLIC_LEAD_COLUMNS,
  ROOF_DETAIL_COLUMNS,
  SOLAR_DETAIL_COLUMNS,
  buildPublicTrial,
  shareLeadIds,
  type PublicLeadRow,
  type PublicTrialResult,
  type PublicTrial,
  type ShareRow,
} from './trial-public';
import { reservationRow, validateJoin, type JoinFields, type JoinResult } from './join-pure';
import {
  isTrialToken,
  NEARBY_PINCODES,
  TRIAL_SIZE,
  buildPool,
  nearestPincodes,
  normalizeWhatsapp,
  resolveSelection,
  selectTrial,
  substituteNote,
  swapCandidate,
  type Candidate,
  type TrialLeadRow,
} from './trial-pure';

/**
 * Server-only trial operations. Every read/write goes through the service-role
 * client; trial_shares has RLS on with no policies and no client grants
 * (supabase/sql/13_expo_trials.sql). Callers (booth server actions) MUST gate
 * on requirePlatformAdmin() first: nothing here checks who is asking.
 */

/** Exactly the app_leads columns trial selection and the booth cards use. */
export const TRIAL_LEAD_COLUMNS = [
  'lead_id', 'pincode', 'corporation', 'enterprise_name', 'activity', 'address',
  'verified_grade', 'verified_score', 'roof_id', 'roof_sqft', 'roof_lat', 'roof_lng', 'planning_kwp',
  'solar_imagery', 'solar_roof_m2', 'solar_max_kwp', 'kwh_ac_year_est',
  'google_status', 'google_match', 'google_checked_on', 'satellite_grade', 'existing_solar',
].join(', ');

/** Generous per-pincode read cap; app_leads is already VA/VB-only. */
const MAX_ROWS_PER_QUERY = 1000;

/** 24 random bytes → 32 base64url characters. Server only. */
export const generateTrialToken = () => randomBytes(24).toString('base64url');

/** One query per pincode so PostgREST's max-rows cap applies per pincode, not across them. */
async function leadsFor(pins: string[]): Promise<TrialLeadRow[]> {
  const parts = await Promise.all(pins.map(async (pin) => {
    const { data, error } = await db().from('app_leads').select(TRIAL_LEAD_COLUMNS)
      .eq('pincode', pin).in('verified_grade', ['VA', 'VB'])
      .order('verified_score', { ascending: false }).order('lead_id').limit(MAX_ROWS_PER_QUERY);
    if (error) throw new Error(`trial lead lookup failed: ${error.message}`);
    return (data || []) as unknown as TrialLeadRow[];
  }));
  return parts.flat();
}

/** Lead ids already sent in ANY trial share for this pincode. Fails closed. */
async function sharedLeadIds(pin: string): Promise<Set<number>> {
  const { data, error } = await db().from('trial_shares').select('lead_ids').eq('pincode', pin);
  if (error) throw new Error(`trial share lookup failed: ${error.message}`);
  const ids = new Set<number>();
  (data || []).forEach((r) => ((r as { lead_ids: (number | string)[] }).lead_ids || []).forEach((id) => ids.add(Number(id))));
  return ids;
}

/** Pincodes among `pins` that another EPC holds exclusively (never used as a nearby source). */
async function exclusivelyHeld(pins: string[]): Promise<Set<string>> {
  if (!pins.length) return new Set();
  const { data, error } = await db().from('subscriptions').select('pincode')
    .in('pincode', pins).eq('seat', 'exclusive').eq('status', 'active').or(liveFilter());
  if (error) throw new Error(`seat lookup failed: ${error.message}`);
  return new Set((data || []).map((r) => (r as { pincode: string }).pincode));
}

export type TrialPool = { pincode: string; summary: PinStat | null; pool: Candidate[]; nearbyPincodes: string[] };

/** Full ordered candidate pool for a pincode (local tiers 1-3, then nearby fallback). */
export async function loadTrialPool(pin: string): Promise<TrialPool> {
  if (!isPincode(pin)) throw new Error('enter a 6-digit pincode');
  const [summary, stats, exclude, local] = await Promise.all([getPincode(pin), allPincodes(), sharedLeadIds(pin), leadsFor([pin])]);
  const origin = stats.find((s) => s.pincode === pin) ?? summary;
  let nearbyPincodes: string[] = [];
  if (origin) {
    // Ask for a few spare pincodes so exclusively-held ones can be skipped.
    const ranked = nearestPincodes(origin, stats, NEARBY_PINCODES + 3);
    const held = await exclusivelyHeld(ranked);
    nearbyPincodes = ranked.filter((p) => !held.has(p)).slice(0, NEARBY_PINCODES);
  }
  const nearbyRows = await leadsFor(nearbyPincodes);
  const pool = buildPool({
    pincode: pin,
    local,
    nearby: nearbyPincodes.map((p) => ({ pincode: p, rows: nearbyRows.filter((r) => r.pincode === p) })),
    excludeIds: exclude,
  });
  return { pincode: pin, summary, pool, nearbyPincodes };
}

export type TrialPreview = { pincode: string; summary: PinStat | null; leads: Candidate[]; substituteNote: string | null; poolSize: number };

/** Booth preview: up to three leads plus the substitute note. Never writes. */
export async function previewTrial(pin: string): Promise<TrialPreview> {
  const { summary, pool } = await loadTrialPool(pin);
  const leads = selectTrial(pool, TRIAL_SIZE);
  return { pincode: pin, summary, leads, substituteNote: substituteNote(pin, leads), poolSize: pool.length };
}

/**
 * Replace one card. Keeps the other ids, never returns a duplicate or a lead
 * already shown (`seenIds`), follows pool priority. Preview only: no write.
 */
export async function swapTrialLead(pin: string, keepIds: number[], dropId: number, seenIds: number[] = []):
  Promise<{ lead: Candidate | null; substituteNote: string | null }> {
  const { pool } = await loadTrialPool(pin);
  const next = swapCandidate(pool, keepIds, dropId, seenIds);
  const byId = new Map(pool.map((c) => [c.lead.lead_id, c]));
  const selection = [...keepIds.map((id) => byId.get(id)).filter((c): c is Candidate => !!c), ...(next ? [next] : [])];
  return { lead: next, substituteNote: substituteNote(pin, selection) };
}

export type CreateShareInput = {
  pincode: string; leadIds: number[]; phone: string;
  company?: string | null; contactName?: string | null; sentBy: string | null;
};
export type CreatedShare = { id: string; token: string; expiresAt: string; phone: string; leadIds: number[]; substituteNote: string | null };

const clip = (s: string | null | undefined, max: number) => (s ?? '').trim().slice(0, max) || null;

/**
 * Persist a trial share for exactly the submitted cards. Re-validates the
 * selection server-side (still eligible, not already shared for this
 * pincode, no duplicates) and recomputes the substitute note; nothing about
 * eligibility is trusted from the browser.
 */
export async function createShare(input: CreateShareInput): Promise<CreatedShare> {
  if (!isPincode(input.pincode)) throw new Error('enter a 6-digit pincode');
  const phone = normalizeWhatsapp(input.phone);
  if (!phone) throw new Error('enter a valid WhatsApp number');
  const { pool } = await loadTrialPool(input.pincode);
  const sel = resolveSelection(pool, input.leadIds);
  if (!sel.ok) throw new Error(sel.error);
  const leadIds = sel.selected.map((c) => c.lead.lead_id);
  const note = substituteNote(input.pincode, sel.selected);

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = generateTrialToken();
    const { data, error } = await db().from('trial_shares').insert({
      token,
      pincode: input.pincode,
      lead_ids: leadIds,
      substitute_note: note,
      phone,
      company: clip(input.company, 200),
      contact_name: clip(input.contactName, 200),
      sent_by: clip(input.sentBy, 254),
    }).select('id, token, expires_at, lead_ids').single();
    if (error) {
      if (isUniqueViolation(error) && attempt === 0) continue; // token collision: astronomically unlikely, retry once
      throw new Error(`could not save the trial share: ${error.message}`);
    }
    const row = data as { id: string; token: string; expires_at: string; lead_ids: (number | string)[] };
    return { id: row.id, token: row.token, expiresAt: row.expires_at, phone, leadIds: row.lead_ids.map(Number), substituteNote: note };
  }
  throw new Error('could not save the trial share');
}

/* ------------------------------------------------------------------ */
/* Public /t/[token] access. Token-based and read-only. No session.    */
/* ------------------------------------------------------------------ */

const UNAVAILABLE: PublicTrialResult = { status: 'unavailable' };

type ActiveShare = ShareRow & { id: string };

/**
 * The unexpired share for a token, WITHOUT counting a view
 * (sc_trial_open(token, false)), or null for invalid/unknown/expired.
 * Throws only on database failure. The token is validated before any
 * database access and is never logged.
 */
async function activeShare(token: string, now: Date): Promise<ActiveShare | null> {
  if (!isTrialToken(token)) return null;
  const { data, error } = await db().rpc('sc_trial_open', { p_token: token, p_count: false });
  if (error) throw new Error(error.message);
  const share = ((data as ActiveShare[] | null) ?? [])[0];
  // The SQL already filters expired rows; re-check so a clock or function
  // change can never re-open an expired trial.
  if (!share || !(new Date(share.expires_at).getTime() > now.getTime())) return null;
  return share;
}

/** Exactly the share's stored leads, public columns only, one query. */
async function shareLeads(share: ShareRow): Promise<PublicLeadRow[]> {
  const ids = shareLeadIds(share.lead_ids);
  if (!ids.length) return [];
  const { data, error } = await db().from('app_leads').select(PUBLIC_LEAD_COLUMNS.join(', ')).in('lead_id', ids);
  if (error) throw new Error(error.message);
  return withRoofDetails((data ?? []) as unknown as PublicLeadRow[]);
}

/**
 * Adds Google Solar panel/array/segment figures and the footprint detection
 * confidence, read by roof_id (two queries, in parallel). Optional detail: if
 * either lookup fails the cards render without it instead of failing the page.
 */
async function withRoofDetails(rows: PublicLeadRow[]): Promise<PublicLeadRow[]> {
  const roofIds = [...new Set(rows.map((r) => Number(r.roof_id)).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (!roofIds.length) return rows;
  try {
    const [solar, roofs] = await Promise.all([
      db().from('solar_insights').select(SOLAR_DETAIL_COLUMNS).in('roof_id', roofIds),
      db().from('roofs').select(ROOF_DETAIL_COLUMNS).in('roof_id', roofIds),
    ]);
    if (solar.error) throw new Error(solar.error.message);
    if (roofs.error) throw new Error(roofs.error.message);
    type Solar = { roof_id: number; max_panels: number | null; panel_w: number | null; max_array_m2: number | null; roof_segments: number | null; imagery_quality: string | null };
    const s = new Map(((solar.data ?? []) as unknown as Solar[]).map((x) => [Number(x.roof_id), x]));
    const c = new Map(((roofs.data ?? []) as unknown as { roof_id: number; confidence: number | string | null }[]).map((x) => [Number(x.roof_id), x.confidence]));
    return rows.map((r) => {
      const id = Number(r.roof_id), x = s.get(id);
      return {
        ...r,
        max_panels: x?.max_panels ?? null, panel_w: x?.panel_w ?? null, max_array_m2: x?.max_array_m2 ?? null,
        roof_segments: x?.roof_segments ?? null, imagery_quality: x?.imagery_quality ?? null,
        roof_confidence: c.has(id) && c.get(id) != null ? Number(c.get(id)) : null,
      };
    });
  } catch (e) {
    console.error(`trial roof detail lookup failed: ${e instanceof Error ? e.message : String(e)}`);
    return rows;
  }
}

/**
 * Public page lookup: share + its leads. Invalid, unknown and expired tokens
 * return the same 'unavailable' result; only a database failure returns 'error'.
 */
export async function getPublicTrial(token: string, now: Date = new Date()): Promise<PublicTrialResult> {
  if (!isTrialToken(token)) return UNAVAILABLE;
  try {
    const share = await activeShare(token, now);
    if (!share) return UNAVAILABLE;
    return { status: 'ok', trial: buildPublicTrial(share, await shareLeads(share)) };
  } catch (e) {
    console.error(`public trial lookup failed: ${e instanceof Error ? e.message : String(e)}`);
    return { status: 'error' };
  }
}

/**
 * Count one view (sc_trial_open(token, true): fixed +1 in SQL, unexpired
 * shares only). Call only after getPublicTrial returned 'ok'. Never throws:
 * a failed counter must not break the page.
 */
export async function recordTrialView(token: string): Promise<boolean> {
  if (!isTrialToken(token)) return false;
  try {
    const { data, error } = await db().rpc('sc_trial_open', { p_token: token, p_count: true });
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  } catch (e) {
    console.error(`trial view count failed: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Public /join?t=[token]: one follow-up request per share.            */
/* ------------------------------------------------------------------ */

/** Has a request already been recorded for this share? Throws on DB failure. */
async function shareRequested(shareId: string): Promise<boolean> {
  const { data, error } = await db().from('reservation_requests').select('id').eq('trial_share_id', shareId).limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export type JoinPageResult =
  | { status: 'ok'; trial: PublicTrial; requested: boolean }
  | { status: 'unavailable' }
  | { status: 'error' };

/** Join page lookup: the public trial plus whether it was already requested. No view is counted. */
export async function getJoinTrial(token: string, now: Date = new Date()): Promise<JoinPageResult> {
  if (!isTrialToken(token)) return { status: 'unavailable' };
  try {
    const share = await activeShare(token, now);
    if (!share) return { status: 'unavailable' };
    const [rows, requested] = await Promise.all([shareLeads(share), shareRequested(share.id)]);
    return { status: 'ok', trial: buildPublicTrial(share, rows), requested };
  } catch (e) {
    console.error(`join trial lookup failed: ${e instanceof Error ? e.message : String(e)}`);
    return { status: 'error' };
  }
}

/**
 * Record the EPC's follow-up request for a share. Token-only access: the
 * pincode, share id and leads all come from the stored share; nothing about
 * leads is accepted from the browser. The share is re-read (validity and
 * expiry) immediately before the single atomic insert. A second request for
 * the same share is answered as 'already' (pre-check, plus the unique index
 * on reservation_requests.trial_share_id from migration 13 for races).
 * Never logs the token or contact details.
 */
export async function createTrialReservation(token: string, fields: Partial<JoinFields>, now: Date = new Date()): Promise<JoinResult> {
  if (!isTrialToken(token)) return { status: 'unavailable' };
  const v = validateJoin(fields);
  if (!v.ok) return { status: 'invalid', errors: v.errors };
  try {
    const share = await activeShare(token, now);
    if (!share) return { status: 'unavailable' };
    const leadCount = shareLeadIds(share.lead_ids).length;
    if (await shareRequested(share.id)) return { status: 'already', leadCount };
    const { error } = await db().from('reservation_requests').insert(reservationRow(share, v.value));
    if (error) {
      if (isUniqueViolation(error)) return { status: 'already', leadCount };
      throw new Error(error.message);
    }
    return { status: 'created', leadCount };
  } catch (e) {
    console.error(`trial reservation failed: ${e instanceof Error ? e.message : String(e)}`);
    return { status: 'error' };
  }
}
