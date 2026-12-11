import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../lib/supabase/admin', () => ({ db: vi.fn() }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

import {
  buildPool, dedupeLeads, hasExistingSolar, isClosed, isEligible, isTrialToken, localTier,
  nearestPincodes, normalizeWhatsapp, resolveSelection, selectTrial, substituteNote,
  swapCandidate, trialMessage, waLink, type TrialLeadRow,
} from '../trial-pure';
import { generateTrialToken } from '../trial';

let seq = 1000;
const lead = (o: Partial<TrialLeadRow> = {}): TrialLeadRow => ({
  lead_id: seq++, pincode: '641021', corporation: 'Coimbatore', enterprise_name: 'Acme', activity: null, address: null,
  verified_grade: 'VA', verified_score: 50, roof_id: 1, roof_sqft: 20000, roof_lat: 11, roof_lng: 77, planning_kwp: 100,
  solar_imagery: '2023-04', solar_roof_m2: 1500, solar_max_kwp: 200, kwh_ac_year_est: 300000,
  google_status: 'OPERATIONAL', google_match: 'found', google_checked_on: '2026-11-01',
  satellite_grade: 'Good', existing_solar: 'no', ...o,
});
const noInsights = { solar_imagery: null, solar_roof_m2: null, solar_max_kwp: null, kwh_ac_year_est: null };
const ids = (c: { lead: TrialLeadRow }[]) => c.map((x) => x.lead.lead_id);

describe('WhatsApp number normalisation', () => {
  it.each([
    ['9840012345', '919840012345'],
    ['98400 12345', '919840012345'],
    ['098400-12345', '919840012345'],
    ['+91 98400 12345', '919840012345'],
    ['919840012345', '919840012345'],
    ['0091 98400 12345', '919840012345'],
    ['(+91) 98400-12345', '919840012345'],
    ['+971 50 123 4567', '971501234567'],
  ])('%s -> %s', (raw, want) => expect(normalizeWhatsapp(raw)).toBe(want));

  it.each(['', '12345', '5840012345', '+91 58400 12345', '98400123456', 'abc9840012345', '9840012345x', '+1 23', '04422334455'])(
    'rejects %s', (raw) => expect(normalizeWhatsapp(raw)).toBeNull());
});

describe('tokens', () => {
  it('generates 32-char base64url tokens that validate and differ', () => {
    const a = generateTrialToken(), b = generateTrialToken();
    expect(a).toHaveLength(32);
    expect(isTrialToken(a)).toBe(true);
    expect(isTrialToken(b)).toBe(true);
    expect(a).not.toBe(b);
  });
  it.each(['', 'short', 'a'.repeat(31), 'a'.repeat(33), 'a'.repeat(31) + '/', 'a'.repeat(31) + '=', 'a'.repeat(31) + '+'])(
    'rejects %s', (t) => expect(isTrialToken(t)).toBe(false));
  it('rejects non-strings', () => expect(isTrialToken(undefined)).toBe(false));
});

describe('eligibility', () => {
  it('accepts VA and VB only', () => {
    expect(isEligible(lead({ verified_grade: 'VA' }))).toBe(true);
    expect(isEligible(lead({ verified_grade: 'VB' }))).toBe(true);
    for (const g of ['VC', 'VD', 'X', 'XG', '', 'va']) expect(isEligible(lead({ verified_grade: g }))).toBe(false);
  });
  it('excludes closed businesses', () => {
    expect(isClosed(lead({ google_status: 'CLOSED_PERMANENTLY' }))).toBe(true);
    expect(isClosed(lead({ google_status: 'closed_temporarily' }))).toBe(true);
    expect(isClosed(lead({ google_status: null, google_match: 'found (closed on Google)' }))).toBe(true);
    expect(isClosed(lead({ google_status: null, google_match: null }))).toBe(false);
    expect(isEligible(lead({ google_status: 'CLOSED_PERMANENTLY' }))).toBe(false);
  });
  it('excludes existing solar from the visual review', () => {
    expect(hasExistingSolar(lead({ satellite_grade: 'Already solar' }))).toBe(true);
    expect(hasExistingSolar(lead({ existing_solar: 'yes, panels on south block' }))).toBe(true);
    expect(hasExistingSolar(lead({ existing_solar: 'Panels installed' }))).toBe(true);
    for (const s of ['no', 'None seen', 'not visible', 'unclear', '', null]) {
      expect(hasExistingSolar(lead({ existing_solar: s, satellite_grade: 'Good' }))).toBe(false);
    }
    expect(isEligible(lead({ satellite_grade: 'Already solar' }))).toBe(false);
  });
  it('does not require roof coordinates', () => {
    expect(localTier(lead({ roof_lat: null, roof_lng: null }))).toBe(1);
  });
});

