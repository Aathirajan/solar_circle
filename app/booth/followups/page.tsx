import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { listFollowups, loadFollowupSummary } from '@/lib/followups';
import {
  FILTER_LABELS, FOLLOWUP_FILTERS, RESERVATION_LABELS, classifyReservation, followupQuery, formatPhone, hasNearby,
  leadCount, parseFollowupParams, requestOf, shortTime, totalPages, type ReservationState,
} from '@/lib/followups-pure';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Expo follow-ups · SolarCircle', robots: { index: false, follow: false } };

const num = (n: number) => n.toLocaleString('en-IN');
const stateClass: Record<ReservationState, string> = { requested: 'badge on', expired_no_request: 'badge warn', not_requested: 'badge' };

/** Founder follow-up dashboard. Page-level gate mirrors /booth and /admin; the export and triage action re-check. */
export default async function Followups({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const v = await getViewer();
  if (!v.isAdmin) redirect(v.userId ? '/account' : '/login');
  const p = parseFollowupParams(await searchParams);
  const now = new Date();
  const [sum, list] = await Promise.all([loadFollowupSummary(now), listFollowups(p, now)]);
  const pages = list.status === 'ok' ? totalPages(list.count) : 1;
  const exportHref = `/booth/followups/export${followupQuery({ filter: p.filter, q: p.q })}`;

  return (
    <main className="wrap band">
      <p className="crumb"><Link href="/booth">← Booth</Link></p>
      <header className="pagehead"><div><p className="eyebrow">Global Solar Expo</p><h1>Expo follow-ups</h1>
        <p className="lede">Trial links sent from the booth and the requests EPCs made from them. Views count page opens, not unique people.</p></div>
        <div className="actions"><a className="btn" href={exportHref} download>Export CSV</a></div></header>

      {sum.status === 'ok' ? (
        <div className="metrics" aria-label="Summary">
          <div><b>{num(sum.summary.total)}</b><span>trial shares</span></div>
          <div><b>{num(sum.summary.opened)}</b><span>opened at least once</span></div>
          <div><b>{num(sum.summary.notOpened)}</b><span>never opened</span></div>
          <div><b>{num(sum.summary.views)}</b><span>total views</span></div>
          <div><b>{num(sum.summary.requests)}</b><span>requests received</span></div>
          <div><b>{num(sum.summary.active)}</b><span>links still valid</span></div>
          <div><b>{num(sum.summary.expired)}</b><span>links expired</span></div>
        </div>
      ) : <p className="err" role="alert">Could not load the summary. If migration 13 is not applied yet, trial shares do not exist.</p>}

      <form method="get" action="/booth/followups" className="toolbar" role="search">
        {p.filter !== 'all' && <input type="hidden" name="f" value={p.filter} />}
        <input id="fq" name="q" aria-label="Search shares" type="search" defaultValue={p.q} placeholder="Company, contact, pincode or phone"  />
        <button className="btn">Search</button>
        {p.q && <Link className="btn" href={`/booth/followups${followupQuery({ filter: p.filter })}`}>Clear</Link>}
      </form>

      <nav className="chips" aria-label="Filter shares" style={{ marginBottom: 16 }}>
        {FOLLOWUP_FILTERS.map((f) => (
          <Link key={f} className="chip"
            aria-pressed={p.filter === f} aria-current={p.filter === f ? 'page' : undefined}
            href={`/booth/followups${followupQuery({ filter: f, q: p.q })}`}>{FILTER_LABELS[f]}</Link>
        ))}
      </nav>

      {list.status === 'error' && <p className="err" role="alert">Could not load trial shares. Check the database connection and that migration 13 is applied.</p>}
      {list.status === 'ok' && list.rows.length === 0 && p.page > 1 && list.count > 0 && (
        <p className="panel">
          Page {p.page} is past the end: {num(list.count)} matching {list.count === 1 ? 'share' : 'shares'} fill {pages} {pages === 1 ? 'page' : 'pages'}.{' '}
          <Link href={`/booth/followups${followupQuery({ ...p, page: pages })}`}>Go to page {pages}</Link>
        </p>
      )}
      {list.status === 'ok' && list.rows.length === 0 && !(p.page > 1 && list.count > 0) && (
        <p className="panel">{p.q || p.filter !== 'all' ? 'No trial shares match this filter or search.' : 'No trial links have been sent yet. Create one from the booth.'}</p>
      )}
      {list.status === 'ok' && list.rows.length > 0 && (
        <>
          <p className="note" style={{ margin: '0 0 8px' }}>{num(list.count)} matching · page {p.page} of {pages}</p>
          <div className="scroll">
            <table className="stack-t">
              <thead><tr><th>Created</th><th>EPC</th><th>WhatsApp</th><th>Pincode</th><th>Leads</th><th>Views</th><th>First opened</th><th>Last opened</th><th>Expires</th><th>Reservation</th></tr></thead>
              <tbody>
                {list.rows.map((s) => {
                  const st = classifyReservation(s, now);
                  const req = requestOf(s);
                  return (
                    <tr key={s.id}>
                      <td data-l="Created"><Link href={`/booth/followups/${s.id}`}>{shortTime(s.created_at)}</Link></td>
                      <td data-l="EPC"><Link href={`/booth/followups/${s.id}`}><b>{s.company || '—'}</b></Link><span className="sub">{s.contact_name || ''}</span></td>
                      <td data-l="WhatsApp" style={{ whiteSpace: 'nowrap' }}>{formatPhone(s.phone)}</td>
                      <td data-l="Pincode">{s.pincode}</td>
                      <td data-l="Leads">{leadCount(s)}{hasNearby(s) && <span className="badge" title={s.substitute_note ?? ''} style={{ marginLeft: 8 }}>nearby</span>}</td>
                      <td data-l="Views">{num(Math.max(0, s.view_count ?? 0))}</td>
                      <td data-l="First opened">{shortTime(s.first_opened_at)}</td>
                      <td data-l="Last opened">{shortTime(s.last_opened_at)}</td>
                      <td data-l="Expires">{shortTime(s.expires_at)}</td>
                      <td data-l="Reservation">
                        <span className={stateClass[st]}>{RESERVATION_LABELS[st]}</span>
                        {req && <span className="sub">triage: {req.status ?? 'none'}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <nav aria-label="Pages" className="pager">
              <span>Page {p.page} of {pages}</span>
              {p.page > 1 && <Link className="btn small" href={`/booth/followups${followupQuery({ ...p, page: p.page - 1 })}`}>← Newer</Link>}
              {p.page < pages && <Link className="btn small" href={`/booth/followups${followupQuery({ ...p, page: p.page + 1 })}`}>Older →</Link>}
            </nav>
          )}
        </>
      )}
    </main>
  );
}
