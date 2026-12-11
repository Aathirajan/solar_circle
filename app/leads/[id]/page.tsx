import Link from 'next/link';
import { notFound } from 'next/navigation';
import { lead as getLead, imagery, verifications, roofFootprint } from '@/lib/data';
import { SQFT_PER_M2 } from '@/lib/footprint-geo';
import { getViewer, canSeePincode } from '@/lib/viewer';
import { num, inr, GRADE_COLOR, isOldImagery } from '@/lib/format';
import type { Metadata } from 'next';
import { companyLinks, roofLinks } from '@/lib/verify-links';
import { placeContact } from '@/lib/place-contact';
import { phoneHref } from '@/lib/place-contact-pure';

export const metadata: Metadata = { title: 'Lead detail · SolarCircle', robots: { index: false, follow: false } };
import Satellite from '@/components/Satellite';
import PinMap from '@/components/PinMap';
import LeadBadges from '@/components/LeadBadges';
import StatusPage from '@/components/StatusPage';
import SaveOpportunityButton from '@/app/crm/_components/save/SaveOpportunityButton';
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
    <StatusPage code="Locked · subscribers only" title="This lead is locked"
      body={v.userId
        ? `Your account has no seat on pincode ${l.pincode} yet. Reserve the territory to unlock it.`
        : 'Leads are visible to subscribed accounts only. Sign in, or reserve the territory.'}
      actions={v.userId
        ? [{ href: `/p/${l.pincode}#reserve`, label: 'Reserve the territory', primary: true }]
        : [{ href: '/login', label: 'Sign in', primary: true }, { href: `/p/${l.pincode}#reserve`, label: `Reserve ${l.pincode}` }]} />);
  const [img, checks, fp, contact] = await Promise.all([
    l.roof_id != null ? imagery(l.roof_id) : Promise.resolve([]),
    subscriber ? verifications(l.lead_id) : Promise.resolve([]),
    l.roof_id != null ? roofFootprint(l.roof_id) : Promise.resolve(null),
    placeContact(l.place_id),
  ]);
  const title = l.enterprise_name || 'Name not on Udyam';
  const coLinks = companyLinks({ enterprise_name: l.enterprise_name, mca_cin: l.mca_cin, pincode: l.pincode, address: l.address });
  const mapLinks = l.roof_lat != null && l.roof_lng != null ? roofLinks(l.roof_lat, l.roof_lng) : [];
  const est = (n?: number | null) => (n ? num(n) : '–');
  // Next step: derived only from what is already on record — never invented.
  const next = l.satellite_grade === 'Already solar'
    ? { tone: 'warn', text: 'Satellite review shows existing solar on this roof. Confirm on the current map before calling; it may only suit an expansion.' }
    : l.satellite_grade === 'Not a target'
      ? { tone: 'warn', text: 'Satellite review marked this roof as not a target. Check the reason under Roof and listing before spending time on it.' }
      : !l.existing_solar && l.roof_lat != null
        ? { tone: 'do', text: 'Check the current map for existing panels and record what you see below, then save it to your CRM and call.' }
        : { tone: 'do', text: 'Save it to your CRM, assign an owner and book the first call.' };
  return (
    <main className="wrap band">
      <p className="crumb"><Link href="/">Territories</Link> / <Link href={`/p/${l.pincode}`}>{l.pincode} · {l.corporation}</Link> / Lead</p>
      <div className="pagehead">
        <div>
          <p className="eyebrow">{[l.activity, l.industrial_estate || l.roof_zone].filter(Boolean).join(' · ') || 'Verified facility lead'}</p>
          <h1>{title}</h1>
          <p className="lede">{l.address}</p>
          <div style={{ marginTop: 12 }}><LeadBadges l={l} /></div>
        </div>
        <div className="actions"><SaveOpportunityButton orgId={v.orgId} facilityLeadId={l.lead_id} assignedTo={v.userId} /></div>
      </div>

      <section className="panel contact" aria-label="Company contact">
        <h2>Contact</h2>
        <dl className="kv">
          {contact?.contact.phone && <><dt>Phone</dt><dd><a href={phoneHref(contact.contact.phoneIntl || contact.contact.phone)}><b>{contact.contact.phone}</b></a></dd></>}
          {contact?.contact.website && <><dt>Website</dt><dd><a href={contact.contact.website} target="_blank" rel="noopener noreferrer">{contact.contact.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></dd></>}
          <dt>Address</dt><dd>{l.address || '–'}</dd>
          {contact ? <><dt>Google Maps</dt><dd><a href={contact.contact.mapsUrl} target="_blank" rel="noopener noreferrer">Open the business listing</a>{!contact.live && ' (shows its phone number and opening hours)'}</dd></>
            : <><dt>Phone</dt><dd>Not found on Google Maps. Use the company look-ups under Company below.</dd></>}
        </dl>
        {contact?.live && !contact.contact.phone && <p className="note">This Google listing has no phone number.</p>}
        {contact && l.google_match && !l.google_match.startsWith('found') && <p className="note">The Google listing is a possible match only; confirm the name before calling.</p>}
        {contact?.live && <p className="note">Phone and website from Google Maps, fetched live. Not stored by SolarCircle.</p>}
      </section>

      <div className="split">
        <div>
          <p className="provkey"><span><span className="tag meas">Meas</span>recorded</span><span><span className="tag det">Det</span>detected by a model from imagery</span><span><span className="tag est">Est</span>planning estimate, not a measurement</span></p>
          <div className="metrics" style={{ marginTop: 0 }}>
            <div><b>{l.verified_grade}</b><span>verified grade (score {num(l.verified_score)})</span></div>
            <div className="k-det"><b>{l.roof_sqft ? num(l.roof_sqft) : '–'}</b><span>building footprint, sq ft</span></div>
            <div><b>{l.solar_imagery || '–'}</b><span>roof imagery date{isOldImagery(l.solar_imagery) ? ', recheck' : ''}</span></div>
            <div className="k-est"><b>{est(l.planning_kwp)}</b><span>planning kWp</span></div>
            <div className="k-est"><b>{est(l.kwh_ac_year_est)}</b><span>kWh a year (Google Solar model)</span></div>
          </div>
        </div>
        <aside className={next.tone === 'warn' ? 'callout' : 'panel'} aria-label="Suggested next step">
          <p className="eyebrow" style={{ color: next.tone === 'warn' ? 'var(--warn)' : undefined }}>Next step</p>
          <p style={{ margin: 0 }}>{next.text}</p>
          {subscriber && l.roof_lat != null && <p style={{ margin: '12px 0 0' }}><a href="#verify">Record a roof check ↓</a></p>}
        </aside>
      </div>

      {l.roof_lat && l.roof_lng ? (
        <div className="two" style={{ marginTop: 8 }}>
          <section><div className="sec-h" style={{ marginTop: 0 }}><h2>Satellite view</h2><span className="tag src">Live imagery</span></div><Satellite lat={l.roof_lat} lng={l.roof_lng} title={title} /></section>
          <section><div className="sec-h" style={{ marginTop: 0 }}><h2>{fp?.geo ? 'Location and building outline' : 'Location'}</h2>{fp?.geo && <span className="tag det">Det</span>}</div>
            <PinMap height={380} maxZoom={fp?.geo ? 18 : 16} outlines={fp?.geo && l.roof_id != null ? [{ id: `fp${l.roof_id}`, geometry: fp.geo }] : undefined} points={[{ id: 'x', lat: l.roof_lat, lng: l.roof_lng, color: GRADE_COLOR[l.satellite_grade || ''] || '#6A8578', radius: 10, label: title, sub: `${num(l.roof_sqft)} sq ft roof` }]} />
            <p className="note" style={{ marginTop: 8 }}>Roof matched: {l.roof_how}{l.roof_distance_m != null ? `, ${l.roof_distance_m} m from the Google listing` : ''}. The building is matched by location, not confirmed with the owner.</p></section>
        </div>) : <p className="callout">No roof over 10,000 sq ft matched to this lead yet.</p>}

      {fp && (
        <section className="panel" style={{ marginTop: 24 }} aria-label="Building footprint">
          <h2>Building footprint <span className="tag det">Det</span></h2>
          <p className="note">A building outline detected by Google&apos;s Open Buildings model from satellite imagery. It is not a surveyed roof boundary and not the usable solar area; confirm the roof on site.</p>
          <dl className="kv">
            <dt>Outline area</dt><dd>{num(fp.area_m2)} m² ({num(fp.area_m2 * SQFT_PER_M2)} sq ft), as published by the dataset</dd>
            {fp.confidence != null && <><dt>Detection confidence</dt><dd>{Math.round(fp.confidence * 100)}% (model score, not an accuracy guarantee)</dd></>}
            <dt>Business and building</dt><dd>Matched {l.roof_how ? `by ${l.roof_how}` : 'by location'}{l.roof_distance_m != null ? `, ${l.roof_distance_m} m from the Google listing` : ''}; not confirmed with the owner.</dd>
            {(l.roof_shared_by || 0) > 1 && <><dt>Shared building</dt><dd>{l.roof_shared_by} listed businesses are matched to this building; it may be multi-tenant.</dd></>}
            <dt>Source</dt><dd>{fp.source ? `${fp.source.provider} · ${fp.source.dataset}, ${fp.source.version ?? fp.source_version}` : `Open Buildings ${fp.source_version}`}</dd>
            {fp.source && <><dt>Licence</dt><dd>{fp.source.licence_url ? <a href={fp.source.licence_url} target="_blank" rel="noopener noreferrer">{fp.source.licence}</a> : fp.source.licence}</dd></>}
            <dt>Imported</dt><dd>{fp.acquired_on}</dd>
            {!fp.geo && <><dt>Outline</dt><dd>Stored, but could not be drawn on the map.</dd></>}
          </dl>
          {fp.source?.attribution && <p className="note" style={{ marginTop: 12 }}>{fp.source.attribution}</p>}
        </section>)}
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
          <dt>Google Solar <span className="tag est">Est</span></dt><dd>{l.solar_roof_m2 ? `${num(l.solar_roof_m2)} m² roof, max ${l.solar_max_kwp ? num(l.solar_max_kwp) + ' kWp' : '–'}, ${num(l.sunshine_hours)} sun hours/yr` : '–'}{l.solar_note ? ` · ${l.solar_note}` : ''}</dd>
          {(l.roof_shared_by || 0) > 1 && <><dt>Roof shared</dt><dd>{l.roof_shared_by} businesses on this roof</dd></>}
          {mapLinks.length > 0 && <><dt>Current map</dt><dd>{mapLinks.map((a) => <span key={a.href} style={{ display: 'block' }}><a href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a>{a.note ? ` — ${a.note}` : ''}</span>)}<span className="note">Opens in your own account with today&apos;s imagery; tell us below what you see.</span></dd></>}
        </dl></section>
      </div>
      {img.length > 0 && <section><div className="sec-h"><h2>Imagery behind this roof</h2><p className="note">Dated sources, oldest evidence first to recheck</p></div>
        <div className="scroll"><table><thead><tr><th>Source</th><th>Imagery date</th><th>Date precision</th><th>Checked</th><th>Note</th></tr></thead><tbody>
          {img.map((r, i) => <tr key={i}><td>{r.view_url ? <a href={r.view_url} target="_blank" rel="noopener noreferrer">{r.source}</a> : r.source}</td><td>{r.imagery_date}</td><td>{r.date_precision}</td><td>{r.checked_on}</td><td>{r.note}</td></tr>)}
        </tbody></table></div></section>}
      {subscriber && l.roof_lat != null && l.roof_lng != null && (
        <section id="verify" className="panel" style={{ marginTop: 24, scrollMarginTop: 72 }}><h2>Verify this roof — does it already have solar?</h2>
          <p className="note">Open the current map links above in your own Google/Bing account, look at the roof as it is today, and record what you see. This is a manual EPC check: it stays on your account and never changes our satellite grade — we triage it before it affects anything.</p>
          {saved === 'ok' && <p className="msg" role="status">Thanks — your check is recorded below.</p>}
          {saved === 'err' && <p className="err" role="alert">Couldn&apos;t save your check. Check the map link and try again.</p>}
          <form action={submitVerification} className="stack">
            <input type="hidden" name="lead_id" value={l.lead_id} />
            <fieldset><legend className="lbl">What you saw</legend><div className="choices">
              {[['has_solar', 'Already has solar panels'], ['no_solar', 'No solar panels'], ['unclear', 'Unclear / cannot tell']].map(([val, label]) => (
                <label key={val} className="choice"><input type="radio" name="verdict" value={val} required />{label}</label>))}
            </div></fieldset>
            <label htmlFor="seen">Imagery month you saw (YYYY-MM, if shown)</label>
            <input id="seen" name="imagery_seen_on" placeholder="2026-11" pattern="\d{4}-\d{2}" />
            <label htmlFor="mlink">Map link you opened (optional — paste the URL)</label>
            <input id="mlink" name="map_link" type="url" placeholder="https://…" />
            <label htmlFor="vnote">Note (optional)</label>
            <input id="vnote" name="note" maxLength={1000} placeholder="e.g. blue panel rows across the south block" />
            <button className="btn primary">Save my check</button>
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
      {v.orgId && <p className="note" style={{ marginTop: 16 }}>Save to CRM keeps one opportunity per lead for your org; saving twice keeps the same record.</p>}
      <p className="note" style={{ marginTop: 16 }}>Listing status from Google Maps Platform. Roof footprint from Google Open Buildings; roof area, kWp ceiling and yearly energy from the Google Solar API (modelled).</p>
    </main>
  );
}
