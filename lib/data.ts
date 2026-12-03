import 'server-only';
import { unstable_cache } from 'next/cache';
import { db } from './supabase/admin';

export type PinStat = {
  pincode: string; corporation: string; post_offices: string | null; lat: number | null; lng: number | null; tier: string | null;
  price_exclusive: number | null; price_shared: number | null; pricing_note: string | null; manufacturers: number; va: number; vb: number;
  mca_active: number; google_open: number; closed_removed: number; roofs_10k: number; planning_kwp: number; kwh_year: number;
  prime_good_roofs: number; already_solar: number; img_oldest: string | null; img_newest: string | null;
};
export type Lead = {
  lead_id: number; enterprise_name: string | null; pincode: string; corporation: string; activity: string | null; address: string | null;
  verified_grade: string; verified_score: number; verify_level: string | null; flags: string | null; mca_status: string | null; mca_cin: string | null;
  mca_name: string | null; paidup_lakh: number | null; incorporated_on: string | null; industrial_estate: string | null; google_match: string | null;
  google_status: string | null; google_type: string | null; place_id: string | null; google_checked_on: string | null; google_refresh_by: string | null;
  roof_id: number | null; roof_how: string | null; roof_shared_by: number | null; planning_kwp: number | null; roof_lat: number | null; roof_lng: number | null;
  roof_sqft: number | null; solar_imagery: string | null; solar_roof_m2: number | null; solar_max_kwp: number | null; kwh_ac_year_est: number | null;
  sunshine_hours: number | null; solar_note: string | null; satellite_grade: string | null; existing_solar: string | null; building_seen: string | null;
  satellite_note: string | null; udyam_registered_on: string | null; nic_code: string | null; district: string | null; addr_estate_word: string | null;
  roof_distance_m: number | null; roof_est_kwp: number | null; roof_zone: string | null; reviewed_on: string | null;
};

const num = (x: unknown) => (x == null ? 0 : Number(x));
const fixStat = (r: Record<string, unknown>) => ({ ...r, manufacturers: num(r.manufacturers), va: num(r.va), vb: num(r.vb), mca_active: num(r.mca_active),
  google_open: num(r.google_open), closed_removed: num(r.closed_removed), roofs_10k: num(r.roofs_10k), planning_kwp: num(r.planning_kwp),
  kwh_year: num(r.kwh_year), prime_good_roofs: num(r.prime_good_roofs), already_solar: num(r.already_solar) }) as PinStat;

/** Pincode aggregates only change when the pipeline rewrites pincode_stats, so they are
 * cached for an hour and bust early whenever an admin queues or retries a job.
 * Lead rows are deliberately NOT cached here: they are the product and must be live. */
export const allPincodes = unstable_cache(async (): Promise<PinStat[]> => {
  const { data, error } = await db().from('pincode_stats').select('*').order('price_exclusive', { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data || []).map(fixStat);
}, ['all-pincodes'], { revalidate: 3600, tags: ['pincode-stats'] });
export const pincode = unstable_cache(async (pin: string): Promise<PinStat | null> => {
  const { data } = await db().from('pincode_stats').select('*').eq('pincode', pin).maybeSingle();
  return data ? fixStat(data) : null;
}, ['pincode'], { revalidate: 3600, tags: ['pincode-stats'] });
/** Verified leads of a pincode, biggest roofs first. The first three are the public preview. */
export async function pincodeLeads(pin: string, limit = 500): Promise<Lead[]> {
  const { data, error } = await db().from('app_leads').select('*').eq('pincode', pin)
    .order('planning_kwp', { ascending: false, nullsFirst: false }).order('verified_score', { ascending: false }).order('lead_id').limit(limit);
  if (error) throw error;
  return (data || []) as Lead[];
}
export async function lead(id: number): Promise<Lead | null> {
  const { data } = await db().from('app_leads').select('*').eq('lead_id', id).maybeSingle();
  return (data as Lead) ?? null;
}
export async function pincodeRoofs(pin: string) {
  const { data } = await db().from('roofs').select('roof_id, lat, lng, area_sqft').eq('pincode', pin).gte('area_sqft', 10000).limit(2000);
  return data || [];
}
export async function imagery(roofId: number) {
  const { data } = await db().from('imagery_records').select('source, imagery_date, date_precision, view_url, checked_on, note').eq('roof_id', roofId).order('source');
  return data || [];
}

export type Verification = {
  id: number; lead_id: number; roof_id: number | null; verdict: string;
  imagery_seen_on: string | null; map_link: string | null; note: string | null;
  checked_by_email: string | null; checked_by_org: string | null; created_at: string;
};

/** Manual EPC checks on a lead, newest first. Advisory — never rewrites visual_reviews. */
export async function verifications(leadId: number): Promise<Verification[]> {
  const { data, error } = await db().from('lead_verifications').select('*').eq('lead_id', leadId).order('created_at', { ascending: false }).limit(50);
  if (error) {
    // Loud on purpose: the table lives in supabase/sql/05_verifications.sql and must be applied in the dashboard.
    console.error(`verifications lookup failed for lead ${leadId}: ${error.message}`);
    return [];
  }
  return (data || []) as Verification[];
}
