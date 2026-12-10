import Link from 'next/link';
import { getViewer } from '../../lib/viewer';
import { authClient } from '../../lib/supabase/server';
import { CRM_STAGE_LABEL, isCrmStage } from '../../lib/crm-stages';
import CrmPageHead from './_components/ui/CrmPageHead';

export const dynamic = 'force-dynamic';

type Opportunity = {
  id: string;
  facility_lead_id: number | null;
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
};

/** S2: org pipeline overview. Reads go through the authenticated client so RLS enforces tenant boundaries; failures render as errors (fail closed), never as empty pipeline. */
export default async function CrmPage() {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>CRM</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your organization pipeline.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>CRM</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }

  const client = await authClient();
  const [{ data: opps, error: oppErr }, { data: leads, error: leadErr }] = await Promise.all([
    client
      .from('opportunities')
      .select('id, facility_lead_id, status, est_kwp, est_value_inr, created_at')
      .eq('org_id', v.orgId)
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('crm_leads')
      .select('id, stage, owner_id, created_at')
      .eq('org_id', v.orgId)
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  if (oppErr || leadErr) {
    return (
      <main className="wrap band">
        <h1>CRM</h1>
        <p className="note">
          Pipeline is unavailable: {oppErr?.message || leadErr?.message} — the CRM tables or
          migrations may not be applied yet. No data is shown rather than a partial list.
        </p>
      </main>
    );
  }

  const opportunities = ((opps || []) as Opportunity[]).filter((o) => o && typeof o.id === 'string');
  const activeLeads = ((leads || []) as Lead[]).filter((l) => l && typeof l.id === 'string');
  const byStage = new Map<string, number>();
  for (const l of activeLeads) byStage.set(l.stage, (byStage.get(l.stage) ?? 0) + 1);

  return (
    <main className="wrap band">
      <CrmPageHead title={`Pipeline · ${v.orgName || 'Your organization'}`}
        description="Opportunities saved from verified leads, and the CRM leads they became."
        actions={<><Link className="btn" href="/crm/pipeline">Open pipeline board</Link><Link className="btn" href="/">Find leads</Link></>} />
      <div className="metrics" aria-label="Leads by stage">
        {['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'].map((stage) => (
          <div key={stage}>
            <b>{byStage.get(stage) ?? 0}</b>
            <span>{isCrmStage(stage) ? CRM_STAGE_LABEL[stage] : stage}</span>
          </div>
        ))}
      </div>
      <div className="two">
        <section>
          <div className="sec-h" style={{ marginTop: 0 }}><h2>Opportunities ({opportunities.length})</h2><span className="note">kWp and value are planning estimates</span></div>
          {opportunities.length === 0 ? (
            <p className="panel note">No opportunities yet. Save one from a verified lead row on a territory page or lead page.</p>
          ) : (
            <div className="scroll"><table className="stack-t">
              <thead><tr><th>Facility lead</th><th>Status</th><th className="n">kWp est.</th><th className="n">Value est.</th></tr></thead>
              <tbody>{opportunities.map((o) => (
                <tr key={o.id}>
                  <td data-l="Facility lead">{o.facility_lead_id != null ? <Link href={`/leads/${o.facility_lead_id}`}>Lead #{o.facility_lead_id}</Link> : '—'}</td>
                  <td data-l="Status"><span className="badge">{o.status}</span></td>
                  <td data-l="kWp est." className="n">{o.est_kwp ? o.est_kwp : '—'}</td>
                  <td data-l="Value est." className="n">{o.est_value_inr ? `₹${Number(o.est_value_inr).toLocaleString('en-IN')}` : '—'}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <section>
          <div className="sec-h" style={{ marginTop: 0 }}><h2>Active leads ({activeLeads.length})</h2><Link className="note" href="/crm/leads">All leads →</Link></div>
          {activeLeads.length === 0 ? (
            <p className="panel note">No active leads. Convert an opportunity to start the pipeline.</p>
          ) : (
            <div className="scroll"><table className="stack-t">
              <thead><tr><th>Lead</th><th>Stage</th><th>Owner</th></tr></thead>
              <tbody>{activeLeads.map((l) => (
                <tr key={l.id}>
                  <td data-l="Lead"><Link href={`/crm/leads/${l.id}`}>Lead {l.id.slice(0, 8)}…</Link></td>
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
