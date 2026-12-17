import Link from 'next/link';
import { CRM_STAGES, CRM_STAGE_LABEL } from '@/lib/crm-stages';
import { db } from '@/lib/supabase/admin';
import { crmMe, loadWork, phonesFor, teamNames } from '@/lib/work-leads';
import { buildQueue } from '@/lib/work-leads-pure';
import { crmViewer } from '@/lib/workspace';
import { CrmFailed, CrmSignIn } from './_components/ui/CrmGate';
import LeadList from './_components/work/LeadList';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Today · SolarCircle', robots: { index: false } };

const SHOWN = 10;

async function load(v: Awaited<ReturnType<typeof crmViewer>>, everyone: boolean) {
  const [leads, me, team] = await Promise.all([loadWork(v), crmMe(v.userId!, v.orgId), teamNames(v.orgId, v.personal)]);
  const q = buildQueue(leads, me, everyone);
  const due = q.due.slice(0, 50), retry = q.retry.slice(0, SHOWN), fresh = q.fresh.slice(0, SHOWN);
  const phones = await phonesFor(v, [...due, ...retry, ...fresh]);
  return { leads, me, team, q, due, retry, phones, fresh };
}

function Group({ title, all, href, shown, children }: { title: string; all: number; href: string; shown: number; children: React.ReactNode }) {
  if (shown === 0) return null;
  return <section><div className="sec-h"><h2>{title}</h2>{all > shown && <Link href={href}>See all {all.toLocaleString('en-IN')}</Link>}</div>{children}</section>;
}

/** Today: who to call, in order. Promised follow-ups, people not reached yet, then new companies. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ team?: string }> }) {
  const v = await crmViewer();
  if (!v.userId) return <CrmSignIn title="Today" next="/crm" />;
  if (!v.orgId) return <CrmFailed title="Today" />;
  const everyone = (await searchParams).team === '1';
  const d = await load(v, everyone).catch((e: unknown) => { console.error(`Today could not load: ${e instanceof Error ? e.message : e}`); return null; });
  if (!d) return <CrmFailed title="Today" />;
  if (d.leads.length === 0) return <NoLeads userId={v.userId} isAdmin={v.isAdmin} held={[...v.pincodes]} />;

  const { leads, q, phones, me, team } = d;
  const list = { phones, v, me, team };
  return (
    <main className="wrap band crm-page">
      <header className="pagehead"><div><h1>Today</h1>
        <p className="lede">{q.due.length > 0 ? `${q.due.length} follow-up${q.due.length === 1 ? '' : 's'} due. Start at the top.` : d.retry.length > 0 ? 'No follow-ups due. Try the people you could not reach.' : d.fresh.length > 0 ? 'No follow-ups due. Call some new companies.' : 'Nothing to call today.'}</p></div>
        {Object.keys(team).length > 1 && <div className="chips"><Link className="chip" aria-current={!everyone ? 'true' : undefined} href="/crm">My leads</Link><Link className="chip" aria-current={everyone ? 'true' : undefined} href="/crm?team=1">Whole team</Link></div>}
      </header>
      <Group title="Follow-ups due" all={q.due.length} shown={d.due.length} href="/crm/leads?calls=due"><LeadList leads={d.due} {...list} /></Group>
      <Group title="Try again" all={q.retry.length} shown={d.retry.length} href="/crm/leads?calls=unreached"><LeadList leads={d.retry} {...list} /></Group>
      <Group title="New companies to call" all={q.fresh.length} shown={d.fresh.length} href="/crm/leads?stage=new&calls=none"><LeadList leads={d.fresh} {...list} /></Group>
      {leads.some((l) => l.leadId) && <section><div className="sec-h"><h2>Leads by status</h2><Link href="/crm/activities">Recent activity</Link></div>
        <div className="metrics metrics-link metrics-7">{CRM_STAGES.map((s) => <Link key={s} href={`/crm/leads?stage=${s}`}><b>{leads.filter((l) => l.stage === s).length.toLocaleString('en-IN')}</b><span>{CRM_STAGE_LABEL[s]}</span></Link>)}</div></section>}
    </main>
  );
}

/** First visit. One thing to do, or where an earlier request stands. */
async function NoLeads({ userId, isAdmin, held }: { userId: string; isAdmin: boolean; held: string[] }) {
  const { data: asked, error } = await db().from('reservation_requests').select('pincode').eq('user_id', userId).eq('status', 'new').order('created_at', { ascending: false }).limit(5);
  if (error) console.error(`reservation lookup failed: ${error.message}`);
  const pins = [...new Set((asked || []).map((r) => r.pincode as string))];
  return (
    <main className="wrap band narrow">
      <h1>{held.length ? 'Your leads are being prepared' : pins.length ? 'We have your request' : 'Choose a pincode to get leads'}</h1>
      <p className="lede">{held.length ? `There are no verified leads in ${held.join(', ')} yet. They appear here as soon as they are checked.`
        : pins.length ? `You asked for ${pins.join(', ')}. The companies to call appear here once it is yours.`
          : 'Each pincode comes with its verified factory rooftops. Once you have one, the companies to call appear here.'}</p>
      <p><a className="btn primary" href="/#territories">{pins.length || held.length ? 'See other pincodes' : 'Choose a pincode'}</a>{isAdmin && <> <Link className="btn" href="/admin">Open admin</Link></>}</p>
    </main>
  );
}
