import { describe, expect, it } from 'vitest';
import { publishableKey, secretKey } from '../supabase/keys';

describe('supabase key-shape guards', () => {
  it('accepts publishable keys in browser entry points', () => {
    expect(publishableKey('sb_publishable_abc123', 'X')).toBe('sb_publishable_abc123');
    // Legacy JWTs carry no distinguishable prefix: allowed, role enforced server-side.
    expect(publishableKey('eyJhbGciOiJIUzI1NiJ9.payload.sig', 'X')).toBe('eyJhbGciOiJIUzI1NiJ9.payload.sig');
  });

  it('refuses secret keys where publishable keys belong', () => {
    expect(() => publishableKey('sb_secret_xyz', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY')).toThrow(
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a SECRET API key/
    );
  });

  it('requires values to be present', () => {
    expect(() => publishableKey(undefined, 'X')).toThrow('Set X');
    expect(() => secretKey('', 'Y')).toThrow('Set Y');
  });

  it('accepts secret keys server-side and refuses publishable ones', () => {
    expect(secretKey('sb_secret_xyz', 'SUPABASE_SECRET_KEY')).toBe('sb_secret_xyz');
    expect(() => secretKey('sb_publishable_abc', 'SUPABASE_SECRET_KEY')).toThrow(/publishable/);
  });
});
