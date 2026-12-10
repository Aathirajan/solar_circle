import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { db } from '@/lib/supabase/admin';
import { inr, num } from '@/lib/format';
import { createOrg, addMember, grantSeat, endSeat, setRequestStatus } from './actions';
import PipelinePanel from '@/components/PipelinePanel';
import ConfirmButton from '@/components/ConfirmButton';

export const dynamic = 'force-dynamic';
export default async function Admin() {
  const v = await getViewer();
  if (!v.isAdmin) redirect(v.userId ? '/account' : '/login');
  const d = db();
  const [reqs, orgs, subs, members, runs, usage, due, stats] = await Promise.all([
    d.from('reservation_requests').select('*').order('created_at', { ascending: false }).limit(100),
    d.from('organizations').select('id, name, phone, gstin').order('name'),
    d.from('subscriptions').select('id, org_id, pincode, seat, price_monthly, status, starts_on').eq('status', 'active').order('pincode'),
    d.from('members').select('email, role, org_id'),
    d.from('pipeline_runs').select('pincode, stage, ran_at, detail').order('ran_at', { ascending: false }).limit(12),
    d.from('api_usage').select('*').order('month', { ascending: false }),
    d.from('google_checks_due').select('lead_id', { count: 'exact', head: true }),
    d.from('pincode_stats').select('price_exclusive'),
  ]);
  const orgName = new Map((orgs.data || []).map((o) => [o.id, o.name]));
  const mrr = (subs.data || []).reduce((a, s) => a + (s.price_monthly || 0), 0);
  const potential = (stats.data || []).reduce((a, s) => a + (s.price_exclusive || 0), 0);
  return (
    <main className="wrap band">
      <header className="pagehead"><div><p className="eyebrow">Platform admin</p><h1>Admin</h1><p className="lede">Reservations, companies, seats, the data pipeline and Google usage.</p></div>
        <div className="actions"><Link className="btn" href="/booth">Booth</Link><Link className="btn" href="/booth/followups">Follow-ups</Link></div></header>
      <div className="metrics">
        <div><b>{inr(mrr)}</b><span>monthly subscriptions</span></div>
        <div><b>{num(subs.data?.length)}</b><span>active seats</span></div>
        <div><b>{inr(potential)}</b><span>all pincodes sold exclusive</span></div>
        <div><b>{num((reqs.data || []).filter((r) => r.status === 'new').length)}</b><span>new reservation requests</span></div>
        <div><b>{num(due.count)}</b><span>Google checks past 30 days</span></div>
      </div>

      <h2 className="h-sec">Reservation requests</h2>
      <div className="scroll"><table><thead><tr><th>When</th><th>Pincode</th><th>Seat</th><th>Company</th><th>Contact</th><th>Phone</th><th>Email</th><th>Status</th></tr></thead><tbody>
        {(reqs.data || []).map((r) => <tr key={r.id}><td>{new Date(r.created_at).toLocaleDateString('en-IN')}</td><td><Link href={`/p/${r.pincode}`}>{r.pincode}</Link></td><td>{r.seat}</td><td>{r.company}</td><td>{r.contact_name}</td><td>{r.phone}</td><td>{r.email}</td>
          <td><form action={setRequestStatus} style={{ display: 'flex', gap: 8 }}><input type="hidden" name="id" value={r.id} /><select name="status" defaultValue={r.status}>{['new', 'contacted', 'won', 'lost'].map((x) => <option key={x}>{x}</option>)}</select><button className="btn small">Save</button></form></td></tr>)}
        {!reqs.data?.length && <tr className="empty-row"><td colSpan={8}>No requests yet.</td></tr>}</tbody></table></div>

      <div className="two" style={{ marginTop: 28 }}>
        <section className="panel"><h2>Companies</h2>
          <form action={createOrg} className="stack"><label htmlFor="oname">New company</label><input id="oname" name="name" required /><input name="phone" placeholder="Phone" /><input name="gstin" placeholder="GSTIN" /><button className="btn">Add company</button></form>
          <form action={addMember} className="stack" style={{ marginTop: 16 }}><label htmlFor="memail">Link a person</label><input id="memail" name="email" type="email" placeholder="Their work email" required />
            <select name="org" required>{(orgs.data || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select><button className="btn">Link and invite</button></form>
          <p className="note">{(members.data || []).filter((m) => m.org_id).map((m) => `${m.email} (${m.role}) → ${orgName.get(m.org_id)}`).join(' · ') || 'Nobody linked yet.'}</p>
        </section>
        <section className="panel"><h2>Grant a seat</h2>
          <form action={grantSeat} className="stack"><select name="org" required>{(orgs.data || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <input name="pincode" placeholder="Pincode" pattern="\d{6}" required /><select name="seat"><option value="exclusive">Exclusive</option><option value="shared">Shared (max 3)</option></select><button className="btn primary">Grant</button></form>
          <p className="note">Price is taken from the pincode. An exclusive seat blocks shared ones and vice versa; at most three shared seats per pincode.</p>
        </section>
      </div>

      <h2 className="h-sec">Active seats</h2>
      <div className="scroll"><table><thead><tr><th>Pincode</th><th>Company</th><th>Seat</th><th className="n">₹/month</th><th>Since</th><th></th></tr></thead><tbody>
        {(subs.data || []).map((s) => <tr key={s.id}><td><Link href={`/p/${s.pincode}`}>{s.pincode}</Link></td><td>{orgName.get(s.org_id)}</td><td>{s.seat}</td><td className="n">{inr(s.price_monthly)}</td><td>{s.starts_on}</td>
          <td><form action={endSeat}><input type="hidden" name="id" value={s.id} /><ConfirmButton small label="End" message="End seat?" /></form></td></tr>)}
        {!subs.data?.length && <tr className="empty-row"><td colSpan={6}>No active seats.</td></tr>}</tbody></table></div>

      <PipelinePanel />

      <div className="two" style={{ marginTop: 28 }}>
        <section className="panel"><h2>Recent pipeline stages</h2><div className="scroll"><table><tbody>{(runs.data || []).map((r, i) => <tr key={i}><td>{new Date(r.ran_at).toLocaleString('en-IN')}</td><td>{r.pincode}</td><td>{r.stage}</td></tr>)}</tbody></table></div></section>
        <section className="panel"><h2>Google calls by month</h2><table><tbody>{(usage.data || []).map((u) => <tr key={u.month + u.sku}><td>{u.month}</td><td>{u.sku.replace(/_/g, ' ')}</td><td className="n">{num(u.calls)} / {num(u.free_cap)}</td></tr>)}</tbody></table></section>
      </div>
    </main>
  );
}
