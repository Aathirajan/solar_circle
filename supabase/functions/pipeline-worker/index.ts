// SolarCircle pipeline worker. Called every minute by pg_cron while jobs are queued, and by the app's admin page.
// Runs one pincode job stage by stage, inside the 150 s Edge Function limit; picks up where it left off on the next call.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { APOLLO_BASE, bulkMatchBody, choosePeople, companySearchBody, outOfCredits, parseBulkMatch, parseOrgs, parsePeopleSearch, peopleSearchBody, pickOrg } from './apollo.ts';
import { km, sim } from './match.ts';

const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_KEY = (() => {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); return k.default || Object.values(k)[0]; } catch { /* fall through */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
})() as string;
const GOOGLE_KEY = Deno.env.get('GOOGLE_MAPS_API_KEY') || '';
const DATAGOV_KEY = Deno.env.get('DATA_GOV_API_KEY') || '';
const APOLLO_KEY = Deno.env.get('APOLLO_API_KEY') || '';
const db = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });

const STAGES = ['udyam', 'grade', 'registry', 'estate', 'prelim', 'places', 'roofs', 'solar', 'finalize', 'apollo', 'stats', 'done'] as const;
type Stage = typeof STAGES[number];
type Job = { id: number; pincode: string; stage: Stage; progress: Record<string, unknown>; log: string };
const BUDGET_MS = 115_000;
const t0 = () => Date.now();
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

