import { describe, expect, it } from 'vitest';
import { buildQueue, canWork, filterWork, mergeLeads, pageOf, seatNotices, sortWork, type CrmLead, type PinLead } from '../work-leads-pure';
import { stageNote, statusChoices, statusNeeds } from '../crm-stages';
import { readNext, safeNext } from '../next-path';

const NOW = Date.parse('2026-12-16T06:00:00Z');
const me = { userId: 'me', manager: true }, member = { userId: 'me', manager: false };
const pin = (lead_id: number, o: Partial<PinLead> = {}): PinLead => ({ lead_id, enterprise_name: `Co ${lead_id}`, pincode: '641021', corporation: 'Coimbatore', planning_kwp: lead_id, roof_sqft: 10000, satellite_grade: 'Good', google_status: 'OPERATIONAL', ...o });
const crm = (id: string, facilityId: number | null, o: Partial<CrmLead> = {}): CrmLead => ({ id, facilityId, name: `CRM ${id}`, pincode: '641021', stage: 'new', ownerId: 'me', hasContact: false, contactName: null, contactPhone: null, value: null, closeOn: null, interest: null, createdAt: '2026-12-01', ...o });
const call = (spoke: boolean, lastAt = '2026-12-14') => ({ count: 1, lastOutcome: spoke ? 'connected' : 'no_answer', lastAt, spoke });

describe('one list', () => {
  const list = mergeLeads([pin(1), pin(2), pin(3), pin(2)], [crm('a', 2, { stage: 'contacted' }), crm('b', null), crm('z', 9, { stage: 'bogus' })],
    [{ facilityId: 3, name: 'Saved 3', pincode: '641021', assignedTo: 'mate' }, { facilityId: 50, name: 'Old seat', pincode: '600001', assignedTo: 'me' }], new Map([['a', call(true)]]), new Map());
  it('shows each company once, with the CRM record winning', () => {
    expect(list.map((l) => l.key)).toEqual(['a', 'b', 'f1', 'f3', 'f50']);
    expect(list[0]).toMatchObject({ stage: 'contacted', kwp: 2, leadId: 'a', facilityId: 2 });
  });
  it('knows who has a lead before it is started', () => {
    expect(list.map((l) => l.ownerId)).toEqual(['me', 'me', undefined, 'mate', 'me']);
    expect(list.map((l) => canWork(l, member))).toEqual([true, true, true, false, true]);
    expect(list.every((l) => canWork(l, me))).toBe(true);
  });
});

describe('today', () => {
  const list = mergeLeads([pin(1), pin(5), pin(7, { satellite_grade: 'Already solar' }), pin(8, { google_status: 'CLOSED_PERMANENTLY' })],
    [crm('due', 11), crm('late', 12, { stage: 'contacted' }), crm('lost', 13, { stage: 'lost' }), crm('retry', 14), crm('later', 15), crm('mate', 16, { ownerId: 'mate' }), crm('won', 17, { stage: 'won' })], [],
    new Map([['retry', call(false)], ['later', call(false)], ['late', call(true)]]),
    new Map([['due', '2026-12-16T00:00:00Z'], ['late', '2026-12-10T00:00:00Z'], ['lost', '2026-12-10T00:00:00Z'], ['later', '2026-12-20T00:00:00Z'], ['mate', '2026-12-10T00:00:00Z']]));
  const keys = (q: ReturnType<typeof buildQueue>) => [q.due, q.retry, q.fresh].map((g) => g.map((l) => l.key));
  it('puts promises first, then people not reached, then the biggest new roofs', () => {
    expect(keys(buildQueue(list, me, false, NOW))).toEqual([['late', 'due'], ['retry'], ['f5', 'f1']]);
  });
  it('lists companies we have a number for before bigger roofs we do not', () => {
    const l = mergeLeads([pin(1), pin(5), pin(3)], [], [], new Map(), new Map(), new Set([1, 3]));
    expect(buildQueue(l, me, false, NOW).fresh.map((x) => x.key)).toEqual(['f3', 'f1', 'f5']);
  });
  it('can show the whole team', () => expect(keys(buildQueue(list, me, true, NOW))[0]).toEqual(['late', 'mate', 'due']));
  it('sorts the full list the same way, with finished leads last', () => {
    const order = sortWork(list, NOW).map((l) => l.key);
    expect(order.slice(0, 3).sort()).toEqual(['due', 'late', 'mate']);
    expect(order.slice(-2).sort()).toEqual(['lost', 'won']);
    expect(order.indexOf('f5')).toBeLessThan(order.indexOf('f8'));
  });
  it('filters by text, pincode, status, owner and calls', () => {
    expect(filterWork(list, { q: 'co 5' }, me, NOW).map((l) => l.key)).toEqual(['f5']);
    expect(filterWork(list, { stage: 'lost' }, me, NOW).map((l) => l.key)).toEqual(['lost']);
    expect(filterWork(list, { pincode: '600001' }, me, NOW)).toEqual([]);
    expect(filterWork(list, { calls: 'unreached' }, me, NOW).map((l) => l.key)).toEqual(['retry', 'later']);
    expect(filterWork(list, { calls: 'due' }, me, NOW).map((l) => l.key)).toEqual(['due', 'late', 'mate']);
    expect(filterWork(list, { mine: true }, me, NOW).some((l) => l.key === 'mate' || l.key === 'f1')).toBe(false);
  });
});

