import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../../lib/authz', () => ({ requirePlatformAdmin: vi.fn() }));
vi.mock('../../lib/trial', () => ({ previewTrial: vi.fn(), swapTrialLead: vi.fn(), createShare: vi.fn() }));

import { requirePlatformAdmin } from '../../lib/authz';
import { createShare, previewTrial, swapTrialLead } from '../../lib/trial';
import { createTrialShareAction, previewTrialAction, swapTrialLeadAction } from '../../app/booth/actions';
import type { Candidate, TrialLeadRow } from '../trial-pure';
import { normalizeWhatsapp } from '../trial-pure';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const admin = vi.mocked(requirePlatformAdmin);
const preview = vi.mocked(previewTrial);
const swap = vi.mocked(swapTrialLead);
const create = vi.mocked(createShare);

const row = (id: number, o: Partial<TrialLeadRow> = {}): TrialLeadRow => ({
  lead_id: id, pincode: '641021', corporation: 'Coimbatore', enterprise_name: `Co ${id}`, activity: 'Textiles', address: 'SIDCO',
  verified_grade: 'VA', verified_score: 50, roof_id: 1, roof_sqft: 20000, roof_lat: null, roof_lng: null, planning_kwp: 100,
  solar_imagery: '2023-04', solar_roof_m2: 1, solar_max_kwp: 200, kwh_ac_year_est: 300000,
  google_status: null, google_match: null, google_checked_on: null, satellite_grade: 'Good', existing_solar: null, ...o,
});
const cand = (id: number, nearby = false): Candidate => ({ lead: row(id, nearby ? { pincode: '641022' } : {}), tier: nearby ? 4 : 1, nearby });

const asAdmin = () => admin.mockResolvedValue({ userId: 'u1', email: 'founder@solarcircle.in', isAdmin: true, orgId: null, orgName: null, pincodes: new Set() });
const asStranger = () => admin.mockRejectedValue(new Error('admins only'));

const share = { pincode: '641021', leadIds: [3, 1, 2], phone: '98400 12345', company: 'Sunpeak', contactName: 'Ravi' };

beforeEach(() => {
  vi.resetAllMocks();
  process.env.NEXT_PUBLIC_SITE_URL = 'https://solarcircle.example';
});

describe('authorization runs first on every action', () => {
  it('denies non-admins and never touches trial data', async () => {
    asStranger();
    for (const r of [await previewTrialAction('641021'), await swapTrialLeadAction('641021', [1], 2, []), await createTrialShareAction(share)]) {
      expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/admins only/i) });
    }
    expect(preview).not.toHaveBeenCalled();
    expect(swap).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
  it('checks admin before validating input (bad input from a stranger still gets the auth error)', async () => {
    asStranger();
    expect(await previewTrialAction('abc')).toMatchObject({ error: expect.stringMatching(/admins only/i) });
    expect(admin).toHaveBeenCalledTimes(1);
  });
});

describe('previewTrialAction', () => {
  it('rejects a malformed pincode without querying', async () => {
    asAdmin();
    expect(await previewTrialAction('64102')).toMatchObject({ ok: false, error: 'Enter a 6-digit pincode.' });
    expect(preview).not.toHaveBeenCalled();
  });
  it('maps candidates to cards, keeps order and nearby flags, never pads', async () => {
    asAdmin();
    preview.mockResolvedValue({ pincode: '641021', summary: { corporation: 'Coimbatore', va: 4, vb: 1 } as never,
      leads: [cand(7), cand(9, true)], substituteNote: 'note', poolSize: 2 });
    const r = await previewTrialAction(' 641021 ');
    expect(preview).toHaveBeenCalledWith('641021');
    expect(r).toMatchObject({ ok: true, corporation: 'Coimbatore', verifiedLeads: 5, substituteNote: 'note', poolSize: 2 });
    if (r.ok) {
      expect(r.cards.map((c) => [c.leadId, c.nearby, c.pincode])).toEqual([[7, false, '641021'], [9, true, '641022']]);
      expect(r.cards[0]).toMatchObject({ name: 'Co 7', grade: 'VA', roofSqft: 20000, kwhYear: 300000 });
    }
  });
  it('hides database internals', async () => {
    asAdmin();
    preview.mockRejectedValue(new Error('trial lead lookup failed: relation "public.trial_shares" does not exist'));
    const r = await previewTrialAction('641021');
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).not.toMatch(/relation|trial_shares/);
  });
});

describe('swapTrialLeadAction', () => {
  it.each([
    [[1, 2, 3], 4, []],          // too many kept
    [[1, 1], 2, []],             // duplicate kept
    [[1, 2], 2, []],             // dropping a kept id
    [[1], 1.5, []],              // non-integer
    [[1], 2, ['x']],             // junk seen ids
    [[1], 2, Array(301).fill(5)], // unbounded seen list
  ])('rejects keep=%j drop=%j seen=%j', async (keep, drop, seen) => {
    asAdmin();
    expect(await swapTrialLeadAction('641021', keep as number[], drop as number, seen as number[])).toMatchObject({ ok: false });
    expect(swap).not.toHaveBeenCalled();
  });
  it('passes kept, dropped and seen ids through and returns the replacement', async () => {
    asAdmin();
    swap.mockResolvedValue({ lead: cand(5), substituteNote: null });
    const r = await swapTrialLeadAction('641021', [1, 3], 2, [4]);
    expect(swap).toHaveBeenCalledWith('641021', [1, 3], 2, [4]);
    expect(r).toMatchObject({ ok: true, card: { leadId: 5 }, substituteNote: null });
  });
  it('reports exhaustion as a null card, not an error', async () => {
    asAdmin();
    swap.mockResolvedValue({ lead: null, substituteNote: null });
    expect(await swapTrialLeadAction('641021', [1], 2, [])).toEqual({ ok: true, card: null, substituteNote: null });
  });
});