// ---------- stages that call outside services ----------
async function udyamStage(job: Job, deadline: number): Promise<boolean> {
  if (!DATAGOV_KEY) throw new Error('DATA_GOV_API_KEY secret is not set');
  const p = job.progress as { offset?: number; variant?: string; fetched?: number };
  let offset = p.offset ?? 0, variant = p.variant ?? '', fetched = p.fetched ?? 0;
  if (offset === 0 && variant === '' && !fetched) await db.from('udyam_raw').delete().eq('pincode', job.pincode);
  while (Date.now() < deadline) {
    const q = new URLSearchParams({ 'api-key': DATAGOV_KEY, format: 'json', limit: '1000', offset: String(offset),
      'filters[State]': 'TAMIL NADU', 'filters[Pincode]': job.pincode + variant });
    let j: { total?: number | string; records?: Record<string, string>[] } | null = null;
    for (let a = 0; a < 3 && !j; a++) {
      try { const r = await fetch('https://api.data.gov.in/resource/8b68ae56-84cf-4728-a0a6-1be11028dea7?' + q, { signal: AbortSignal.timeout(45_000) });
        if (r.ok) j = await r.json(); } catch { /* retry */ }
      if (!j) await new Promise((s) => setTimeout(s, 3000));
    }
    if (!j) throw new Error('data.gov.in did not answer (Udyam list)');
    const total = Number(j.total || 0), recs = j.records || [];
    if (total === 0 && variant === '' && offset === 0) { variant = '.0'; continue; }
    const rows = recs.map((r) => {
      let acts: unknown = [];
      try { acts = typeof r.Activities === 'string' ? JSON.parse(r.Activities || '[]') : (r.Activities || []); } catch { acts = []; }
      return { pincode: job.pincode, enterprise_name: r.EnterpriseName || null, registration_date: r.RegistrationDate || null,
        district: r.District || null, address: r.CommunicationAddress || null, activities: acts };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from('udyam_raw').insert(rows.slice(i, i + 500)); if (error) throw new Error('udyam_raw: ' + error.message);
    }
    fetched += rows.length; offset += 1000;
    job.progress = { offset, variant, fetched, total };
    if (offset >= total || !recs.length) { job.progress = { fetched, total }; return true; }
  }
  return false;
}

async function placesStage(job: Job, deadline: number): Promise<boolean> {
  if (!GOOGLE_KEY) throw new Error('GOOGLE_MAPS_API_KEY secret is not set');
  const pr = job.progress as { checked?: number; deferred?: number };
  while (Date.now() < deadline) {
    const todo = await rpc<{ lead_id: number; enterprise_name: string; pincode: string; lat: number | null; lng: number | null }[]>('sc_places_todo', { p_pin: job.pincode, p_limit: 20 });
    if (!todo.length) return true;
    if (!(await rpc<boolean>('sc_charge', { p_sku: 'places_text_search_pro', p_n: todo.length }))) {
      job.progress = { ...pr, deferred: todo.length }; job.log += `${new Date().toISOString()} places: free monthly cap reached, unchecked leads stay on their earlier grade\n`;
      return true;
    }
    const out = await Promise.all(todo.map(async (l) => {
      const name = l.enterprise_name.replace(/^M\s*\/\s*S\.?\s*/i, '').split(' - ')[0].trim();
      const body: Record<string, unknown> = { textQuery: `${name}, ${l.pincode}, Tamil Nadu`, regionCode: 'IN', pageSize: 3 };
      if (l.lat && l.lng) body.locationBias = { circle: { center: { latitude: l.lat, longitude: l.lng }, radius: 15000 } };
      let res: { places?: Record<string, any>[]; error?: { message: string } } = {};
      try {
        const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', signal: AbortSignal.timeout(30_000),
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_KEY,
            'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.businessStatus,places.primaryType' },
          body: JSON.stringify(body) });
        res = await r.json();
      } catch (e) { res = { error: { message: String(e) } }; }
      if (res.error) return { lead_id: l.lead_id, match: 'check failed', checked_on: today(), refresh_by: plusDays(1), candidates: null };
      const cands = (res.places || []).map((c) => ({ place_id: c.id, name: c.displayName?.text || '', addr: c.formattedAddress || '',
        lat: c.location?.latitude, lng: c.location?.longitude, status: c.businessStatus || null, type: c.primaryType || null }));
      let best: (typeof cands[number] & { s: number; sim: number; pc: boolean; km: number | null }) | null = null;
      for (const c of cands) {
        const s = sim(l.enterprise_name, c.name), pc = c.addr.includes(l.pincode);
        const d = l.lat && l.lng && c.lat != null ? km(l.lat, l.lng, c.lat, c.lng) : null;
        const sc = s + (pc ? 0.15 : 0) - (d != null && d > 25 ? 0.2 : 0) + (c.status === 'OPERATIONAL' ? 0.1 : 0);
        if (!best || sc > best.s) best = { ...c, s: sc, sim: Math.round(s * 100) / 100, pc, km: d == null ? null : Math.round(d * 10) / 10 };
      }
      let match = 'not found';
      if (best && best.sim >= 0.85 && (best.pc || (best.km != null && best.km <= 15))) match = 'found';
      else if (best && best.sim >= 0.85) match = 'found, other site';
      else if (best && best.sim >= 0.65 && (best.pc || (best.km ?? 99) <= 10)) match = 'possible';
      if (best && best.status === 'CLOSED_PERMANENTLY') match += ' (closed on Google)';
      const located = !match.startsWith('not');
      return { lead_id: l.lead_id, match, place_id: best?.place_id ?? null, similarity: best?.sim ?? null, pincode_in_address: best?.pc ?? null,
        km_from_pincode: best?.km ?? null, business_status: best?.status ?? null, primary_type: best?.type ?? null,
        name: located ? best!.name : null, address: located ? best!.addr : null, lat: located ? best!.lat : null, lng: located ? best!.lng : null,
        checked_on: today(), refresh_by: plusDays(30), candidates: cands };
    }));
    const { error } = await db.from('google_place_checks').upsert(out, { onConflict: 'lead_id' });
    if (error) throw new Error('google_place_checks: ' + error.message);
    pr.checked = (pr.checked || 0) + out.length; job.progress = { ...pr };
  }
  return false;
}

