import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('../../lib/supabase/admin', () => ({ db: vi.fn() }));

import { db } from '../../lib/supabase/admin';
import { getPublicTrial, recordTrialView } from '../trial';
import {
  buildPublicTrial, isPreviewBot, nearbyMessage, orderByShare, shareLeadIds, toPublicLead, trialEndDate,
  type PublicLeadRow, type ShareRow,
} from '../trial-public';

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz012_-9';
const FUTURE = '2099-01-01T00:00:00Z';
const PAST = '2000-01-01T00:00:00Z';

const leadRow = (id: number, o: Partial<PublicLeadRow> = {}): PublicLeadRow => ({
  lead_id: id, pincode: '641021', enterprise_name: `Mill ${id}`, address: 'SIDCO Estate', activity: 'Spinning', verified_grade: 'VA',
  roof_sqft: 24000, roof_lat: 11.01, roof_lng: 76.95, planning_kwp: 180, solar_max_kwp: 220, kwh_ac_year_est: 310000,
  solar_imagery: '2023-04', satellite_grade: 'Prime', mca_status: 'Active', google_match: 'found', google_status: 'OPERATIONAL',
  industrial_estate: 'SIDCO Kurichi', ...o,
});
const shareRow = (o: Partial<ShareRow & Record<string, unknown>> = {}) => ({
  id: 'internal-uuid', token: TOKEN, pincode: '641021', lead_ids: [3, 1, 2], substitute_note: 'founder-only note', phone: '919840012345',
  company: 'Sunpeak', contact_name: 'Ravi', sent_by: 'founder@solarcircle.in', created_at: '2026-12-08T00:00:00Z',
  expires_at: FUTURE, first_opened_at: null, view_count: 0, last_opened_at: null, ...o,
});

/** Mock db(): records rpc calls and app_leads queries. */
function stub(opts: { share?: ReturnType<typeof shareRow> | null; rpcError?: string; leads?: PublicLeadRow[]; leadError?: string;
  solar?: Record<string, unknown>[]; roofs?: Record<string, unknown>[]; detailError?: string } = {}) {
  const rpc = vi.fn(async (_fn: string, args: { p_token: string; p_count: boolean }) => {
    if (opts.rpcError) return { data: null, error: { message: opts.rpcError } };
    const s = opts.share === undefined ? shareRow() : opts.share;
    // Mirror the SQL: only unexpired shares come back.
    return { data: s && new Date(s.expires_at) > new Date() && s.token === args.p_token ? [s] : [], error: null };
  });
  const leadQueries: { columns: string; ids: number[] }[] = [];
  const detailQueries: { table: string; columns: string; ids: number[] }[] = [];
  const from = vi.fn((table: string) => ({
    select: (columns: string) => ({
      in: async (_col: string, ids: number[]) => {
        if (table === 'solar_insights' || table === 'roofs') {
          detailQueries.push({ table, columns, ids });
          if (opts.detailError) return { data: null, error: { message: opts.detailError } };
          const rows = (table === 'solar_insights' ? opts.solar : opts.roofs) ?? [];
          return { data: rows.filter((r) => ids.includes(Number(r.roof_id))), error: null };
        }
        leadQueries.push({ columns, ids });
        expect(table).toBe('app_leads');
        if (opts.leadError) return { data: null, error: { message: opts.leadError } };
        return { data: (opts.leads ?? [leadRow(1), leadRow(2), leadRow(3)]).filter((r) => ids.includes(Number(r.lead_id))), error: null };
      },
    }),
  }));
  vi.mocked(db).mockReturnValue({ rpc, from } as never);
  return { rpc, from, leadQueries, detailQueries };
}

beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('token validation and unavailable states', () => {
  it.each(['', 'short', 'x'.repeat(33), `${'a'.repeat(31)}/`, '../../etc', `${'a'.repeat(31)}'`])('rejects %j without touching the database', async (t) => {
    const s = stub();
    expect(await getPublicTrial(t)).toEqual({ status: 'unavailable' });
    expect(await recordTrialView(t)).toBe(false);
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.from).not.toHaveBeenCalled();
  });
  it('unknown and expired tokens look identical', async () => {
    stub({ share: null });
    const unknown = await getPublicTrial(TOKEN);
    stub({ share: shareRow({ expires_at: PAST }) });
    const expired = await getPublicTrial(TOKEN);
    expect(unknown).toEqual({ status: 'unavailable' });
    expect(expired).toEqual(unknown);
  });
  it('re-checks expiry even if the database returned the row', async () => {
    const rpc = vi.fn(async () => ({ data: [shareRow({ expires_at: PAST })], error: null }));
    vi.mocked(db).mockReturnValue({ rpc, from: vi.fn() } as never);
    expect(await getPublicTrial(TOKEN)).toEqual({ status: 'unavailable' });
  });
  it('database failures are an error state, not "unavailable", and never log the token', async () => {
    stub({ rpcError: 'connection refused' });
    expect(await getPublicTrial(TOKEN)).toEqual({ status: 'error' });
    stub({ leadError: 'timeout' });
    expect(await getPublicTrial(TOKEN)).toEqual({ status: 'error' });
    for (const call of vi.mocked(console.error).mock.calls) expect(String(call[0])).not.toContain(TOKEN);
  });
});

describe('retrieval', () => {
  it('looks up without counting, then reads only the stored ids in one query, in share order', async () => {
    const s = stub();
    const r = await getPublicTrial(TOKEN);
    expect(s.rpc).toHaveBeenCalledTimes(1);
    expect(s.rpc).toHaveBeenCalledWith('sc_trial_open', { p_token: TOKEN, p_count: false });
    expect(s.leadQueries).toHaveLength(1);
    expect(s.leadQueries[0].ids).toEqual([3, 1, 2]);
    expect(r.status === 'ok' && r.trial.leads.map((l) => l.name)).toEqual(['Mill 3', 'Mill 1', 'Mill 2']);
  });
  it('reports missing lead records without inventing them', async () => {
    stub({ leads: [leadRow(1)] });
    const r = await getPublicTrial(TOKEN);
    expect(r.status === 'ok' && r.trial.leads.length).toBe(1);
    expect(r.status === 'ok' && r.trial.missingCount).toBe(2);
  });
  it('skips the lead query for a share with no usable ids', async () => {
    const s = stub({ share: shareRow({ lead_ids: ['x', -1] as never }) });
    const r = await getPublicTrial(TOKEN);
    expect(s.leadQueries).toHaveLength(0);
    expect(r).toMatchObject({ status: 'ok', trial: { leads: [], missingCount: 0 } });
  });
  it('requests only the public columns', async () => {
    const s = stub();
    await getPublicTrial(TOKEN);
    const cols = s.leadQueries[0].columns.split(', ');
    // roof_id and place_id ARE read now (server-side only): roof_id keys the roof-detail lookups and place_id
    // goes into the Google Maps listing link. Neither is ever a value in the public response (tests below).
    for (const forbidden of ['mca_cin', 'mca_name', 'mca_address', 'paidup_lakh', 'verified_score', 'verify_level', 'flags', 'nic_code',
      'satellite_note', 'solar_note', 'existing_solar', 'google_refresh_by', 'udyam_registered_on', 'addr_estate_word', 'roof_how']) {
      expect(cols).not.toContain(forbidden);
    }
  });
  it('reads roof details by roof id in two parallel queries and merges them per lead', async () => {
    const s = stub({
      leads: [leadRow(1, { roof_id: 11 }), leadRow(2, { roof_id: 22 }), leadRow(3, { roof_id: null })],
      solar: [{ roof_id: 11, max_panels: 345, panel_w: 400, max_array_m2: 677, roof_segments: 4, imagery_quality: 'BASE' }],
      roofs: [{ roof_id: 11, confidence: '0.92' }, { roof_id: 22, confidence: 0.97 }],
    });
    const r = await getPublicTrial(TOKEN);
    expect(s.detailQueries.map((q) => [q.table, q.ids]).sort()).toEqual([['roofs', [11, 22]], ['solar_insights', [11, 22]]]);
    expect(s.detailQueries.find((q) => q.table === 'solar_insights')!.columns).toBe('roof_id, max_panels, panel_w, max_array_m2, roof_segments, imagery_quality');
    if (r.status !== 'ok') throw new Error('expected ok');
    const [l3, l1, l2] = r.trial.leads; // share order is [3, 1, 2]
    expect(l1.solar).toMatchObject({ panels: 345, panelWatts: 400, arrayM2: 677, segments: 4, quality: 'BASE' });
    expect(l1.roof.detectionConfidencePct).toBe(92);
    expect(l2.roof.detectionConfidencePct).toBe(97);
    expect(l2.solar.panels).toBeNull();
    expect(l3.solar.panels).toBeNull();
  });
  it('a failed roof-detail lookup keeps the cards (without those details) and logs only the message', async () => {
    stub({ leads: [leadRow(1, { roof_id: 11 }), leadRow(2), leadRow(3)], detailError: 'permission denied' });
    const r = await getPublicTrial(TOKEN);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.trial.leads.map((l) => l.solar.panels)).toEqual([null, null, null]);
    expect(String(vi.mocked(console.error).mock.calls[0][0])).toMatch(/roof detail lookup failed: permission denied/);
  });
  it('skips the roof-detail queries when no lead has a roof', async () => {
    const s = stub();
    await getPublicTrial(TOKEN);
    expect(s.detailQueries).toEqual([]);
  });
});

