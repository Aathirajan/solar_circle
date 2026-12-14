import type { Metadata } from 'next';
import Calculator from './Calculator';
import { BILL_MAX, BILL_MIN, CALC_YEARS, CATEGORIES, DAY_SHARE, FIXED_SHARE, SUPPORT_ORDER, TARIFF_ORDER, UPKEEP_PER_KW, exportRate, parseAmount } from '@/lib/savings';
import { DEFAULT_YIELD, DEGRADATION } from '@/lib/proposal-pure';
import { num } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Solar savings calculator for Tamil Nadu factories and businesses · SolarCircle',
  description: 'Enter your two-month electricity bill to see your units a month, the solar size you need in kW, the payback and the savings over 25 years. For TNPDCL factories, shops, offices, hotels and hospitals.',
  alternates: { canonical: '/calculator' },
};

const pct = (n: number) => `${Math.round(n * 100)}%`;

export default async function Page({ searchParams }: { searchParams: Promise<{ bill?: string | string[] }> }) {
  const { bill } = await searchParams;
  const given = typeof bill === 'string' ? parseAmount(bill.slice(0, 15)) : 0;
  return (
    <main className="wrap calc">
      <header className="calc-head">
        <h1>Solar savings calculator for Tamil Nadu businesses</h1>
        <p className="lede">Enter your electricity bill for two months. You get your units a month, the solar size you need and what it saves over {CALC_YEARS} years.</p>
      </header>
      <Calculator initialBill={given >= BILL_MIN && given <= BILL_MAX ? given : 100_000} />
      <section className="calc-how">
        <h2>How we work it out</h2>
        <dl>
          <div><dt>Units a month</dt><dd>We take off fixed charges and tax, about {pct(FIXED_SHARE.lt)} of an LT bill, {pct(FIXED_SHARE.ltLarge)} of a large LT bill and {pct(FIXED_SHARE.ht)} of an HT bill, then divide by your unit rate. The units printed on your bill are more exact.</dd></div>
          <div><dt>Solar size</dt><dd>The fastest payback comes from matching your daytime use: about {pct(DAY_SHARE.day)} of units for one shift, {pct(DAY_SHARE.two)} for two and {pct(DAY_SHARE.all)} day and night. 1 kW makes about {num(DEFAULT_YIELD)} units a year.</dd></div>
          <div><dt>Savings</dt><dd>A solar unit you use saves your full unit rate. A unit you send to the grid, such as on a closed day, earns ₹{exportRate(999).toFixed(2)} to ₹{exportRate(1).toFixed(2)}. We take off the network charge and ₹{UPKEEP_PER_KW} a kW each year for upkeep. Panels make {(DEGRADATION * 100).toFixed(1)}% less each year.</dd></div>
          <div><dt>Not included</dt><dd>GST, loan interest, inverter replacement, peak-hour charges and the tax benefit from depreciation. Fixed charges stay on your bill.</dd></div>
        </dl>
        <table className="calc-table">
          <thead><tr><th scope="col">TNPDCL connection</th><th scope="col">Rate a unit</th><th scope="col">Solar network charge</th></tr></thead>
          <tbody>{Object.entries(CATEGORIES).map(([k, c]) => <tr key={k}><th scope="row">{c.label}</th><td>₹{c.energy.toFixed(2)}</td><td>₹{c.network.toFixed(2)}</td></tr>)}</tbody>
        </table>
        <p className="note">Rates from <a href={TARIFF_ORDER} target="_blank" rel="noopener noreferrer">TNERC Tariff Order 7 of 2026</a>. LT factories pay half the network charge in 2026-27 under <a href={SUPPORT_ORDER} target="_blank" rel="noopener noreferrer">TNERC Order 4 of 2026</a>; we assume that continues. This is an estimate, not a quote. A site visit and 12 months of bills confirm the size.</p>
      </section>
    </main>
  );
}