async function solarStage(job: Job, deadline: number): Promise<boolean> {
  if (!GOOGLE_KEY) throw new Error('GOOGLE_MAPS_API_KEY secret is not set');
  const pr = job.progress as { roofs?: number };
  while (Date.now() < deadline) {
    const todo = await rpc<{ roof_id: number; lat: number; lng: number; area_sqft: number }[]>('sc_solar_todo', { p_pin: job.pincode, p_limit: 8 });
    if (!todo.length) return true;
    if (!(await rpc<boolean>('sc_charge', { p_sku: 'solar_building_insights', p_n: todo.length }))) {
      job.log += `${new Date().toISOString()} solar: free monthly cap reached, ${todo.length}+ roofs left for next month\n`; return true;
    }
    for (const r of todo) {
      let j: Record<string, any> = {};
      try {
        const u = `https://solar.googleapis.com/v1/buildingInsights:findClosest?location.latitude=${r.lat}&location.longitude=${r.lng}&requiredQuality=BASE&key=${GOOGLE_KEY}`;
        j = await (await fetch(u, { signal: AbortSignal.timeout(30_000) })).json();
      } catch (e) { j = { error: { status: 'FETCH_FAILED', message: String(e) } }; }
      if (j.error?.status === 'RESOURCE_EXHAUSTED') { job.log += `${new Date().toISOString()} solar: Google rate limit, continuing next minute\n`; return false; }
      let row: Record<string, unknown>;
      if (j.error) row = { roof_id: r.roof_id, note: j.error.status === 'NOT_FOUND' ? 'Solar API has no data for this building' : `Solar API error: ${j.error.status}`, checked_on: today() };
      else {
        const sp = j.solarPotential || {}, cfg = (sp.solarPanelConfigs || []).at(-1) || {}, m2 = Math.round(sp.wholeRoofStats?.areaMeters2 || 0);
        const ratio = r.area_sqft ? (m2 * 10.764) / r.area_sqft : 1, smaller = ratio < 0.5;
        const img = j.imageryDate ? `${j.imageryDate.year}-${String(j.imageryDate.month).padStart(2, '0')}` : null;
        const dc = Math.round(cfg.yearlyEnergyDcKwh || 0), kwp = Math.round(((sp.maxArrayPanelsCount || 0) * (sp.panelCapacityWatts || 0)) / 1000);
        const c = j.center || {};
        row = { roof_id: r.roof_id, imagery_date: img, imagery_quality: j.imageryQuality || null, roof_area_m2: m2,
          max_array_m2: smaller ? null : Math.round(sp.maxArrayAreaMeters2 || 0), max_panels: smaller ? null : sp.maxArrayPanelsCount ?? null,
          panel_w: sp.panelCapacityWatts ?? null, max_kwp: smaller ? null : kwp, max_kwh_dc_year: smaller ? null : dc, kwh_ac_year_est: smaller ? null : Math.round(dc * 0.85),
          sunshine_hours: Math.round(sp.maxSunshineHoursPerYear || 0), roof_segments: (sp.roofSegmentStats || []).length,
          building_offset_m: c.latitude ? Math.round(km(r.lat, r.lng, c.latitude, c.longitude) * 1000) : null,
          note: smaller ? 'Google measured a smaller neighbouring building; energy figures withheld until rechecked' : ratio > 1.6 ? 'Google measured a larger building' : null,
          checked_on: today() };
        await db.from('imagery_records').delete().eq('roof_id', r.roof_id).in('source', ['Google Solar API', 'Open Buildings v3 footprint']);
        await db.from('imagery_records').insert([
          { roof_id: r.roof_id, source: 'Google Solar API', imagery_date: img, date_precision: 'exact month', checked_on: today(), note: `quality ${j.imageryQuality}` },
          { roof_id: r.roof_id, source: 'Open Buildings v3 footprint', imagery_date: '2023 or earlier', date_precision: 'dataset year', checked_on: today(),
            note: 'footprint inference May 2023; capture date not published' }]);
      }
      const { error } = await db.from('solar_insights').upsert(row, { onConflict: 'roof_id' });
      if (error) throw new Error('solar_insights: ' + error.message);
      pr.roofs = (pr.roofs || 0) + 1;
    }
    job.progress = { ...pr };
  }
  return false;
}

