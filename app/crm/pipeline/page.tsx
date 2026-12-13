import Link from 'next/link';
import { Suspense } from 'react';
import { crmViewer } from '../../../lib/workspace';
import { authClient } from '../../../lib/supabase/server';
import { CRM_STAGES, CRM_STAGE_LABEL } from '../../../lib/crm-stages';
import { groupLeadsByStage, type S3Lead } from './helpers';
import { crmName, type OppEmbed } from '../../../lib/crm-names';
import { INTEREST, labelOf, oneSolar } from '../../../lib/crm-solar';

export const dynamic = 'force-dynamic';

type LeadRow = S3Lead & {
  owner_id: string | null;
  opportunities: OppEmbed | null;
  crm_solar: { interest: string | null; monthly_bill_inr: number | null } | null;
};

/** S3: org pipeline kanban. Reads go through the authenticated client so RLS
 * enforces tenant boundaries; failures render as errors (fail closed), never
 * as an empty board. Mutations are never issued here — stage moves happen on
 * the lead detail page via the `setLeadStage` server action only. `won` is
 * display-only: it is settable ONLY by project conversion, never offered. */
export default async function PipelinePage() {
  const v = await crmViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Pipeline</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your pipeline.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Pipeline</h1>
        <p className="note">Your CRM could not be opened just now. Reload the page; if it keeps happening, contact SolarCircle.</p>
      </main>
    );
  }
  const orgId = v.orgId;
  const userId = v.userId;

  return (
    <main className="wrap band crm-page">
      <p className="crumb">
        <Link href="/crm">← CRM overview</Link> · <Link href="/crm/leads">Lead list</Link>
      </p>
      <h1>Pipeline · {v.personal ? 'My workspace' : v.orgName || 'Your company'}</h1>
      <Suspense fallback={<BoardSkeleton />}>
        <PipelineBoard orgId={orgId} userId={userId} />
      </Suspense>
    </main>
  );
}

function BoardSkeleton() {
  return (
    <div className="scroll" aria-label="Loading pipeline">
      <div style={{ display: 'flex', gap: 12, minWidth: 900 }}>
        {CRM_STAGES.map((stage) => (
          <div key={stage} className="panel" style={{ flex: '1 0 220px' }}>
            <div className="skel" style={{ height: 16, width: '60%', marginBottom: 12 }} />
            <div className="skel" style={{ height: 44, marginBottom: 8 }} />
            <div className="skel" style={{ height: 44 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

async function PipelineBoard({ orgId, userId }: { orgId: string; userId: string }) {
  const client = await authClient();
  const { data, error } = await client
    .from('crm_leads')
    .select('id, stage, owner_id, created_at, opportunities!opportunity_id(facility_lead_id, snapshot), crm_solar(interest, monthly_bill_inr)')
    .eq('org_id', orgId)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    console.error(`CRM pipeline read failed: ${error.message}`);
    return <p className="err" role="alert">Your pipeline could not be loaded. Reload the page to try again.</p>;
  }

  const leads = ((data || []) as unknown as LeadRow[]).filter((l) => l && typeof l.id === 'string');
  if (leads.length === 0) {
    return (
      <p className="note">
        No active leads yet. Press Start lead on a saved company in the CRM overview and it appears here.
      </p>
    );
  }

  const groups = groupLeadsByStage(leads);

  return (
    <div className="scroll">
      <div style={{ display: 'flex', gap: 12, minWidth: 900, alignItems: 'flex-start' }}>
        {CRM_STAGES.map((stage) => {
          const cards = groups[stage];
          return (
            <section key={stage} className="panel" style={{ flex: '1 0 220px' }} aria-label={`${CRM_STAGE_LABEL[stage]} column`}>
              <h2 style={{ fontSize: 16, margin: '0 0 4px' }}>
                {CRM_STAGE_LABEL[stage]} <span className="badge">{cards.length}</span>
              </h2>
              {stage === 'won' && (
                <p className="note" style={{ margin: '0 0 8px' }}>
                  Leads land here when you mark them as won.
                </p>
              )}
              {cards.length === 0 ? (
                <p className="note">Empty.</p>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                  {cards.map((lead) => (
                    <li key={lead.id} className="panel" style={{ padding: 12 }}>
                      <Link href={`/crm/leads/${lead.id}`} className="strong">
                        {crmName(lead.opportunities, lead.id)}
                      </Link>
                      <span className="sub">
                        {lead.owner_id === userId
                          ? 'assigned to you'
                          : lead.owner_id
                            ? 'assigned'
                            : 'unassigned'}
                      </span>
                      {oneSolar(lead.crm_solar)?.interest && <span className="sub">{labelOf(INTEREST, oneSolar(lead.crm_solar)?.interest)}</span>}
                      {oneSolar(lead.crm_solar)?.monthly_bill_inr != null && <span className="sub">₹{Number(oneSolar(lead.crm_solar)?.monthly_bill_inr).toLocaleString('en-IN')} bill a month</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
