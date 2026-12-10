import { cache } from 'react';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import StatusPage from '@/components/StatusPage';
import { num } from '@/lib/format';
import { getPublicTrial, recordTrialView } from '@/lib/trial';
import { AC_FACTOR, SQFT_PER_KWP_NOTE, isPreviewBot, monthLabel, nearbyMessage, trialEndDate, type PublicLead } from '@/lib/trial-public';

/**
 * Public EPC trial page. Token-based, read-only, no session: it never reads
 * the signed-in viewer and needs no sign-in. Everything is fetched on the server
 * (service-role, narrowly scoped in lib/trial.ts) and rendered to HTML; the
 * browser receives no Supabase client, key or raw database row.
 */
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Your SolarCircle trial leads',
  description: 'Complimentary 7-day trial of verified C&I rooftop solar opportunities from SolarCircle.',
  robots: { index: false, follow: false },
};

// Request-scoped memoisation: however many times this request renders or
// asks, the lookup runs once and the view is counted at most once.
const loadTrial = cache((token: string) => getPublicTrial(token));
const countView = cache((token: string) => recordTrialView(token));

const MAPS_EMBED_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;

/**
 * Rooftop imagery for THIS lead: the Google satellite view centred on the
 * building matched to the business (its own coordinates; never a shared or
 * stock picture). Embedded only when a (free, domain-restricted) Maps Embed key
 * is configured; otherwise an honest "no embedded image" panel with a link.
 */
