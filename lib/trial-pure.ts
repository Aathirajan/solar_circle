/**
 * Expo trial primitives. Dependency-free on purpose (same pattern as
 * lib/authz-pure.ts): no server imports, no node:crypto, so the booth UI may
 * import the phone/link helpers and every rule below is unit-testable.
 * Token GENERATION lives server-side in lib/trial.ts; only the shape check is here.
 */

export const TRIAL_SIZE = 3;
/** How many nearby same-corporation pincodes the fallback may draw from. */
export const NEARBY_PINCODES = 3;

/* ------------------------------------------------------------------ */
/* Lead rows (subset of app_leads, see TRIAL_LEAD_COLUMNS in trial.ts) */
/* ------------------------------------------------------------------ */

export type TrialLeadRow = {
  lead_id: number;
  pincode: string;
  corporation: string | null;
  enterprise_name: string | null;
  activity: string | null;
  address: string | null;
  verified_grade: string;
  verified_score: number | null;
  roof_id: number | null;
  roof_sqft: number | null;
  roof_lat: number | null;
  roof_lng: number | null;
  planning_kwp: number | null;
  solar_imagery: string | null;
  solar_roof_m2: number | null;
  solar_max_kwp: number | null;
  kwh_ac_year_est: number | null;
  google_status: string | null;
  google_match: string | null;
  google_checked_on: string | null;
  satellite_grade: string | null;
  existing_solar: string | null;
};

/**
 * 1 = VA, matched roof, Google Solar insights
 * 2 = VA, matched roof, no insights
 * 3 = VB, matched roof
 * 4 = nearby-pincode VA/VB (roof not required)
 */
export type Tier = 1 | 2 | 3 | 4;
export type Candidate = { lead: TrialLeadRow; tier: Tier; nearby: boolean };

const GRADES = new Set(['VA', 'VB']);
const CLOSED = new Set(['CLOSED_PERMANENTLY', 'CLOSED_TEMPORARILY']);

/** Google listing marks the business closed (business_status, or the match text "closed on Google"). */
export function isClosed(l: Pick<TrialLeadRow, 'google_status' | 'google_match'>): boolean {
  if (l.google_status && CLOSED.has(l.google_status.trim().toUpperCase())) return true;
  return !!l.google_match && /closed/i.test(l.google_match);
}

/** Satellite review says the roof already carries solar. Negative wording ("no", "none", "not seen") never counts. */
export function hasExistingSolar(l: Pick<TrialLeadRow, 'satellite_grade' | 'existing_solar'>): boolean {
  if ((l.satellite_grade || '').trim().toLowerCase() === 'already solar') return true;
  const s = (l.existing_solar || '').trim().toLowerCase();
  if (!s || /^(no|none|not|nil|n\/a|unclear|unknown)\b/.test(s)) return false;
  return /\b(yes|y|true|panels?|installed|present|existing|rooftop solar|solar)\b/.test(s);
}

/** Hard eligibility: VA/VB only (never VC/VD/X/XG), open business, no existing solar. */
export function isEligible(l: TrialLeadRow): boolean {
  return GRADES.has(l.verified_grade) && !isClosed(l) && !hasExistingSolar(l);
}

/** The view left-joins solar_insights: any populated insights column means a row exists. */
export const hasSolarInsights = (l: TrialLeadRow) =>
  l.solar_imagery != null || l.solar_roof_m2 != null || l.solar_max_kwp != null || l.kwh_ac_year_est != null;

/** Same-pincode tier, or null when the lead does not qualify for tiers 1-3. */
export function localTier(l: TrialLeadRow): 1 | 2 | 3 | null {
  if (!isEligible(l) || l.roof_id == null) return null;
  if (l.verified_grade === 'VA') return hasSolarInsights(l) ? 1 : 2;
  return 3;
}

/** Order inside the nearby fallback: same tiers first, then roofless VA/VB. */
const nearbyRank = (l: TrialLeadRow) => localTier(l) ?? (l.verified_grade === 'VA' ? 4 : 5);

