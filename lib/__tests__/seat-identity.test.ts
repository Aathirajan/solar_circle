import { describe, expect, it } from 'vitest';
import { isUniqueViolation, seatGrantDecision } from '../authz-pure';

describe('isUniqueViolation (23505 race backstop)', () => {
  it('detects Postgres unique violations structurally', () => {
    expect(isUniqueViolation({ code: '23505', message: 'duplicate key' })).toBe(true);
  });

  it('rejects other errors, nulls and message sniffing', () => {
    expect(isUniqueViolation({ code: 'PGRST116' })).toBe(false);
    expect(isUniqueViolation({ code: 23505 })).toBe(false);
    expect(isUniqueViolation({ message: '23505' })).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});

describe('seatGrantDecision (pre-check unchanged)', () => {
  it('still grants into an empty pincode and refuses conflicts', () => {
    expect(seatGrantDecision(0, 0, 'exclusive')).toBe('ok');
    expect(seatGrantDecision(0, 3, 'shared')).toBe('conflict');
  });
});