// ---------- Apollo.io: company, its senior people and their work contacts (VA/VB leads only) ----------
type ApolloRes = { status: number; body: unknown };
async function apollo(path: string, body: unknown): Promise<ApolloRes> {
  try {
    const r = await fetch(`${APOLLO_BASE}/${path}`, { method: 'POST', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'x-api-key': APOLLO_KEY }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  } catch { return { status: 0, body: null }; }
}
async function apolloStage(job: Job, deadline: number): Promise<boolean> {
  if (!APOLLO_KEY) { job.log += `${new Date().toISOString()} apollo: APOLLO_API_KEY secret is not set, skipped\n`; return true; }
  const pr = job.progress as { companies?: number; found?: number; people?: number };
  while (Date.now() < deadline - 20_000) {
    const todo = await rpc<{ lead_id: number; enterprise_name: string }[]>('sc_apollo_todo', { p_pin: job.pincode, p_limit: 5 });
    if (!todo.length) return true;
    if (!(await rpc<boolean>('sc_charge', { p_sku: 'apollo_company_search', p_n: todo.length }))) {
      job.log += `${new Date().toISOString()} apollo: monthly company-search cap reached, ${todo.length}+ leads left for next month\n`; return true;
    }
    for (const l of todo) {
      const res = await apollo('mixed_companies/search', companySearchBody(l.enterprise_name));
      if (res.status === 429) { job.log += `${new Date().toISOString()} apollo: rate limit, continuing next minute\n`; job.progress = { ...pr }; return false; }
      if (res.status === 401) throw new Error('Apollo refused the API key (HTTP 401)');
      if (res.status === 403) { // e.g. API_INACCESSIBLE: the Apollo plan does not include search. Skip, never fail the pincode.
        const code = String((res.body as { error_code?: string } | null)?.error_code || 'forbidden');
        job.log += `${new Date().toISOString()} apollo: company search not allowed on this Apollo plan (${code}), stage skipped\n`; return true;
      }
      if (outOfCredits(res.status, res.body)) { // leave the leads untouched, so a later run can still look them up
        job.log += `${new Date().toISOString()} apollo: credits used up, stage skipped\n`; return true;
      }
      if (res.status !== 200) {
        await db.from('apollo_companies').upsert({ lead_id: l.lead_id, match: 'check failed', checked_on: today(), refresh_by: plusDays(1) }, { onConflict: 'lead_id' });
        continue;
      }
      const orgs = parseOrgs(res.body), pick = pickOrg(l.enterprise_name, orgs, sim), o = pick.org;
      const { error } = await db.from('apollo_companies').upsert({ lead_id: l.lead_id, match: pick.match, similarity: pick.similarity,
        apollo_org_id: o?.id ?? null, name: o?.name ?? null, website: o?.website ?? null, domain: o?.domain ?? null, linkedin_url: o?.linkedin_url ?? null,
        phone: o?.phone ?? null, city: o?.city ?? null, state: o?.state ?? null, employees: o?.employees ?? null, industry: o?.industry ?? null,
        founded_year: o?.founded_year ?? null, candidates: orgs.map((c) => ({ id: c.id, name: c.name, city: c.city, domain: c.domain })),
        checked_on: today(), refresh_by: plusDays(90) }, { onConflict: 'lead_id' });
      if (error) throw new Error('apollo_companies: ' + error.message);
      pr.companies = (pr.companies || 0) + 1;
      if (pick.match !== 'found' || !o) continue;
      pr.found = (pr.found || 0) + 1;
      const ppl = await apollo('mixed_people/api_search', peopleSearchBody(o.id)); // free
      const chosen = ppl.status === 200 ? choosePeople(parsePeopleSearch(ppl.body)) : [];
      if (!chosen.length) continue;
      if (!(await rpc<boolean>('sc_charge', { p_sku: 'apollo_people_match', p_n: chosen.length }))) {
        job.log += `${new Date().toISOString()} apollo: monthly people-match cap reached; companies still checked, people left for next month\n`; continue;
      }
      const m = await apollo('people/bulk_match', bulkMatchBody(chosen.map((p) => p.id)));
      if (outOfCredits(m.status, m.body)) {
        job.log += `${new Date().toISOString()} apollo: credits used up, stage skipped\n`; return true;
      }
      if (m.status !== 200) continue;
      const people = parseBulkMatch(m.body);
      if (!people.length) continue;
      await db.from('apollo_contacts').delete().eq('lead_id', l.lead_id);
      const ins = await db.from('apollo_contacts').insert(people.map((p) => ({ ...p, lead_id: l.lead_id, checked_on: today() })));
      if (ins.error) throw new Error('apollo_contacts: ' + ins.error.message);
      pr.people = (pr.people || 0) + people.length;
    }
    job.progress = { ...pr };
  }
  return false;
}

// ---------- job runner ----------
async function save(job: Job, extra: Record<string, unknown> = {}) {
  const { error } = await db.from('pipeline_queue').update({ stage: job.stage, progress: job.progress, log: job.log.slice(-20000), updated_at: new Date().toISOString(),
    locked_until: new Date(Date.now() + 180_000).toISOString(), ...extra }).eq('id', job.id);
  if (error) throw new Error('pipeline_queue: ' + error.message);
}
async function runJob(job: Job, deadline: number) {
  while (job.stage !== 'done' && Date.now() < deadline) {
    const s = job.stage, start = t0();
    let finished = true, detail: unknown = null;
    if (s === 'udyam') { finished = await udyamStage(job, deadline); detail = job.progress; }
    else if (s === 'grade') { detail = await rpc('sc_stage_grade', { p_pin: job.pincode }); await db.from('udyam_raw').delete().eq('pincode', job.pincode); }
    else if (s === 'registry') detail = await rpc('sc_stage_registry', { p_pin: job.pincode });
    else if (s === 'estate') detail = await rpc('sc_stage_estate', { p_pin: job.pincode });
    else if (s === 'prelim') detail = await rpc('sc_stage_prelim', { p_pin: job.pincode });
    else if (s === 'places') { finished = await placesStage(job, deadline); detail = job.progress; }
    else if (s === 'roofs') detail = await rpc('sc_stage_roofs', { p_pin: job.pincode });
    else if (s === 'solar') { finished = await solarStage(job, deadline); detail = job.progress; }
    else if (s === 'finalize') detail = await rpc('sc_stage_finalize', { p_pin: job.pincode });
    else if (s === 'apollo') { finished = await apolloStage(job, deadline); detail = job.progress; }
    else if (s === 'stats') { await rpc('refresh_pincode_stats'); detail = 'pincode summary refreshed'; }
    if (finished) {
      job.log += `${new Date().toISOString()} ${s} (${Math.round((t0() - start) / 1000)}s): ${JSON.stringify(detail)}\n`;
      await db.from('pipeline_runs').insert({ pincode: job.pincode, stage: s, ran_at: new Date().toISOString(), detail: `queue#${job.id} ${JSON.stringify(detail)}`.slice(0, 1000) });
      job.stage = STAGES[STAGES.indexOf(s) + 1]; job.progress = {};
    }
    await save(job);
  }
  if (job.stage === 'done') await save(job, { status: 'done', finished_at: new Date().toISOString(), locked_until: null });
}

let cachedToken = '';
Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!cachedToken) cachedToken = (await db.from('pipeline_settings').select('value').eq('key', 'worker_token').single()).data?.value || '';
  if (!cachedToken || req.headers.get('x-worker-token') !== cachedToken) return new Response('forbidden', { status: 403 });
  const deadline = t0() + BUDGET_MS; const done: unknown[] = [];
  while (Date.now() < deadline - 5_000) {
    const { data } = await db.rpc('sc_claim_job');
    const job = (data as Job[] | null)?.[0];
    if (!job) break;
    try { await runJob(job, deadline); }
    catch (e) {
      job.log += `${new Date().toISOString()} ${job.stage} FAILED: ${String((e as Error).message || e)}\n`;
      await db.from('pipeline_queue').update({ status: 'failed', error: String((e as Error).message || e).slice(0, 1000), log: job.log.slice(-20000),
        locked_until: null, updated_at: new Date().toISOString() }).eq('id', job.id);
    }
    done.push({ id: job.id, pincode: job.pincode, stage: job.stage });
    if (job.stage !== 'done') break; // out of time on this job; the next call resumes it
  }
  return new Response(JSON.stringify({ worked: done }), { headers: { 'Content-Type': 'application/json' } });
});
