import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('../../lib/supabase/admin', () => ({ db: vi.fn() }));

import { db } from '../../lib/supabase/admin';
import { createTrialReservation, getJoinTrial } from '../trial';
import { joinView, reservationRow, validateJoin, NEW_REQUEST_STATUS, TRIAL_RESERVATION_SOURCE, TRIAL_REQUEST_SEAT } from '../join-pure';
import { submitJoin } from '../../app/join/actions';

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz012_-9';
const OTHER = 'Zbcdefghijklmnopqrstuvwxyz012_-9';
const FUTURE = '2099-01-01T00:00:00Z';
const PAST = '2000-01-01T00:00:00Z';
const good = { company: 'Sunpeak Solar', contactName: 'Ravi', phone: '+91 98400 12345', message: 'Call after 5pm' };

const shareRow = (o: Record<string, unknown> = {}) => ({
  id: 'share-uuid-1', token: TOKEN, pincode: '641021', lead_ids: [3, 1, 2], substitute_note: 'internal', phone: '919999999999',
  company: 'Sunpeak', contact_name: 'Ravi', sent_by: 'founder@solarcircle.in', expires_at: FUTURE, view_count: 4, ...o,
});
const lead = (id: number) => ({ lead_id: id, pincode: '641021', enterprise_name: `Mill ${id}`, address: 'SIDCO', activity: 'Spinning',
  verified_grade: 'VA', roof_sqft: 1, roof_lat: null, roof_lng: null, planning_kwp: null, solar_max_kwp: null, kwh_ac_year_est: null,
  solar_imagery: null, satellite_grade: null, mca_status: null, google_match: null, google_status: null, industrial_estate: null });

type Opts = { shares?: ReturnType<typeof shareRow>[]; rpcError?: string; existing?: string[]; insertError?: { code?: string; message: string }; selectError?: string };

/** In-memory db(): shares by token (SQL expiry filter mirrored), reservation rows, unique trial_share_id. */
function stub(o: Opts = {}) {
  const shares = o.shares ?? [shareRow()];
  const rows: Record<string, unknown>[] = (o.existing ?? []).map((id) => ({ trial_share_id: id }));
  const inserts: Record<string, unknown>[] = [];
  const rpc = vi.fn(async (_fn: string, a: { p_token: string; p_count: boolean }) => {
    if (o.rpcError) return { data: null, error: { message: o.rpcError } };
    return { data: shares.filter((s) => s.token === a.p_token && new Date(s.expires_at as string) > new Date()), error: null };
  });
  const from = vi.fn((table: string) => {
    if (table === 'app_leads') {
      return { select: () => ({ in: async (_c: string, ids: number[]) => ({ data: [1, 2, 3].filter((i) => ids.includes(i)).map(lead), error: null }) }) };
    }
    expect(table).toBe('reservation_requests');
    return {
      select: () => ({ eq: (_c: string, id: string) => ({ limit: async () =>
        o.selectError ? { data: null, error: { message: o.selectError } } : { data: rows.filter((r) => r.trial_share_id === id).map(() => ({ id: 'r' })), error: null } }) }),
      insert: async (row: Record<string, unknown>) => {
        inserts.push(row);
        if (o.insertError) return { error: o.insertError };
        if (rows.some((r) => r.trial_share_id === row.trial_share_id)) return { error: { code: '23505', message: 'duplicate key' } };
        rows.push(row);
        return { error: null };
      },
    };
  });
  vi.mocked(db).mockReturnValue({ rpc, from } as never);
  return { rpc, from, inserts, rows };
}

beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('invalid and expired tokens', () => {
  it.each(['', 'nope', `${'a'.repeat(31)}/`])('rejects malformed %j before any database access', async (t) => {
    const s = stub();
    expect(await createTrialReservation(t, good)).toEqual({ status: 'unavailable' });
    expect(await getJoinTrial(t)).toEqual({ status: 'unavailable' });
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.inserts).toHaveLength(0);
  });
  it('unknown and expired look the same and write nothing', async () => {
    let s = stub({ shares: [] });
    const unknown = await createTrialReservation(TOKEN, good);
    expect(s.inserts).toHaveLength(0);
    s = stub({ shares: [shareRow({ expires_at: PAST })] });
    const expired = await createTrialReservation(TOKEN, good);
    expect(s.inserts).toHaveLength(0);
    expect(unknown).toEqual({ status: 'unavailable' });
    expect(expired).toEqual(unknown);
  });
  it('rechecks expiry right before writing (TS check even if SQL returned the row)', async () => {
    const rpc = vi.fn(async () => ({ data: [shareRow({ expires_at: PAST })], error: null }));
    const insert = vi.fn();
    vi.mocked(db).mockReturnValue({ rpc, from: () => ({ insert }) } as never);
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'unavailable' });
    expect(insert).not.toHaveBeenCalled();
  });
  it('looks the share up without counting a view', async () => {
    const s = stub();
    await getJoinTrial(TOKEN);
    await createTrialReservation(TOKEN, good);
    for (const call of s.rpc.mock.calls) expect(call[1]).toMatchObject({ p_count: false });
  });
});

