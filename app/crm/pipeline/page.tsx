import Link from 'next/link';
import { CRM_STAGES, CRM_STAGE_LABEL } from '@/lib/crm-stages';
import { INTEREST, labelOf } from '@/lib/crm-solar';
import { inr } from '@/lib/format';
import { crmMe, leadHref, loadWork, phonesFor, teamNames } from '@/lib/work-leads';
import { isDue, sortWork } from '@/lib/work-leads-pure';
import { crmViewer } from '@/lib/workspace';
import { CrmFailed, CrmSignIn } from '../_components/ui/CrmGate';
import LeadActions from '../_components/work/LeadActions';
import { actLead } from '../_components/work/LeadList';
import { groupLeadsByStage } from './helpers';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Board · SolarCircle', robots: { index: false } };

async function load(v: Awaited<ReturnType<typeof crmViewer>>) {
  const [leads, me, team] = await Promise.all([loadWork(v), crmMe(v.userId!, v.orgId), teamNames(v.orgId, v.personal)]);
  const started = sortWork(leads.filter((l) => l.leadId));
  // Numbers only fill in the contact form when a card moves to Interested.
  return { me, team, started, untouched: leads.length - started.length, phones: await phonesFor(v, started.filter((l) => !l.hasContact)) };
}

/** Leads being worked, by status. Companies nobody has called yet stay in Leads, or the first column would be hundreds long. */
export default async function BoardPage() {
  const v = await crmViewer();
  if (!v.userId) return <CrmSignIn title="Board" next="/crm/pipeline" />;
  if (!v.orgId) return <CrmFailed title="Board" />;
  const d = await load(v).catch((e: unknown) => { console.error(`Board could not load: ${e instanceof Error ? e.message : e}`); return null; });
  if (!d) return <CrmFailed title="Board" />;
  const groups = groupLeadsByStage(d.started);
  return (
    <main className="wrap band crm-page">
      <div className="pagehead"><div><h1>Board</h1><p className="lede">Leads you have started. Press a status to change it.</p></div>
        {d.untouched > 0 && <div className="actions"><Link className="btn" href="/crm/leads?stage=new&calls=none">{d.untouched.toLocaleString('en-IN')} not started yet</Link></div>}</div>
      <div className="scroll" tabIndex={0} role="region" aria-label="Leads by status"><div className="lanes">
        {CRM_STAGES.map((stage) => (
          <section key={stage} className="lane" aria-label={CRM_STAGE_LABEL[stage]}>
            <h2>{CRM_STAGE_LABEL[stage]} <span className="num">{groups[stage].length}</span></h2>
            {groups[stage].length === 0 ? <p className="note">No leads</p> : <ul>{groups[stage].map((l) => {
              const href = leadHref(v, l);
              return (
                <li key={l.key}>
                  {href ? <Link href={href} className="strong">{l.name}</Link> : <b className="strong">{l.name}</b>}
                  <span className="sub">{[labelOf(INTEREST, l.interest), l.value != null && inr(l.value), l.ownerId && l.ownerId !== v.userId && `With ${d.team[l.ownerId] ?? 'a teammate'}`].filter(Boolean).join(' · ')}</span>
                  {isDue(l) && <span className="badge warn">Follow-up due</span>}
                  <LeadActions statusOnly lead={actLead(l)} phones={d.phones.get(l.key) ?? []} me={d.me} />
                </li>);
            })}</ul>}
          </section>))}
      </div></div>
    </main>
  );
}
