import { describe, expect, it } from 'vitest';
import { RESERVE_MAX_PER_IP_PER_DAY, limitReached, trustedClientIp } from '../rate-limit';

const get = (headers: Record<string, string>) => (name: string) => headers[name] ?? null;

describe('trustedClientIp (spoof-resistant source)', () => {
  it('keeps the platform-appended last entry of x-forwarded-for', () => {
    expect(trustedClientIp(get({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))).toBe('5.6.7.8');
  });

  it('ignores spoofed first entries even when they look valid', () => {
    expect(trustedClientIp(get({ 'x-forwarded-for': '9.9.9.9, 9.9.9.9, 203.0.113.7' }))).toBe('203.0.113.7');
  });

  it('falls back to x-real-ip, then unknown', () => {
    expect(trustedClientIp(get({ 'x-real-ip': '198.51.100.9' }))).toBe('198.51.100.9');
    expect(trustedClientIp(get({}))).toBe('unknown');
  });

  it('rejects garbage instead of trusting it', () => {
    expect(trustedClientIp(get({ 'x-forwarded-for': 'evil' }))).toBe('unknown');
    expect(trustedClientIp(get({ 'x-forwarded-for': '' }))).toBe('unknown');
  });

  it('accepts IPv6 platform addresses', () => {
    expect(trustedClientIp(get({ 'x-forwarded-for': '2001:db8::1' }))).toBe('2001:db8::1');
  });
});

describe('limitReached (quota boundary)', () => {
  it('limits at the maximum and allows below', () => {
    expect(limitReached(RESERVE_MAX_PER_IP_PER_DAY, RESERVE_MAX_PER_IP_PER_DAY)).toBe(true);
    expect(limitReached(RESERVE_MAX_PER_IP_PER_DAY - 1, RESERVE_MAX_PER_IP_PER_DAY)).toBe(false);
  });
});