describe('VA/VB ranking', () => {
  it('orders tier 1 > tier 2 > tier 3, score descending inside a tier', () => {
    const vb = lead({ verified_grade: 'VB', verified_score: 99 });
    const va2 = lead({ ...noInsights, verified_score: 90 });
    const va1lo = lead({ verified_score: 10 });
    const va1hi = lead({ verified_score: 80 });
    const pool = buildPool({ pincode: '641021', local: [vb, va2, va1lo, va1hi], nearby: [] });
    expect(ids(pool)).toEqual([va1hi.lead_id, va1lo.lead_id, va2.lead_id, vb.lead_id]);
    expect(pool.map((c) => c.tier)).toEqual([1, 1, 2, 3]);
  });
  it('keeps roofless local leads out of tiers 1-3', () => {
    const roofless = lead({ roof_id: null });
    expect(localTier(roofless)).toBeNull();
    expect(buildPool({ pincode: '641021', local: [roofless], nearby: [] })).toEqual([]);
  });
  it('never includes VC/VD/X/XG even if present in the rows', () => {
    const rows = ['VC', 'VD', 'X', 'XG'].map((g) => lead({ verified_grade: g }));
    expect(buildPool({ pincode: '641021', local: rows, nearby: [{ pincode: '641022', rows: rows.map((r) => ({ ...r, pincode: '641022' })) }] })).toEqual([]);
  });
});

describe('nearby-pincode fallback', () => {
  const origin = { pincode: '641021', corporation: 'Coimbatore', lat: 11.0, lng: 77.0, va: 5, vb: 0 };
  const all = [
    origin,
    { pincode: '641030', corporation: 'Coimbatore', lat: 11.3, lng: 77.0, va: 4, vb: 0 },
    { pincode: '641022', corporation: 'Coimbatore', lat: 11.05, lng: 77.0, va: 2, vb: 1 },
    { pincode: '600001', corporation: 'Chennai', lat: 11.01, lng: 77.0, va: 9, vb: 9 },
    { pincode: '641099', corporation: 'Coimbatore', lat: 11.02, lng: 77.0, va: 0, vb: 0 },
    { pincode: '641050', corporation: 'Coimbatore', lat: null, lng: null, va: 3, vb: 0 },
  ];
  it('picks same-corporation pincodes nearest first, skipping empty and unlocated ones', () => {
    expect(nearestPincodes(origin, all, 3)).toEqual(['641022', '641030']);
  });
  it('returns nothing without origin coordinates or corporation', () => {
    expect(nearestPincodes({ ...origin, lat: null }, all)).toEqual([]);
    expect(nearestPincodes({ ...origin, corporation: null }, all)).toEqual([]);
  });
  it('fills from the nearby pincode after local tiers and sets a substitute note', () => {
    const local = [lead()];
    const near = [lead({ pincode: '641022', roof_id: null, verified_score: 70 }), lead({ pincode: '641022', verified_score: 20 })];
    const pool = buildPool({ pincode: '641021', local, nearby: [{ pincode: '641022', rows: near }] });
    const sel = selectTrial(pool);
    // Local first; then nearby ranked roofed (tier-1 shape) before roofless.
    expect(ids(sel)).toEqual([local[0].lead_id, near[1].lead_id, near[0].lead_id]);
    expect(sel.map((c) => c.nearby)).toEqual([false, true, true]);
    expect(sel.slice(1).every((c) => c.tier === 4)).toBe(true);
    expect(substituteNote('641021', sel)).toContain('641022');
    expect(substituteNote('641021', sel)).toMatch(/^1 qualified lead available in 641021; 2 added/);
  });
  it('has no substitute note when every lead is local', () => {
    const sel = selectTrial(buildPool({ pincode: '641021', local: [lead(), lead(), lead()], nearby: [] }));
    expect(substituteNote('641021', sel)).toBeNull();
  });
  it('applies the same exclusions to nearby leads', () => {
    const bad = [lead({ pincode: '641022', google_status: 'CLOSED_PERMANENTLY' }), lead({ pincode: '641022', verified_grade: 'VC' }),
      lead({ pincode: '641022', satellite_grade: 'Already solar' })];
    expect(buildPool({ pincode: '641021', local: [], nearby: [{ pincode: '641022', rows: bad }] })).toEqual([]);
  });
});

