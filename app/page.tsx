import Explorer, { type PinRow } from '@/components/Explorer';
import { allPincodes } from '@/lib/data';
import { getViewer } from '@/lib/viewer';
import { mwp, num } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [stats, v] = await Promise.all([allPincodes(), getViewer()]);
  const sellable = stats.filter((s) => s.price_exclusive);
  const t = sellable.reduce((a, s) => ({ leads: a.leads + s.va + s.vb, kwp: a.kwp + s.planning_kwp, closed: a.closed + s.closed_removed }), { leads: 0, kwp: 0, closed: 0 });
  const rows: PinRow[] = sellable.map((s) => ({ pincode: s.pincode, corporation: s.corporation, post_offices: s.post_offices, lat: s.lat, lng: s.lng, tier: s.tier,
    price_exclusive: s.price_exclusive, price_shared: s.price_shared, va: s.va, vb: s.vb, planning_kwp: s.planning_kwp, prime_good_roofs: s.prime_good_roofs, owned: v.pincodes.has(s.pincode) }));
  return (
    <main>
      <section className="top band"><div className="wrap">
        <h1>Tamil Nadu rooftop solar territories, verified roof by roof</h1>
        <p>Subscribe to a pincode and get its factory rooftops, each one checked against the company register, Google Maps and satellite roof data, priced by the solar project value it holds.</p>
        <div className="figs">
          <div><div className="fig-n">{num(t.leads)}</div><div className="fig-l">verified leads ready to sell</div></div>
          <div><div className="fig-n">{mwp(t.kwp)} MWp</div><div className="fig-l">on roofs matched to confirmed factories</div></div>
          <div><div className="fig-n">{num(sellable.length)}</div><div className="fig-l">pincode territories, 25 corporations</div></div>
          <div><div className="fig-n">{num(t.closed)}</div><div className="fig-l">closed companies already removed</div></div>
        </div>
      </div></section>
      <section className="band"><div className="wrap"><Explorer rows={rows} /></div></section>
    </main>
  );
}
