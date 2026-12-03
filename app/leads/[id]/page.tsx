import Link from 'next/link';
import { notFound } from 'next/navigation';
import { lead as getLead, imagery, verifications } from '@/lib/data';
import { getViewer, canSeePincode } from '@/lib/viewer';
import { num, inr, GRADE_COLOR, isOldImagery } from '@/lib/format';
import type { Metadata } from 'next';
import { companyLinks, roofLinks } from '@/lib/verify-links';

export const metadata: Metadata = { title: 'Lead detail · SolarCircle', robots: { index: false, follow: false } };
import Satellite from '@/components/Satellite';
import PinMap from '@/components/PinMap';
import LeadBadges from '@/components/LeadBadges';
import StatusPage from '@/components/StatusPage';
import { submitVerification } from './actions';

export const dynamic = 'force-dynamic';

const VERDICT_LABEL: Record<string, string> = { has_solar: 'Already has solar', no_solar: 'No solar panels', unclear: 'Unclear' };

export default async function LeadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const id = Number((await params).id);
  const saved = (await searchParams).v;
  if (!Number.isInteger(id) || id < 0) notFound();
  const [l, v] = await Promise.all([getLead(id), getViewer()]);
  if (!l) notFound();
  const subscriber = canSeePincode(v, l.pincode);
  if (!subscriber) return (
    <StatusPage code="LOCKED · SUBSCRIBERS ONLY" title="This lead is locked"
      body={v.userId
        ? `Your account has no seat on pincode ${l.pincode} yet. Reserve the territory to unlock it.`
        : 'Leads are visible to subscribed accounts only. Sign in, or reserve the territory.'}
      actions={v.userId
        ? [{ href: `/p/${l.pincode}#reserve`, label: 'Reserve the territory', primary: true }]
        : [{ href: '/login', label: 'Sign in', primary: true }, { href: `/p/${l.pincode}#reserve`, label: `Reserve ${l.pincode}` }]} />);
  const [img, checks] = await Promise.all([
    l.roof_id != null ? imagery(l.roof_id) : Promise.resolve([]),
    subscriber ? verifications(l.lead_id) : Promise.resolve([]),
  ]);
  const title = l.enterprise_name || 'Name not on Udyam';
  const coLinks = companyLinks({ enterprise_name: l.enterprise_name, mca_cin: l.mca_cin, pincode: l.pincode, address: l.address });
  const mapLinks = l.roof_lat != null && l.roof_lng != null ? roofLinks(l.roof_lat, l.roof_lng) : [];
  return (
    <main className="wrap band">
      <p><Link href={`/p/${l.pincode}`}>← {l.pincode} · {l.corporation}</Link></p>
      <h1 style={{ fontSize: 'clamp(28px,3.6vw,40px)' }}>{title}</h1>
      <p className="note">{l.address}</p>
      <p><LeadBadges l={l} /></p>
      <div className="metrics">
        <div><b>{l.verified_grade}</b><span>verified grade (score {num(l.verified_score)})</span></div>
        <div><b>{l.roof_sqft ? num(l.roof_sqft) : '–'}</b><span>roof sq ft</span></div>
        <div><b>{l.planning_kwp ? num(l.planning_kwp) : '–'}</b><span>planning kWp</span></div>
        <div><b>{l.kwh_ac_year_est ? num(l.kwh_ac_year_est) : '–'}</b><span>kWh a year (Google Solar)</span></div>
        <div><b>{l.solar_imagery || '–'}</b><span>roof imagery date{isOldImagery(l.solar_imagery) ? ', recheck' : ''}</span></div>
      </div>
      {l.roof_lat && l.roof_lng ? (
        <div className="two">
          <div><h2 style={{ fontSize: 22, marginBottom: 10 }}>Satellite view</h2><Satellite lat={l.roof_lat} lng={l.roof_lng} title={title} /></div>
          <div><h2 style={{ fontSize: 22, marginBottom: 10 }}>Location</h2>
            <PinMap height={380} points={[{ id: 'x', lat: l.roof_lat, lng: l.roof_lng, color: GRADE_COLOR[l.satellite_grade || ''] || '#1747d1', radius: 10, label: title, sub: `${num(l.roof_sqft)} sq ft roof` }]} />
            <p className="note">Roof matched: {l.roof_how}{l.roof_distance_m != null ? `, ${l.roof_distance_m} m from the Google listing` : ''}.</p></div>
        </div>) : <p className="note">No roof over 10,000 sq ft matched to this lead yet.</p>}
      <div className="two" style={{ marginTop: 24 }}>
        <section className="panel"><h2>Company</h2><dl className="kv">
          <dt>Activity</dt><dd>{l.activity} (NIC {l.nic_code})</dd>
          <dt>Udyam registered</dt><dd>{l.udyam_registered_on || '–'}</dd>
          <dt>MCA</dt><dd>{l.mca_cin ? `${l.mca_status} · ${l.mca_cin}` : 'Not a registered company or not matched'}</dd>
          {l.paidup_lakh != null && <><dt>Paid-up capital</dt><dd>{inr((l.paidup_lakh || 0) * 1e5)}</dd></>}
          {l.incorporated_on && <><dt>Incorporated</dt><dd>{l.incorporated_on}</dd></>}
          <dt>Industrial estate</dt><dd>{l.industrial_estate || l.roof_zone || '–'}</dd>
          <dt>Checks</dt><dd>{l.verify_level}</dd>
          {l.flags && <><dt>Flags</dt><dd>{l.flags}</dd></>}
          <dt>More data</dt><dd>{coLinks.map((a) => <span key={a.href} style={{ display: 'block' }}><a href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a>{a.note ? ` — ${a.note}` : ''}</span>)}</dd>
        </dl></section>
        <section className="panel"><h2>Roof and listing</h2><dl className="kv">
          <dt>Google Maps</dt><dd>{l.google_match || 'not checked'}{l.google_status ? ` · ${l.google_status.toLowerCase().replace('_', ' ')}` : ''}{l.google_type ? ` · ${l.google_type.replace(/_/g, ' ')}` : ''}</dd>
          <dt>Listing checked</dt><dd>{l.google_checked_on || '–'}{l.google_refresh_by ? ` (refresh by ${l.google_refresh_by})` : ''}</dd>
          <dt>Satellite review</dt><dd>{l.satellite_grade ? `${l.satellite_grade} · ${l.building_seen}${l.satellite_note ? ` · ${l.satellite_note}` : ''}` : 'Not reviewed by eye yet'}</dd>
          <dt>Existing solar</dt><dd>{l.existing_solar || 'Not checked'}</dd>
          <dt>Google Solar</dt><dd>{l.solar_roof_m2 ? `${num(l.solar_roof_m2)} m² roof, max ${l.solar_max_kwp ? num(l.solar_max_kwp) + ' kWp' : '–'}, ${num(l.sunshine_hours)} sun hours/yr` : '–'}{l.solar_note ? ` · ${l.solar_note}` : ''}</dd>
          {(l.roof_shared_by || 0) > 1 && <><dt>Roof shared</dt><dd>{l.roof_shared_by} businesses on this roof</dd></>}
          {mapLinks.length > 0 && <><dt>Current map</dt><dd>{mapLinks.map((a) => <span key={a.href} style={{ display: 'block' }}><a href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a>{a.note ? ` — ${a.note}` : ''}</span>)}<span className="note">Opens in your own account with today&apos;s imagery; tell us below what you see.</span></dd></>}
        </dl></section>
      </div>
      {img.length > 0 && <section style={{ marginTop: 24 }}><h2 style={{ fontSize: 22, marginBottom: 10 }}>Imagery behind this roof</h2>
        <div className="scroll"><table><thead><tr><th>Source</th><th>Imagery date</th><th>Date precision</th><th>Checked</th><th>Note</th></tr></thead><tbody>
          {img.map((r, i) => <tr key={i}><td>{r.view_url ? <a href={r.view_url} target="_blank" rel="noopener noreferrer">{r.source}</a> : r.source}</td><td>{r.imagery_date}</td><td>{r.date_precision}</td><td>{r.checked_on}</td><td>{r.note}</td></tr>)}
        </tbody></table></div></section>}
      {subscriber && l.roof_lat != null && l.roof_lng != null && (
        <section className="panel" style={{ marginTop: 24 }}><h2>Verify this roof — does it already have solar?</h2>
          <p className="note">Open the current map links above in your own Google/Bing account, look at the roof as it is today, and record what you see. This is a manual EPC check: it stays on your account and never changes our satellite grade — we triage it before it affects anything.</p>
          {saved === 'ok' && <p className="msg" role="status">Thanks — your check is recorded below.</p>}
          {saved === 'err' && <p className="err" role="alert">Couldn&apos;t save your check. Check the map link and try again.</p>}
          <form action={submitVerification} className="stack">
            <input type="hidden" name="lead_id" value={l.lead_id} />
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {[['has_solar', 'Already has solar panels'], ['no_solar', 'No solar panels'], ['unclear', 'Unclear / cannot tell']].map(([val, label]) => (
                <label key={val} style={{ fontWeight: 400, display: 'flex', gap: 6, alignItems: 'center' }}><input type="radio" name="verdict" value={val} required style={{ minHeight: 0 }} />{label}</label>))}
            </div>
            <label htmlFor="seen">Imagery month you saw (YYYY-MM, if shown)</label>
            <input id="seen" name="imagery_seen_on" placeholder="2026-11" pattern="\d{4}-\d{2}" />
            <label htmlFor="mlink">Map link you opened (optional — paste the URL)</label>
            <input id="mlink" name="map_link" type="url" placeholder="https://…" />
            <label htmlFor="vnote">Note (optional)</label>
            <input id="vnote" name="note" maxLength={1000} placeholder="e.g. blue panel rows across the south block" />
            <button className="btn primary" style={{ justifySelf: 'start' }}>Save my check</button>
          </form>
          {checks.length > 0 && <div className="scroll" style={{ marginTop: 16 }}><table><thead><tr><th>When</th><th>Verdict</th><th>Seen</th><th>By</th><th>Note</th></tr></thead><tbody>
            {checks.map((c) => <tr key={c.id}>
              <td>{new Date(c.created_at).toLocaleDateString('en-IN')}</td>
              <td>{VERDICT_LABEL[c.verdict] || c.verdict}</td>
              <td>{c.imagery_seen_on || '–'}</td>
              <td>{c.map_link ? <a href={c.map_link} target="_blank" rel="noopener noreferrer">{c.checked_by_org || c.checked_by_email || 'EPC check'}</a> : (c.checked_by_org || c.checked_by_email || '–')}</td>
              <td>{c.note || '–'}</td>
            </tr>)}
          </tbody></table></div>}
        </section>)}
      <p className="note">Listing status from Google Maps Platform. Roof figures from Google Open Buildings and the Google Solar API.</p>
    </main>
  );
}
