'use client';
import { useState } from 'react';
import BrandIcon from '@/components/BrandIcon';
import { BILL_MAX, BILL_MIN, CALC_YEARS, CATEGORIES, parseAmount, rupeesShort, solarSavings, solarSizes, type CategoryKey, type Hours } from '@/lib/savings';
import { inr, num } from '@/lib/format';
import { SALES_WHATSAPP, hasRealNumber, waHref } from '@/lib/contact';

const grouped = (n: number) => (n ? n.toLocaleString('en-IN') : '');
const years = (n: number | null) => (n === null ? `Over ${CALC_YEARS} years` : `${n.toFixed(1)} years`);

export default function Calculator({ initialBill }: { initialBill: number }) {
  const [bill, setBill] = useState(initialBill);
  const [category, setCategory] = useState<CategoryKey>('factory_lt');
  const [hours, setHours] = useState<Hours>('day');
  const [units, setUnits] = useState(0);
  const [load, setLoad] = useState(0);
  const [price, setPrice] = useState(0);
  const [openDays, setOpenDays] = useState(0); // 0 = the usual for this kind of business
  const [rise, setRise] = useState(0.03);
  const [picked, setPicked] = useState<'best' | 'full' | number>('best');

  const c = CATEGORIES[category];
  const daysOpen = openDays || c.daysOpen;
  const ok = bill >= BILL_MIN && bill <= BILL_MAX;
  const size = ok ? solarSizes({ bill, category, hours, units, load }) : null;
  // Those units alone would cost more than the bill: one of the entries does not belong to it.
  const unitsTooHigh = ok && units * c.energy > bill * 1.02;
  const loadTooHigh = !!size && !units && load > 0 && size.unitsMonth * c.energy < bill * 0.1;
  const s = size && !unitsTooHigh && !loadTooHigh ? size : null;
  const top = s ? Math.min(s.most, Math.max(s.full, Math.ceil(s.full * 1.2))) : 1;
  const kw = s ? (typeof picked === 'number' ? Math.min(picked, top) : s[picked]) : 1;
  const r = s ? solarSavings({ kw, unitsMonth: s.unitsMonth, bill, category, hours, daysOpen, rise, pricePerKw: price }) : null;

  return (
    <>
      <div className="calc-top">
        <form className="panel calc-form" onSubmit={(e) => e.preventDefault()}>
          <label className="calc-label" htmlFor="bill">Your electricity bill for two months</label>
          <div className="calc-bill"><span aria-hidden="true">₹</span>
            <input id="bill" inputMode="numeric" autoComplete="off" value={grouped(bill)} aria-invalid={!ok} aria-describedby="bill-help"
              onChange={(e) => setBill(Math.min(parseAmount(e.target.value), 9_999_999_999))} /></div>
          <p id="bill-help" className={ok ? 'note' : 'calc-err'} role={ok ? undefined : 'alert'}>
            {ok ? 'Billed every month? Add two bills together.' : bill > BILL_MAX ? 'Enter an amount up to ₹10 crore.' : `Enter at least ${inr(BILL_MIN)}.`}</p>
          <div className="calc-more calc-main">
            <div className="field calc-wide"><label htmlFor="cat">Type of business</label>
              <select id="cat" value={category} onChange={(e) => setCategory(e.target.value as CategoryKey)}>
                {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div className="field calc-wide"><label htmlFor="hours">When you use power</label>
              <select id="hours" value={hours} onChange={(e) => setHours(e.target.value as Hours)}>
                <option value="day">Mostly daytime, or one shift</option><option value="two">Day and evening, or two shifts</option><option value="all">Day and night</option></select></div>
          </div>
          <details>
            <summary>Make it more exact</summary>
            <div className="calc-more">
              <div className="field"><label htmlFor="units">Units on the bill, two months</label>
                <input id="units" inputMode="numeric" autoComplete="off" value={grouped(units)} placeholder="Worked out from the bill" aria-invalid={unitsTooHigh} aria-describedby={unitsTooHigh ? 'units-err' : undefined} onChange={(e) => setUnits(Math.min(parseAmount(e.target.value), 50_000_000))} />
                {unitsTooHigh && <p id="units-err" className="calc-err" role="alert">This many units costs more than your bill. Check the units, the bill and the type of business.</p>}</div>
              <div className="field"><label htmlFor="load">Contracted load ({c.ht ? 'kVA' : 'kW'})</label>
                <input id="load" inputMode="numeric" autoComplete="off" value={grouped(load)} placeholder="Printed on the bill" aria-invalid={loadTooHigh} aria-describedby={loadTooHigh ? 'load-err' : undefined} onChange={(e) => setLoad(Math.min(parseAmount(e.target.value), 50_000))} />
                {loadTooHigh && <p id="load-err" className="calc-err" role="alert">The fixed charge for this load is almost the whole bill. Check the load and the bill.</p>}</div>
              <div className="field"><label htmlFor="days">Days open a week</label>
                <select id="days" value={daysOpen} onChange={(e) => setOpenDays(Number(e.target.value))}>
                  <option value={5}>5 days</option><option value={6}>6 days</option><option value={7}>7 days</option></select></div>
              <div className="field"><label htmlFor="rise">Electricity rates rise by</label>
                <select id="rise" value={rise} onChange={(e) => setRise(Number(e.target.value))}>
                  <option value={0}>No rise</option><option value={0.03}>3% a year</option><option value={0.05}>5% a year</option></select></div>
              <div className="field"><label htmlFor="price">Price per kW (₹)</label>
                <input id="price" inputMode="numeric" autoComplete="off" value={grouped(price)} placeholder="Typical market price" onChange={(e) => setPrice(Math.min(parseAmount(e.target.value), 500_000))} /></div>
            </div>
          </details>
        </form>

        <div className="calc-answer">
          {r && s ? (<>
            <p>{kw === s.best ? 'Best size for you' : 'With a system of'}</p>
            <p className="calc-kw" aria-live="polite">{num(kw)} kW <span>of solar</span></p>
            <div className="calc-sizes" role="group" aria-label="Solar size">
              <button type="button" aria-pressed={kw === s.best} onClick={() => setPicked('best')}>{s.best === s.most ? 'Most you are allowed' : 'Fastest payback'} <b>{num(s.best)} kW</b></button>
              {s.full > s.best && <button type="button" aria-pressed={kw === s.full} onClick={() => setPicked('full')}>Cover all units <b>{num(s.full)} kW</b></button>}
            </div>
            {top > 1 && <input type="range" min={1} max={top} value={kw} aria-label="Try another size" aria-valuetext={`${kw} kW`} onChange={(e) => setPicked(Number(e.target.value))} />}
            <dl>
              <div><dt>You use now</dt><dd>{num(s.unitsMonth)} units a month</dd></div>
              <div><dt>Monthly bill</dt><dd>{rupeesShort(bill / 2)} → {rupeesShort(r.billAfterMonth)}</dd></div>
              <div><dt>You save, after upkeep</dt><dd>{rupeesShort(r.savedYear1)} a year</dd></div>
              <div><dt>Pays for itself in</dt><dd>{years(r.paybackYears)}</dd></div>
            </dl>
            {hasRealNumber(SALES_WHATSAPP) && <a className="btn primary big" target="_blank" rel="noopener noreferrer"
              href={waHref(SALES_WHATSAPP, `Hi SolarCircle, our two-month electricity bill is ${inr(bill)} (${c.label}). The calculator suggests ${num(kw)} kW of solar. Please send me a quote.`)}>
              <BrandIcon name="message" size={18} />Get a quote on WhatsApp</a>}
          </>) : <p>{ok ? 'Check the entry marked in red to see the size and savings.' : 'Enter your bill to see the size and savings.'}</p>}
        </div>
      </div>

      {r && s && (<>
        <div className="metrics metrics-4">
          <div><b>{rupeesShort(r.cost)}</b><span>{price ? 'price at your rate' : 'typical price, before GST'}</span></div>
          <div><b>{num(r.madeMonth)}</b><span>solar units a month</span></div>
          <div><b>{Math.round((r.usedMonth / r.madeMonth) * 100)}%</b><span>used by you, the rest is sold to TNPDCL</span></div>
          <div><b>{num(r.roofSqft)} sq ft</b><span>of clear roof needed</span></div>
        </div>
        <p className="note calc-cap">{load ? `Kept within your contracted load of ${num(load)} ${c.ht ? 'kVA' : 'kW'}.` : 'TNPDCL allows solar only up to your contracted load. Add it under "Make it more exact".'}</p>
        <SavingsChart net={r.net} />
      </>)}
    </>
  );
}

const SHOWN = [1, 5, 10, 15, 20, CALC_YEARS];

/** Savings so far minus the price, year by year: below the line until it has paid for itself. */
function SavingsChart({ net }: { net: number[] }) {
  const [at, setAt] = useState<number | null>(null);
  const W = 780, H = 260, pad = 10;
  const max = Math.max(...net, 0), min = Math.min(...net, 0);
  const y = (v: number) => pad + ((max - v) / (max - min)) * (H - 2 * pad);
  const slot = W / net.length;
  const end = net[CALC_YEARS];
  const year = at ?? CALC_YEARS;
  return (
    <section className="calc-chart">
      <h2>{end >= 0 ? `${rupeesShort(end)} saved over ${CALC_YEARS} years, after paying for the system` : `Not paid back within ${CALC_YEARS} years`}</h2>
      <p className="calc-read"><b>{year === 0 ? 'At the start' : `After year ${year}`}:</b> {net[year] < 0 ? `${rupeesShort(-net[year])} still to earn back` : `${rupeesShort(net[year])} ahead, with the system paid for`}</p>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Savings minus the price of the system, from ${rupeesShort(net[0])} at the start to ${rupeesShort(end)} after ${CALC_YEARS} years`} onPointerLeave={() => setAt(null)}>
        {net.map((v, i) => (
          <g key={i} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
            <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
            <rect className={v < 0 ? 'neg' : 'pos'} opacity={at === null || at === i ? 1 : 0.45} x={i * slot + 4} width={slot - 8} rx={3} y={Math.min(y(v), y(0))} height={Math.max(1, Math.abs(y(v) - y(0)))} />
          </g>))}
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} />
      </svg>
      <div className="calc-axis" aria-hidden="true">{[0, 5, 10, 15, 20, 25].map((n) => <span key={n} style={{ left: `${((n + 0.5) / net.length) * 100}%` }}>{n === 0 ? 'Start' : `Yr ${n}`}</span>)}</div>
      <table className="calc-table">
        <thead><tr><th scope="col">After</th><th scope="col">Saved so far</th><th scope="col">Minus the price</th></tr></thead>
        <tbody>{SHOWN.map((n) => <tr key={n}><th scope="row">{n} {n === 1 ? 'year' : 'years'}</th><td>{rupeesShort(net[n] - net[0])}</td><td>{rupeesShort(net[n])}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
