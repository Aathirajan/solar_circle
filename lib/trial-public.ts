/**
 * Public trial page shaping. Dependency-free (same pattern as lib/trial-pure.ts):
 * turns a stored share + app_leads rows into exactly what the public
 * /t/[token] page may show, so every exposure decision is unit-testable.
 *
 * Deliberately NOT carried into PublicTrial: share id, token, phone, sent_by,
 * substitute_note (founder-facing wording), view counters, created_at,
 * lead_id, roof_id, verified_score, verify_level, flags, NIC code, MCA CIN/paid-up,
 * raw Google fields, satellite review notes and other internal pipeline fields.
 * roof_id is read only to fetch roof enrichment on the server; place_id (Google's
 * public place identifier) appears only inside a Google Maps link, never as a value.
 */

/** Exactly the app_leads columns the public page reads. */
export const PUBLIC_LEAD_COLUMNS = [
  'lead_id', 'pincode', 'enterprise_name', 'address', 'activity', 'verified_grade',
  'roof_sqft', 'roof_lat', 'roof_lng', 'planning_kwp', 'solar_max_kwp', 'kwh_ac_year_est', 'solar_imagery',
  'satellite_grade', 'mca_status', 'google_match', 'google_status', 'industrial_estate',
  'corporation', 'district', 'google_type', 'place_id', 'google_checked_on', 'incorporated_on', 'roof_id',
  'roof_distance_m', 'roof_shared_by', 'solar_roof_m2', 'sunshine_hours', 'reviewed_on',
] as const;

/** Per-roof enrichment, read by roof_id on the server (these columns are not in app_leads). */
export const SOLAR_DETAIL_COLUMNS = 'roof_id, max_panels, panel_w, max_array_m2, roof_segments, imagery_quality';
export const ROOF_DETAIL_COLUMNS = 'roof_id, confidence';

export type PublicLeadRow = {
  lead_id: number | string;
  pincode: string;
  enterprise_name: string | null;
  address: string | null;
  activity: string | null;
  verified_grade: string | null;
  roof_sqft: number | null;
  roof_lat: number | null;
  roof_lng: number | null;
  planning_kwp: number | null;
  solar_max_kwp: number | null;
  kwh_ac_year_est: number | null;
  solar_imagery: string | null;
  satellite_grade: string | null;
  mca_status: string | null;
  google_match: string | null;
  google_status: string | null;
  industrial_estate: string | null;
  // Optional: richer card fields (absent in older callers and fixtures).
  corporation?: string | null;
  district?: string | null;
  google_type?: string | null;
  place_id?: string | null;
  google_checked_on?: string | null;
  incorporated_on?: string | null;
  roof_id?: number | null;
  roof_distance_m?: number | null;
  roof_shared_by?: number | null;
  solar_roof_m2?: number | null;
  sunshine_hours?: number | null;
  reviewed_on?: string | null;
  // Enrichment from solar_insights / roofs, merged on the server by roof_id.
  max_panels?: number | null;
  panel_w?: number | null;
  max_array_m2?: number | null;
  roof_segments?: number | null;
  imagery_quality?: string | null;
  roof_confidence?: number | null;
};

/** The stored share fields the public page needs (from sc_trial_open). */
export type ShareRow = {
  pincode: string;
  lead_ids: (number | string)[];
  company: string | null;
  contact_name: string | null;
  expires_at: string;
};

