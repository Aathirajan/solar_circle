/**
 * Solar savings for a Tamil Nadu business, from its two-month electricity bill. Pure, unit-tested.
 *
 * Energy and fixed charges: TNERC Tariff Order 7 of 2026 (07-12-2026, in force from 01-07-2026).
 * Network charges: Order 6 of 2025, which Order 7 keeps; halved for LT III-B by TNERC Order 4 of 2026 for FY 2026-27.
 * Pay for exported units: TNERC Order 8 of 2021 (net feed-in for every connection except homes).
 * Update these when TNERC issues the next order.
 */
import { DEFAULT_YIELD, DEGRADATION } from './proposal-pure';

type Category = { label: string; ht: boolean; energy: number; network: number; fixed: [upToKw: number, perKw: number][]; daysOpen: number };
/** ₹ per unit; fixed charge in ₹ per kW (LT) or kVA (HT) a month, by contracted load. */
export const CATEGORIES = {
  factory_lt: { label: 'Factory, LT (tariff III-B)', ht: false, energy: 8.25, network: 0.8, fixed: [[50, 84], [112, 165], [Infinity, 608]], daysOpen: 6 },
  factory_ht: { label: 'Factory, HT (tariff I)', ht: true, energy: 7.5, network: 1.04, fixed: [[Infinity, 608]], daysOpen: 6 },
  shop_lt: { label: 'Shop, office or hotel, LT (tariff V)', ht: false, energy: 10.45, network: 1.6, fixed: [[50, 110], [112, 332], [Infinity, 608]], daysOpen: 7 },
  shop_ht: { label: 'Mall, hospital or hotel, HT (tariff III)', ht: true, energy: 9.4, network: 1.04, fixed: [[Infinity, 608]], daysOpen: 7 },
} satisfies Record<string, Category>;
export type CategoryKey = keyof typeof CATEGORIES;

export const TARIFF_ORDER = 'https://www.tnpdcl.org/static/tnpdcl/assets/files/tariff/2026/TO122026.pdf';
export const SUPPORT_ORDER = 'https://www.tnerc.tn.gov.in/Orders/files/TO-Order%20No%20280420261156.pdf';
/** ₹ for each unit sent to the grid, by system size. */
export const exportRate = (kw: number): number => (kw <= 10 ? 3.61 : kw <= 150 ? 3.37 : 3.1);

/** Share of the units used while the sun is up. Planning figures; the meter's own record is exact. */
export const DAY_SHARE = { day: 0.75, two: 0.55, all: 0.4 } as const;
export type Hours = keyof typeof DAY_SHARE;

export const CALC_YEARS = 25;
export const MAX_KW = 999; // the most net feed-in allows
export const UPKEEP_PER_KW = 600; // ₹ a year: cleaning, checks, insurance
export const SQFT_PER_KW = 100;
export const BILL_MIN = 5_000, BILL_MAX = 100_000_000;
/** Part of a bill that is fixed charges and tax, when the contracted load is not known. */
export const FIXED_SHARE = { lt: 0.12, ltLarge: 0.25, ht: 0.2 } as const;
const TAX_SHARE = 0.05;
/** LT use that needs more than 112 kW at 200 units a kW, where the fixed charge jumps to ₹608 a kW. */
const LT_LARGE_UNITS = 112 * 200;

/** Fixed charge a month. The order does not say whether a band covers the whole load; bills are read as if it does. */
export const fixedCharge = (c: CategoryKey, load: number): number => load * CATEGORIES[c].fixed.find(([upTo]) => load <= upTo)![1];

/** Units a month behind a monthly bill. Never falls as the bill rises, and is 0 when the fixed charge alone is the whole bill. */
export function unitsFromBill(monthlyBill: number, c: CategoryKey, load?: number | null): number {
  const { energy, ht } = CATEGORIES[c];
  if (load) return Math.max(0, monthlyBill * (1 - TAX_SHARE) - fixedCharge(c, load)) / energy;
  if (ht) return (monthlyBill * (1 - FIXED_SHARE.ht)) / energy;
  const small = (monthlyBill * (1 - FIXED_SHARE.lt)) / energy;
  return small <= LT_LARGE_UNITS ? small : Math.max(LT_LARGE_UNITS, (monthlyBill * (1 - FIXED_SHARE.ltLarge)) / energy);
}

