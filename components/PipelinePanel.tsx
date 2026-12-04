import Link from 'next/link';
import { redirect } from 'next/navigation';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';
import { STAGE_ORDER, STAGE_LABEL } from '@/lib/pipeline-stages';
import { num } from '@/lib/format';
import { enqueue, retryJob, cancelJob, runNow, setCap } from '@/app/admin/pipeline-actions';

export default async function PipelinePanel() {
  // Defense in depth: the admin page gates on isAdmin before rendering, but
  // this panel issues its own privileged queue/cap queries, so it re-checks
  // rather than trusting every future caller to gate first.
  const v = await getViewer();
  if (!v.isAdmin) redirect('/account');
  const month = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 7);
  const [jobs, caps, usage, due] = await Promise.all([
    db().from('pipeline_queue').select('id, pincode, status, stage, progress, error, requested_by, created_at, updated_at, finished_at, log').order('created_at', { ascending: false }).limit(25),
    db().from('api_caps').select('*').order('sku'),
    db().from('api_usage').select('sku, calls').eq('month', month),
    db().from('google_checks_due').select('lead_id', { count: 'exact', head: true }),
  ]);
  const used = new Map((usage.data || []).map((u) => [u.sku, u.calls]));
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: 24, margin: '0 0 10px' }}>Pipeline</h2>
      <div className="two">
        <form action={enqueue} className="stack panel">
          <label htmlFor="pins">Refresh pincodes</label>
          <input id="pins" name="pincodes" placeholder="641021, 600058" required />
          <p className="note">Each job pulls new Udyam registrations, re-checks the company register and estates, checks new or expired leads on Google Maps (30-day rule), matches roofs, runs Google Solar on new roofs and regrades. One pincode takes a few minutes; the worker runs every minute in Supabase.</p>
          <button className="btn primary">Queue refresh</button>
        </form>
        <div className="panel">
          <h2>Google free tier, {month}</h2>
          <table><tbody>{(caps.data || []).map((c) => (
            <tr key={c.sku}><td>{c.sku.replace(/_/g, ' ')}</td><td className="n">{num(used.get(c.sku) || 0)} used</td>
              <td><form action={setCap} style={{ display: 'flex', gap: 6 }}><input type="hidden" name="sku" value={c.sku} /><input name="cap" defaultValue={c.free_cap} inputMode="numeric" style={{ width: '7em' }} aria-label="Monthly cap" /><button className="btn small">Set cap</button></form></td></tr>))}
          </tbody></table>
          <p className="note">The worker stops calling Google at these caps. Places free tier is 5,000 a month at global pricing, 35,000 on India pricing. {num(due.count)} Google checks are past their 30-day limit; due pincodes are queued nightly at 02:10.</p>
          <form action={runNow}><button className="btn small">Wake the worker now</button></form>
        </div>
      </div>
      <div className="scroll" style={{ marginTop: 16 }}><table><thead><tr><th>#</th><th>Pincode</th><th>Status</th><th>Stage</th><th>Progress</th><th>Requested</th><th>Updated</th><th></th></tr></thead><tbody>
        {(jobs.data || []).map((j) => {
          const pct = Math.round((STAGE_ORDER.indexOf(j.stage) / (STAGE_ORDER.length - 1)) * 100);
          const pr = j.progress as Record<string, number>;
          const detail = j.stage === 'udyam' && pr.total ? `${num(pr.fetched)} of ${num(pr.total)} records` : j.stage === 'places' && pr.checked ? `${num(pr.checked)} checked` : j.stage === 'solar' && pr.roofs ? `${num(pr.roofs)} roofs` : '';
          return (<tr key={j.id}>
            <td>{j.id}</td><td><Link href={`/p/${j.pincode}`}>{j.pincode}</Link></td><td>{j.status}{j.error && <span className="sub" style={{ whiteSpace: 'normal', color: 'var(--bad)' }}>{j.error}</span>}</td>
            <td>{STAGE_LABEL[j.stage] || j.stage}<span className="sub">{pct}%{detail && ` · ${detail}`}</span></td>
            <td><details><summary>log</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxWidth: 520 }}>{j.log || '–'}</pre></details></td>
            <td>{j.requested_by}<span className="sub">{new Date(j.created_at).toLocaleString('en-IN')}</span></td>
            <td>{j.updated_at ? new Date(j.updated_at).toLocaleTimeString('en-IN') : '–'}</td>
            <td style={{ display: 'flex', gap: 6 }}>
              {['failed', 'paused'].includes(j.status) && <form action={retryJob}><input type="hidden" name="id" value={j.id} /><button className="btn small">Retry</button></form>}
              {['queued', 'paused', 'failed'].includes(j.status) && <form action={cancelJob}><input type="hidden" name="id" value={j.id} /><button className="btn small">Cancel</button></form>}
            </td></tr>);
        })}
        {!jobs.data?.length && <tr><td colSpan={8}>No pipeline jobs yet.</td></tr>}
      </tbody></table></div>
    </section>
  );
}