describe('createTrialShareAction', () => {
  it('returns field errors and does not write for bad EPC details', async () => {
    asAdmin();
    const r = await createTrialShareAction({ ...share, phone: '12345', company: ' ', contactName: '' });
    expect(r).toMatchObject({ ok: false, fieldErrors: { phone: expect.any(String), company: expect.any(String), contactName: expect.any(String) } });
    expect(create).not.toHaveBeenCalled();
  });
  it.each([[[]], [[1, 1]], [[1, 2, 3, 4]], [[-1]]])('rejects lead ids %j', async (ids) => {
    asAdmin();
    expect(await createTrialShareAction({ ...share, leadIds: ids })).toMatchObject({ ok: false });
    expect(create).not.toHaveBeenCalled();
  });
  it('refuses to write when the public site URL is missing', async () => {
    asAdmin();
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(await createTrialShareAction(share)).toMatchObject({ ok: false, error: expect.stringMatching(/NEXT_PUBLIC_SITE_URL/) });
    expect(create).not.toHaveBeenCalled();
  });
  it('creates the share with session email, exact order, normalised phone, and builds the WhatsApp link', async () => {
    asAdmin();
    process.env.NEXT_PUBLIC_SITE_URL = 'https://solarcircle.example/';
    const token = 'A'.repeat(31) + '_';
    create.mockResolvedValue({ id: 'id1', token, expiresAt: '2026-12-15T10:00:00Z', phone: '919840012345', leadIds: [3, 1, 2], substituteNote: null });
    const r = await createTrialShareAction({ ...share, sentBy: 'attacker@evil.test' } as typeof share);
    // The raw phone goes to createShare, which normalises it (see the phone tests below).
    expect(create).toHaveBeenCalledWith({ pincode: '641021', leadIds: [3, 1, 2], phone: '98400 12345', company: 'Sunpeak', contactName: 'Ravi', sentBy: 'founder@solarcircle.in' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.shareUrl).toBe(`https://solarcircle.example/t/${token}`);
      expect(r.waUrl.startsWith('https://wa.me/919840012345?text=')).toBe(true);
      const text = decodeURIComponent(r.waUrl.split('?text=')[1]);
      expect(text).toContain('SolarCircle');
      expect(text).toContain(r.shareUrl);
      expect(text).toContain('3 verified');
      expect(text).toContain('Ravi');
    }
  });
  describe('phone: action to service', () => {
    // Stands in for createShare's own first step (normalizeWhatsapp(input.phone), else throw), using the
    // real normaliser; the source check below pins that step in lib/trial.ts.
    const serviceLike = () => create.mockImplementation(async (input) => {
      const phone = normalizeWhatsapp(input.phone);
      if (!phone) throw new Error('enter a valid WhatsApp number');
      return { id: 'id1', token: 'A'.repeat(32), expiresAt: '2026-12-15T10:00:00Z', phone, leadIds: input.leadIds, substituteNote: null };
    });
    it('normalising twice is what broke international numbers', () => {
      expect(normalizeWhatsapp('+1 202 555 0100')).toBe('12025550100');
      expect(normalizeWhatsapp('12025550100')).toBeNull();
      expect(normalizeWhatsapp(normalizeWhatsapp('98400 12345')!)).toBe('919840012345');
    });
    it('+1 202 555 0100 reaches createShare raw and is saved as 12025550100', async () => {
      asAdmin(); serviceLike();
      const r = await createTrialShareAction({ ...share, phone: '+1 202 555 0100' });
      expect(create.mock.calls[0][0].phone).toBe('+1 202 555 0100');
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect(r.waUrl.startsWith('https://wa.me/12025550100?text=')).toBe(true);
    });
    it('Indian numbers are unchanged: every accepted format saves as 91XXXXXXXXXX', async () => {
      for (const phone of ['98400 12345', '+91 98400 12345', '098400 12345', '919840012345']) {
        vi.resetAllMocks(); process.env.NEXT_PUBLIC_SITE_URL = 'https://solarcircle.example';
        asAdmin(); serviceLike();
        const r = await createTrialShareAction({ ...share, phone });
        expect(r, phone).toMatchObject({ ok: true });
        if (r.ok) expect(r.waUrl.startsWith('https://wa.me/919840012345?text='), phone).toBe(true);
      }
    });
    it('an invalid number is still rejected by the action before createShare', async () => {
      asAdmin(); serviceLike();
      expect(await createTrialShareAction({ ...share, phone: '12345' })).toMatchObject({ ok: false, fieldErrors: { phone: expect.any(String) } });
      expect(create).not.toHaveBeenCalled();
    });
    it('createShare still normalises and validates the phone itself', () => {
      const src = readFileSync(join(__dirname, '../trial.ts'), 'utf8');
      const body = src.slice(src.indexOf('export async function createShare'), src.indexOf('export async function createShare') + 400);
      expect(body).toContain('const phone = normalizeWhatsapp(input.phone);');
      expect(body).toContain("if (!phone) throw new Error('enter a valid WhatsApp number');");
    });
  });
  it('surfaces safe validation errors from createShare and hides others', async () => {
    asAdmin();
    create.mockRejectedValueOnce(new Error('a selected lead is no longer eligible or was already shared for this pincode; refresh the selection'));
    expect(await createTrialShareAction(share)).toMatchObject({ ok: false, error: expect.stringMatching(/^a selected lead/) });
    create.mockRejectedValueOnce(new Error('could not save the trial share: duplicate key value violates unique constraint "x"'));
    const r = await createTrialShareAction(share);
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).not.toMatch(/constraint/);
  });
});