/** Turnkey price before GST, from prices Tamil Nadu installers publish: kW and total ₹, straight lines between. */
const PRICES: [number, number][] = [[0, 50_000], [10, 550_000], [50, 2_500_000], [100, 4_750_000], [250, 11_000_000], [500, 21_000_000], [1000, 35_000_000]];
export function typicalPrice(kw: number): number {
  const i = Math.max(1, PRICES.findIndex(([k]) => kw <= k));
  const [k0, p0] = PRICES[i - 1], [k1, p1] = PRICES[i];
  return p0 + ((kw - k0) / (k1 - k0)) * (p1 - p0);
}

export type Use = { bill: number; category: CategoryKey; hours: Hours; /** Units for two months, when known. */ units?: number | null; /** Contracted load in kW or kVA, when known. */ load?: number | null };
export type Sizes = { unitsMonth: number; /** Matches what is used in daylight. */ best: number; /** Makes as many units in a year as are used. */ full: number; /** The largest the connection allows. */ most: number };

/** The two sizes worth comparing. Daytime use pays back fastest, because a unit used saves far more than a unit exported earns. */
export function solarSizes(x: Use): Sizes {
  const unitsMonth = x.units ? x.units / 2 : unitsFromBill(x.bill / 2, x.category, x.load);
  const most = Math.max(1, Math.min(MAX_KW, Math.floor(x.load || MAX_KW)));
  const size = (units: number) => Math.min(most, Math.max(1, Math.round((units * 12) / DEFAULT_YIELD)));
  return { unitsMonth, best: size(unitsMonth * DAY_SHARE[x.hours]), full: size(unitsMonth), most };
}

export type SavingsInput = { kw: number; unitsMonth: number; bill: number; category: CategoryKey; hours: Hours; daysOpen: number; /** Yearly rise in electricity rates, 0 to 1. */ rise: number; pricePerKw?: number | null };
export type Savings = {
  madeMonth: number; usedMonth: number; exportedMonth: number; roofSqft: number; cost: number;
  billAfterMonth: number; savedYear1: number; paybackYears: number | null;
  /** Net position (savings so far minus the price) at the end of year 0 to 25. */
  net: number[];
};

export function solarSavings(x: SavingsInput): Savings {
  const c = CATEGORIES[x.category];
  const cost = x.pricePerKw ? x.kw * x.pricePerKw : typicalPrice(x.kw);
  const year = (y: number) => {
    const made = x.kw * DEFAULT_YIELD * (1 - DEGRADATION) ** (y - 1);
    // On closed days everything is exported; on open days the site uses what it can.
    const used = Math.min((made * x.daysOpen) / 7, x.unitsMonth * 12 * DAY_SHARE[x.hours]);
    const up = (1 + x.rise) ** (y - 1);
    // The credit for exported units stays at the rate fixed when the system is connected; it can only reduce energy charges.
    const offBill = Math.min(x.unitsMonth * 12 * c.energy * up, used * c.energy * up + (made - used) * exportRate(x.kw) - made * c.network * up);
    return { made, used, offBill, saved: offBill - x.kw * UPKEEP_PER_KW * up };
  };

  const net = [-cost];
  let paybackYears: number | null = null;
  for (let y = 1; y <= CALC_YEARS; y++) {
    const { saved } = year(y), before = net[y - 1];
    if (paybackYears === null && saved > 0 && before + saved >= 0) paybackYears = y - 1 - before / saved;
    net.push(before + saved);
  }
  const first = year(1);
  return {
    madeMonth: first.made / 12, usedMonth: first.used / 12, exportedMonth: (first.made - first.used) / 12, roofSqft: x.kw * SQFT_PER_KW, cost,
    billAfterMonth: Math.max(0, x.bill / 2 - first.offBill / 12), savedYear1: first.saved, paybackYears, net,
  };
}

/** Rupees the way they are said: ₹45,300 · ₹4.5 lakh · ₹1.2 crore. */
export function rupeesShort(n: number): string {
  const a = Math.abs(n), sign = n < 0 ? '-' : '';
  if (a >= 99.95e5) return `${sign}₹${(a / 1e7).toLocaleString('en-IN', { maximumFractionDigits: a >= 1e8 ? 1 : 2 })} crore`;
  if (a >= 99_950) return `${sign}₹${(a / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 1 })} lakh`;
  return `${sign}₹${(Math.round(a / 100) * 100).toLocaleString('en-IN')}`;
}
/** Digits only, so "₹1,00,000" and "100000" are the same amount. */
export const parseAmount = (raw: string): number => Number(raw.replace(/\.\d*$/, '').replace(/\D/g, '')) || 0;
