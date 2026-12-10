import Explorer, { type PinRow } from '@/components/Explorer';
import BrandIcon from '@/components/BrandIcon';
import SampleLeadCard from '@/components/landing/SampleLeadCard';
import { FaqSection, HowStrip, PainCards } from '@/components/landing/Sections';
import { allPincodes, dataRefreshedOn, sampleLead } from '@/lib/data';
import { getViewer } from '@/lib/viewer';
import { inr, mwp, num } from '@/lib/format';
import { OFFER_LABEL, OFFER_MONTHLY } from '@/lib/offer';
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
  const plans: [string, number][] = [['Platinum', OFFER_MONTHLY.Platinum], ['Gold', OFFER_MONTHLY.Gold], ['Silver & Bronze', OFFER_MONTHLY.Silver]];
  const refreshedLabel = monthYear(refreshed);
  return (
    <main>
      <section className="top hero"><div className="wrap hero-grid">
        <div>
          <p className="eyebrow">For solar EPCs · Tamil Nadu C&amp;I rooftops</p>
          {/* TODO(owner): the expo plan is shared (max 3 EPCs per pincode), so no "One EPC per pincode" badge here. */}
          <h1>Stop cold-calling. Start with <em>rooftops worth the visit.</em></h1>
          <p className="lede">We have checked {num(t.leads)} factories across {num(sellable.length)} Tamil Nadu pincodes against the company register, Google Maps and satellite roof data. Your sales team calls open businesses with big roofs, sized and ready to quote.</p>
          <div className="hero-cta">
            <a className="btn primary big" href="#territories">Claim my pincode</a>
            <a className="btn ghost-dark big" href="#how">How it works</a>
          </div>
        </div>
        <a id="pricing" className="plans anchor" href="#territories" aria-label={`${OFFER_LABEL} pricing. Choose a pincode on the map`}>
          <span className="plans-h"><span className="offer">{OFFER_LABEL}</span> One pincode, every verified lead</span>
          {plans.map(([tier, n]) => (
            <span key={tier} className="plan"><span className="plan-t">{tier}</span><b className="num">{inr(n)}<small>/month</small></b></span>))}
          <span className="plans-f">Roof data, capacity estimates and the CRM included. Priced per pincode, per month.</span>
          <span className="btn plans-btn">Claim my pincode <BrandIcon name="arrow" size={16} /></span>
        </a>
      </div>
        <div className="wrap">
          <div className="figs" aria-label="Coverage">
            <div><div className="fig-n">{num(t.leads)}</div><div className="fig-l">factories verified</div></div>
            <div><div className="fig-n">{mwp(t.kwp)} MWp</div><div className="fig-l">rooftop solar capacity mapped <span className="tag est">Est</span></div></div>
            <div><div className="fig-n">{num(sellable.length)}</div><div className="fig-l">pincodes across {num(regions)} cities and regions</div></div>
            <div><div className="fig-n">{num(t.closed)}</div><div className="fig-l">closed companies filtered out for you</div></div>
          </div>
          {refreshedLabel && <p className="trust">Data refreshed {refreshedLabel} · latest business checks against Google Maps</p>}
        </div>
      </section>

      <section id="territories" className="band anchor"><div className="wrap">
        <div className="sec-intro"><p className="eyebrow">Territories</p><h2>Where are your next projects?</h2>
          <p>Every circle is a pincode: the bigger the circle, the more verified rooftop capacity inside. Pick one to see its leads and price.</p></div>
        <Explorer rows={rows} />
      </div></section>

      {sample && <section className="band alt"><div className="wrap sample-grid">
        <div className="sec-intro"><p className="eyebrow">What a lead looks like</p><h2>Every lead arrives with the homework done</h2>
          <p>A real lead from our data, with the company hidden. Every lead in a pincode you claim comes like this, plus its full name, address and map pin.</p>
          <a className="btn primary" href="#territories">Claim my pincode</a></div>
        <SampleLeadCard l={sample} />
      </div></section>}

      <section className="band"><div className="wrap">
        <div className="sec-intro"><p className="eyebrow">Why bought lead lists fail</p><h2>Three ways a lead list wastes a sales week</h2></div>
        <PainCards />
      </div></section>

      <section id="how" className="band alt anchor"><div className="wrap">
        <div className="sec-intro"><p className="eyebrow">How it works</p><h2>From pincode to site visit in three steps</h2></div>
        <HowStrip />
        <p className="note how-note">Capacity figures are planning estimates from satellite data; confirm every roof on site. Panels installed after the imagery date will not show, which is why top leads are phone-checked before hand-over.</p>
      </div></section>

      <section className="band"><div className="wrap narrow">
        <div className="sec-intro"><p className="eyebrow">Questions</p><h2>Before you claim a pincode</h2></div>
        <FaqSection />
      </div></section>

      <section className="cta-band"><div className="wrap cta-in">
        <div><h2>Turn your home pincodes into a <em>sales pipeline</em></h2>
          <p>{OFFER_LABEL} from {inr(OFFER_MONTHLY.Silver)}/month. Reserve in two minutes and we will call you to set it up.</p></div>
        <div className="hero-cta">
          <a className="btn primary big" href="#territories">Claim my pincode</a>
          {hasRealNumber(SALES_WHATSAPP) && <a className="btn ghost-dark big" href={waHref(SALES_WHATSAPP)} target="_blank" rel="noopener noreferrer"><BrandIcon name="message" size={18} />Chat on WhatsApp</a>}
          {hasRealNumber(SALES_PHONE) && <a className="btn ghost-dark big" href={telHref(SALES_PHONE)}><BrandIcon name="phone" size={18} />{SALES_PHONE}</a>}
        </div>
      </div></section>
    </main>
  );
}
