import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/viewer';
import { db } from '@/lib/supabase/admin';
import { inr } from '@/lib/format';

export const dynamic = 'force-dynamic';
export default async function Account() {
  const v = await getViewer();
  if (!v.userId) redirect('/login');
  const subs = v.orgId ? (await db().from('subscriptions').select('pincode, seat, price_monthly, status, starts_on, ends_on, pincodes(corporation, tier)').eq('org_id', v.orgId).order('pincode')).data || [] : [];
  return (
    <main className="wrap band">
      <h1 style={{ fontSize: 36 }}>{v.orgName || 'Your account'}</h1>
      <p className="note">Signed in as {v.email}{v.isAdmin ? ' · admin' : ''}</p>
      {!v.orgId && !v.isAdmin && <p>Your email is not linked to a subscribing company yet. Once your subscription is set up, your pincodes appear here.</p>}
      {subs.length > 0 && <div className="scroll"><table><thead><tr><th>Pincode</th><th>City</th><th>Tier</th><th>Seat</th><th className="n">₹/month</th><th>Status</th><th>Since</th><th></th></tr></thead><tbody>
        {subs.map((s) => { const p = s.pincodes as unknown as { corporation: string; tier: string } | null; return (
          <tr key={s.pincode}><td><Link href={`/p/${s.pincode}`}>{s.pincode}</Link></td><td>{p?.corporation}</td><td>{p?.tier}</td><td>{s.seat}</td><td className="n">{inr(s.price_monthly)}</td><td>{s.status}</td><td>{s.starts_on}</td>
            <td><a className="btn small" href={`/api/export?pincode=${s.pincode}`}>CSV</a></td></tr>); })}
      </tbody></table></div>}
    </main>
  );
}