export type PublicLead = {
  name: string | null;
  address: string | null;
  pincode: string;
  nearby: boolean;
  activity: string | null;
  grade: string | null;
  /** Measured: roof footprint from building data. */
  roofSqft: number | null;
  /** Preliminary estimates. */
  planningKwp: number | null;
  solarMaxKwp: number | null;
  kwhYear: number | null;
  imageryDate: string | null;
  /** Verification signals (facts from public registers / listings / our satellite review). */
  satelliteRoof: 'Prime' | 'Good' | null;
  companyActive: boolean;
  googleListed: boolean;
  industrialEstate: string | null;
  /** Roof location for the satellite preview, when known. */
  lat: number | null;
  lng: number | null;

  /** Sourced (Google Maps listing): business category, e.g. "Manufacturer". */
  category: string | null;
  /** Sourced (our address data): city corporation and district. */
  locality: string | null;
  /** Sourced (MCA register): year of incorporation. */
  companySince: string | null;
  /** Month (YYYY-MM) the Google listing was last checked. */
  listingCheckedOn: string | null;
  /** Google Maps links built on the server: the business listing and the satellite view of the matched roof. */
  listingUrl: string | null;
  satelliteUrl: string | null;
  /** Roof matching. Detected footprint confidence (Open Buildings), distance from the business location, businesses sharing it. */
  roof: { detectionConfidencePct: number | null; matchDistanceM: number | null; sharedBy: number | null };
  /** Google Solar API buildingInsights, as published (preliminary model output). */
  solar: {
    roofAreaM2: number | null; panels: number | null; panelWatts: number | null; arrayM2: number | null;
    segments: number | null; sunshineHours: number | null; quality: string | null;
  };
  /** Month (YYYY-MM) of our satellite review, when one was done. */
  satelliteReviewedOn: string | null;
  /** Plain-language reasons this lead was selected, from the signals above. */
  reasons: string[];
};

/** Our yearly AC figure is Google's DC estimate less 15% for system losses (kwh_ac = dc × 0.85 for every row). */
export const AC_FACTOR = 0.85;
/** The indicative size uses roughly this much roof footprint per kWp (measured range 152-156 sq ft). */
export const SQFT_PER_KWP_NOTE = 'about 155 sq ft of roof footprint per kWp';

export type PublicTrial = {
  pincode: string;
  company: string | null;
  contactName: string | null;
  expiresAt: string;
  leads: PublicLead[];
  /** Shared leads that are no longer in the verified lead set. */
  missingCount: number;
  /** Distinct other pincodes the shown leads come from. */
  nearbyPincodes: string[];
};

export type PublicTrialResult =
  | { status: 'ok'; trial: PublicTrial }
  | { status: 'unavailable' } // invalid, unknown and expired look identical
  | { status: 'error' };      // lookup failed: try again later

const text = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim();
  return v ? v.slice(0, max) : null;
};
const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : n != null && n !== '' && Number.isFinite(Number(n)) ? Number(n) : null);
const positive = (n: unknown) => { const v = finite(n); return v != null && v > 0 ? v : null; };
const coord = (n: unknown, lim: number) => { const v = finite(n); return v != null && Math.abs(v) <= lim && v !== 0 ? v : null; };

/** Stored share ids, as safe integers, capped at three, de-duplicated, order kept. */
export function shareLeadIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const x of raw) {
    const n = Number(x);
    if (Number.isSafeInteger(n) && n >= 0 && !out.includes(n)) out.push(n);
    if (out.length === 3) break;
  }
  return out;
}

export function toPublicLead(r: PublicLeadRow, sharePincode: string): PublicLead {
  const sat = r.satellite_grade === 'Prime' || r.satellite_grade === 'Good' ? r.satellite_grade : null;
  const closed = !!r.google_status && /^CLOSED/i.test(r.google_status);
  const lat = coord(r.roof_lat, 90), lng = coord(r.roof_lng, 180);
  return {
    name: text(r.enterprise_name, 200),
    address: text(r.address, 400),
    pincode: r.pincode,
    nearby: r.pincode !== sharePincode,
    activity: text(r.activity, 200),
    grade: r.verified_grade === 'VA' || r.verified_grade === 'VB' ? r.verified_grade : null,
    roofSqft: positive(r.roof_sqft),
    planningKwp: positive(r.planning_kwp),
    solarMaxKwp: positive(r.solar_max_kwp),
    kwhYear: positive(r.kwh_ac_year_est),
    imageryDate: /^\d{4}(-\d{2})?(-\d{2})?$/.test(r.solar_imagery ?? '') ? r.solar_imagery : null,
    satelliteRoof: sat,
    companyActive: (r.mca_status ?? '').trim().toLowerCase() === 'active',
    googleListed: !!r.google_match && /^found/i.test(r.google_match) && !closed,
    industrialEstate: text(r.industrial_estate, 200),
    lat: lat != null && lng != null ? lat : null,
    lng: lat != null && lng != null ? lng : null,
    ...cardDetails(r, lat, lng, sat, closed),
  };
}