describe('duplicate prevention', () => {
  it('excludes leads already shared for this pincode', () => {
    const a = lead(), b = lead(), c = lead();
    const pool = buildPool({ pincode: '641021', local: [a, b, c], nearby: [], excludeIds: [b.lead_id] });
    expect(ids(pool)).toEqual([a.lead_id, c.lead_id]);
  });
  it('never lists a lead twice (duplicate rows, local and nearby overlap)', () => {
    const a = lead({ google_checked_on: '2026-01-01' });
    const aNewer = { ...a, google_checked_on: '2026-06-01' };
    expect(dedupeLeads([a, aNewer])).toEqual([aNewer]);
    const pool = buildPool({ pincode: '641021', local: [a, aNewer], nearby: [{ pincode: '641021', rows: [a] }] });
    expect(ids(pool)).toEqual([a.lead_id]);
  });
  it('swap keeps the other two, skips dropped and seen, follows priority', () => {
    const l = [lead({ verified_score: 90 }), lead({ verified_score: 80 }), lead({ verified_score: 70 }), lead({ verified_score: 60 }), lead({ verified_score: 50 })];
    const pool = buildPool({ pincode: '641021', local: l, nearby: [] });
    const [x, y, z] = ids(selectTrial(pool));
    const next = swapCandidate(pool, [x, z], y);
    expect(next?.lead.lead_id).toBe(l[3].lead_id);
    expect([x, z]).not.toContain(next?.lead.lead_id);
    expect(swapCandidate(pool, [x, z], l[3].lead_id, [y])?.lead.lead_id).toBe(l[4].lead_id);
    expect(swapCandidate(pool, [x, z], l[4].lead_id, [y, l[3].lead_id])).toBeNull();
  });
  it('resolveSelection rejects duplicates, unknown ids and bad sizes', () => {
    const pool = buildPool({ pincode: '641021', local: [lead(), lead()], nearby: [] });
    const [a, b] = ids(pool);
    expect(resolveSelection(pool, [a, b])).toMatchObject({ ok: true });
    expect(resolveSelection(pool, [a, a])).toMatchObject({ ok: false });
    expect(resolveSelection(pool, [a, 123456789])).toMatchObject({ ok: false });
    expect(resolveSelection(pool, [])).toMatchObject({ ok: false });
    expect(resolveSelection(pool, [a, b, a, b])).toMatchObject({ ok: false });
    expect(resolveSelection(pool, [-1])).toMatchObject({ ok: false });
  });
  it('resolveSelection preserves the submitted order exactly', () => {
    const pool = buildPool({ pincode: '641021', local: [lead(), lead(), lead()], nearby: [] });
    const [a, b, c] = ids(pool);
    const r = resolveSelection(pool, [c, a, b]);
    expect(r.ok && ids(r.selected)).toEqual([c, a, b]);
  });
});

describe('fewer than three', () => {
  it('returns what exists without padding', () => {
    const one = selectTrial(buildPool({ pincode: '641021', local: [lead()], nearby: [] }));
    expect(one).toHaveLength(1);
    expect(selectTrial(buildPool({ pincode: '641021', local: [], nearby: [] }))).toEqual([]);
  });
});

describe('WhatsApp link', () => {
  it('encodes the message fully', () => {
    const msg = trialMessage({ contactName: 'Ravi & Co', company: 'Sun #1 Solar', pincode: '641021', leadCount: 3, url: 'https://x.in/t/abc?x=1' });
    const url = waLink('919840012345', msg);
    expect(url.startsWith('https://wa.me/919840012345?text=')).toBe(true);
    const text = url.split('?text=')[1];
    expect(text).not.toMatch(/[ &#?\n]/);
    expect(decodeURIComponent(text)).toBe(msg);
    expect(msg).toContain('https://x.in/t/abc?x=1');
    expect(msg).toContain('3 verified');
  });
  it('uses singular wording for one lead', () => {
    expect(trialMessage({ pincode: '641021', leadCount: 1, url: 'u' })).toContain('is 1 verified');
  });
  it('refuses a non-normalised number', () => {
    expect(() => waLink('+91 98400', 'x')).toThrow();
  });
});
