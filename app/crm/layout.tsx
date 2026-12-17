import Link from 'next/link';
import { loadSeatNotices } from '@/lib/work-leads';
import { crmViewer } from '@/lib/workspace';
import CrmNav from './_components/ui/CrmNav';

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Shared CRM chrome: the section bar and, when a seat is about to end or just has, how to keep it.
 * Display only: each page keeps its own gate. */
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const v = await crmViewer();
  if (!v.userId || !v.orgId) return <>{children}</>;
  const notices = await loadSeatNotices(v.orgId);
  return (<>
    <CrmNav />
    {notices.length > 0 && <div className="wrap seatnote" role="note">{notices.slice(0, 3).map((n) => (
      <p key={n.pincode} className="callout">Your {n.trial ? 'free trial' : 'seat'} on {n.pincode} {n.ended ? 'ended' : 'ends'} on {day(n.endsOn)}. <Link href={`/pay/${n.pincode}`}>{n.ended ? `Get ${n.pincode} back` : `Keep ${n.pincode}`}</Link></p>))}</div>}
    {children}
  </>);
}
