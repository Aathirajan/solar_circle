import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../lib/supabase/admin', () => ({ db: vi.fn() }));
vi.mock('../../lib/authz', () => ({ requirePlatformAdmin: vi.fn(), audit: vi.fn() }));
vi.mock('../../app/admin/actions', () => ({ setRequestStatus: vi.fn() }));

import { db } from '../../lib/supabase/admin';
import { audit, requirePlatformAdmin } from '../../lib/authz';
import { setRequestStatus } from '../../app/admin/actions';
import { getFollowupDetail, listFollowups, loadFollowupSummary, scanFollowups } from '../followups';
import {
  FOLLOWUP_CSV_HEADER, SHARE_DETAIL_COLUMNS, SHARE_LIST_COLUMNS, classifyReservation, csvCell, followupCsvRow, followupQuery,
  followupsCsv, formatPhone, orderDetailLeads, pageRange, parseFollowupParams, sanitizeSearch, searchClause, summarize, totalPages,
  type FollowupShare,
} from '../followups-pure';
import { setFollowupStatus } from '../../app/booth/followups/actions';
import { GET as exportCsv } from '../../app/booth/followups/export/route';

const NOW = new Date('2026-12-09T06:00:00Z');
const FUTURE = '2026-12-15T00:00:00Z';
const PAST = '2026-12-01T00:00:00Z';
const TOKEN = 'Abcdefghijklmnopqrstuvwxyz012_-9';

const share = (o: Partial<FollowupShare> = {}): FollowupShare => ({
  id: '11111111-1111-4111-8111-111111111111', created_at: '2026-12-09T04:30:00Z', company: 'Sunpeak Solar', contact_name: 'Ravi',
  phone: '919840012345', pincode: '641021', lead_ids: [3, 1, 2], substitute_note: null, view_count: 0, first_opened_at: null,
  last_opened_at: null, expires_at: FUTURE, reservation_requests: [], ...o,
});
const req = (o = {}) => ({ id: '22222222-2222-4222-8222-222222222222', status: 'new', source: 'expo_trial', company: 'Sunpeak Solar',
  contact_name: 'Ravi', phone: '919840012345', message: 'Call after 5', created_at: '2026-12-09T05:00:00Z', ...o });
const lead = (id: number, pincode = '641021') => ({ lead_id: id, pincode, enterprise_name: `Mill ${id}`, address: 'SIDCO', activity: 'Spinning',
  verified_grade: 'VA', roof_sqft: 20000, roof_lat: null, roof_lng: null, planning_kwp: 100, solar_max_kwp: null, kwh_ac_year_est: null,
  solar_imagery: null, satellite_grade: null, mca_status: null, google_match: null, google_status: null, industrial_estate: null });

type Call = [string, ...unknown[]];
/** Chainable PostgREST stand-in: records every call per query; `answer(table, calls)` decides the result when awaited. */
function stubDb(answer: (table: string, calls: Call[]) => { data?: unknown; error?: { message: string; code?: string } | null; count?: number }) {
  const queries: { table: string; calls: Call[] }[] = [];
  const from = vi.fn((table: string) => {
    const q = { table, calls: [] as Call[] };
    queries.push(q);
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gt', 'lte', 'or', 'order', 'range', 'in', 'limit', 'maybeSingle']) {
      b[m] = (...a: unknown[]) => { q.calls.push([m, ...a]); return b; };
    }
    b.then = (ok: (v: unknown) => void, bad: (e: unknown) => void) => Promise.resolve({ error: null, ...answer(table, q.calls) }).then(ok, bad);
    return b;
  });
  vi.mocked(db).mockReturnValue({ from } as never);
  return { from, queries };
}
const callOf = (calls: Call[], m: string) => calls.filter((c) => c[0] === m);
const asAdmin = () => vi.mocked(requirePlatformAdmin).mockResolvedValue({ isAdmin: true } as never);
const asStranger = () => vi.mocked(requirePlatformAdmin).mockRejectedValue(new Error('admins only'));
const exportReq = (qs = '') => ({ nextUrl: new URL(`https://x.test/booth/followups/export${qs}`) }) as never;

beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('admin-only access', () => {
  it('status action rejects non-admins before touching the existing triage action', async () => {
    asStranger();
    const f = new FormData(); f.set('id', req().id); f.set('status', 'won');
    await expect(setFollowupStatus(f)).rejects.toThrow(/admins only/);
    expect(setRequestStatus).not.toHaveBeenCalled();
  });
  it('status action delegates to the existing setRequestStatus for admins', async () => {
    asAdmin();
    const f = new FormData(); f.set('id', req().id); f.set('status', 'contacted');
    await setFollowupStatus(f);
    expect(setRequestStatus).toHaveBeenCalledWith(f);
  });
  it('export returns 403 to non-admins without reading data', async () => {
    asStranger();
    const s = stubDb(() => ({ data: [] }));
    const res = await exportCsv(exportReq());
    expect(res.status).toBe(403);
    expect(s.from).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
  for (const file of ['page.tsx', '[id]/page.tsx']) {
    it(`${file} gates on getViewer().isAdmin before loading data`, () => {
      const src = readFileSync(join(__dirname, '../../app/booth/followups', file), 'utf8');
      const gate = src.indexOf('if (!v.isAdmin) redirect(');
      expect(gate).toBeGreaterThan(-1);
      for (const loader of ['loadFollowupSummary(', 'listFollowups(', 'getFollowupDetail(']) {
        const at = src.indexOf(loader, src.indexOf('export default'));
        if (at > -1) expect(at).toBeGreaterThan(gate);
      }
    });
  }
});

describe('summary metrics', () => {
  it('counts shares, opens, views, requests and validity with exact definitions', () => {
    const rows = [
      share({ view_count: 3 }),
      share({ view_count: 1, reservation_requests: [req()], expires_at: PAST }),
      share({ view_count: 0 }),
      share({ view_count: 0, expires_at: PAST }),
      share({ view_count: null, expires_at: NOW.toISOString() }),
    ];
    expect(summarize(rows, NOW)).toEqual({ total: 5, opened: 2, notOpened: 3, views: 4, requests: 1, expired: 3, active: 2 });
  });
  it('empty set is all zeros', () => {
    expect(summarize([], NOW)).toEqual({ total: 0, opened: 0, notOpened: 0, views: 0, requests: 0, expired: 0, active: 0 });
  });
  it('loader scans every share in chunks, reading only three columns and no token', async () => {
    const s = stubDb((_t, calls) => {
      const from = callOf(calls, 'range')[0][1] as number;
      return { data: from === 0 ? Array.from({ length: 1000 }, () => share({ view_count: 1 })) : [share()] };
    });
    const r = await loadFollowupSummary(NOW);
    expect(r).toMatchObject({ status: 'ok', summary: { total: 1001, opened: 1000, views: 1000 } });
    expect(s.queries).toHaveLength(2);
    expect(String(callOf(s.queries[0].calls, 'select')[0][1])).toBe('view_count, expires_at, reservation_requests(id)');
  });
  it('database error is reported, not thrown', async () => {
    stubDb(() => ({ error: { message: 'relation "trial_shares" does not exist' } }));
    expect(await loadFollowupSummary(NOW)).toEqual({ status: 'error' });
  });
});

describe('reservation status classification', () => {
  it('distinguishes received, expired without request, and not requested', () => {
    expect(classifyReservation(share({ reservation_requests: [req()] }), NOW)).toBe('requested');
    expect(classifyReservation(share({ reservation_requests: [req()], expires_at: PAST }), NOW)).toBe('requested');
    expect(classifyReservation(share({ expires_at: PAST }), NOW)).toBe('expired_no_request');
    expect(classifyReservation(share(), NOW)).toBe('not_requested');
    expect(classifyReservation(share({ reservation_requests: null }), NOW)).toBe('not_requested');
  });
  it('never claims contact: triage status is passed through as recorded', () => {
    const row = followupCsvRow(share({ reservation_requests: [req({ status: 'new' })] }), NOW);
    expect(row[FOLLOWUP_CSV_HEADER.indexOf('reservation')]).toBe('Request received');
    expect(row[FOLLOWUP_CSV_HEADER.indexOf('request_status')]).toBe('new');
  });
});

describe('filters, search and pagination', () => {
  it('parses params defensively', () => {
    expect(parseFollowupParams({})).toEqual({ filter: 'all', q: '', page: 1 });
    expect(parseFollowupParams({ f: 'requested', q: 'sun', page: '3' })).toEqual({ filter: 'requested', q: 'sun', page: 3 });
    expect(parseFollowupParams({ f: 'evil', page: '-2' })).toMatchObject({ filter: 'all', page: 1 });
    expect(parseFollowupParams({ f: ['opened', 'x'], page: '1.5' })).toMatchObject({ filter: 'opened', page: 1 });
    expect(followupQuery({ filter: 'opened', q: ' ravi ', page: 2 })).toBe('?f=opened&q=ravi&page=2');
    expect(followupQuery({ filter: 'all', page: 1 })).toBe('');
  });
  it('search text cannot inject PostgREST clauses or wildcards', () => {
    expect(sanitizeSearch('sun),id.eq.1,(x')).toBe('sun id eq 1 x');
    expect(sanitizeSearch('%_*')).toBeNull();
    expect(sanitizeSearch('a')).toBeNull();
    const c = searchClause('Sun & Co, "x"')!;
    expect(c).not.toMatch(/[()"]/);
    expect(c.split(',')).toHaveLength(2);
  });
  it('searches company, contact, pincode and phone (digits only, last 10)', () => {
    expect(searchClause('641021')).toBe('company.ilike.%641021%,contact_name.ilike.%641021%,pincode.ilike.%641021%,phone.ilike.%641021%');
    expect(searchClause('+91 98400-12345')).toContain('phone.ilike.%9840012345%');
    expect(searchClause('Ravi')).toBe('company.ilike.%Ravi%,contact_name.ilike.%Ravi%');
  });
  it.each([
    ['opened', ['gt', 'view_count', 0]],
    ['not_opened', ['eq', 'view_count', 0]],
    ['expired', ['lte', 'expires_at', NOW.toISOString()]],
  ] as const)('%s filter is applied server-side', async (filter, call) => {
    const s = stubDb(() => ({ data: [], count: 0 }));
    await listFollowups({ filter, q: '', page: 1 }, NOW);
    expect(s.queries[0].calls).toContainEqual(call);
  });
  it('request-received filter uses an inner join; others a left embed', async () => {
    let s = stubDb(() => ({ data: [], count: 0 }));
    await listFollowups({ filter: 'requested', q: '', page: 1 }, NOW);
    expect(String(callOf(s.queries[0].calls, 'select')[0][1])).toContain('reservation_requests!inner(');
    s = stubDb(() => ({ data: [], count: 0 }));
    await listFollowups({ filter: 'all', q: 'ravi', page: 1 }, NOW);
    expect(String(callOf(s.queries[0].calls, 'select')[0][1])).toMatch(/reservation_requests\((?!.*inner)/);
    expect(callOf(s.queries[0].calls, 'or')).toEqual([['or', 'company.ilike.%ravi%,contact_name.ilike.%ravi%']]);
  });
  it('one query per page: newest first, exact count, range for the page; requests embedded (no N+1)', async () => {
    const s = stubDb(() => ({ data: [share({ reservation_requests: [req()] })], count: 60 }));
    const r = await listFollowups({ filter: 'all', q: '', page: 3 }, NOW);
    expect(r).toMatchObject({ status: 'ok', count: 60 });
    expect(s.queries).toHaveLength(1);
    expect(s.queries[0].calls).toContainEqual(['range', 50, 74]);
    expect(s.queries[0].calls).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(callOf(s.queries[0].calls, 'select')[0][2]).toEqual({ count: 'exact' });
  });
  describe('out-of-range pages (PGRST103)', () => {
    const RANGE = { code: 'PGRST103', message: 'Requested range not satisfiable' };
    const isHead = (calls: Call[]) => (callOf(calls, 'select')[0]?.[2] as { head?: boolean } | undefined)?.head === true;
    /** Page queries past `total` matches fail like PostgREST; count-only queries return `total`. */
    const rangeDb = (total: number) => stubDb((_t, calls) => {
      if (isHead(calls)) return { data: null, count: total };
      const from = callOf(calls, 'range')[0][1] as number;
      return from >= total && !(from === 0 && total === 0) ? { error: RANGE } : { data: Array.from({ length: Math.min(25, total - from) }, () => share()), count: total };
    });

    it('zero matching shares: page 2 returns ok, no rows, count 0 (not an error)', async () => {
      const s = rangeDb(0);
      expect(await listFollowups({ filter: 'all', q: '', page: 2 }, NOW)).toEqual({ status: 'ok', rows: [], count: 0 });
      expect(s.queries).toHaveLength(2);
      expect(isHead(s.queries[1].calls)).toBe(true);
      expect(callOf(s.queries[1].calls, 'range')).toEqual([]);
      expect(console.error).not.toHaveBeenCalled();
    });
    it('result set shrank: page 3 of a now 30-row result returns the real count for a way back', async () => {
      rangeDb(30);
      const r = await listFollowups({ filter: 'all', q: '', page: 3 }, NOW);
      expect(r).toEqual({ status: 'ok', rows: [], count: 30 });
      expect(totalPages(30)).toBe(2);
    });
    it('the count-only retry keeps the same filter and search', async () => {
      const s = rangeDb(1);
      await listFollowups({ filter: 'opened', q: 'Sunpeak 98400', page: 5 }, NOW);
      const [page, head] = s.queries;
      for (const q of [page, head]) {
        expect(q.calls).toContainEqual(['gt', 'view_count', 0]);
        expect(callOf(q.calls, 'or')).toEqual(callOf(page.calls, 'or'));
      }
      expect(callOf(head.calls, 'or')).toHaveLength(1);
      expect(callOf(head.calls, 'select')[0][2]).toEqual({ count: 'exact', head: true });
      const s2 = rangeDb(1);
      await listFollowups({ filter: 'requested', q: '', page: 9 }, NOW);
      expect(String(callOf(s2.queries[1].calls, 'select')[0][1])).toContain('reservation_requests!inner(');
    });
    it('other errors still return the normal error and skip the retry', async () => {
      const s = stubDb(() => ({ error: { code: '42P01', message: 'relation "trial_shares" does not exist' } }));
      expect(await listFollowups({ filter: 'all', q: '', page: 3 }, NOW)).toEqual({ status: 'error' });
      expect(s.queries).toHaveLength(1);
    });
    it('a failing count retry is an error, not an empty page', async () => {
      stubDb((_t, calls) => (isHead(calls) ? { error: { message: 'boom' } } : { error: RANGE }));
      expect(await listFollowups({ filter: 'all', q: '', page: 3 }, NOW)).toEqual({ status: 'error' });
    });
    it('the page renders a link to the last valid page, keeping filter and search', () => {
      const src = readFileSync(join(__dirname, '../../app/booth/followups/page.tsx'), 'utf8');
      expect(src).toContain('is past the end');
      expect(src).toContain('followupQuery({ ...p, page: pages })');
      expect(followupQuery({ filter: 'opened', q: 'ravi', page: 2 })).toBe('?f=opened&q=ravi&page=2');
    });
  });
  it('page arithmetic', () => {
    expect(pageRange(1)).toEqual([0, 24]);
    expect(pageRange(0)).toEqual([0, 24]);
    expect(totalPages(0)).toBe(1);
    expect(totalPages(25)).toBe(1);
    expect(totalPages(26)).toBe(2);
  });
});

describe('share detail', () => {
  it('keeps stored lead order, marks nearby, keeps a slot for missing records', () => {
    const out = orderDetailLeads([3, 9, 1], [lead(1), lead(3, '641022'), lead(77)], '641021');
    expect(out.map((l) => [l.leadId, !!l.row, l.nearby])).toEqual([[3, true, true], [9, false, false], [1, true, false]]);
  });
  it('loads share, leads and request in three queries, never selecting the token', async () => {
    const s = stubDb((table) => {
      if (table === 'trial_shares') return { data: share({ sent_by: 'founder@x', lead_ids: [3, 1, 2] }) };
      if (table === 'app_leads') return { data: [lead(2), lead(3)] };
      return { data: [req()] };
    });
    const r = await getFollowupDetail('11111111-1111-4111-8111-111111111111');
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.detail.leads.map((l) => [l.leadId, !!l.row])).toEqual([[3, true], [1, false], [2, true]]);
    expect(r.detail.request).toMatchObject({ source: 'expo_trial', status: 'new' });
    expect(s.queries.map((q) => q.table)).toEqual(['trial_shares', 'app_leads', 'reservation_requests']);
    expect(callOf(s.queries[1].calls, 'in')).toEqual([['in', 'lead_id', [3, 1, 2]]]);
    for (const q of s.queries) expect(String(callOf(q.calls, 'select')[0]?.[1] ?? '')).not.toMatch(/\btoken\b/);
  });
  it('bad ids and unknown shares are not found; database errors are errors', async () => {
    const s = stubDb(() => ({ data: null }));
    expect(await getFollowupDetail('not-a-uuid')).toEqual({ status: 'not_found' });
    expect(s.from).not.toHaveBeenCalled();
    expect(await getFollowupDetail('11111111-1111-4111-8111-111111111111')).toEqual({ status: 'not_found' });
    stubDb(() => ({ error: { message: 'boom' } }));
    expect(await getFollowupDetail('11111111-1111-4111-8111-111111111111')).toEqual({ status: 'error' });
  });
  it('share column lists exclude the token', () => {
    expect(SHARE_LIST_COLUMNS).not.toMatch(/\btoken\b/);
    expect(SHARE_DETAIL_COLUMNS).not.toMatch(/\btoken\b/);
  });
});

describe('CSV escaping and formula injection', () => {
  it.each([
    ['plain', 'plain'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['line\nbreak', '"line\nbreak"'],
    ['=HYPERLINK("http://x")', `"'=HYPERLINK(""http://x"")"`],
    ['+91 98400', "'+91 98400"],
    ['-5', "'-5"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tTab', "'\tTab"],
    [null, ''],
    [0, '0'],
  ])('%j → %j', (v, out) => expect(csvCell(v)).toBe(out));
  it('phones export as plain digits so they are not mangled by the guard', () => {
    const row = followupCsvRow(share(), NOW);
    expect(row[FOLLOWUP_CSV_HEADER.indexOf('whatsapp')]).toBe('919840012345');
    expect(formatPhone('919840012345')).toBe('+91 98400 12345');
  });
  it('a malicious company name is neutralised inside the full document', () => {
    const csv = followupsCsv([share({ company: '=cmd|"/c calc"!A0', contact_name: '@x', reservation_requests: [req({ message: '-1+1' })] })], NOW);
    const line = csv.split('\r\n')[1];
    expect(line.startsWith('2026-12-09 10:00,"\'=cmd|""/c calc""!A0",\'@x,919840012345,641021,3,no,0,')).toBe(true);
    expect(line).toContain(",'-1+1");
  });
});

describe('CSV export route', () => {
  it('exports ALL matching rows across chunks, filter and search applied, audited without the search text', async () => {
    asAdmin();
    const s = stubDb((_t, calls) => {
      const from = callOf(calls, 'range')[0][1] as number;
      return { data: from === 0 ? Array.from({ length: 1000 }, () => share()) : [share(), share()] };
    });
    const res = await exportCsv(exportReq('?f=opened&q=9840012345&page=4'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/csv/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.text();
    expect(body.trim().split('\r\n')).toHaveLength(1 + 1002);
    expect(s.queries).toHaveLength(2);
    for (const q of s.queries) {
      expect(q.calls).toContainEqual(['gt', 'view_count', 0]);
      expect(callOf(q.calls, 'or')).toHaveLength(1);
    }
    expect(vi.mocked(audit).mock.calls[0]).toEqual(['booth.followups.export', { detail: 'filter=opened rows=1002' }]);
  });
  it('never contains tokens, public URLs or internal ids', async () => {
    asAdmin();
    stubDb(() => ({ data: [share({ reservation_requests: [req()], ...({ token: TOKEN } as object) })] }));
    const body = await (await exportCsv(exportReq())).text();
    // Response.text() drops the BOM when decoding; check the BOM on the raw document instead.
    expect(body.replace(/^﻿/, '').split('\r\n')[0]).toBe(FOLLOWUP_CSV_HEADER.join(','));
    expect(followupsCsv([], NOW)).toBe('﻿' + FOLLOWUP_CSV_HEADER.join(',') + '\r\n');
    for (const leak of [TOKEN, '/t/', '/join', 'http', share().id, req().id, 'lead_id', '3;1;2']) expect(body).not.toContain(leak);
  });
  it('database failure gives a generic 500', async () => {
    asAdmin();
    stubDb(() => ({ error: { message: 'secret detail' } }));
    const res = await exportCsv(exportReq());
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret detail');
  });
  it('scanFollowups stops at the first short chunk', async () => {
    const s = stubDb(() => ({ data: [share()] }));
    expect(await scanFollowups({ filter: 'all', q: '' }, NOW)).toMatchObject({ status: 'ok', rows: [expect.any(Object)] });
    expect(s.queries).toHaveLength(1);
  });
});

describe('no browser-side privileged access', () => {
  const files = ['page.tsx', '[id]/page.tsx', 'actions.ts', 'export/route.ts'];
  for (const file of files) {
    it(`${file} is server-only code without a browser Supabase client`, () => {
      const src = readFileSync(join(__dirname, '../../app/booth/followups', file), 'utf8');
      expect(src).not.toMatch(/^['"]use client['"]/m);
      expect(src).not.toMatch(/supabase\/browser|@supabase\/|createClient|SERVICE_ROLE/);
      expect(src).not.toMatch(/\btoken\b/);
    });
  }
  it('the data layer is server-only', () => {
    expect(readFileSync(join(__dirname, '../followups.ts'), 'utf8')).toMatch(/^import 'server-only';/);
  });
});
