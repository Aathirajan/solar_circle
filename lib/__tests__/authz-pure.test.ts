import { describe, expect, it } from 'vitest';
import { isEmail, isPincode, isPositiveInt, isUuid, isOrgRole, seatGrantDecision } from '../authz-pure';

describe('input validators (server-action gates)', () => {
  it('accepts well-formed uuids and rejects raw ids', () => {
    expect(isUuid('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
    expect(isUuid('1')).toBe(false);
    expect(isUuid('1 OR 1=1')).toBe(false);
    expect(isUuid('')).toBe(false);
  });

  it('accepts real emails and rejects junk', () => {
    expect(isEmail('epc@example.in')).toBe(true);
    expect(isEmail('not-an-email')).toBe(false);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('x'.repeat(300) + '@example.in')).toBe(false);
  });

  it('accepts 6-digit pincodes only', () => {
    expect(isPincode('641001')).toBe(true);
    expect(isPincode('64100')).toBe(false);
    expect(isPincode('6410011')).toBe(false);
    expect(isPincode('641001 OR 1=1')).toBe(false);
  });

  it('accepts non-negative integers for bigint ids', () => {
    expect(isPositiveInt(42)).toBe(true);
    expect(isPositiveInt(0)).toBe(true);
    expect(isPositiveInt(1.5)).toBe(false);
    expect(isPositiveInt(-1)).toBe(false);
    expect(isPositiveInt(NaN)).toBe(false);
  });

  it('accepts only the defined org roles', () => {
    expect(isOrgRole('owner')).toBe(true);
    expect(isOrgRole('admin')).toBe(true);
    expect(isOrgRole('buyer')).toBe(true);
    expect(isOrgRole('superadmin')).toBe(false);
    expect(isOrgRole('platform')).toBe(false);
    expect(isOrgRole('')).toBe(false);
  });
});

describe('seatGrantDecision (mutual exclusion)', () => {
  it('grants into an empty pincode', () => {
    expect(seatGrantDecision(0, 0, 'exclusive')).toBe('ok');
    expect(seatGrantDecision(0, 0, 'shared')).toBe('ok');
  });

  it('refuses a second exclusive in both directions', () => {
    expect(seatGrantDecision(1, 0, 'exclusive')).toBe('conflict');
    expect(seatGrantDecision(0, 1, 'exclusive')).toBe('conflict');
  });

  it('refuses shared when exclusive is active or the cap is reached', () => {
    expect(seatGrantDecision(1, 0, 'shared')).toBe('conflict');
    expect(seatGrantDecision(0, 2, 'shared')).toBe('ok');
    expect(seatGrantDecision(0, 3, 'shared')).toBe('conflict');
  });
});
