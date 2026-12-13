/* eslint-disable @next/next/no-img-element */
import type { CSSProperties, ReactNode } from 'react';
import { calculate, contrast, DEGRADATION, DEFAULT_YIELD, GRID_KG_PER_KWH, inkOn, outlinePath, visibleOn, YEARS, type Proposal } from '@/lib/proposal-pure';
import type { OurBrand } from '@/lib/proposal';
import type { MultiPolygonGeo } from '@/lib/footprint-geo';
import { num } from '@/lib/format';
import { tidyAddress } from '@/lib/territory';

export type BrochureLead = { address: string | null; activity: string | null; roofSqft: number | null; geo: MultiPolygonGeo | null; shared: boolean };

/** Rupees the way a buyer reads them: lakh and crore. */
export function rupees(n: number): string {
  const a = Math.abs(n), sign = n < 0 ? '−' : '';
  const f = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return sign + (a >= 1e7 ? `₹${f(a / 1e7)} crore` : a >= 1e5 ? `₹${f(a / 1e5)} lakh` : `₹${num(a)}`);
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });

/** A logo on a white tile, so any logo works on any brand colour. Falls back to the name. */
const Logo = ({ src, name }: { src: string | null; name: string }) => <span className="b-logo">{src ? <img src={src} alt={name} /> : <b>{name}</b>}</span>;

/** Printed co-branded proposal: three or four A4 pages. Our colours lead; theirs marks their roof and runs along every page. */
export default function Brochure({ us, p, lead, date }: { us: OurBrand; p: Proposal; lead: BrochureLead; date: string }) {
  const client = p.client_name || 'Your company';
  const primary = us.primary_color, onPrimary = inkOn(primary);
  const accent = visibleOn(us.accent_color, primary);
  const contact = [us.phone, us.email, us.website, us.address].filter((x): x is string => !!x);
  const theirs = p.client_color || us.accent_color;
  const yieldKwh = p.yield_kwh || DEFAULT_YIELD;
  const r = calculate({ kwp: p.kwp, pricePerKwp: p.price_per_kwp, tariff: p.tariff, yieldKwh });
  const cover = lead.geo && outlinePath(lead.geo, 560, 400);
  const plan = lead.geo && outlinePath(lead.geo, 640, 340);
  const pInk = visibleOn(primary, '#ffffff', 4.5);
  const vars = {
    '--p': primary, '--on-p': onPrimary, '--a': accent, '--c': theirs,
    '--c-line': contrast(theirs, '#ffffff') >= 1.6 ? theirs : pInk, '--c-dark': visibleOn(theirs, primary, 1.6), '--p-ink': pInk,
  } as CSSProperties;

  const Page = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
    <section className="b-page">
      <header className="b-head"><Logo src={us.logo} name={us.company_name} /><Logo src={p.client_logo} name={client} /></header>
      <h2>{title}</h2>
      {children}
      <footer className="b-foot"><span>{us.company_name} for {client}</span><span>{n}</span></footer>
    </section>
  );

  return (
    <div className="brochure" style={vars}>
      <section className="b-page b-cover">
        <div className="b-logos"><Logo src={us.logo} name={us.company_name} /><Logo src={p.client_logo} name={client} /></div>
        {cover
          ? <svg className="b-hero" viewBox="-10 -10 580 420" role="img" aria-label={`Outline of the building at ${client}`}><path d={cover.d} fillRule="evenodd" /></svg>
          : <div className="b-hero b-hero-plain" />}
        <div className="b-title">
          <h1>Rooftop solar for <em>{client}</em></h1>
          <p>{p.contact_name ? `Prepared for ${p.contact_name} by ` : 'Prepared by '}{us.company_name}, {day(date)}</p>
          {p.valid_until && <p>Valid until {day(p.valid_until)}</p>}
        </div>
      </section>

      <Page n={2} title="Your roof">
        {p.note && <p className="b-note">{p.note}</p>}
        <div className="b-roof">
          {plan && lead.geo ? (
            <figure>
              <svg viewBox="-10 -10 660 385" role="img" aria-label="Building outline, north up">
                <path d={plan.d} fillRule="evenodd" />
                <g transform="translate(0 362)"><line x1="0" x2={20 / plan.metres} y1="0" y2="0" /><text x={20 / plan.metres + 8} y="4">20 m, north is up</text></g>
              </svg>
              <figcaption>Building outline detected from satellite imagery. The usable area is confirmed on site.</figcaption>
            </figure>) : null}
          <dl>
            {lead.address && <div><dt>Site</dt><dd>{tidyAddress(lead.address)}</dd></div>}
            {lead.activity && <div><dt>Activity</dt><dd>{lead.activity}</dd></div>}
            {lead.roofSqft ? <div><dt>Building footprint</dt><dd>{num(lead.roofSqft)} sq ft</dd></div> : null}
            <div><dt>Proposed system</dt><dd>{p.kwp ? `${num(p.kwp)} kWp` : 'Sized after the site survey'}</dd></div>
          </dl>
        </div>
        {lead.shared && <p className="b-small">Other businesses are listed in this building. The roof area available to {client} is confirmed at the site survey.</p>}
        <p className="b-small">{p.kwp
          ? 'System size is a planning estimate. Shading, roof condition, structure and sanctioned load can change it.'
          : 'Yearly production, price and savings follow once the site survey confirms the system size.'}</p>
      </Page>

      {r.kwhYear && <Page n={3} title="What it would produce">
          <div className="b-figs">
            <div><b>{num(r.kwhYear)}</b><span>kWh in the first year</span></div>
            <div><b>{num(r.co2Tonnes)} tonnes</b><span>CO₂ avoided in the first year</span></div>
            {r.cost && <div><b>{rupees(r.cost)}</b><span>indicative price at ₹{num(p.price_per_kwp)} per kWp, before taxes</span></div>}
            {r.savingsYear1 && <div><b>{rupees(r.savingsYear1)}</b><span>off your power bill in the first year</span></div>}
          </div>
        {r.cumulative && <Cash values={r.cumulative} payback={r.paybackYears} />}
          <p className="b-small">
            Based on {num(yieldKwh)} kWh per kWp a year{r.savingsYear1 ? `, all of it used on site in place of grid power at ₹${p.tariff} per kWh` : ''}
            {r.cumulative ? `, a flat tariff and ${(DEGRADATION * 100).toFixed(1)}% less output each year. Maintenance, finance costs and tax benefits are not included` : ''}.
            CO₂ uses the Indian grid average of {GRID_KG_PER_KWH} kg per kWh (CEA). These are estimates, not a guarantee of output.
          </p>
      </Page>}

      <Page n={r.kwhYear ? 4 : 3} title="What happens next">
        <ol className="b-steps">
          <li><b>Site survey.</b> We check the roof, structure, shading and electrical room, and read your recent power bills.</li>
          <li><b>Design and firm quote.</b> You get a panel layout, a final system size and a fixed price.</li>
          <li><b>Approvals.</b> Applications to your electricity distribution company for grid connection and metering.</li>
          <li><b>Installation.</b> Work is planned around your production hours.</li>
          <li><b>Switch-on.</b> Testing, inspection and handover of all documents.</li>
        </ol>
        <div className="b-about">
          <h3>{us.company_name}</h3>
          {us.tagline && <p><b>{us.tagline}</b></p>}
          {us.about && <p>{us.about}</p>}
          {contact.length > 0 && <p className="b-contact">{contact.map((x) => <span key={x}>{x}</span>)}</p>}
        </div>
        <p className="b-small">Company details from Udyam registration and the MCA company master (data.gov.in).{lead.geo || lead.roofSqft ? ' Building footprint from Google Open Buildings (CC BY 4.0).' : ''} This is an indicative proposal, not a contract.</p>
      </Page>
    </div>
  );
}

