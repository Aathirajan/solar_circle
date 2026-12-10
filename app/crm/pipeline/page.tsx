import Link from 'next/link';
import { Suspense } from 'react';
import { getViewer } from '../../../lib/viewer';
import { authClient } from '../../../lib/supabase/server';
import { CRM_STAGES, CRM_STAGE_LABEL } from '../../../lib/crm-stages';
import { groupLeadsByStage, type S3Lead } from './helpers';

export const dynamic = 'force-dynamic';

type LeadRow = S3Lead & {
  owner_id: string | null;
};

/** S3: org pipeline kanban. Reads go through the authenticated client so RLS
 * enforces tenant boundaries; failures render as errors (fail closed), never
 * as an empty board. Mutations are never issued here — stage moves happen on
 * the lead detail page via the `setLeadStage` server action only. `won` is
 * display-only: it is settable ONLY by project conversion, never offered. */
export default async function PipelinePage() {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Pipeline</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your organization pipeline.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Pipeline</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }
  const orgId = v.orgId;
  const userId = v.userId;

  return (
    <main className="wrap band">
      <p className="crumb">
        <Link href="/crm">← CRM overview</Link> · <Link href="/crm/leads">Lead list</Link>
      </p>
      <h1>Pipeline · {v.orgName || 'Your organization'}</h1>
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
    .select('id, stage, owner_id, created_at')
    .eq('org_id', orgId)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    return (
      <p className="err" role="alert">
        Pipeline is unavailable: {error.message} — the CRM tables or migrations may not be applied yet.
        No data is shown rather than a partial board.
      </p>
    );
  }

  const leads = ((data || []) as LeadRow[]).filter((l) => l && typeof l.id === 'string');
  if (leads.length === 0) {
    return (
      <p className="note">
        No active leads yet. Convert an opportunity to start the pipeline — converted leads appear here
        grouped by stage.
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
                  Set only by project conversion — never moved here directly.
                </p>
              )}
              {cards.length === 0 ? (
                <p className="note">Empty.</p>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                  {cards.map((lead) => (
                    <li key={lead.id} className="panel" style={{ padding: 12 }}>
                      <Link href={`/crm/leads/${lead.id}`} className="strong">
                        Lead {lead.id.slice(0, 8)}…
                      </Link>
                      <span className="sub">
                        {lead.owner_id === userId
                          ? 'assigned to you'
                          : lead.owner_id
                            ? 'assigned'
                            : 'unassigned'}
                      </span>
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