const byScore = (a: TrialLeadRow, b: TrialLeadRow) =>
  (b.verified_score ?? -Infinity) - (a.verified_score ?? -Infinity) ||
  (b.planning_kwp ?? -Infinity) - (a.planning_kwp ?? -Infinity) ||
  a.lead_id - b.lead_id;

/** One row per lead_id: the view is one-row-per-lead today, but if a join ever fans out keep the latest Google check. */
export function dedupeLeads(rows: TrialLeadRow[]): TrialLeadRow[] {
  const best = new Map<number, TrialLeadRow>();
  for (const r of rows) {
    const cur = best.get(r.lead_id);
    if (!cur || (r.google_checked_on || '') > (cur.google_checked_on || '')) best.set(r.lead_id, r);
  }
  return [...best.values()];
}

/* ------------------------------------------------------------------ */
/* Nearby pincodes                                                     */
/* ------------------------------------------------------------------ */

export type PinPoint = { pincode: string; corporation: string | null; lat: number | null; lng: number | null; va?: number; vb?: number };

const km = (a: PinPoint, b: PinPoint) => {
  const rad = Math.PI / 180;
  const dLat = ((b.lat as number) - (a.lat as number)) * rad;
  const dLng = ((b.lng as number) - (a.lng as number)) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat as number) * rad) * Math.cos((b.lat as number) * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

/** Other pincodes of the SAME corporation, nearest first, that have coordinates and verified leads. */
export function nearestPincodes(origin: PinPoint, all: PinPoint[], limit = NEARBY_PINCODES): string[] {
  if (origin.lat == null || origin.lng == null || !origin.corporation) return [];
  return all
    .filter((p) => p.pincode !== origin.pincode && p.corporation === origin.corporation && p.lat != null && p.lng != null
      && (p.va == null || p.vb == null || p.va + p.vb > 0))
    .map((p) => ({ p: p.pincode, d: km(origin, p) }))
    .sort((a, b) => a.d - b.d || a.p.localeCompare(b.p))
    .slice(0, Math.max(0, limit))
    .map((x) => x.p);
}

/* ------------------------------------------------------------------ */
/* Candidate pool, selection, swap                                     */
/* ------------------------------------------------------------------ */

/**
 * Ordered candidate pool for a pincode. Local tiers 1-3 first (score order
 * inside each tier), then nearby pincodes in distance order. Excluded ids
 * (already shared for this pincode) and duplicates never appear.
 */
export function buildPool(input: {
  pincode: string;
  local: TrialLeadRow[];
  nearby: { pincode: string; rows: TrialLeadRow[] }[];
  excludeIds?: Iterable<number>;
}): Candidate[] {
  const seen = new Set<number>(input.excludeIds ?? []);
  const out: Candidate[] = [];
  const local = dedupeLeads(input.local.filter((l) => l.pincode === input.pincode))
    .map((lead) => ({ lead, tier: localTier(lead) }))
    .filter((c): c is { lead: TrialLeadRow; tier: 1 | 2 | 3 } => c.tier != null)
    .sort((a, b) => a.tier - b.tier || byScore(a.lead, b.lead));
  for (const c of local) {
    if (seen.has(c.lead.lead_id)) continue;
    seen.add(c.lead.lead_id);
    out.push({ lead: c.lead, tier: c.tier, nearby: false });
  }
  for (const group of input.nearby) {
    if (group.pincode === input.pincode) continue;
    const rows = dedupeLeads(group.rows.filter((l) => l.pincode === group.pincode && isEligible(l)))
      .sort((a, b) => nearbyRank(a) - nearbyRank(b) || byScore(a, b));
    for (const lead of rows) {
      if (seen.has(lead.lead_id)) continue;
      seen.add(lead.lead_id);
      out.push({ lead, tier: 4, nearby: true });
    }
  }
  return out;
}

/** First N of the pool. Fewer than N when the pool is short: never padded. */
export const selectTrial = (pool: Candidate[], n = TRIAL_SIZE): Candidate[] => pool.slice(0, n);

/**
 * Replacement for one card: the next pool candidate (priority order) that is
 * neither kept, nor the card being dropped, nor previously shown. Null when
 * the pool is exhausted.
 */
export function swapCandidate(pool: Candidate[], keepIds: number[], dropId: number, seenIds: number[] = []): Candidate | null {
  const blocked = new Set<number>([...keepIds, dropId, ...seenIds]);
  return pool.find((c) => !blocked.has(c.lead.lead_id)) ?? null;
}

/** Note shown with the trial when any card comes from another pincode; null otherwise. */
export function substituteNote(pincode: string, selected: Candidate[]): string | null {
  const nearby = selected.filter((c) => c.nearby);
  if (!nearby.length) return null;
  const pins = [...new Set(nearby.map((c) => c.lead.pincode))];
  const own = selected.length - nearby.length;
  return `${own} qualified lead${own === 1 ? '' : 's'} available in ${pincode}; ${nearby.length} added from nearby pincode${pins.length === 1 ? '' : 's'} ${pins.join(', ')} in the same corporation.`;
}

/** Validate a submitted selection against the pool: 1-3 distinct ids, all currently eligible. */
export function resolveSelection(pool: Candidate[], ids: number[]): { ok: true; selected: Candidate[] } | { ok: false; error: string } {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > TRIAL_SIZE) return { ok: false, error: 'select between one and three leads' };
  if (!ids.every((n) => Number.isSafeInteger(n) && n >= 0)) return { ok: false, error: 'invalid lead id' };
  if (new Set(ids).size !== ids.length) return { ok: false, error: 'the same lead is selected twice' };
  const byId = new Map(pool.map((c) => [c.lead.lead_id, c]));
  const selected: Candidate[] = [];
  for (const id of ids) {
    const c = byId.get(id);
    if (!c) return { ok: false, error: 'a selected lead is no longer eligible or was already shared for this pincode; refresh the selection' };
    selected.push(c);
  }
  return { ok: true, selected };
}

