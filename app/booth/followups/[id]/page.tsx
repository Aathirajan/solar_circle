import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { getFollowupDetail } from '@/lib/followups';
import { toPublicLead } from '@/lib/trial-public';
import {
  RESERVATION_LABELS, TRIAGE_STATUSES, classifyReservation, formatPhone, hasNearby, shortTime,
} from '@/lib/followups-pure';
import { setFollowupStatus } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Trial share · Expo follow-ups', robots: { index: false, follow: false } };

const num = (n: number) => Math.round(n).toLocaleString('en-IN');
const waHref = (p: string) => `https://wa.me/${p.replace(/\D/g, '')}`;

/** One trial share for the founder: EPC, leads in stored order, opens, and the request with triage. The share's link secret is never read or shown. */
export default async function FollowupDetail({ params }: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v.isAdmin) redirect(v.userId ? '/account' : '/login');
  const { id } = await params;
  const res = await getFollowupDetail(id);
  if (res.status === 'not_found') notFound();
  if (res.status === 'error') {
    return <main className="wrap band"><p className="crumb"><Link href="/booth/followups">← Follow-ups</Link></p><p className="err" role="alert">Could not load this trial share. Try again.</p></main>;
  }
  const { share: s, leads, request: r } = res.detail;
  const now = new Date();
  const state = classifyReservation({ expires_at: s.expires_at, reservation_requests: r ? [r] : [] }, now);
  const missing = leads.filter((l) => !l.row).length;

  return (
    <main className="wrap band mid" style={{ display: 'grid', gap: 16 }}>
      <p className="crumb"><Link href="/booth/followups">← Follow-ups</Link></p>
      <header className="pagehead" style={{ marginBottom: 0 }}><div>
        <p className="eyebrow">Trial share</p>
        <h1>{s.company || 'EPC'}</h1>
        <p className="note" style={{ margin: '4px 0 0' }}>{s.contact_name || 'No contact name'} · pincode {s.pincode}</p>
      </div></header>

      <section className="panel" aria-label="EPC and link">
        <h2>EPC and link</h2>
        <table><tbody>
          <tr><th scope="row">WhatsApp</th><td>{formatPhone(s.phone)} · <a href={waHref(s.phone)} target="_blank" rel="noopener noreferrer">Open chat</a></td></tr>
          <tr><th scope="row">Sent</th><td>{shortTime(s.created_at)}{s.sent_by ? ` by ${s.sent_by}` : ''}</td></tr>
          <tr><th scope="row">Expires</th><td>{shortTime(s.expires_at)}{new Date(s.expires_at).getTime() <= now.getTime() ? ' (expired)' : ''}</td></tr>
          <tr><th scope="row">Views</th><td>{num(Math.max(0, s.view_count ?? 0))} page opens (not unique people)</td></tr>
          <tr><th scope="row">First opened</th><td>{shortTime(s.first_opened_at)}</td></tr>
          <tr><th scope="row">Last opened</th><td>{shortTime(s.last_opened_at)}</td></tr>
          <tr><th scope="row">Reservation</th><td>{RESERVATION_LABELS[state]}</td></tr>
        </tbody></table>
        {hasNearby(s) && <p className="note" style={{ marginBottom: 0 }}>Nearby substitution: {s.substitute_note}</p>}
      </section>

      <section className="panel" aria-label="Leads in this share">
        <h2>Leads, in the order sent</h2>
        {missing > 0 && <p className="err">{missing === 1 ? '1 lead is' : `${missing} leads are`} no longer in the lead dataset.</p>}
        <ol style={{ margin: 0, paddingLeft: 24, display: 'grid', gap: 12 }}>
          {leads.map((l) => {
            if (!l.row) return <li key={l.leadId}><span className="note">Lead #{l.leadId} — record no longer available</span></li>;
            const p = toPublicLead(l.row, s.pincode);
            return (
              <li key={l.leadId}>
                <b>{p.name || 'Name not published'}</b>
                {l.nearby && <span className="badge warn" style={{ marginLeft: 8 }}>nearby · {p.pincode}</span>}
                {p.grade && <span className="badge on" style={{ marginLeft: 8 }}>{p.grade}</span>}
                <span className="sub" style={{ whiteSpace: 'normal' }}>
                  {[p.activity, p.pincode, p.roofSqft ? `${num(p.roofSqft)} sq ft roof` : null, p.planningKwp ? `~${num(p.planningKwp)} kWp indicative` : null].filter(Boolean).join(' · ')}
                </span>
                <Link className="note" href={`/leads/${l.leadId}`}>Open lead record</Link>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="panel" aria-label="Reservation request">
        <h2>Reservation request</h2>
        {!r ? (
          <p style={{ margin: 0 }}>{state === 'expired_no_request' ? 'The link expired without a request.' : 'No request yet.'}</p>
        ) : (
          <>
            <p style={{ margin: '0 0 8px' }}>
              {r.source === 'expo_trial' ? <span className="badge prime">Expo trial request</span> : <span className="badge">{r.source || 'site request'}</span>}
              <span className="note"> received {shortTime(r.created_at)}</span>
            </p>
            <table><tbody>
              <tr><th scope="row">Company</th><td>{r.company || '—'}</td></tr>
              <tr><th scope="row">Contact</th><td>{r.contact_name || '—'}</td></tr>
              <tr><th scope="row">Phone</th><td>{r.phone ? <>{formatPhone(r.phone)} · <a href={waHref(r.phone)} target="_blank" rel="noopener noreferrer">Open chat</a></> : '—'}</td></tr>
              <tr><th scope="row">Pincode</th><td>{r.pincode || s.pincode}</td></tr>
              <tr><th scope="row">Notes</th><td style={{ whiteSpace: 'pre-wrap' }}>{r.message || '—'}</td></tr>
              <tr><th scope="row">Triage status</th><td>{r.status || 'none recorded'}</td></tr>
            </tbody></table>
            <form action={setFollowupStatus} style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="hidden" name="id" value={r.id} />
              <label htmlFor="rstatus">Set status</label>
              <select id="rstatus" name="status" defaultValue={r.status ?? 'new'} style={{ minHeight: 44 }}>
                {TRIAGE_STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
              <button className="btn small">Save</button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