const MONTH = /^(\d{4})-(\d{2})/;
const month = (d: string | null | undefined) => { const m = MONTH.exec(d ?? ''); return m ? `${m[1]}-${m[2]}` : null; };
const PLACE_ID = /^[A-Za-z0-9_-]{10,200}$/;
const CATEGORY = /^[a-z][a-z_]{1,60}$/;

/** "manufacturer" → "Manufacturer", "corporate_office" → "Corporate office". Anything else is dropped. */
export function categoryLabel(t: string | null | undefined): string | null {
  const v = (t ?? '').trim().toLowerCase();
  if (!CATEGORY.test(v)) return null;
  const s = v.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "Mon YYYY" for a YYYY-MM month, or null. */
export function monthLabel(ym: string | null): string | null {
  const m = MONTH.exec(ym ?? '');
  if (!m) return null;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1]} ${m[1]}`;
}

function cardDetails(r: PublicLeadRow, lat: number | null, lng: number | null, sat: 'Prime' | 'Good' | null, closed: boolean) {
  const hasCoords = lat != null && lng != null;
  const placeId = PLACE_ID.test(r.place_id ?? '') ? r.place_id! : null;
  const corp = text(r.corporation, 80), dist = text(r.district, 80);
  const locality = corp && dist && corp.toLowerCase() !== dist.toLowerCase() ? `${corp}, ${dist} district` : corp ?? (dist ? `${dist} district` : null);
  const conf = finite(r.roof_confidence);
  const distance = finite(r.roof_distance_m);
  const shared = finite(r.roof_shared_by);
  const year = /^(\d{4})-\d{2}-\d{2}$/.exec(r.incorporated_on ?? '')?.[1] ?? null;
  const listed = !!r.google_match && /^found/i.test(r.google_match) && !closed;
  const details = {
    category: categoryLabel(r.google_type),
    locality,
    companySince: year,
    listingCheckedOn: listed ? month(r.google_checked_on) : null,
    listingUrl: listed && placeId && hasCoords
      ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${encodeURIComponent(placeId)}`
      : null,
    satelliteUrl: hasCoords ? `https://www.google.com/maps/@${lat},${lng},120m/data=!3m1!1e3` : null,
    roof: {
      detectionConfidencePct: conf != null && conf > 0 && conf <= 1 ? Math.round(conf * 100) : null,
      matchDistanceM: distance != null && distance >= 0 && distance <= 500 ? Math.round(distance) : null,
      sharedBy: shared != null && shared >= 1 && shared < 1000 ? Math.round(shared) : null,
    },
    solar: {
      roofAreaM2: positive(r.solar_roof_m2),
      panels: positive(r.max_panels),
      panelWatts: positive(r.panel_w),
      arrayM2: positive(r.max_array_m2),
      segments: positive(r.roof_segments),
      sunshineHours: positive(r.sunshine_hours),
      quality: ['HIGH', 'MEDIUM', 'BASE'].includes((r.imagery_quality ?? '').toUpperCase()) ? (r.imagery_quality as string).toUpperCase() : null,
    },
    satelliteReviewedOn: sat ? month(r.reviewed_on) : null,
  };
  return { ...details, reasons: selectionReasons(r, details, sat, listed) };
}