/** Net position per year: the investment below the line, earnings above it. */
function Cash({ values, payback }: { values: number[]; payback: number | null }) {
  const W = 640, H = 250, top = 24, bottom = 24;
  const max = Math.max(...values, 0), min = Math.min(...values, 0);
  const y = (v: number) => top + ((max - v) / (max - min)) * (H - top - bottom);
  const slot = W / values.length;
  return (
    <figure className="b-cash">
      <h3>{payback && payback <= YEARS ? `Pays for itself in about ${payback.toFixed(1)} years` : `Position over ${YEARS} years`}</h3>
      <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={`Net position after ${YEARS} years: ${rupees(values[YEARS])}`}>
        {values.map((v, i) => (
          <g key={i}>
            <rect x={i * slot + 6} width={slot - 12} y={Math.min(y(v), y(0))} height={Math.max(1, Math.abs(y(v) - y(0)))} className={v < 0 ? 'neg' : 'pos'} />
            <text x={i * slot + slot / 2} y={H + 12} textAnchor="middle">{i === 0 ? 'Start' : `Yr ${i}`}</text>
          </g>))}
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} />
        <text x={6} y={y(values[0]) + 14}>{rupees(values[0])}</text>
        <text x={W - 6} y={Math.min(y(values[YEARS]), y(0)) - 7} textAnchor="end">{rupees(values[YEARS])}</text>
      </svg>
      <figcaption>Savings so far minus the price of the system, at the end of each year.</figcaption>
    </figure>
  );
}
