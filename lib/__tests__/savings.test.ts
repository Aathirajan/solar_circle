import { describe, expect, it } from 'vitest';
import { CALC_YEARS, CATEGORIES, fixedCharge, parseAmount, rupeesShort, solarSavings, solarSizes, typicalPrice, unitsFromBill, type CategoryKey, type SavingsInput, type Use } from '../savings';

const KEYS = Object.keys(CATEGORIES) as CategoryKey[];
const use: Use = { bill: 100_000, category: 'factory_lt', hours: 'day' };
const run = (u: Use, over: Partial<SavingsInput> = {}) => {
  const s = solarSizes(u);
  return solarSavings({ kw: s.best, unitsMonth: s.unitsMonth, bill: u.bill, category: u.category, hours: u.hours, daysOpen: CATEGORIES[u.category].daysOpen, rise: 0.03, ...over });
};

describe('units from a bill', () => {
  it('takes fixed charges and tax off before dividing by the unit rate', () => {
    expect(unitsFromBill(50_000, 'factory_lt')).toBeCloseTo(44_000 / 8.25, 6);
    expect(unitsFromBill(50_000, 'shop_lt')).toBeCloseTo(44_000 / 10.45, 6);
    expect(unitsFromBill(500_000, 'factory_ht')).toBeCloseTo(400_000 / 7.5, 6);
  });
  it('uses the real fixed charge when the load is known', () => {
    expect(fixedCharge('factory_lt', 45)).toBe(45 * 84);
    expect(fixedCharge('shop_lt', 60)).toBe(60 * 332);
    expect(unitsFromBill(100_000, 'factory_lt', 45)).toBeCloseTo((95_000 - 3_780) / 8.25, 6);
    expect(unitsFromBill(10_000, 'factory_ht', 100)).toBe(0);
  });
  it('never falls as the bill rises', () => {
    for (const c of KEYS) { let last = 0; for (let b = 2_500; b < 1_500_000; b += 2_500) { const u = unitsFromBill(b, c); expect(u).toBeGreaterThanOrEqual(last); last = u; } }
  });
});

describe('solar size', () => {
  it('agrees with Tamil Nadu calculators for a ₹1 lakh two-month bill (checked 13-12-2026)', () => {
    // Sized to daytime use elsewhere: 33 kW for one shift, 24 for two, 26 for a shop. Sized to all units elsewhere: 41 kW.
    expect(solarSizes(use)).toMatchObject({ best: 33, full: 44 });
    expect(solarSizes({ ...use, hours: 'two' }).best).toBe(24);
    expect(solarSizes({ ...use, category: 'shop_lt' }).best).toBe(26);
  });
  it('stays within the contracted load and 999 kW', () => {
    expect(solarSizes({ ...use, units: 20_000, load: 45 })).toMatchObject({ unitsMonth: 10_000, best: 45, full: 45 });
    expect(solarSizes({ ...use, bill: 50_000_000, category: 'factory_ht' }).best).toBe(999);
  });
});

describe('solar savings', () => {
  it('works through the first year', () => {
    const r = run(use), made = 33 * 1450, used = (made * 6) / 7;
    expect(r.usedMonth * 12).toBeCloseTo(used, 6);
    expect(r.savedYear1).toBeCloseTo(used * 8.25 + (made - used) * 3.37 - made * 0.8 - 33 * 600, 4);
    expect(r.net).toHaveLength(CALC_YEARS + 1);
    expect(r.net[1]).toBeCloseTo(-r.cost + r.savedYear1, 6);
    const p = Math.floor(r.paybackYears!);
    expect(r.net[p]).toBeLessThan(0);
    expect(r.net[p + 1]).toBeGreaterThanOrEqual(0);
  });
  it('pays back in the range installers here quote, sooner for shops than factories', () => {
    const factory = run(use).paybackYears!, shop = run({ ...use, category: 'shop_lt' }).paybackYears!;
    expect(factory).toBeGreaterThan(4.5); expect(factory).toBeLessThan(6);
    expect(shop).toBeGreaterThan(3.5); expect(shop).toBeLessThan(factory);
  });
  it('pays back slower when sized past daytime use', () => {
    for (const category of KEYS) for (const hours of ['day', 'two', 'all'] as const) {
      const u = { ...use, category, hours, bill: 600_000 }, s = solarSizes(u);
      expect(run(u, { kw: s.full }).paybackYears ?? 99).toBeGreaterThan(run(u).paybackYears!);
    }
  });
  it('never saves more than the bill', () => {
    for (const category of KEYS) for (const bill of [5_000, 60_000, 350_000, 5_000_000]) {
      const u = { ...use, category, bill };
      expect(run(u, { kw: 999 }).savedYear1).toBeLessThan(bill * 6);
      expect(run(u, { kw: 999 }).billAfterMonth).toBeGreaterThanOrEqual(0);
    }
  });
  it('gives no payback when the price can never be earned back', () => {
    expect(run(use, { rise: 0, pricePerKw: 400_000 }).paybackYears).toBeNull();
  });
  it('keeps the typical price inside published rates and rising with size', () => {
    expect(typicalPrice(10) / 10).toBe(55_000);
    expect(typicalPrice(100)).toBe(4_750_000);
    expect(typicalPrice(500)).toBe(21_000_000);
    let last = 0; for (let k = 1; k <= 999; k++) { const p = typicalPrice(k); expect(p).toBeGreaterThan(last); last = p; }
  });
});

it('formats and reads rupees', () => {
  expect(rupeesShort(45_312)).toBe('₹45,300');
  expect(rupeesShort(99_990)).toBe('₹1 lakh');
  expect(rupeesShort(453_000)).toBe('₹4.5 lakh');
  expect(rupeesShort(-12_300_000)).toBe('-₹1.23 crore');
  expect(parseAmount('₹1,00,000')).toBe(100_000);
  expect(parseAmount('1,250.75')).toBe(1250);
  expect(parseAmount('abc')).toBe(0);
});