it('pages safely whatever the address says', () => {
  const rows = Array.from({ length: 120 }, (_, i) => i);
  expect(pageOf(rows, undefined)).toMatchObject({ page: 1, pages: 3 });
  expect(pageOf(rows, '3').rows).toHaveLength(20);
  for (const bad of ['-4', 'x', '0']) expect(pageOf(rows, bad).page).toBe(1);
  expect(pageOf(rows, '99').page).toBe(3);
  expect(pageOf([], '2')).toMatchObject({ page: 1, pages: 1, rows: [] });
});

describe('status choices', () => {
  it('managers can pick anything, with Won before Lost', () => {
    expect(statusChoices('contacted', null, me)).toEqual(['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']);
    expect(statusChoices('lost', null, me)).toEqual(['qualified']);
    expect(statusChoices('won', null, me)).toEqual([]);
  });
  it('members move their own or new leads forward, or to Lost, never to Won', () => {
    expect(statusChoices('new', undefined, member)).toEqual(['contacted', 'qualified', 'proposal', 'negotiation', 'lost']);
    expect(statusChoices('proposal', 'me', member)).toEqual(['negotiation', 'lost']);
    expect(statusChoices('new', 'mate', member)).toEqual([]);
    expect(statusChoices('new', null, member)).toEqual([]);
    expect(statusChoices('lost', 'me', member)).toEqual([]);
  });
  it('asks only for what is missing', () => {
    const none = { hasContact: false, hasDeal: false }, all = { hasContact: true, hasDeal: true };
    expect(statusNeeds('contacted', none)).toEqual([]);
    expect(statusNeeds('qualified', none)).toEqual(['contact']);
    expect(statusNeeds('proposal', none)).toEqual(['deal']);
    expect(statusNeeds('won', none)).toEqual(['contact', 'deal']);
    expect(statusNeeds('won', all)).toEqual([]);
    expect(statusNeeds('lost', all)).toEqual(['reason']);
  });
  it('shows plain names in the history', () => {
    expect(stageNote('Stage set to qualified')).toBe('Status changed to Interested');
    expect(stageNote('Stage set to mars')).toBe('Stage set to mars');
    expect(stageNote('They said: Stage set to new')).toBe('They said: Stage set to new');
  });
});

describe('after sign-in', () => {
  it('keeps pages on this site', () => {
    expect(safeNext('/leads/42')).toBe('/leads/42');
    expect(safeNext('/crm/leads?stage=new&page=2')).toBe('/crm/leads?stage=new&page=2');
    expect(readNext(encodeURIComponent('/pay/641021'))).toBe('/pay/641021');
  });
  it('refuses everything else', () => {
    for (const bad of [null, '', 'leads', 'https://evil.test', '//evil.test', '/\\evil.test', '/a\\..', '/%0a/x\n', '/.//evil.test', '/login', '/login?next=/x', '/auth/signout', `/${'a'.repeat(400)}`]) expect(safeNext(bad)).toBeNull();
    expect(readNext('%E0%A4%A')).toBeNull();
  });
});

describe('seat reminders', () => {
  const s = (pincode: string, ends_on: string | null, price_monthly: number | null = null) => ({ pincode, ends_on, price_monthly });
  it('speaks up a week before and two weeks after, not outside that', () => {
    expect(seatNotices([s('1', '2026-12-20'), s('2', '2026-12-30'), s('3', '2026-12-10', 5000), s('4', '2026-11-01'), s('5', null), s('6', '2026-12-16')], '2026-12-16')).toEqual([
      { pincode: '3', trial: false, endsOn: '2026-12-10', ended: true }, { pincode: '6', trial: true, endsOn: '2026-12-16', ended: false }, { pincode: '1', trial: true, endsOn: '2026-12-20', ended: false }]);
  });
  it('stays quiet once a later seat exists', () => {
    expect(seatNotices([s('1', '2026-12-18'), s('1', '2027-01-18', 5000)], '2026-12-16')).toEqual([]);
    expect(seatNotices([s('1', null, 5000), s('1', '2026-12-18')], '2026-12-16')).toEqual([]);
  });
});