describe('public lead cards: data, units and sources', () => {
  const full = (o: Partial<PublicLeadRow> = {}) => leadRow(7, {
    corporation: 'Hosur', district: 'Krishnagiri', google_type: 'corporate_office', place_id: 'ChIJ_abc-123XYZ', google_checked_on: '2026-05-14',
    incorporated_on: '2006-07-11', roof_id: 99, roof_distance_m: 32, roof_shared_by: 1, solar_roof_m2: 3972, sunshine_hours: 1755,
    reviewed_on: '2026-06-02', max_panels: 1835, panel_w: 400, max_array_m2: 3603, roof_segments: 3, imagery_quality: 'base', roof_confidence: 0.97,
    roof_lat: 12.7409, roof_lng: 77.8253, ...o,
  });
  it('carries sourced, measured and estimated fields separately', () => {
    const l = toPublicLead(full(), '641021');
    expect(l).toMatchObject({
      category: 'Corporate office', locality: 'Hosur, Krishnagiri district', companySince: '2006', listingCheckedOn: '2026-05',
      roof: { detectionConfidencePct: 97, matchDistanceM: 32, sharedBy: 1 },
      solar: { roofAreaM2: 3972, panels: 1835, panelWatts: 400, arrayM2: 3603, segments: 3, sunshineHours: 1755, quality: 'BASE' },
      satelliteReviewedOn: '2026-06', roofSqft: 24000, planningKwp: 180, solarMaxKwp: 220, kwhYear: 310000, imageryDate: '2023-04',
    });
  });
  it('selection reasons come only from signals that are present', () => {
    const l = toPublicLead(full(), '641021');
    expect(l.reasons).toEqual([
      'Graded VA, the higher of SolarCircle’s two verified grades',
      'Active company on the MCA register, incorporated 2006',
      'Operating business on Google Maps (checked May 2026)',
      'Located in SIDCO Kurichi',
      'A large building was found 32 m from the business location',
      'Google Solar has modelled this roof',
      'Our satellite review rated the roof prime',
    ]);
    const bare = toPublicLead(leadRow(8, { verified_grade: 'VB', mca_status: null, google_match: null, industrial_estate: null, solar_max_kwp: null, satellite_grade: null }), '641021');
    expect(bare.reasons).toEqual(['Graded VB, a SolarCircle verified business']);
  });
  it('links: listing uses the place reference; satellite view uses this roof’s own coordinates', () => {
    const l = toPublicLead(full(), '641021');
    expect(l.listingUrl).toBe('https://www.google.com/maps/search/?api=1&query=12.7409,77.8253&query_place_id=ChIJ_abc-123XYZ');
    expect(l.satelliteUrl).toBe('https://www.google.com/maps/@12.7409,77.8253,120m/data=!3m1!1e3');
  });
  it('different leads get different imagery (never a shared picture)', () => {
    const a = toPublicLead(full({ roof_lat: 12.7409, roof_lng: 77.8253 }), '641021');
    const b = toPublicLead(full({ roof_lat: 12.7391, roof_lng: 77.8301 }), '641021');
    expect(a.satelliteUrl).not.toBe(b.satelliteUrl);
    expect([a.lat, a.lng]).toEqual([12.7409, 77.8253]);
    expect([b.lat, b.lng]).toEqual([12.7391, 77.8301]);
    const page = readFileSync(join(__dirname, '../../app/t/[token]/page.tsx'), 'utf8');
    expect(page).toContain('center=${l.lat},${l.lng}&zoom=19&maptype=satellite');
    expect(page).not.toMatch(/<img[^>]+src="\/?[a-z]/i); // no static/stock image as property evidence
  });
  it('missing imagery and optional fields degrade to honest empty states', () => {
    const l = toPublicLead(leadRow(9, {
      roof_lat: null, roof_lng: null, roof_sqft: null, planning_kwp: null, solar_max_kwp: null, kwh_ac_year_est: null, solar_imagery: null,
      place_id: 'bad id!', google_type: 'Not A Type', incorporated_on: 'yesterday', roof_confidence: 3, roof_distance_m: -1,
      roof_shared_by: 0, imagery_quality: 'ULTRA', google_checked_on: null,
    }), '641021');
    expect(l).toMatchObject({
      lat: null, lng: null, satelliteUrl: null, listingUrl: null, category: null, companySince: null, listingCheckedOn: null,
      roof: { detectionConfidencePct: null, matchDistanceM: null, sharedBy: null },
      solar: { roofAreaM2: null, panels: null, panelWatts: null, arrayM2: null, segments: null, sunshineHours: null, quality: null },
    });
    const page = readFileSync(join(__dirname, '../../app/t/[token]/page.tsx'), 'utf8');
    expect(page).toContain('No rooftop location on file');
    expect(page).toContain('Satellite image not embedded');
    expect(page).toContain('No solar model is available for this roof yet.');
  });
  it('a closed listing gets no listing link or checked date', () => {
    const l = toPublicLead(full({ google_status: 'CLOSED_TEMPORARILY' }), '641021');
    expect([l.googleListed, l.listingUrl, l.listingCheckedOn]).toEqual([false, null, null]);
  });
  it('locality avoids repeating the same name', () => {
    expect(toPublicLead(full({ corporation: 'Madurai', district: 'Madurai' }), '641021').locality).toBe('Madurai');
    expect(toPublicLead(full({ corporation: null, district: 'Salem' }), '641021').locality).toBe('Salem district');
  });
  it('estimates are labelled as estimates on the page, with units and method', () => {
    const page = readFileSync(join(__dirname, '../../app/t/[token]/page.tsx'), 'utf8');
    for (const s of ['indicative size (estimate)', 'per year (modelled)', '(preliminary)', 'Estimates, not engineering measurements',
      'kWh AC', 'less 15% for system losses', 'SQFT_PER_KWP_NOTE', 'm²', 'Google Open Buildings', 'CC BY 4.0', 'Imagery © Google']) {
      expect(page).toContain(s);
    }
  });
});

describe('public lead cards: privacy', () => {
  const ALLOWED = ['activity', 'address', 'category', 'companyActive', 'companySince', 'googleListed', 'grade', 'imageryDate', 'industrialEstate',
    'kwhYear', 'lat', 'listingCheckedOn', 'listingUrl', 'lng', 'locality', 'name', 'nearby', 'pincode', 'planningKwp', 'reasons', 'roof',
    'roofSqft', 'satelliteReviewedOn', 'satelliteRoof', 'satelliteUrl', 'solar', 'solarMaxKwp'];
  const internal = leadRow(5, {
    roof_id: 424242, place_id: 'ChIJ_secretplace01', verified_grade: 'VA', google_checked_on: '2026-05-14',
    ...({ verified_score: 77.5, verify_level: 'L3 internal label', flags: 'internal flag', satellite_note: 'reviewer note',
      mca_cin: 'U12345TN2006PTC000001', paidup_lakh: 12.5, nic_code: '32909', solar_note: 'pipeline note', existing_solar: 'no' } as object),
  });
  it('the public lead has exactly the allowed keys', () => {
    expect(Object.keys(toPublicLead(internal, '641021')).sort()).toEqual(ALLOWED);
  });
  it('no internal ids, scores, notes or raw column names reach the page data', () => {
    const json = JSON.stringify(toPublicLead(internal, '641021'));
    for (const leak of ['424242', 'roof_id', 'lead_id', '"5"', '77.5', 'L3 internal', 'internal flag', 'reviewer note', 'U12345TN', '12.5',
      '32909', 'pipeline note', 'verified_score', 'satellite_note', 'enterprise_name', 'google_match', '"place_id"']) {
      expect(json).not.toContain(leak);
    }
  });
  it('the place reference appears only inside the Google Maps listing link', () => {
    const l = toPublicLead(internal, '641021');
    const json = JSON.stringify(l);
    expect(json.split('ChIJ_secretplace01').length - 1).toBe(1);
    expect(l.listingUrl).toContain('query_place_id=ChIJ_secretplace01');
  });
  it('the whole trial response still carries no share internals', async () => {
    stub({ leads: [leadRow(1, { roof_id: 11 }), leadRow(2), leadRow(3)], solar: [{ roof_id: 11, max_panels: 10, panel_w: 400 }], roofs: [{ roof_id: 11, confidence: 0.9 }] });
    const json = JSON.stringify(await getPublicTrial(TOKEN));
    for (const leak of ['internal-uuid', 'founder-only note', '919840012345', 'founder@solarcircle.in', TOKEN, 'roof_id', '"11"', 'sent_by']) {
      expect(json).not.toContain(leak);
    }
  });
});

describe('public lead cards: mobile layout', () => {
  const css = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8');
  const page = readFileSync(join(__dirname, '../../app/t/[token]/page.tsx'), 'utf8');
  it('cards stack to one column on phones and never force a minimum wider than the screen', () => {
    expect(page).toContain("gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))'");
  });
  it('detail tables stack label above value on narrow screens; images scale to the card', () => {
    expect(css).toMatch(/@media\(max-width:420px\)\{\.leadcard dl\.kv\{grid-template-columns:minmax\(0,1fr\)/);
    expect(css).toMatch(/\.roofimg iframe\{display:block;width:100%;aspect-ratio:4\/3/);
  });
  it('progressive disclosure uses native details/summary (works without JavaScript) with 44px tap targets', () => {
    expect((page.match(/<details>/g) || []).length).toBe(4);
    expect(css).toMatch(/\.leadcard summary\{[^}]*min-height:44px/);
  });
});

describe('public response contains no internal fields', () => {
  it('drops share internals and raw lead identifiers', async () => {
    stub();
    const r = await getPublicTrial(TOKEN);
    expect(r.status).toBe('ok');
    const json = JSON.stringify(r);
    for (const leak of ['internal-uuid', 'founder-only note', '919840012345', 'founder@solarcircle.in', TOKEN, 'view_count', 'sent_by', 'lead_id']) {
      expect(json).not.toContain(leak);
    }
    if (r.status === 'ok') {
      expect(Object.keys(r.trial).sort()).toEqual(['company', 'contactName', 'expiresAt', 'leads', 'missingCount', 'nearbyPincodes', 'pincode']);
    }
  });
});

describe('view counting', () => {
  it('counts exactly once per call with the fixed-increment function and never sends an amount', async () => {
    const s = stub();
    expect(await recordTrialView(TOKEN)).toBe(true);
    expect(s.rpc).toHaveBeenCalledTimes(1);
    expect(s.rpc).toHaveBeenCalledWith('sc_trial_open', { p_token: TOKEN, p_count: true });
  });
  it('does not count expired or unknown links', async () => {
    stub({ share: shareRow({ expires_at: PAST }) });
    expect(await recordTrialView(TOKEN)).toBe(false);
    stub({ share: null });
    expect(await recordTrialView(TOKEN)).toBe(false);
  });
  it('a counter failure never throws', async () => {
    stub({ rpcError: 'boom' });
    await expect(recordTrialView(TOKEN)).resolves.toBe(false);
  });
  it('page counts after a successful lookup only, memoised per request, skipping preview bots', () => {
    const page = readFileSync(join(__dirname, '../../app/t/[token]/page.tsx'), 'utf8');
    expect(page).toMatch(/const countView = cache\(/);
    expect(page).toMatch(/const loadTrial = cache\(/);
    expect(page.match(/countView\(token\)/g)).toHaveLength(1);
    expect(page.match(/recordTrialView\(/g)).toHaveLength(1); // only inside the cached wrapper
    expect(page.indexOf("result.status === 'unavailable'")).toBeLessThan(page.indexOf('countView(token)'));
    expect(page.indexOf("result.status === 'error'")).toBeLessThan(page.indexOf('countView(token)'));
    expect(page).toMatch(/if \(!isPreviewBot\(ua\)\) await countView\(token\)/);
  });
});

describe('no client-side Supabase or session on the public route', () => {
  for (const f of ['page.tsx', 'not-found.tsx', 'loading.tsx']) {
    it(f, () => {
      const src = readFileSync(join(__dirname, '../../app/t/[token]', f), 'utf8');
      expect(src).not.toMatch(/['"]use client['"]/);
      expect(src).not.toMatch(/supabase\/browser|supabase\/server|supabase\/admin|@supabase/);
      expect(src).not.toMatch(/getViewer/);
      expect(src).not.toMatch(/SUPABASE_SECRET_KEY|service_role/);
    });
  }
});

describe('shaping', () => {
  it('orders by share and ignores rows not in the share', () => {
    const r = orderByShare([2, 1], [leadRow(1), leadRow(2), leadRow(99)]);
    expect(r.rows.map((x) => x.lead_id)).toEqual([2, 1]);
    expect(r.missing).toBe(0);
  });
  it('share ids: safe ints, deduped, max three, order kept', () => {
    expect(shareLeadIds(['3', 1, 3, 'x', -2, 7, 8])).toEqual([3, 1, 7]);
    expect(shareLeadIds(null)).toEqual([]);
  });
  it('nearby messaging only when leads come from another pincode', () => {
    const t = buildPublicTrial(shareRow(), [leadRow(3), leadRow(1, { pincode: '641022' }), leadRow(2, { pincode: '641022' })]);
    expect(t.nearbyPincodes).toEqual(['641022']);
    expect(t.leads.map((l) => l.nearby)).toEqual([false, true, true]);
    expect(nearbyMessage(t)).toBe('Fewer qualified opportunities were available in 641021 right now, so 2 of these leads are from nearby pincode 641022 in the same city.');
    expect(nearbyMessage(buildPublicTrial(shareRow(), [leadRow(1), leadRow(2), leadRow(3)]))).toBeNull();
  });
  it('hides missing or nonsensical values instead of inventing them', () => {
    const l = toPublicLead(leadRow(1, {
      enterprise_name: '  ', address: null, activity: '', roof_sqft: 0, planning_kwp: null, solar_max_kwp: -5, kwh_ac_year_est: NaN as never,
      solar_imagery: 'garbage', satellite_grade: 'Recheck', mca_status: null, google_match: null, roof_lat: null, roof_lng: 76.9, verified_grade: 'VC',
    }), '641021');
    expect(l).toMatchObject({ name: null, address: null, activity: null, roofSqft: null, planningKwp: null, solarMaxKwp: null, kwhYear: null,
      imageryDate: null, satelliteRoof: null, companyActive: false, googleListed: false, lat: null, lng: null, grade: null });
  });
  it('closed Google listings are not shown as listed', () => {
    expect(toPublicLead(leadRow(1, { google_status: 'CLOSED_PERMANENTLY' }), '641021').googleListed).toBe(false);
  });
  it('business text is plain data (React escapes it at render)', () => {
    const l = toPublicLead(leadRow(1, { enterprise_name: '<script>alert(1)</script>' }), '641021');
    expect(l.name).toBe('<script>alert(1)</script>');
  });
  it('preview bots are not counted, real browsers are', () => {
    for (const ua of ['WhatsApp/2.23.20.0 A', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)', 'Googlebot/2.1', '', null]) expect(isPreviewBot(ua)).toBe(true);
    for (const ua of ['Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1']) expect(isPreviewBot(ua)).toBe(false);
  });
  it('formats the end date', () => {
    expect(trialEndDate('2026-12-15T10:00:00Z')).toMatch(/15 December 2026/);
    expect(trialEndDate('nope')).toBeNull();
  });
});
