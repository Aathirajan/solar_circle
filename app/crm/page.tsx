import Link from 'next/link';
import { crmViewer } from '../../lib/workspace';
import { authClient } from '../../lib/supabase/server';
import { CRM_STAGE_LABEL, isCrmStage } from '../../lib/crm-stages';
import CrmPageHead from './_components/ui/CrmPageHead';
import { crmName, type OppEmbed } from '../../lib/crm-names';
import { oneSolar, summarizeCalls, type CallRow } from '../../lib/crm-solar';
import { bucketFollowup } from './_components/activity/followups';
import ActionForm from '@/components/ActionForm';
import { startLeadForm } from './form-actions';

export const dynamic = 'force-dynamic';

type Opportunity = {
  id: string;
  facility_lead_id: number | null;
  snapshot: OppEmbed['snapshot'];
  status: string;
  est_kwp: number | null;
  est_value_inr: number | null;
  created_at: string | null;
};

type Lead = {
  id: string;
  stage: string;
  owner_id: string | null;
  created_at: string | null;
  opportunities: OppEmbed | null;
  crm_solar: { interest: string | null } | null;
};

/** S2: org pipeline overview. Reads go through the authenticated client so RLS enforces tenant boundaries; failures render as errors (fail closed), never as empty pipeline. */
export default async function CrmPage() {
  const v = await crmViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>CRM</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your pipeline.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>CRM</h1>
        <p className="note">Your CRM could not be opened just now. Reload the page; if it keeps happening, contact SolarCircle.</p>
      </main>
    );
  }

  const client = await authClient();
  const [{ data: opps, error: oppErr }, { data: leads, error: leadErr }, { data: acts }] = await Promise.all([
    client
      .from('opportunities')
      .select('id, facility_lead_id, snapshot, status, est_kwp, est_value_inr, created_at')
      .eq('org_id', v.orgId)
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('crm_leads')
      .select('id, stage, owner_id, created_at, opportunities!opportunity_id(facility_lead_id, snapshot), crm_solar(interest)')
      .eq('org_id', v.orgId)
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(200),
    client.from('crm_activities').select('lead_id, type, outcome, occurred_at, due_at')
      .eq('org_id', v.orgId).is('archived_at', null).not('lead_id', 'is', null)
      .or('type.eq.call,and(type.eq.followup,done_at.is.null)')
      .order('occurred_at', { ascending: false }).limit(1000),
  ]);
  if (oppErr || leadErr) {
    console.error(`CRM overview read failed: ${(oppErr || leadErr)?.message}`);
    return (
      <main className="wrap band">
        <h1>CRM</h1>
        <p className="err" role="alert">Your CRM could not be loaded. Reload the page to try again.</p>
      </main>
    );
  }

  const opportunities = ((opps || []) as Opportunity[]).filter((o) => o && typeof o.id === 'string');
  const activeLeads = ((leads || []) as unknown as Lead[]).filter((l) => l && typeof l.id === 'string');
  const activity = (acts || []) as (CallRow & { type: string; due_at: string | null })[];
  const calls = summarizeCalls(activity.filter((a) => a.type === 'call'));
  const leadIds = new Set(activeLeads.map((l) => l.id));
  // One per lead, so each number matches the filtered list it opens.
  const due = new Set(activity.filter((a) => a.type === 'followup' && leadIds.has(a.lead_id!) && ['overdue', 'due-today'].includes(bucketFollowup(a.due_at))).map((a) => a.lead_id)).size;
  const todo: [string, number, string][] = [
    ['Not called yet', activeLeads.filter((l) => !calls.has(l.id)).length, '/crm/leads?calls=none'],
    ['Called, not reached', activeLeads.filter((l) => calls.has(l.id) && !calls.get(l.id)!.spoke).length, '/crm/leads?calls=unreached'],
    ['Follow-ups due', due, '/crm/leads?calls=due'],
    ['Very interested', activeLeads.filter((l) => oneSolar(l.crm_solar)?.interest === 'hot').length, '/crm/leads?interest=hot'],
  ];
  const byStage = new Map<string, number>();
  for (const l of activeLeads) byStage.set(l.stage, (byStage.get(l.stage) ?? 0) + 1);

  return (
    <main className="wrap band">
      <CrmPageHead title={`Pipeline · ${v.personal ? 'My workspace' : v.orgName || 'Your company'}`}
        description="Companies you saved, and the leads you are working."
        actions={<><Link className="btn" href="/crm/pipeline">Open pipeline board</Link><Link className="btn" href="/">Find leads</Link></>} />
      <h2>Today</h2>
      <div className="metrics metrics-link" aria-label="What needs doing">
        {todo.map(([label, n, href]) => <Link key={label} href={href}><b>{n}</b><span>{label}</span></Link>)}
      </div>
      <h2>Stages</h2>
      <div className="metrics metrics-link metrics-7" aria-label="Leads by stage">
        {['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].map((stage) => (
          <Link key={stage} href={`/crm/leads?stage=${stage}`}>
            <b>{byStage.get(stage) ?? 0}</b>
            <span>{isCrmStage(stage) ? CRM_STAGE_LABEL[stage] : stage}</span>
          </Link>
        ))}
      </div>
      <div className="two">
        <section>
          <div className="sec-h" style={{ marginTop: 0 }}><h2>Saved companies ({opportunities.length})</h2></div>
          {opportunities.length === 0 ? (
            <p className="panel note">Nothing saved yet. Open a territory and press Save to CRM on a lead.</p>
          ) : (
            <div className="scroll"><table className="stack-t">
              <thead><tr><th>Company</th><th>Status</th><th>Next</th></tr></thead>
              <tbody>{opportunities.map((o) => (
                <tr key={o.id}>
                  <td data-l="Company">{o.facility_lead_id != null ? <Link href={`/leads/${o.facility_lead_id}`}>{crmName(o, o.id)}</Link> : '—'}</td>
                  <td data-l="Status"><span className="badge">{o.status}</span></td>
                  <td data-l="Next"><span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                    {(o.status === 'saved' || o.status === 'pursuing') && <ActionForm action={startLeadForm}>
                      <input type="hidden" name="org_id" value={v.orgId!} /><input type="hidden" name="opportunity_id" value={o.id} />
                      <input type="hidden" name="owner_id" value={v.userId!} /><button className="btn small">Start lead</button></ActionForm>}
                    {o.facility_lead_id != null && <Link className="btn small" href={`/leads/${o.facility_lead_id}/proposal`}>Proposal</Link>}
                  </span></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <section>
          <div className="sec-h" style={{ marginTop: 0 }}><h2>Active leads ({activeLeads.length})</h2><Link className="note" href="/crm/leads">All leads →</Link></div>
          {activeLeads.length === 0 ? (
            <p className="panel note">No active leads. Press Start lead on a saved company to begin.</p>
          ) : (
            <div className="scroll"><table className="stack-t">
              <thead><tr><th>Lead</th><th>Stage</th><th>Owner</th></tr></thead>
              <tbody>{activeLeads.map((l) => (
                <tr key={l.id}>
                  <td data-l="Lead"><Link href={`/crm/leads/${l.id}`}>{crmName(l.opportunities, l.id)}</Link></td>
                  <td data-l="Stage"><span className="badge">{isCrmStage(l.stage) ? CRM_STAGE_LABEL[l.stage] : l.stage}</span></td>
                  <td data-l="Owner">{l.owner_id === v.userId ? 'you' : l.owner_id ? 'assigned' : 'unassigned'}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
      </div>
    </main>
  );
}
