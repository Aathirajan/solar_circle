import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pincode as getPin, lead as getLead, verifications, roofFootprint, apolloContacts, leadContacts } from '@/lib/data';
import { OTHER_SITE_KM, kmBetween, tidyAddress } from '@/lib/territory';
import { SQFT_PER_M2 } from '@/lib/footprint-geo';
import { getViewer, canSeePincode } from '@/lib/viewer';
import { num, inr, GRADE_COLOR } from '@/lib/format';
import { yearlyKwh } from '@/lib/proposal-pure';
import type { Metadata } from 'next';
import { companyLinks, roofLinks } from '@/lib/verify-links';
import { placeContact } from '@/lib/place-contact';
import { phoneHref, phoneKey, showPhone } from '@/lib/place-contact-pure';

export const metadata: Metadata = { title: 'Lead detail · SolarCircle', robots: { index: false, follow: false } };
import Satellite from '@/components/Satellite';
import BusinessMap from '@/components/BusinessMap';

const MAPS_EMBED = !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;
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
  if (!l || !canSeePincode(v, l.pincode)) {
    // Same answer for a lead that does not exist: a visitor cannot probe which ids are real or where they are.
    if (v.isAdmin) notFound();
    return (<StatusPage code="Locked · subscribers only" title="This lead is locked"
      body={v.userId
        ? 'Your account has no seat on the pincode this lead is in. Reserve a territory to unlock its leads.'
        : 'Leads are visible to subscribed accounts only. Sign in, or reserve a territory.'}
      actions={v.userId
        ? [{ href: '/#territories', label: 'See territories', primary: true }]
        : [{ href: '/login', label: 'Sign in', primary: true }, { href: '/#territories', label: 'See territories' }]} />);
  }
  const [pin, checks, fp, contact, apollo, extra] = await Promise.all([
    getPin(l.pincode),
    verifications(l.lead_id),
    l.roof_id != null ? roofFootprint(l.roof_id) : Promise.resolve(null),
    placeContact(l.place_id),
    apolloContacts(l.lead_id),
    leadContacts(l.lead_id),
  ]);
  const away = pin && kmBetween(pin, { lat: l.roof_lat, lng: l.roof_lng });
  const address = l.address ? tidyAddress(l.address) : null;
  const title = l.enterprise_name || 'Name not on Udyam';
  const coLinks = companyLinks({ enterprise_name: l.enterprise_name, mca_cin: l.mca_cin, pincode: l.pincode, address: l.address });
  const hasRoof = l.roof_lat != null && l.roof_lng != null;
  const mapLinks = hasRoof ? roofLinks(l.roof_lat as number, l.roof_lng as number) : [];
  const est = (n?: number | null) => (n ? num(n) : '–');
  const words = (s?: string | null) => (s ? s.toLowerCase().replace(/_/g, ' ') : '');
  const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
  const roofSqft = fp?.area_m2 ? Math.round(fp.area_m2 * SQFT_PER_M2) : l.roof_sqft;
  // Next step: derived only from what is already on record — never invented.
  const next = l.satellite_grade === 'Already solar'
    ? { tone: 'warn', text: 'Satellite review shows existing solar on this roof. Confirm on the satellite view before calling; it may only suit an expansion.' }
    : l.satellite_grade === 'Not a target'
      ? { tone: 'warn', text: 'Satellite review marked this roof as not a target. Check the reason under Roof and listing before spending time on it.' }
      : !l.existing_solar && hasRoof
        ? { tone: 'do', text: 'Look at the roof on the satellite view for existing panels, record what you see, then save it to your CRM and call.' }
        : { tone: 'do', text: 'Save it to your CRM, assign an owner and book the first call.' };
  const closed = l.google_status === 'CLOSED_PERMANENTLY' ? 'Google Maps lists this business as permanently closed. Confirm before calling.'
    : l.google_status === 'CLOSED_TEMPORARILY' ? 'Google Maps lists this business as temporarily closed. Confirm before calling.' : null;
  const c = contact?.contact;
  // Numbers already shown above (Google, Apollo) are not repeated.
  const shown = new Set([c?.phone, apollo.company?.phone].filter((p): p is string => !!p).map(phoneKey));
  const morePhones = extra.filter((x) => x.kind === 'phone' && !shown.has(phoneKey(x.value)));
  const moreEmails = extra.filter((x) => x.kind === 'email');
  const anyPhone = shown.size > 0 || morePhones.length > 0;
  return (
    <main className="wrap band lead-page">
      <p className="crumb"><Link href="/">Territories</Link> / <Link href={`/p/${l.pincode}`}>{l.pincode} · {l.corporation}</Link> / Lead</p>

      {/* 1. Who this is */}
      <div className="pagehead">
        <div>
          <p className="eyebrow">{join(l.activity, l.industrial_estate || l.roof_zone) || 'Verified facility lead'}</p>
          <h1>{title}</h1>
          {address && <p className="lede">{address}</p>}
          <div className="badges"><LeadBadges l={l} /></div>
        </div>
        <div className="actions">{v.userId && <Link className="btn primary small" href={`/leads/${l.lead_id}/proposal`}>Create proposal</Link>}<SaveOpportunityButton signedIn={!!v.userId} facilityLeadId={l.lead_id} /></div>
      </div>
      {away != null && away > OTHER_SITE_KM && <p className="callout" role="note">The roof matched to this company is about {num(away)} km from {l.pincode}, so it is probably another of its sites. Confirm which site you are quoting for.</p>}
      {closed && <p className="callout" role="note">{closed}</p>}

      {/* 2. The numbers that decide whether to call */}
      <div className="metrics lead-metrics">
        <div><b>{l.verified_grade}</b><span>verified grade (score {num(l.verified_score)})</span></div>
        <div className="k-det"><b>{roofSqft ? num(roofSqft) : '–'}</b><span>building footprint, sq ft</span></div>
        <div className="k-est"><b>{est(l.planning_kwp)}</b><span>planning capacity, kWp</span></div>
        <div className="k-est"><b>{est(yearlyKwh(l.planning_kwp))}</b><span>energy a year, kWh</span></div>
      </div>

      {/* 3. What to do next */}
      <aside className={`nextstep ${next.tone === 'warn' ? 'callout' : 'panel'}`} aria-label="Suggested next step">
        <p className="eyebrow" style={{ color: next.tone === 'warn' ? 'var(--warn)' : undefined }}>Next step</p>
        <p style={{ margin: 0 }}>{next.text}</p>
        <p className="nextstep-go">{hasRoof ? <><a href="#roof">See the roof ↓</a> · <a href="#verify">Record a roof check ↓</a></> : <a href="#roof">See the location ↓</a>}</p>
      </aside>

      {/* 4. How to reach them, beside the roof */}
      <div className="two lead-main">
        <section className="panel contact" aria-label="Company contact">
          <h2>Contact</h2>
          <dl className="kv">
            {c?.phone && <><dt>Phone</dt><dd><a className="phone" href={phoneHref(c.phoneIntl || c.phone)}>{c.phone}</a></dd></>}
            {c?.website && <><dt>Website</dt><dd><a href={c.website} target="_blank" rel="noopener noreferrer">{c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></dd></>}
            <dt>Address</dt><dd>{address || '–'}</dd>
            {c ? <><dt>Google Maps</dt><dd><a href={c.mapsUrl} target="_blank" rel="noopener noreferrer">Open the business listing</a>{!contact?.live && ' (check there for a phone number)'}</dd></>
              : !anyPhone && <><dt>Phone</dt><dd>Not found yet. Try the company look-ups below.</dd></>}
          </dl>
          {contact?.live && !c?.phone && !anyPhone && <p className="note">This Google listing has no phone number.</p>}
          {c && l.google_match && !l.google_match.startsWith('found') && <p className="note">The Google listing is a possible match only; confirm the name before calling.</p>}
          {contact?.live && <p className="note">Phone and website from Google Maps, fetched live. Not stored by SolarCircle.</p>}
          {(morePhones.length > 0 || moreEmails.length > 0) && (<>
            <h3 className="contact-sub">{shown.size ? 'More ways to reach them' : 'Phone and email'}</h3>
            <ul className="people">
              {[...morePhones, ...moreEmails].map((x) => (
                <li key={x.id}>
                  <a href={x.kind === 'phone' ? phoneHref(x.value) : `mailto:${x.value}`}><b>{x.kind === 'phone' ? showPhone(x.value, x.phone_type) : x.value}</b></a>
                  <span className="note"> {x.phone_type ? `${x.phone_type === 'whatsapp' ? 'WhatsApp' : x.phone_type} · ` : ''}
                    <a href={x.source_url} target="_blank" rel="noopener noreferrer">{x.source === 'website' ? 'company website' : 'business directory'}</a>
                    {x.match === 'possible' && ' · possible match, confirm the name'}</span>
                </li>))}
            </ul>
          </>)}
          {apollo.company && (<>
            <h3 className="contact-sub">Company on Apollo</h3>
            <dl className="kv">
              {apollo.company.phone && !c?.phone && <><dt>Phone</dt><dd><a className="phone" href={phoneHref(apollo.company.phone)}>{apollo.company.phone}</a></dd></>}
              {apollo.company.phone && c?.phone && <><dt>Other phone</dt><dd><a href={phoneHref(apollo.company.phone)}>{apollo.company.phone}</a></dd></>}
              {apollo.company.website && !c?.website && <><dt>Website</dt><dd><a href={apollo.company.website} target="_blank" rel="noopener noreferrer">{apollo.company.domain || apollo.company.website}</a></dd></>}
              {apollo.company.linkedin_url && <><dt>LinkedIn</dt><dd><a href={apollo.company.linkedin_url} target="_blank" rel="noopener noreferrer">Company page</a></dd></>}
              {apollo.company.employees != null && <><dt>Employees</dt><dd>about {num(apollo.company.employees)}</dd></>}
            </dl>
            {apollo.company.match === 'possible' && <p className="note">Apollo's company is a possible match only; confirm the name before calling.</p>}
          </>)}
          {apollo.people.length > 0 && (<>
            <h3 className="contact-sub">People to contact</h3>
            <ul className="people">
              {apollo.people.map((p) => (
                <li key={p.id}>
                  <b>{p.name || 'Name not shared'}</b>{p.title && <span> · {p.title}</span>}
                  <div className="people-links">
                    {p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}
                    {p.email && p.email_status && p.email_status !== 'verified' && <span className="note"> ({words(p.email_status)})</span>}
                    {p.phone && <a href={phoneHref(p.phone)}>{p.phone}</a>}
                    {p.linkedin_url && <a href={p.linkedin_url} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
                  </div>
                </li>))}
            </ul>
          </>)}
          {(apollo.company || apollo.people.length > 0) && <p className="note">Company and people from Apollo.io, checked {new Date((apollo.people[0]?.checked_on || apollo.company?.checked_on) + 'T00:00:00+05:30').toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}. Work contacts only; confirm before calling.</p>}
        </section>
        <section id="roof" style={{ scrollMarginTop: 72 }}>
          <div className="sec-h"><h2>{hasRoof ? 'Roof on satellite' : 'Location'}</h2>{fp?.geo && <span className="tag det">Outline detected</span>}</div>
          {hasRoof ? (<>
            <div className={MAPS_EMBED ? 'stackv' : undefined}>
              {MAPS_EMBED && <Satellite lat={l.roof_lat as number} lng={l.roof_lng as number} title={title} assessedOn={l.solar_imagery} />}
              {MAPS_EMBED && <h3 style={{ margin: 0 }}>Matched building outline</h3>}
              <PinMap satellite height={440} maxZoom={18} label={`Satellite view of ${title}`}
                outlines={fp?.geo && l.roof_id != null ? [{ id: `fp${l.roof_id}`, geometry: fp.geo }] : undefined}
                points={fp?.geo ? [] : [{ id: 'x', lat: l.roof_lat as number, lng: l.roof_lng as number, color: GRADE_COLOR[l.satellite_grade || ''] || '#B8E62E', radius: 10, label: title, sub: roofSqft ? `${num(roofSqft)} sq ft roof` : undefined }]} />
            </div>
            <p className="note" style={{ marginTop: 8 }}>
              {fp?.geo ? 'Green outline: the building detected by Google Open Buildings from satellite imagery. It is not a surveyed roof boundary and not the usable solar area. ' : ''}
              Matched to this business {l.roof_how ? `by ${l.roof_how}` : 'by location'}{l.roof_distance_m != null ? `, ${l.roof_distance_m} m from its Google listing` : ''}; not confirmed with the owner.
              {(l.roof_shared_by || 0) > 1 ? ` ${l.roof_shared_by} listed businesses share this building; it may be multi-tenant.` : ''}
            </p>
          </>) : (<>
            <p className="callout">No roof over 10,000 sq ft is matched to this lead yet.</p>
            <BusinessMap placeId={c ? l.place_id : null} possible={!!l.google_match && !l.google_match.startsWith('found')} pincode={l.pincode} title={title} mapsUrl={c?.mapsUrl} />
          </>)}
        </section>
      </div>

      {/* 5. The facts behind it */}
      <div className="two" style={{ marginTop: 24 }}>
        <section className="panel"><h2>Company</h2><dl className="kv">
          <dt>Activity</dt><dd>{l.activity || '–'}{l.nic_code ? ` (NIC ${l.nic_code})` : ''}</dd>
          <dt>Udyam registered</dt><dd>{l.udyam_registered_on || '–'}</dd>
          <dt>MCA</dt><dd>{l.mca_cin ? join(l.mca_status, l.mca_cin) : 'Not a registered company, or not matched'}</dd>
          {l.paidup_lakh != null && <><dt>Paid-up capital</dt><dd>{inr(l.paidup_lakh * 1e5)}</dd></>}
          {l.incorporated_on && <><dt>Incorporated</dt><dd>{l.incorporated_on}</dd></>}
          <dt>Industrial estate</dt><dd>{l.industrial_estate || l.roof_zone || '–'}</dd>
          <dt>District</dt><dd>{l.district || '–'}</dd>
          {l.verify_level && <><dt>Checks passed</dt><dd>{l.verify_level}</dd></>}
          {l.flags && <><dt>Flags</dt><dd>{l.flags}</dd></>}
          {coLinks.length > 0 && <><dt>Look-ups</dt><dd>{coLinks.map((a) => <span key={a.href} style={{ display: 'block' }}><a href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a>{a.note ? ` — ${a.note}` : ''}</span>)}</dd></>}
        </dl></section>
        <section className="panel"><h2>Roof and listing</h2><dl className="kv">
          <dt>Google Maps</dt><dd>{join(l.google_match || 'not checked', words(l.google_status), words(l.google_type))}</dd>
          <dt>Satellite review</dt><dd>{l.satellite_grade ? join(l.satellite_grade, l.building_seen, l.satellite_note) : 'Not reviewed by eye yet'}</dd>
          <dt>Existing solar</dt><dd>{l.existing_solar || 'Not checked'}</dd>
          {roofSqft ? <><dt>Building footprint <span className="tag det">Det</span></dt><dd>{num(roofSqft)} sq ft{fp?.confidence != null ? ` · ${Math.round(fp.confidence * 100)}% detection confidence` : ''}</dd></> : null}
          {l.solar_roof_m2 ? <><dt>Google Solar <span className="tag est">Est</span></dt><dd>{join(`${num(l.solar_roof_m2)} m² roof`, l.solar_max_kwp ? `max ${num(l.solar_max_kwp)} kWp` : null, l.sunshine_hours ? `${num(l.sunshine_hours)} sun hours a year` : null, l.solar_note)}</dd></> : null}
          {mapLinks.length > 0 && <><dt>Open the roof in</dt><dd>{mapLinks.map((a) => <span key={a.href} style={{ display: 'block' }}><a href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a></span>)}</dd></>}
        </dl></section>
      </div>

      {/* 6. Field check */}
      {hasRoof && (
        <section id="verify" className="panel" style={{ marginTop: 24, scrollMarginTop: 72 }}><h2>Does this roof already have solar?</h2>
          <p className="note">Look at the roof on the satellite view above or in your own Google/Bing account, and record what you see. Your check stays with your account and never changes our satellite grade.</p>
          {saved === 'ok' && <p className="msg" role="status">Thanks — your check is recorded below.</p>}
          {saved === 'err' && <p className="err" role="alert">Couldn&apos;t save your check. Check the map link and try again.</p>}
          <form action={submitVerification} className="stack">
            <input type="hidden" name="lead_id" value={l.lead_id} />
            <fieldset><legend className="lbl">What you saw</legend><div className="choices">
              {[['has_solar', 'Already has solar panels'], ['no_solar', 'No solar panels'], ['unclear', 'Unclear / cannot tell']].map(([val, label]) => (
                <label key={val} className="choice"><input type="radio" name="verdict" value={val} required />{label}</label>))}
            </div></fieldset>
            <label htmlFor="mlink">Map link you opened (optional)</label>
            <input id="mlink" name="map_link" type="url" placeholder="https://…" />
            <label htmlFor="vnote">Note (optional)</label>
            <input id="vnote" name="note" maxLength={1000} placeholder="e.g. blue panel rows across the south block" />
            <button className="btn primary">Save my check</button>
          </form>
          {checks.length > 0 && <div className="scroll" style={{ marginTop: 16 }}><table><thead><tr><th>When</th><th>Verdict</th><th>By</th><th>Note</th></tr></thead><tbody>
            {checks.map((ch) => <tr key={ch.id}>
              <td>{new Date(ch.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
              <td>{VERDICT_LABEL[ch.verdict] || ch.verdict}</td>
              <td>{ch.map_link ? <a href={ch.map_link} target="_blank" rel="noopener noreferrer">{ch.checked_by_org || ch.checked_by_email || 'EPC check'}</a> : (ch.checked_by_org || ch.checked_by_email || '–')}</td>
              <td>{ch.note || '–'}</td>
            </tr>)}
          </tbody></table></div>}
        </section>)}

      {/* 7. Sources */}
      {v.userId && <p className="note" style={{ marginTop: 16 }}>Save to CRM keeps one record per lead; saving twice keeps the same record.</p>}
      <p className="note" style={{ marginTop: 16 }}>Company data from Udyam and the MCA company master (data.gov.in). Listing status from Google Maps. Building outline from Google Open Buildings (CC BY 4.0); estate names © OpenStreetMap contributors. Capacity and yearly energy are planning estimates, partly from the Google Solar API; confirm on site. {fp?.source?.attribution || ''}</p>
    </main>
  );
}
