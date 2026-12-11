import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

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