describe('server-side validation and phone normalisation', () => {
  it('normalises the phone and trims fields', () => {
    expect(validateJoin({ ...good, company: '  Sunpeak  ', message: '  ' })).toEqual({ ok: true,
      value: { company: 'Sunpeak', contactName: 'Ravi', phone: '919840012345', message: null } });
  });
  it('reports every missing or invalid field and writes nothing', async () => {
    const s = stub();
    const r = await createTrialReservation(TOKEN, { company: '', contactName: ' ', phone: '12345', message: 'x'.repeat(1001) });
    expect(r.status).toBe('invalid');
    if (r.status === 'invalid') expect(Object.keys(r.errors).sort()).toEqual(['company', 'contactName', 'message', 'phone']);
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.inserts).toHaveLength(0);
  });
});

describe('share-to-lead association and the written row', () => {
  it('writes ONE row tied to the stored share; pincode from the share; leads not taken from input', async () => {
    const s = stub();
    const r = await createTrialReservation(TOKEN, { ...good, lead_ids: [999], pincode: '600001', trial_share_id: 'evil' } as never);
    expect(r).toEqual({ status: 'created', leadCount: 3 });
    expect(s.inserts).toHaveLength(1);
    expect(s.inserts[0]).toEqual({
      pincode: '641021', seat: 'shared', company: 'Sunpeak Solar', contact_name: 'Ravi', phone: '919840012345', email: null,
      message: 'Call after 5pm', user_id: null, status: 'new', source: 'expo_trial', trial_share_id: 'share-uuid-1',
    });
  });
  it('another token cannot reach this share', async () => {
    const s = stub({ shares: [shareRow(), shareRow({ id: 'share-2', token: OTHER, pincode: '600001' })] });
    await createTrialReservation(OTHER, good);
    expect(s.inserts[0]).toMatchObject({ trial_share_id: 'share-2', pincode: '600001' });
  });
  it('never creates exclusive, held or active claims', () => {
    const row = reservationRow({ id: 's', pincode: '641021' }, { company: 'a', contactName: 'b', phone: '919840012345', message: null });
    expect(row.seat).toBe(TRIAL_REQUEST_SEAT);
    expect(row.seat).not.toBe('exclusive');
    expect(['held', 'active']).not.toContain(row.status);
    expect(row.status).toBe(NEW_REQUEST_STATUS);
    expect(row.source).toBe(TRIAL_RESERVATION_SOURCE);
    expect(row).not.toHaveProperty('hold_until');
  });
  it('lead count follows the stored share ids', async () => {
    stub({ shares: [shareRow({ lead_ids: [5] })] });
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'created', leadCount: 1 });
  });
});

describe('duplicates and atomicity', () => {
  it('a repeat request for the same share is answered as already requested, no second row', async () => {
    const s = stub();
    expect((await createTrialReservation(TOKEN, good)).status).toBe('created');
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'already', leadCount: 3 });
    expect(s.rows).toHaveLength(1);
    expect(s.inserts).toHaveLength(1);
  });
  it('a concurrent duplicate (unique index 23505) is also "already", not an error', async () => {
    stub({ insertError: { code: '23505', message: 'duplicate key value violates unique constraint "reservation_requests_trial_share"' } });
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'already', leadCount: 3 });
  });
  it('a failed insert is an error with nothing partially written (single-row insert)', async () => {
    const s = stub({ insertError: { message: 'column "trial_share_id" does not exist' } });
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'error' });
    expect(s.rows).toHaveLength(0);
    expect(s.inserts).toHaveLength(1);
  });
  it('database failures never log the token or contact details', async () => {
    stub({ rpcError: 'boom' });
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'error' });
    stub({ selectError: 'boom' });
    expect(await createTrialReservation(TOKEN, good)).toEqual({ status: 'error' });
    const logged = vi.mocked(console.error).mock.calls.map((c) => String(c[0])).join('\n');
    for (const secret of [TOKEN, '919840012345', '98400', 'Ravi', 'Sunpeak']) expect(logged).not.toContain(secret);
  });
});

