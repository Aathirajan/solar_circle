import { DEFAULT_YIELD, yearlyKwh } from '@/lib/proposal-pure';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pincode as getPin, pincodeLeads, pincodeRoofs } from '@/lib/data';
import { canSeePincode } from '@/lib/viewer';
import { crmViewer } from '@/lib/workspace';
import { crmMe, loadWork, phonesFor } from '@/lib/work-leads';
import { loginHref } from '@/lib/next-path';
import { OTHER_SITE_KM, kmBetween, tidyAddress } from '@/lib/territory';
import { mwp, gwh, num, GRADE_COLOR } from '@/lib/format';
import PinMap from '@/components/PinMap';
import ReserveForm from '@/components/ReserveForm';
import LeadBadges from '@/components/LeadBadges';
import LeadActions from '@/app/crm/_components/work/LeadActions';
import { actLead } from '@/app/crm/_components/work/LeadList';
import { db } from '@/lib/supabase/admin';
import { enqueue } from '@/app/admin/pipeline-actions';
import { isTrial, liveFilter } from '@/lib/seats-pure';
import { STAGE_LABEL } from '@/lib/pipeline-stages';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ pincode: string }> }): Promise<Metadata> {
  const { pincode } = await params;
  if (!/^\d{6}$/.test(pincode)) return { title: 'Territory not found · SolarCircle' };
  const p = await getPin(pincode).catch(() => null);
  if (!p) return { title: 'Territory not found · SolarCircle' };
  const n = (p.va || 0) + (p.vb || 0);
  return {
    title: `${p.pincode} · ${p.corporation} — ${n} verified rooftop solar leads · SolarCircle`,
    description: `Subscribe to pincode ${p.pincode} (${p.corporation}): ${n} verified C&I rooftop solar leads, ${p.roofs_10k} roofs over 10,000 sq ft.`,
  };
}

