import { yearlyKwh } from './proposal-pure';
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
/** Verified leads of a pincode, biggest roofs first. Subscriber-only. */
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

export type RoofFootprint = {
  geo: import('./footprint-geo').MultiPolygonGeo | null; area_m2: number; confidence: number | null; source_version: string; acquired_on: string;
  source: { dataset: string; provider: string; version: string | null; licence: string; licence_url: string | null; attribution: string } | null;
};
/** Detected building outline for one roof (Open Buildings). Read-only, service role; call only after the subscriber gate. */
export async function roofFootprint(roofId: number): Promise<RoofFootprint | null> {
  const { toFootprintGeo } = await import('./footprint-geo');
  const { data, error } = await db().from('roof_footprints')
    .select('geojson:footprint::json, area_m2, confidence, source_version, acquired_on, roof_sources(dataset, provider, version, licence, licence_url, attribution)')
    .eq('roof_id', roofId).maybeSingle();
  if (error || !data) { if (error) console.error('roof footprint lookup failed:', error.message); return null; }
  const d = data as unknown as { geojson: unknown; area_m2: number | string; confidence: number | string | null; source_version: string; acquired_on: string;
    roof_sources: RoofFootprint['source'] | RoofFootprint['source'][] };
  const src = Array.isArray(d.roof_sources) ? d.roof_sources[0] ?? null : d.roof_sources;
  return { geo: toFootprintGeo(d.geojson), area_m2: Number(d.area_m2), confidence: d.confidence == null ? null : Number(d.confidence),
    source_version: d.source_version, acquired_on: d.acquired_on, source: src };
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

/** Apollo.io company + senior people for a lead, filled by the pipeline's `apollo` stage (supabase/sql/15). */
export type ApolloCompany = { match: string; name: string | null; website: string | null; domain: string | null; linkedin_url: string | null;
  phone: string | null; city: string | null; employees: number | null; industry: string | null; checked_on: string };
export type ApolloContact = { id: number; name: string | null; title: string | null; seniority: string | null; email: string | null;
  email_status: string | null; phone: string | null; linkedin_url: string | null; checked_on: string };
export async function apolloContacts(leadId: number): Promise<{ company: ApolloCompany | null; people: ApolloContact[] }> {
  const [co, ppl] = await Promise.all([
    db().from('apollo_companies').select('match, name, website, domain, linkedin_url, phone, city, employees, industry, checked_on').eq('lead_id', leadId).maybeSingle(),
    db().from('apollo_contacts').select('id, name, title, seniority, email, email_status, phone, linkedin_url, checked_on').eq('lead_id', leadId).order('id').limit(10),
  ]);
  // Quiet when the tables are missing (migration 15 not applied yet): the page still renders.
  if (co.error || ppl.error) return { company: null, people: [] };
  const company = co.data as ApolloCompany | null;
  return { company: company && company.match !== 'not found' && company.match !== 'check failed' ? company : null, people: (ppl.data || []) as ApolloContact[] };
}

/** Extra phones and emails from the company's own website and business directories (supabase/sql/18). */
export type LeadContact = { id: number; kind: 'phone' | 'email'; value: string; phone_type: 'mobile' | 'landline' | 'whatsapp' | null;
  source: 'website' | 'directory'; source_url: string; match: 'confirmed' | 'possible'; checked_on: string };
export async function leadContacts(leadId: number): Promise<LeadContact[]> {
  const { data, error } = await db().from('lead_contacts').select('id, kind, value, phone_type, source, source_url, match, checked_on')
    .eq('lead_id', leadId).order('match').order('rank').order('id').limit(30);
  // Quiet when the table is missing (migration 18 not applied yet): the page still renders.
  return error ? [] : (data || []) as LeadContact[];
}

/** Public sample lead for the landing page. Masking happens HERE, server-side and before caching:
 * only the first two letters of the company name ever leave this function; no address, CIN or coordinates. */
export type SampleLead = { nameShown: string; nameHidden: string; pincode: string; corporation: string; postOffices: string | null;
  roofM2: number | null; kwp: number | null; kwhYear: number | null; imagery: string | null; mcaActive: boolean; googleOpen: boolean;
  noPanels: boolean; footprint: [number, number][][] | null };
export const sampleLead = unstable_cache(async (): Promise<SampleLead | null> => {
  const { maskName } = await import('./territory');
  const { data, error } = await db().from('app_leads')
    .select('enterprise_name, pincode, roof_id, roof_sqft, planning_kwp, solar_imagery, mca_status, google_match, google_status, existing_solar')
    .eq('satellite_grade', 'Prime').eq('existing_solar', 'No').eq('mca_status', 'Active').eq('google_match', 'found').eq('google_status', 'OPERATIONAL')
    .not('roof_id', 'is', null).not('planning_kwp', 'is', null)
    .order('planning_kwp', { ascending: false, nullsFirst: false }).limit(5);
  if (error) { console.error('sample lead lookup failed:', error.message); return null; }
  for (const l of data || []) {
    const fp = await roofFootprint(l.roof_id as number);
    if (!fp?.geo) continue;
    const pin = await db().from('pincode_stats').select('corporation, post_offices').eq('pincode', l.pincode).maybeSingle();
    const m = maskName(l.enterprise_name as string | null);
    return { nameShown: m.shown, nameHidden: m.hidden, pincode: l.pincode as string, corporation: (pin.data?.corporation as string) || '',
      postOffices: (pin.data?.post_offices as string | null) ?? null,
      roofM2: fp.area_m2 || (l.roof_sqft ? Number(l.roof_sqft) * 0.092903 : null), kwp: l.planning_kwp == null ? null : Number(l.planning_kwp),
      kwhYear: yearlyKwh(l.planning_kwp == null ? null : Number(l.planning_kwp)), imagery: (l.solar_imagery as string | null) ?? null,
      mcaActive: true, googleOpen: true, noPanels: true, footprint: fp.geo.coordinates[0] };
  }
  return null;
}, ['sample-lead-v3'], { revalidate: 3600, tags: ['pincode-stats'] });

/** Latest business check across all leads (Google Maps status), as an ISO date. Drives "Data refreshed". */
export const dataRefreshedOn = unstable_cache(async (): Promise<string | null> => {
  // Base table, not the app_leads view: ordering the 9-way join view over every lead is too slow for a page render.
  const { data, error } = await db().from('google_place_checks').select('checked_on').not('checked_on', 'is', null)
    .order('checked_on', { ascending: false }).limit(1).maybeSingle();
  if (error) console.error('data refresh date lookup failed:', error.message);
  return (data?.checked_on as string | null) ?? null;
}, ['data-refreshed'], { revalidate: 3600, tags: ['pincode-stats'] });