describe('confirmation state and refresh', () => {
  it('join page reports an already-requested share (refresh shows confirmation, no form)', async () => {
    stub({ existing: ['share-uuid-1'] });
    const r = await getJoinTrial(TOKEN);
    expect(r).toMatchObject({ status: 'ok', requested: true });
    stub();
    expect(await getJoinTrial(TOKEN)).toMatchObject({ status: 'ok', requested: false });
  });
  it('page shows the confirmation instead of the form when already requested (via JoinForm + joinView)', () => {
    const page = readFileSync(join(__dirname, '../../app/join/page.tsx'), 'utf8');
    expect(page).toContain('requested={result.requested}');
    expect(joinView({ status: 'idle' }, true, 3)).toMatchObject({ kind: 'confirm', already: true });
  });
});

describe('public responses expose no internal fields', () => {
  it('join page data and action results carry no ids, tokens, phones or founder data', async () => {
    stub();
    const page = await getJoinTrial(TOKEN);
    const result = await createTrialReservation(TOKEN, good);
    const json = JSON.stringify([page, result]);
    for (const leak of ['share-uuid-1', TOKEN, '919999999999', '919840012345', 'founder@solarcircle.in', 'internal', 'lead_id', 'trial_share_id', 'view_count']) {
      expect(json).not.toContain(leak);
    }
  });
});

describe('server action and route boundaries', () => {
  it('the action forwards only token and EPC fields', async () => {
    const s = stub();
    const f = new FormData();
    for (const [k, v] of Object.entries({ t: TOKEN, company: 'Sunpeak Solar', contact_name: 'Ravi', phone: '9840012345', message: '', lead_ids: '999', pincode: '600001', seat: 'exclusive', status: 'active' })) f.set(k, v);
    expect(await submitJoin({ status: 'idle' }, f)).toEqual({ status: 'created', leadCount: 3 });
    expect(s.inserts[0]).toMatchObject({ pincode: '641021', seat: 'shared', status: 'new', message: null });
  });
  for (const file of ['page.tsx', 'actions.ts', 'JoinForm.tsx', 'JoinConfirmation.tsx', 'not-found.tsx']) {
    it(`${file}: no browser Supabase, no session, no lead ids from the form`, () => {
      const src = readFileSync(join(__dirname, '../../app/join', file), 'utf8');
      expect(src).not.toMatch(/supabase\/browser|supabase\/server|supabase\/admin|@supabase/);
      expect(src).not.toMatch(/getViewer|requirePlatformAdmin/);
      expect(src).not.toMatch(/name="lead_ids?"|name="pincode"|name="seat"/);
    });
  }
});

describe('what the form area shows (joinView)', () => {
  it('the submitter sees "Request received" even though the page already sees the saved request', () => {
    // No-JavaScript submit: the page re-renders with requested=true and React hands the form this result.
    expect(joinView({ status: 'created', leadCount: 3 }, true, 3)).toEqual({ kind: 'confirm', already: false, leadCount: 3 });
    expect(joinView({ status: 'created', leadCount: 3 }, false, 3)).toEqual({ kind: 'confirm', already: false, leadCount: 3 });
  });
  it('a later visit (no fresh result) to a requested link shows "already with us"', () => {
    expect(joinView({ status: 'idle' }, true, 3)).toEqual({ kind: 'confirm', already: true, leadCount: 3 });
  });
  it('a duplicate submit shows "already with us"', () => {
    expect(joinView({ status: 'already', leadCount: 3 }, true, 3)).toEqual({ kind: 'confirm', already: true, leadCount: 3 });
  });
  it('the form shows when nothing is requested yet, including after validation or server errors', () => {
    expect(joinView({ status: 'idle' }, false, 3)).toEqual({ kind: 'form' });
    expect(joinView({ status: 'invalid', errors: { phone: 'x' } }, false, 3)).toEqual({ kind: 'form' });
    expect(joinView({ status: 'error' }, false, 3)).toEqual({ kind: 'form' });
    expect(joinView({ status: 'unavailable' }, false, 3)).toEqual({ kind: 'unavailable' });
  });
  it('the page always renders JoinForm (so a no-JS submit gets its own result) and passes requested', () => {
    const page = readFileSync(join(__dirname, '../../app/join/page.tsx'), 'utf8');
    expect(page).toContain('requested={result.requested}');
    expect(page).not.toMatch(/<JoinConfirmation[^>]*already/);
    const form = readFileSync(join(__dirname, '../../app/join/JoinForm.tsx'), 'utf8');
    expect(form).toContain('joinView(state, requested, leadCount)');
  });
});
