import { describe, expect, it } from 'vitest';
import { parseLogCallInput, parseSetSolarInput } from '../crm-input';
import { nextStep, sizeHint, summarizeCalls } from '../crm-solar';

const ORG = '00000000-0000-4000-8000-000000000001', LEAD = '00000000-0000-4000-8000-000000000002';
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ org_id: ORG, lead_id: LEAD, ...o })) f.set(k, v); return f; };
const call = (lead_id: string, outcome: string | null, occurred_at: string) => ({ lead_id, outcome, occurred_at });

describe('calls', () => {
  it('keeps the latest result whatever the order, and knows if anyone was reached', () => {
    const m = summarizeCalls([call('a', 'no_answer', '2026-12-10'), call('a', 'connected', '2026-12-12'), call('a', 'no_answer', '2026-12-11'), call('b', 'switched_off', '2026-12-01')]);
    expect(m.get('a')).toEqual({ count: 3, lastOutcome: 'connected', lastAt: '2026-12-12', spoke: true });
    expect(m.get('b')?.spoke).toBe(false);
    expect(m.get('c')).toBeUndefined();
  });
  it('needs a known result and a real date', () => {
    expect(parseLogCallInput(form({ outcome: 'connected', interest: 'hot', follow_up_on: '2026-12-20' }))).toMatchObject({ outcome: 'connected', interest: 'hot', followUpAt: '2026-12-20' });
    expect(() => parseLogCallInput(form({}))).toThrow(/required/);
    expect(() => parseLogCallInput(form({ outcome: 'toString' }))).toThrow(/required/);
    expect(() => parseLogCallInput(form({ outcome: 'connected', follow_up_on: 'soon' }))).toThrow(/invalid/);
  });
});

describe('details form', () => {
  it('returns only the fields that were sent, and blank clears', () => {
    expect(parseSetSolarInput(form({ monthly_bill_inr: '2,50,000', connection: 'ht', site_visit_on: '', actor_id: 'x' })).fields)
      .toEqual({ monthly_bill_inr: 250000, connection: 'ht', site_visit_on: null });
  });
  it('refuses bad values and an empty form', () => {
    expect(() => parseSetSolarInput(form({ connection: 'bad' }))).toThrow(/invalid/);
    expect(() => parseSetSolarInput(form({ monthly_bill_inr: '-5' }))).toThrow(/invalid/);
    expect(() => parseSetSolarInput(form({}))).toThrow(/required/);
  });
});

describe('next step', () => {
  const spoke = { count: 1, lastOutcome: 'connected', lastAt: '2026-12-12', spoke: true };
  it('walks the cycle in order', () => {
    expect(nextStep({ stage: 'new', solar: null, hasContact: false })).toMatch(/first call/);
    expect(nextStep({ stage: 'new', calls: { ...spoke, lastOutcome: 'no_answer', spoke: false }, solar: null, hasContact: false })).toMatch(/Nobody has been reached/);
    expect(nextStep({ stage: 'contacted', calls: spoke, solar: null, hasContact: false })).toMatch(/how interested/);
    expect(nextStep({ stage: 'contacted', calls: spoke, solar: { interest: 'hot' }, hasContact: false })).toMatch(/electricity bill/);
    expect(nextStep({ stage: 'contacted', calls: spoke, solar: { interest: 'hot', monthly_bill_inr: 1 }, hasContact: false })).toMatch(/contact/);
    expect(nextStep({ stage: 'qualified', calls: spoke, solar: { interest: 'hot', monthly_bill_inr: 1 }, hasContact: true })).toMatch(/site visit/);
    expect(nextStep({ stage: 'qualified', calls: spoke, solar: { interest: 'not_interested' }, hasContact: true })).toMatch(/Lost/);
    expect(nextStep({ stage: 'proposal', calls: spoke, solar: { interest: 'hot' }, hasContact: false })).toMatch(/Follow up on the quote/);
  });
  it('continues to commissioning after the sale and keeps TNPDCL in capitals', () => {
    expect(nextStep({ stage: 'won', solar: null, hasContact: true })).toBe('Project won. Next: agreement signed.');
    expect(nextStep({ stage: 'won', solar: { agreement_on: 'x', advance_on: 'x', discom_applied_on: 'x' }, hasContact: true })).toBe('Project won. Next: TNPDCL approval received.');
  });
});

describe('size hint', () => {
  const base = { bill: 160000, units: null, tariff: 8, loadKva: null, roofKwp: null, yieldKwh: 1440 };
  it('uses units, or bill and tariff, and the tightest limit', () => {
    expect(sizeHint(base)).toEqual({ kwp: 167, limit: 'usage', units: 20000 });
    expect(sizeHint({ ...base, roofKwp: 120 })).toMatchObject({ kwp: 120, limit: 'roof' });
    expect(sizeHint({ ...base, roofKwp: 120, loadKva: 100 })).toMatchObject({ kwp: 100, limit: 'load' });
  });
  it('gives nothing rather than guessing a tariff', () => expect(sizeHint({ ...base, tariff: null })).toBeNull());
});
