import { describe, expect, it } from 'vitest';
import { addDays, cleanUtr, isTrial, seatLive, todayIST, trialDays, upiLink, upiPayee } from '../seats-pure';

describe('seat dates', () => {
  it('uses the date in India, not UTC', () => {
    expect(todayIST(Date.parse('2026-12-14T18:29:00Z'))).toBe('2026-12-14');
    expect(todayIST(Date.parse('2026-12-14T18:30:00Z'))).toBe('2026-12-15');
  });
  it('adds days across a year end', () => expect(addDays('2026-12-28', 7)).toBe('2027-01-04'));
  it('closes a seat the day after its last day', () => {
    expect(seatLive({ status: 'active', ends_on: '2026-12-14' }, '2026-12-14')).toBe(true);
    expect(seatLive({ status: 'active', ends_on: '2026-12-13' }, '2026-12-14')).toBe(false);
    expect(seatLive({ status: 'active', ends_on: null }, '2026-12-14')).toBe(true);
    expect(seatLive({ status: 'ended', ends_on: '2027-01-01' }, '2026-12-14')).toBe(false);
  });
  it('tells a trial from a paid seat', () => {
    expect(isTrial({ price_monthly: 0, ends_on: '2026-12-20' })).toBe(true);
    expect(isTrial({ price_monthly: 4399, ends_on: '2026-12-20' })).toBe(false);
  });
  it('accepts only the offered trial lengths', () => {
    expect(trialDays('7')).toBe(7);
    for (const bad of ['', '0', '365', '7.5', '-7']) expect(trialDays(bad)).toBeNull();
  });
});

describe('UPI', () => {
  it('has no payee until a valid UPI ID is set', () => {
    expect(upiPayee({})).toBeNull();
    expect(upiPayee({ UPI_VPA: 'not a upi id' })).toBeNull();
    expect(upiPayee({ UPI_VPA: 'a@b&am=1' })).toBeNull();
    expect(upiPayee({ UPI_VPA: ' shop@okaxis ', UPI_NAME: '' })).toEqual({ vpa: 'shop@okaxis', name: 'SolarCircle' });
  });
  it('builds a link with the exact amount', () =>
    expect(upiLink({ vpa: 'shop@okaxis', name: 'Solar Circle' }, 4799, 'SC 641004')).toBe('upi://pay?pa=shop@okaxis&pn=Solar%20Circle&am=4799.00&cu=INR&tn=SC%20641004'));
  it('accepts only a 12-digit reference', () => {
    expect(cleanUtr('6348 1234 5678')).toBe('634812345678');
    for (const bad of ['', '12345', '63481234567a', '6348123456789']) expect(cleanUtr(bad)).toBeNull();
  });
});
