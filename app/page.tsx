import Explorer, { type PinRow } from '@/components/Explorer';
import BrandIcon from '@/components/BrandIcon';
import SampleLeadCard from '@/components/landing/SampleLeadCard';
import { CheckList, FaqSection, HowSteps } from '@/components/landing/Sections';
import { allPincodes, dataRefreshedOn, sampleLead } from '@/lib/data';
import { getViewer } from '@/lib/viewer';
import { mwp, num } from '@/lib/format';
import { monthYear, regionOf } from '@/lib/territory';
import { SALES_PHONE, SALES_WHATSAPP, hasRealNumber, telHref, waHref } from '@/lib/contact';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [stats, v, sample, refreshed] = await Promise.all([allPincodes(), getViewer(), sampleLead().catch(() => null), dataRefreshedOn().catch(() => null)]);
  const sellable = stats.filter((s) => s.price_exclusive);
  const t = sellable.reduce((a, s) => ({ leads: a.leads + s.va + s.vb, kwp: a.kwp + s.planning_kwp, closed: a.closed + s.closed_removed }), { leads: 0, kwp: 0, closed: 0 });
  const regions = new Set(sellable.map((s) => regionOf(s.corporation))).size;
  // `rank` keeps the server's opportunity order (allPincodes sorts by value) without sending internal list prices to the browser.
  const rows: PinRow[] = sellable.map((s, i) => ({ pincode: s.pincode, corporation: s.corporation, post_offices: s.post_offices, lat: s.lat, lng: s.lng, tier: s.tier,
    rank: i, va: s.va, vb: s.vb, planning_kwp: s.planning_kwp, prime_good_roofs: s.prime_good_roofs, owned: v.pincodes.has(s.pincode) }));
  const included = ['Every verified lead in the pincode', 'Roof size and capacity estimates', 'Company checks, and contact details where we have them', 'The CRM to track every call'];
  const refreshedLabel = monthYear(refreshed);
  return (
    <main className="home">
      <section className="top hero"><div className="wrap hero-in">
        <div className="hero-grid">
          <div className="hero-text">
            {/* TODO(owner): a pincode is a shared seat (max 3 EPCs), so no "One EPC per pincode" badge here. */}
            <h1>Verified factory rooftop leads for solar EPCs</h1>
            <p className="lede">We checked {num(t.leads)} factories across {num(sellable.length)} Tamil Nadu pincodes against the company register, Google Maps and satellite roof data. Your team calls open businesses with roofs big enough to quote.</p>
            <div className="hero-cta">
              <a className="btn primary big" href="#territories">Claim my pincode</a>
              <a className="btn ghost-dark big" href="#how">See how it works</a>
            </div>
          </div>
          {sample && <SampleLeadCard l={sample} />}
        </div>
        <div className="figs" aria-label="Coverage">
          <div><div className="fig-n">{num(t.leads)}</div><div className="fig-l">factories verified</div></div>
          <div><div className="fig-n">{mwp(t.kwp)} MWp</div><div className="fig-l">estimated rooftop capacity</div></div>
          <div><div className="fig-n">{num(sellable.length)}</div><div className="fig-l">pincodes in {num(regions)} cities and regions</div></div>
          <div><div className="fig-n">{num(t.closed)}</div><div className="fig-l">closed companies removed</div></div>
        </div>
      </div></section>

      <section id="territories" className="band anchor"><div className="wrap">
        <div className="sec-intro"><h2>Pincodes you can claim</h2>
          <p>Each circle is a pincode. A bigger circle means more verified rooftop capacity.{refreshedLabel && ` Data refreshed ${refreshedLabel}.`}</p></div>
        <Explorer rows={rows} />
      </div></section>

      <section className="band alt"><div className="wrap duo">
        <div className="sec-intro"><h2>What we check before you call</h2>
          <p>Bought lists go stale and say nothing about the roof. We check each lead on three points.</p></div>
        <CheckList />
      </div></section>

      <section id="how" className="band anchor"><div className="wrap duo">
        <div>
          <div className="sec-intro"><h2>From pincode to site visit</h2></div>
          <HowSteps />
        </div>
        <div id="pricing" className="plans anchor">
          <h3>What a pincode includes</h3>
          <ul>{included.map((item) => <li key={item}><BrandIcon name="check" size={18} />{item}</li>)}</ul>
          <p>Priced per pincode, per month. We call you with the price.</p>
          <a className="btn primary big" href="#territories">Claim my pincode</a>
        </div>
      </div></section>

      <section className="band alt"><div className="wrap duo">
        <div className="sec-intro"><h2>Questions before you claim</h2></div>
        <div><FaqSection />
          <p className="note how-note">Capacity figures are planning estimates from satellite data; confirm every roof on site. Panels installed after the satellite photo was taken will not show, so ask on your first call.</p></div>
      </div></section>

      <section className="cta-band"><div className="wrap cta-in">
        <div><h2>Claim the pincodes you already work in</h2>
          <p>Reserve in two minutes. We call you with the price and set it up.</p></div>
        <div className="hero-cta">
          <a className="btn primary big" href="#territories">Claim my pincode</a>
          {hasRealNumber(SALES_WHATSAPP) && <a className="btn ghost-dark big" href={waHref(SALES_WHATSAPP)} target="_blank" rel="noopener noreferrer"><BrandIcon name="message" size={18} />Chat on WhatsApp</a>}
          {hasRealNumber(SALES_PHONE) && <a className="btn ghost-dark big" href={telHref(SALES_PHONE)}><BrandIcon name="phone" size={18} />{SALES_PHONE}</a>}
        </div>
      </div></section>
    </main>
  );
}
