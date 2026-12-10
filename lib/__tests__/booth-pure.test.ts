import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkShareIds, checkSwapArgs, pincodeError, publicSiteUrl, replaceCard, siteUrlWarning, swapArgs, trialUrl, validateEpc, type TrialCard,
} from '../booth-pure';

const card = (leadId: number): TrialCard => ({
  leadId, pincode: '641021', nearby: false, name: null, address: null, activity: null, grade: 'VA',
  roofSqft: null, planningKwp: null, solarMaxKwp: null, kwhYear: null, solarImagery: null, satelliteGrade: null,
});

describe('EPC form validation', () => {
  it('accepts valid details and normalises the phone', () => {
    expect(validateEpc({ phone: '+91 98400 12345', company: ' Sunpeak ', contactName: 'Ravi' }))
      .toEqual({ ok: true, phone: '919840012345', company: 'Sunpeak', contactName: 'Ravi' });
  });
  it('reports every missing or invalid field', () => {
    const r = validateEpc({ phone: '', company: '', contactName: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['company', 'contactName', 'phone']);
    const bad = validateEpc({ phone: '12345', company: 'x'.repeat(201), contactName: 'Ravi' });
    if (!bad.ok) { expect(bad.errors.phone).toMatch(/valid/); expect(bad.errors.company).toMatch(/200/); }
  });
  it('validates pincodes', () => {
    expect(pincodeError('641021')).toBeNull();
    for (const p of ['', '64102', '6410211', 'abcdef']) expect(pincodeError(p)).not.toBeNull();
  });
});

describe('id list checks', () => {
  it('swap args', () => {
    expect(checkSwapArgs([1, 2], 3, [4, 5])).toBeNull();
    expect(checkSwapArgs([], 3, [])).toBeNull();
    expect(checkSwapArgs([1, 2, 3], 4, [])).not.toBeNull();
    expect(checkSwapArgs([1], 1, [])).not.toBeNull();
    expect(checkSwapArgs('1' as never, 2, [])).not.toBeNull();
  });
  it('share ids', () => {
    expect(checkShareIds([3, 1, 2])).toBeNull();
    expect(checkShareIds([1])).toBeNull();
    for (const ids of [[], [1, 1], [1, 2, 3, 4], [1.2], ['1'], null]) expect(checkShareIds(ids)).not.toBeNull();
  });
});

describe('card replacement', () => {
  it('replaces one card in place and keeps the others and their order', () => {
    const cards = [card(1), card(2), card(3)];
    expect(replaceCard(cards, 1, card(9)).map((c) => c.leadId)).toEqual([1, 9, 3]);
  });
  it('refuses a duplicate of another displayed card', () => {
    const cards = [card(1), card(2), card(3)];
    expect(replaceCard(cards, 1, card(3))).toBe(cards);
    expect(replaceCard(cards, 5, card(9))).toBe(cards);
  });
  it('swap args keep the others, drop the target, and carry everything seen', () => {
    const cards = [card(1), card(2), card(3)];
    expect(swapArgs(cards, 1, [7, 2, 1])).toEqual({ keepIds: [1, 3], dropId: 2, seenIds: [7] });
  });
});

describe('public links', () => {
  it('normalises the site URL and builds /t/ links', () => {
    expect(publicSiteUrl('https://solarcircle.in/')).toBe('https://solarcircle.in');
    expect(trialUrl('https://solarcircle.in', 'tok')).toBe('https://solarcircle.in/t/tok');
    for (const bad of ['', undefined, 'not a url', 'javascript:alert(1)', 'ftp://x.in']) expect(publicSiteUrl(bad)).toBeNull();
  });
  it('warns when links would not open on a phone', () => {
    expect(siteUrlWarning('https://solarcircle.in')).toBeNull();
    expect(siteUrlWarning('http://localhost:3000')).toMatch(/cannot open/);
    expect(siteUrlWarning(undefined)).toMatch(/disabled/);
  });
});

describe('sc_trial_open (migration 13 text)', () => {
  const sql = readFileSync(join(__dirname, '../../supabase/sql/13_expo_trials.sql'), 'utf8');
  const fn = sql.slice(sql.indexOf('CREATE FUNCTION public.sc_trial_open'), sql.indexOf('REVOKE ALL ON FUNCTION public.sc_trial_open'));
  it('increments by exactly one and takes no increment argument', () => {
    expect(fn).toMatch(/view_count = t\.view_count \+ 1,/);
    expect(fn.match(/view_count =/g)).toHaveLength(1);
    expect(fn).toMatch(/sc_trial_open\(p_token text, p_count boolean DEFAULT true\)/);
  });
  it('is SECURITY DEFINER with an empty search_path and only opens unexpired shares', () => {
    expect(fn).toMatch(/SECURITY DEFINER SET search_path = ''/);
    expect(fn.match(/expires_at > now\(\)/g)).toHaveLength(2);
  });
  it('is executable by service_role only', () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.sc_trial_open\(text, boolean\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.sc_trial_open\(text, boolean\) TO service_role;/);
    expect(sql.match(/GRANT EXECUTE ON FUNCTION public\.sc_trial_open/g)).toHaveLength(1);
  });
  it('trial_shares stays closed to client roles', () => {
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON public\.trial_shares FROM PUBLIC, anon, authenticated;/);
    expect(sql).not.toMatch(/CREATE POLICY/);
  });
});