/* ------------------------------------------------------------------ */
/* Tokens, phone numbers, WhatsApp                                     */
/* ------------------------------------------------------------------ */

/** randomBytes(24).toString('base64url') is always 32 url-safe characters. */
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
export const isTrialToken = (s: unknown): s is string => typeof s === 'string' && TOKEN_RE.test(s);

/**
 * WhatsApp number → digits only, country code included, no '+'.
 * Indian mobiles: 10 digits starting 6-9, optionally prefixed 0, 91, +91 or 0091.
 * Other countries: must start with '+' (or 00) and have 8-15 digits.
 * Returns null for anything else.
 */
export function normalizeWhatsapp(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t || /[^\d\s+().-]/.test(t)) return null;
  const intl = t.startsWith('+') || t.startsWith('00');
  let d = t.replace(/\D/g, '');
  if (t.startsWith('00')) d = d.slice(2);
  if (/^[6-9]\d{9}$/.test(d) && !intl) return '91' + d;
  if (/^0[6-9]\d{9}$/.test(d) && !intl) return '91' + d.slice(1);
  if (/^91[6-9]\d{9}$/.test(d)) return d;
  if (d.startsWith('91')) return null; // +91 / 91 prefix with a malformed Indian number
  if (intl && /^[1-9]\d{7,14}$/.test(d)) return d;
  return null;
}

/** wa.me deep link with a fully encoded prefilled message. */
export function waLink(phoneDigits: string, text: string): string {
  if (!/^\d{8,15}$/.test(phoneDigits)) throw new Error('invalid WhatsApp number');
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`;
}

/** Prefilled WhatsApp message. Plain text only. */
export function trialMessage(p: { contactName?: string | null; company?: string | null; pincode: string; leadCount: number; url: string }): string {
  const hi = p.contactName?.trim() ? `Hi ${p.contactName.trim()}` : 'Hi';
  const co = p.company?.trim() ? ` for ${p.company.trim()}` : '';
  const leads = p.leadCount === 1 ? 'is 1 verified C&I rooftop solar lead' : `are ${p.leadCount} verified C&I rooftop solar leads`;
  return `${hi}, this is SolarCircle. Great meeting you at Global Solar Expo Chennai. As promised, here ${leads} in pincode ${p.pincode}${co}, free to view for 7 days:\n${p.url}`;
}