/** Why the lead was picked, in plain words, only from signals that are actually present. */
type ReasonInputs = { companySince: string | null; listingCheckedOn: string | null; roof: { matchDistanceM: number | null }; solar: { panels: number | null } };
function selectionReasons(r: PublicLeadRow, d: ReasonInputs, sat: 'Prime' | 'Good' | null, listed: boolean): string[] {
  const out: string[] = [];
  if (r.verified_grade === 'VA') out.push('Graded VA, the higher of SolarCircle’s two verified grades');
  else if (r.verified_grade === 'VB') out.push('Graded VB, a SolarCircle verified business');
  if ((r.mca_status ?? '').trim().toLowerCase() === 'active') out.push(`Active company on the MCA register${d.companySince ? `, incorporated ${d.companySince}` : ''}`);
  if (listed) out.push(`Operating business on Google Maps${d.listingCheckedOn ? ` (checked ${monthLabel(d.listingCheckedOn)})` : ''}`);
  const estate = text(r.industrial_estate, 200);
  if (estate) out.push(`Located in ${estate}`);
  if (d.roof.matchDistanceM != null) out.push(`A large building was found ${d.roof.matchDistanceM} m from the business location`);
  if (d.solar.panels != null || positive(r.solar_max_kwp) != null) out.push('Google Solar has modelled this roof');
  if (sat) out.push(`Our satellite review rated the roof ${sat === 'Prime' ? 'prime' : 'good'}`);
  return out;
}

/** Rows in exactly the share's order; rows not in the share are ignored; absent ids are counted. */
export function orderByShare(ids: number[], rows: PublicLeadRow[]): { rows: PublicLeadRow[]; missing: number } {
  const byId = new Map<number, PublicLeadRow>();
  for (const r of rows) {
    const id = Number(r.lead_id);
    if (ids.includes(id) && !byId.has(id)) byId.set(id, r);
  }
  const ordered = ids.map((id) => byId.get(id)).filter((r): r is PublicLeadRow => !!r);
  return { rows: ordered, missing: ids.length - ordered.length };
}

export function buildPublicTrial(share: ShareRow, rows: PublicLeadRow[]): PublicTrial {
  const ids = shareLeadIds(share.lead_ids);
  const { rows: ordered, missing } = orderByShare(ids, rows);
  const leads = ordered.map((r) => toPublicLead(r, share.pincode));
  return {
    pincode: share.pincode,
    company: text(share.company, 200),
    contactName: text(share.contact_name, 200),
    expiresAt: share.expires_at,
    leads,
    missingCount: missing,
    nearbyPincodes: [...new Set(leads.filter((l) => l.nearby).map((l) => l.pincode))],
  };
}

/** Public explanation when some leads come from nearby pincodes; null otherwise. */
export function nearbyMessage(t: Pick<PublicTrial, 'pincode' | 'leads' | 'nearbyPincodes'>): string | null {
  const n = t.leads.filter((l) => l.nearby).length;
  if (!n) return null;
  const pins = t.nearbyPincodes.join(', ');
  return `Fewer qualified opportunities were available in ${t.pincode} right now, so ${n === 1 ? '1 of these leads is' : `${n} of these leads are`} from nearby pincode${t.nearbyPincodes.length === 1 ? '' : 's'} ${pins} in the same city.`;
}

/** Link-preview fetchers and crawlers: they render the page but are not an EPC opening it. */
export function isPreviewBot(ua: string | null | undefined): boolean {
  if (!ua) return true; // no user agent: not a browser a person is using
  return /whatsapp|facebookexternalhit|facebot|meta-externalagent|telegrambot|slackbot|twitterbot|linkedinbot|discordbot|skypeuripreview|googlebot|bingbot|applebot|bot\/|crawler|spider|headless|curl\/|wget\/|python-requests|node-fetch/i.test(ua);
}

/** "15 December 2026" in Indian English, or null for an unparseable date. */
export function trialEndDate(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