function RoofImagery({ l }: { l: PublicLead }) {
  if (l.lat == null || l.lng == null || !l.satelliteUrl) {
    return (
      <div className="roofimg none" role="note">
        <p style={{ margin: 0 }}><b>No rooftop location on file</b></p>
        <p className="note" style={{ margin: '4px 0 0' }}>We could not match this business to a specific building, so no satellite view is shown.</p>
      </div>
    );
  }
  return (
    <figure className="roofimg" style={{ margin: 0 }}>
      {MAPS_EMBED_KEY ? (
        <iframe title={`Satellite view of the roof matched to ${l.name || 'this business'}`} loading="lazy" referrerPolicy="strict-origin" allowFullScreen
          src={`https://www.google.com/maps/embed/v1/view?key=${encodeURIComponent(MAPS_EMBED_KEY)}&center=${l.lat},${l.lng}&zoom=19&maptype=satellite`} />
      ) : (
        <div className="none" role="note">
          <p style={{ margin: 0 }}><b>Satellite image not embedded</b></p>
          <p className="note" style={{ margin: '4px 0 0' }}>Open the live satellite view of this exact roof in Google Maps.</p>
        </div>
      )}
      <figcaption className="note">
        <a href={l.satelliteUrl} target="_blank" rel="noopener noreferrer">Open this roof in Google Maps satellite view</a>
        {' · '}Imagery © Google; Google Maps shows its own image date.
        {l.imageryDate && <> Google Solar assessed this roof on imagery from {monthLabel(l.imageryDate) ?? l.imageryDate}.</>}
      </figcaption>
    </figure>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (<><dt>{label}</dt><dd>{value}{hint && <span className="note" style={{ display: 'block' }}>{hint}</span>}</dd></>);
}

function KeyFigures({ l }: { l: PublicLead }) {
  const items = [
    l.roofSqft != null && { v: `${num(l.roofSqft)} sq ft`, k: 'roof footprint (detected)' },
    l.planningKwp != null && { v: `~${num(l.planningKwp)} kWp`, k: 'indicative size (estimate)' },
    l.kwhYear != null && { v: `~${num(l.kwhYear)} kWh`, k: 'per year (modelled)' },
  ].filter((x): x is { v: string; k: string } => !!x);
  if (!items.length) return <p className="note" style={{ margin: 0 }}>No roof measurements are available for this lead yet.</p>;
  return (
    <div className="metrics" style={{ margin: 0 }} aria-label="Key figures">
      {items.map((x) => <div key={x.k}><b>{x.v}</b><span>{x.k}</span></div>)}
    </div>
  );
}

function LeadCard({ l, n }: { l: PublicLead; n: number }) {
  const verified = [
    l.grade && `SolarCircle grade ${l.grade}`,
    l.companyActive && 'Active on the company register (MCA)',
    l.googleListed && 'Listed on Google Maps',
    l.industrialEstate && `In ${l.industrialEstate}`,
    l.satelliteRoof && `Satellite review: ${l.satelliteRoof === 'Prime' ? 'prime' : 'good'} roof`,
  ].filter((x): x is string => !!x);
  const s = l.solar;
  const hasSolar = l.solarMaxKwp != null || s.panels != null || s.roofAreaM2 != null || l.kwhYear != null;
  const dcKwh = l.kwhYear != null ? Math.round(l.kwhYear / AC_FACTOR) : null;
  return (
    <article className="panel leadcard">
      <header>
        <p className="eyebrow" style={{ margin: 0 }}>
          LEAD {n}{l.category ? ` · ${l.category.toUpperCase()}` : ''}{l.nearby ? ` · NEARBY PINCODE ${l.pincode}` : ''}
        </p>
        <h2 style={{ margin: '4px 0' }}>{l.name || 'Business name not published'}</h2>
        <p className="note" style={{ margin: 0 }}>{l.address ? `${l.address} · ` : ''}{l.pincode}{l.locality ? ` · ${l.locality}` : ''}</p>
        {l.activity && <p style={{ margin: '8px 0 0' }}>{l.activity}</p>}
        {l.listingUrl && <p style={{ margin: '8px 0 0' }}><a href={l.listingUrl} target="_blank" rel="noopener noreferrer" className="note">View the business listing on Google Maps</a></p>}
      </header>

      {verified.length > 0 && (
        <section aria-label="Verified">
          <div>{verified.map((v) => <span key={v} className="badge on">{v}</span>)}</div>
        </section>
      )}

      <RoofImagery l={l} />
      <KeyFigures l={l} />

      <details>
        <summary>Rooftop details</summary>
        <dl className="kv">
          {l.roofSqft != null && <Fact label="Roof footprint" value={`${num(l.roofSqft)} sq ft`}
            hint={`Building outline detected from satellite imagery (Google Open Buildings)${l.roof.detectionConfidencePct != null ? `, ${l.roof.detectionConfidencePct}% detection confidence` : ''}.`} />}
          {l.roof.matchDistanceM != null && <Fact label="Building match" value={`${l.roof.matchDistanceM} m from the business location`}
            hint="We matched the business to the nearest large building. Confirm it is their premises on site." />}
          {l.roof.sharedBy != null && l.roof.sharedBy > 1 && <Fact label="Shared building" value={`${l.roof.sharedBy} listed businesses`}
            hint="Several businesses are matched to this building; it may be multi-tenant." />}
          {s.roofAreaM2 != null && <Fact label="Roof area (Google Solar)" value={`${num(s.roofAreaM2)} m²`} hint="Google's 3D model of the roof surface." />}
          {s.segments != null && <Fact label="Roof planes" value={num(s.segments)} hint="Distinct roof surfaces Google modelled." />}
          {l.imageryDate && <Fact label="Imagery date" value={monthLabel(l.imageryDate) ?? l.imageryDate}
            hint={`Image used by Google Solar${s.quality ? ` (${s.quality.toLowerCase()} quality tier)` : ''}. Panels installed after this date would not show.`} />}
          {l.roofSqft == null && s.roofAreaM2 == null && <Fact label="Roof" value="Not measured yet" />}
        </dl>
      </details>

      <details>
        <summary>Solar estimates <span className="note">(preliminary)</span></summary>
        {hasSolar || l.planningKwp != null ? (
          <dl className="kv">
            {l.planningKwp != null && <Fact label="Indicative system size" value={`~${num(l.planningKwp)} kWp`}
              hint={`SolarCircle planning figure: ${SQFT_PER_KWP_NOTE}. A starting point for a site visit.`} />}
            {l.solarMaxKwp != null && <Fact label="Google Solar maximum layout" value={`${num(l.solarMaxKwp)} kWp`}
              hint={s.panels != null && s.panelWatts != null ? `${num(s.panels)} panels × ${num(s.panelWatts)} W${s.arrayM2 != null ? ` over ${num(s.arrayM2)} m²` : ''}, filling every usable roof plane.` : 'Every usable roof plane filled.'} />}
            {l.kwhYear != null && <Fact label="Modelled yearly generation" value={`~${num(l.kwhYear)} kWh AC`}
              hint={`For the maximum layout: Google Solar's ${dcKwh != null ? `${num(dcKwh)} kWh DC ` : ''}estimate less 15% for system losses.`} />}
            {s.sunshineHours != null && <Fact label="Sunshine" value={`${num(s.sunshineHours)} hours a year`} hint="Google Solar, at this roof." />}
          </dl>
        ) : <p className="note" style={{ margin: 0 }}>No solar model is available for this roof yet.</p>}
        <p className="note" style={{ margin: '8px 0 0' }}>Estimates, not engineering measurements. Shading, structure, sanctioned load and the customer&apos;s consumption decide the real system size.</p>
      </details>

      {l.reasons.length > 0 && (
        <details>
          <summary>Why this lead was selected</summary>
          <ul style={{ margin: 0, paddingLeft: 20 }}>{l.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          {l.nearby && <p className="note" style={{ margin: '8px 0 0' }}>From nearby pincode {l.pincode}, in the same city.</p>}
        </details>
      )}

      <details>
        <summary>Sources and limitations</summary>
        <ul className="note" style={{ margin: 0, paddingLeft: 20 }}>
          <li>Business: Udyam registration{l.companyActive ? ', MCA company register' : ''}{l.googleListed ? `, Google Maps listing${l.listingCheckedOn ? ` (checked ${monthLabel(l.listingCheckedOn)})` : ''}` : ''}.</li>
          {l.roofSqft != null && <li>Roof footprint: Google Open Buildings v3 (CC BY 4.0), detected from imagery up to 2023.</li>}
          {hasSolar && <li>Solar model: Google Solar API{l.imageryDate ? `, imagery ${monthLabel(l.imageryDate) ?? l.imageryDate}` : ''}.</li>}
          {l.satelliteRoof && <li>SolarCircle satellite review{l.satelliteReviewedOn ? `, ${monthLabel(l.satelliteReviewedOn)}` : ''}.</li>}
          <li>The building is matched by location, not confirmed with the owner. Verify ownership, roof condition and interest before quoting.</li>
        </ul>
      </details>
    </article>
  );
}

export default async function TrialPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await loadTrial(token);
  if (result.status === 'unavailable') notFound();
  if (result.status === 'error') {
    return <StatusPage code="Temporarily unavailable" title="We could not load your trial right now"
      body="This is on our side, not your link. Please try again in a few minutes, or reply to the WhatsApp message you received from SolarCircle."
      actions={[{ href: `/t/${token}`, label: 'Try again', primary: true }]} />;
  }

  // Count the open only for a real, unexpired share and a real browser.
  const ua = (await headers()).get('user-agent');
  if (!isPreviewBot(ua)) await countView(token);

  const t = result.trial;
  const until = trialEndDate(t.expiresAt);
  const greeting = t.contactName ? `Hi ${t.contactName}` : 'Hello';
  const nearby = nearbyMessage(t);
  const count = t.leads.length;

  return (
    <main>
      <section className="top">
        <div className="wrap" style={{ maxWidth: 1000 }}>
          <p className="eyebrow">SolarCircle · Global Solar Expo Chennai</p>
          <h1>Your complimentary 7-day trial</h1>
          <p>{until ? `Free to view until ${until}.` : 'Free to view for 7 days.'}</p>
        </div>
      </section>

      <div className="wrap band" style={{ maxWidth: 1000, display: 'grid', gap: 24 }}>
        <section>
          <p style={{ fontSize: 17, margin: 0 }}>
            {greeting}{t.company ? ` from ${t.company}` : ''}, thank you for meeting us at the expo.
            {count > 0
              ? ` Here ${count === 1 ? 'is 1 selected commercial & industrial rooftop solar opportunity' : `are ${count} selected commercial & industrial rooftop solar opportunities`} for pincode ${t.pincode}.`
              : ` The opportunities selected for pincode ${t.pincode} are no longer available.`}
          </p>
          {nearby && <p className="msg" style={{ marginTop: 12 }}>{nearby}</p>}
          {t.missingCount > 0 && count > 0 && (
            <p className="note" style={{ marginTop: 8 }}>{t.missingCount === 1 ? '1 lead' : `${t.missingCount} leads`} from this trial {t.missingCount === 1 ? 'is' : 'are'} no longer in our verified list and {t.missingCount === 1 ? 'is' : 'are'} not shown.</p>
          )}
        </section>

        {count > 0 ? (
          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,340px),1fr))' }}>
            {t.leads.map((l, i) => <LeadCard key={i} l={l} n={i + 1} />)}
          </div>
        ) : (
          <section className="panel">
            <p style={{ margin: 0 }}>Reply to the WhatsApp message you received and we will select fresh opportunities for {t.pincode}.</p>
          </section>
        )}

        <section className="panel" style={{ display: 'grid', gap: 12 }}>
          <h2>{count > 0 ? 'Want these leads and the rest of the pincode?' : `Interested in pincode ${t.pincode}?`}</h2>
          <p style={{ margin: 0 }}>Request a reservation and our team will call you to confirm the details. Nothing is charged by sending a request.</p>
          <a className="btn primary big" href={`/join?t=${encodeURIComponent(token)}`} style={{ justifySelf: 'start' }}>
            {count > 0 ? 'Request these leads' : 'Request leads for this pincode'}
          </a>
        </section>

        <section aria-label="About these leads">
          <h2 className="eyebrow" style={{ marginBottom: 8 }}>About these leads</h2>
          <p className="note" style={{ margin: 0 }}>
            These are preliminary opportunities, not confirmed buyers or guaranteed projects. Technical feasibility, building ownership,
            electricity consumption, roof condition and the customer&apos;s interest all need your own independent verification. System
            sizes and generation figures are modelled estimates from building and Google Solar data and are not a promise of project
            capacity, savings or financial return.
          </p>
        </section>
      </div>

      <footer className="wrap band" style={{ maxWidth: 1000, paddingTop: 0 }}>
        <p className="note" style={{ margin: 0 }}>
          <b>SolarCircle</b> — verified C&amp;I rooftop solar territories in Tamil Nadu. Questions about this trial? Reply to the WhatsApp
          message you received from our team.
        </p>
      </footer>
    </main>
  );
}