export default async function PincodePage({ params }: { params: Promise<{ pincode: string }> }) {
  const { pincode } = await params;
  if (!/^\d{6}$/.test(pincode)) notFound();
  const [p, v] = await Promise.all([getPin(pincode), crmViewer()]);
  if (!p) notFound();
  const full = canSeePincode(v, pincode);
  // Row-level lead data is subscriber-only: anonymous and non-subscribed visitors
  // get aggregates, prices and the reserve path, but no lead rows at all.
  const [leads, roofs] = await Promise.all([full ? pincodeLeads(pincode, 500) : Promise.resolve([]), pincodeRoofs(pincode)]);
  // Status and numbers for the same rows. If this read fails the list still shows, without the buttons.
  const work = full && v.userId ? await (async () => {
    const list = await loadWork(v, pincode);
    const [me, phones] = await Promise.all([crmMe(v.userId!, v.orgId), phonesFor(v, list)]);
    return { me, phones, byLead: new Map(list.map((l) => [l.facilityId, l])) };
  })().catch((e: unknown) => { console.error(`pincode status failed: ${e instanceof Error ? e.message : e}`); return null; }) : null;
  const lastJob = v.isAdmin ? (await db().from('pipeline_queue').select('id, status, stage, finished_at, updated_at').eq('pincode', pincode).order('created_at', { ascending: false }).limit(1)).data?.[0] : null;
  const { data: seats } = await db().from('subscriptions').select('seat, org_id, price_monthly, ends_on').eq('pincode', pincode).eq('status', 'active').or(liveFilter());
  const mine = v.orgId ? (seats || []).find((x) => x.org_id === v.orgId) : undefined;
  const trial = !!mine && isTrial(mine);
  const exclusiveTaken = (seats || []).some((x) => x.seat === 'exclusive');
  const sharedTaken = (seats || []).filter((x) => x.seat === 'shared').length;
  const matched = leads.filter((l) => l.roof_lat && l.roof_lng);
  // Another site of the company, in another town: listed, but kept off this map so it stays on the territory.
  const elsewhere = new Set(matched.filter((l) => (kmBetween(p, { lat: l.roof_lat, lng: l.roof_lng }) ?? 0) > OTHER_SITE_KM).map((l) => l.lead_id));
  const leadPoints = matched.filter((l) => !elsewhere.has(l.lead_id)).map((l) => ({
    id: 'l' + l.lead_id, lat: l.roof_lat!, lng: l.roof_lng!, color: GRADE_COLOR[l.satellite_grade || ''] || '#6A8578', radius: 7 + Math.min(10, Math.sqrt((l.planning_kwp || 0) / 40)),
    label: l.enterprise_name || 'Lead', sub: `${num(l.roof_sqft)} sq ft · ${num(l.planning_kwp)} kWp`, href: `/leads/${l.lead_id}` }));
  const roofPoints = roofs.map((r) => ({ id: 'r' + r.roof_id, lat: r.lat, lng: r.lng, color: '#9aa3b5', radius: 3 + Math.min(6, Math.sqrt(r.area_sqft / 20000) * 3),
    label: `Roof ${num(r.area_sqft)} sq ft`, sub: 'Building over 10,000 sq ft (Open Buildings)' }));
  // [value, label, estimate?] — estimates get the dashed EST mark so they never read as measurements.
  const metrics: [string, string, boolean?][] = [[num(p.manufacturers), 'manufacturers registered'], [num(p.va + p.vb), `verified leads (VA ${num(p.va)})`], [num(p.mca_active), 'active on MCA register'],
    [num(p.google_open), 'open on Google Maps'], [num(p.roofs_10k), 'roofs ≥10,000 sq ft matched'], [`${mwp(p.planning_kwp)} MWp`, 'planning capacity', true],
    [`${gwh(yearlyKwh(p.planning_kwp) ?? 0)} GWh`, 'yearly solar energy', true], [num(p.closed_removed), 'closed companies removed']];
  const full_up = exclusiveTaken || sharedTaken >= 3;
  const seatNote = full && !v.isAdmin ? mine?.ends_on ? `Your ${trial ? 'free trial' : 'seat'} runs until ${new Date(mine.ends_on).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' })}.` : 'Your seat is active.' : full_up ? 'Fully booked right now. Reserve to join the waitlist.' : sharedTaken > 0 ? 'Limited availability. Reserve soon.' : 'Available now.';
  return (
    <main className="wrap band">
      <p className="crumb"><Link href="/">Territories</Link> / {p.pincode}</p>
      <div className="packhead">
        <div>
          <h1>{p.pincode} · {p.corporation} <span className={`tier t-${p.tier}`}>{p.tier}</span>{full && !v.isAdmin && <span className="tier t-own">{trial ? 'Free trial' : 'Subscribed'}</span>}</h1>
          <p className="note" style={{ margin: '8px 0 0' }}>{p.post_offices}</p>
        </div>
        <div className="buy">
          <div className="bigprice alt">Priced per pincode, per month</div>
          <p className="offer-note" style={{ margin: 0 }}>Every verified lead in {p.pincode}</p>
          <p className="note" style={{ margin: 0 }}>{seatNote}</p>
          {!full && <a className="btn primary" href="#reserve">Reserve territory</a>}
          {mine?.ends_on && <Link className={trial ? 'btn primary' : 'btn'} href={`/pay/${p.pincode}`}>{trial ? 'Keep this pincode' : 'Pay for the next month'}</Link>}
        </div>
      </div>
      <div className="metrics metrics-4">{metrics.map(([n, l, est]) => <div key={l} className={est ? 'k-est' : undefined}><b>{n}</b><span>{l}</span></div>)}</div>
      {v.isAdmin && <form action={enqueue} className="toolbar note callout" style={{ background: 'var(--panel)', borderLeftColor: 'var(--line2)' }}>
        <b style={{ color: 'var(--ink)' }}>Admin</b>
        <input type="hidden" name="pincodes" value={p.pincode} />
        <button className="btn small">Refresh this pincode</button>
        <span>{lastJob ? `Last pipeline run #${lastJob.id}: ${lastJob.status}${lastJob.status === 'done' ? ` on ${new Date(lastJob.finished_at || lastJob.updated_at).toLocaleDateString('en-IN')}` : ` · ${STAGE_LABEL[lastJob.stage] || lastJob.stage}`}` : 'Not refreshed through the pipeline yet.'}</span>
      </form>}
      <PinMap points={[...roofPoints, ...leadPoints]} />
      <p className="note" style={{ marginTop: 8 }}>Grey: every roof over 10,000 sq ft in this pincode (Open Buildings, public data).{full && ' Coloured: your verified leads (lime prime roof, dark green good roof, red already solar, amber to recheck, grey-green not yet checked by eye).'}</p>
      {elsewhere.size > 0 && <p className="note">{elsewhere.size} {elsewhere.size === 1 ? 'lead is' : 'leads are'} not on the map: the roof we matched is over {OTHER_SITE_KM} km away, so it is probably another site of the same company.</p>}
      {full ? (<>
      <div className="sec-h"><h2>All {leads.length} verified leads</h2>
        <p className="provkey"><span><span className="tag meas">Meas</span>roof footprint, detected</span><span><span className="tag est">Est</span>kWp and kWh/yr are planning estimates</span></p></div>
      <div className="scroll"><table className="stack-t"><thead><tr><th>Lead</th><th>Grade</th><th>Activity</th><th className="n">Roof sq ft</th><th className="n">kWp est.</th><th className="n">kWh/yr est.</th><th>Checks</th><th>Call and status</th></tr></thead>
        <tbody>{leads.map((l) => (
          <tr key={l.lead_id}>
            <td data-l="Lead"><><Link href={`/leads/${l.lead_id}`}><b>{l.enterprise_name || 'Name not on Udyam'}</b></Link><span className="sub" style={{ whiteSpace: 'normal' }}>{l.address && tidyAddress(l.address)}</span>{elsewhere.has(l.lead_id) && <span className="badge warn">Roof is at another site</span>}</></td>
            <td data-l="Grade">{l.verified_grade}</td><td data-l="Activity">{l.activity}</td>
            <td className="n" data-l="Roof sq ft">{l.roof_sqft ? num(l.roof_sqft) : '–'}</td><td className="n" data-l="kWp">{l.planning_kwp ? num(l.planning_kwp) : '–'}</td>
            <td className="n" data-l="kWh/yr">{l.planning_kwp ? num(yearlyKwh(l.planning_kwp)) : '–'}</td><td data-l="Checks"><LeadBadges l={l} /></td><td data-l="Status">{(() => { const w = work?.byLead.get(l.lead_id); return w && work ? <LeadActions lead={actLead(w)} phones={work.phones.get(w.key) ?? []} me={work.me} href={`/leads/${l.lead_id}`} /> : <Link href={`/leads/${l.lead_id}`}>Open</Link>; })()}</td>
          </tr>))}
          {!leads.length && <tr className="empty-row"><td colSpan={8}>No verified leads in this pincode yet.</td></tr>}</tbody></table></div>
      </>) : null}
      <p className="note">kWp is the lower of our roof estimate and Google Solar&apos;s maximum layout; kWh/yr assumes {num(DEFAULT_YIELD)} units a year from each kWp. Panels installed after the satellite photo was taken will not show, so ask on your first call.</p>
      {!full && <section id="reserve" className="two panel" style={{ marginTop: 28 }}>
        <div><h2>Reserve {p.pincode} to see its leads</h2><p>You get every verified lead in this pincode, with roof data, capacity estimates and company checks. Leave your details and we will call you with the price.</p>
          {v.userId ? <p className="note">You are signed in, but your account has no seat on {p.pincode} yet.</p>
            : <p className="note">Already have a seat? <Link href={loginHref(`/p/${p.pincode}`)}>Sign in</Link> to see every lead.</p>}</div>
        <ReserveForm pincode={p.pincode} />
      </section>}
    </main>
  );
}
