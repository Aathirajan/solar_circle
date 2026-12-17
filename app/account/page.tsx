import Link from 'next/link';
import { redirect } from 'next/navigation';
import { loginHref } from '@/lib/next-path';
import { getViewer } from '@/lib/viewer';
import { db } from '@/lib/supabase/admin';
import { inr } from '@/lib/format';
import { isTrial, seatLive } from '@/lib/seats-pure';
import ActionForm from '@/components/ActionForm';
import { inviteMember } from './actions';

/** members.role as people read it. `buyer` is the stored name for a regular teammate. */
const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', buyer: 'Member' };

export const dynamic = 'force-dynamic';
export default async function Account() {
  const v = await getViewer();
  if (!v.userId) redirect(loginHref('/account'));
  const subs = v.orgId ? (await db().from('subscriptions').select('id, pincode, seat, price_monthly, status, starts_on, ends_on, pincodes(corporation, tier)').eq('org_id', v.orgId).order('pincode').order('created_at', { ascending: false })).data || [] : [];
  const reqs = v.userId ? (await db().from('reservation_requests').select('pincode, seat, company, status, created_at').eq('user_id', v.userId).order('created_at', { ascending: false }).limit(20)).data || [] : [];
  const team = v.orgId ? (await db().from('members').select('email, role').eq('org_id', v.orgId).order('email')).data || [] : [];
  const myRole = (team as { email: string; role: string }[]).find((m) => m.email === v.email)?.role;
  const isOwner = myRole === 'owner' || v.isAdmin;
  return (
    <main className="wrap band">
      <header className="pagehead"><div><p className="eyebrow">Account</p><h1>{(!v.personal && v.orgName) || 'Your account'}</h1>
        <p className="lede">Signed in as {v.email}{v.isAdmin ? ' · admin' : ''}</p></div>
        {<div className="actions"><Link className="btn" href="/crm">My leads</Link><Link className="btn" href="/">Territories</Link></div>}</header>
      {(!v.orgId || v.personal) && !v.isAdmin && <p>You can use the CRM on your own. Set up a company only to share it with teammates; your CRM records move with you. <Link href="/onboarding" className="btn" style={{ marginLeft: 8 }}>Set up a company</Link></p>}
      {reqs.length > 0 && <>
        <h2 className="h-sec">Your reservation requests</h2>
        <div className="scroll"><table><thead><tr><th>When</th><th>Pincode</th><th>Seat</th><th>Status</th></tr></thead><tbody>
          {reqs.map((r) => <tr key={`${r.pincode}-${r.created_at}`}><td>{new Date(r.created_at).toLocaleDateString('en-IN')}</td><td><Link href={`/p/${r.pincode}`}>{r.pincode}</Link></td><td>{r.seat}</td><td>{r.status === 'new' ? 'Received — we will call you back' : r.status}</td></tr>)}
        </tbody></table></div>
        <p className="note">New requests are reviewed by our team before seats are granted. We usually respond within one working day.</p>
      </>}
      {subs.length > 0 && <><h2 className="h-sec" style={{ marginTop: 0 }}>Your territories</h2><div className="scroll"><table><thead><tr><th>Pincode</th><th>City</th><th>Tier</th><th>Seat</th><th className="n">₹/month</th><th>Status</th><th>Since</th><th>Until</th><th></th></tr></thead><tbody>
        {subs.map((s, i) => { const p = s.pincodes as unknown as { corporation: string; tier: string } | null; return (
          <tr key={s.id}><td><Link href={`/p/${s.pincode}`}>{s.pincode}</Link></td><td>{p?.corporation}</td><td>{p?.tier}</td><td>{s.seat}</td><td className="n">{isTrial(s) ? 'Free trial' : inr(s.price_monthly)}</td><td>{seatLive(s) ? 'active' : s.status === 'active' ? 'ended' : s.status}</td><td>{s.starts_on}</td><td>{s.ends_on ?? '–'}</td>
            <td>{s.ends_on && subs[i - 1]?.pincode !== s.pincode && <Link className="btn small" href={`/pay/${s.pincode}`}>Pay by UPI</Link>}</td></tr>); })}
      </tbody></table></div></>}
      {v.orgId && !v.personal && <>
        <h2 className="h-sec">Team</h2>
        <div className="scroll"><table><thead><tr><th>Email</th><th>Role</th></tr></thead><tbody>
          {(team as { email: string; role: string }[]).map((m) => <tr key={m.email}><td>{m.email}{m.email === v.email ? ' (you)' : ''}</td><td>{ROLE[m.role] ?? m.role}</td></tr>)}
        </tbody></table></div>
        {isOwner ? (
          <ActionForm action={inviteMember} className="stack" style={{ maxWidth: 480, marginTop: 12 }} clearOnOk>
            <label htmlFor="iemail">Invite a teammate</label>
            <input id="iemail" name="email" type="email" required placeholder="colleague@company.in" autoComplete="email" />
            <label htmlFor="irole">Role</label>
            <select id="irole" name="role" defaultValue="buyer"><option value="buyer">Member: works the leads assigned to them</option><option value="admin">Admin: assigns and manages every lead</option></select>
            <button className="btn primary" style={{ justifySelf: 'start' }}>Send invite</button>
          </ActionForm>
        ) : <p className="note">Only the workspace owner can invite teammates{myRole ? ` (your role: ${ROLE[myRole] ?? myRole})` : ''}.</p>}
      </>}
    </main>
  );
}
