import Link from 'next/link';
import { Suspense } from 'react';
import { getViewer } from '../../../lib/viewer';
import { authClient } from '../../../lib/supabase/server';
import ActivityTimeline, { type TimelineActivity } from '../_components/activity/ActivityTimeline';
import { bucketFollowup } from '../_components/activity/followups';

export const dynamic = 'force-dynamic';

type FollowupRow = TimelineActivity & { org_id: string };

function LoadingTasks() {
  return (
    <div aria-busy="true" aria-label="Loading follow-ups">
      {[0, 1, 2].map((i) => (
        <div key={i} className="skel" style={{ height: 44, marginBottom: 12 }} />
      ))}
    </div>
  );
}

/** Open follow-ups across leads and opportunities, earliest due first. */
async function FollowupList({ orgId }: { orgId: string }) {
  const client = await authClient();
  const { data, error } = await client
    .from('crm_activities')
    .select('id, org_id, type, body, lead_id, opportunity_id, occurred_at, due_at, done_at, created_at')
    .eq('org_id', orgId)
    .eq('type', 'followup')
    .is('done_at', null)
    .is('archived_at', null)
    .order('due_at', { ascending: true, nullsFirst: true })
    .limit(200);

  if (error) {
    return (
      <p className="err">
        Follow-ups are unavailable: {error.message} — the CRM tables or migrations may not be
        applied yet. No data is shown rather than a partial list.
      </p>
    );
  }

  const rows = ((data || []) as FollowupRow[]).filter((r) => r && typeof r.id === 'string');
  if (rows.length === 0) {
    return (
      <p className="note">
        No open follow-ups. Schedule one from a lead or opportunity with the activity form.
      </p>
    );
  }

  const overdue = rows.filter((r) => bucketFollowup(r.due_at) === 'overdue').length;
  return (
    <>
      {overdue > 0 ? (
        <p className="err">
          {overdue} follow-up{overdue === 1 ? ' is' : 's are'} overdue — due dates are highlighted
          below.
        </p>
      ) : null}
      <div className="scroll">
        <table className="stack-t">
          <thead>
            <tr>
              <th>Due</th>
              <th>What</th>
              <th>Parent</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const bucket = bucketFollowup(r.due_at);
              const due = r.due_at ? new Date(r.due_at).toLocaleDateString('en-IN') : 'no date';
              return (
                <tr key={r.id}>
                  <td data-l="Due">
                    {bucket === 'overdue' ? <span className="badge warn">overdue · {due}</span> : due}
                    {bucket === 'due-today' ? <span className="badge prime">today</span> : null}
                  </td>
                  <td data-l="What">{r.body || 'Follow-up'}</td>
                  <td data-l="Parent">
                    {r.lead_id ? `lead ${r.lead_id.slice(0, 8)}` : ''}
                    {r.opportunity_id ? `opp ${r.opportunity_id.slice(0, 8)}` : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h2>Timeline view</h2>
      <ActivityTimeline items={rows} />
    </>
  );
}

/** S4 tasks: open follow-ups org-wide via the authenticated client (RLS-enforced). */
export default async function TasksPage() {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Follow-ups</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your organization follow-ups.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Follow-ups</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }

  return (
    <main className="wrap band">
      <p className="crumb">
        <Link href="/crm">← Pipeline</Link> · <Link href="/crm/activities">All activity</Link>
      </p>
      <h1>Open follow-ups · {v.orgName || 'Your organization'}</h1>
      <Suspense fallback={<LoadingTasks />}>
        <FollowupList orgId={v.orgId} />
      </Suspense>
    </main>
  );
}
