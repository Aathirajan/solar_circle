import Link from 'next/link';
import { Suspense } from 'react';
import { getViewer } from '../../../lib/viewer';
import { authClient } from '../../../lib/supabase/server';
import ActivityTimeline, { type TimelineActivity } from '../_components/activity/ActivityTimeline';

export const dynamic = 'force-dynamic';

const FILTER_TYPES = ['note', 'call', 'visit', 'whatsapp', 'stage_change', 'followup'] as const;

function LoadingActivities() {
  return (
    <div aria-busy="true" aria-label="Loading activities">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="skel" style={{ height: 40, marginBottom: 12 }} />
      ))}
    </div>
  );
}

/** Org-wide timeline, newest first, optionally filtered by type. */
async function ActivityList({ orgId, type }: { orgId: string; type: string | null }) {
  const client = await authClient();
  let query = client
    .from('crm_activities')
    .select('id, type, body, lead_id, opportunity_id, occurred_at, due_at, done_at, created_at')
    .eq('org_id', orgId)
    .is('archived_at', null)
    .order('occurred_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200);
  if (type) query = query.eq('type', type);

  const { data, error } = await query;
  if (error) {
    return (
      <p className="err">
        Activity is unavailable: {error.message} — the CRM tables or migrations may not be applied
        yet. No data is shown rather than a partial list.
      </p>
    );
  }

  const items = ((data || []) as TimelineActivity[]).filter((a) => a && typeof a.id === 'string');
  if (items.length === 0) {
    return (
      <p className="note">
        {type ? `No ${type} activities yet — try another type.` : 'No activities yet.'} Log the
        first one from a lead or opportunity.
      </p>
    );
  }
  return <ActivityTimeline items={items} />;
}

/** S4 activities: org-wide timeline via the authenticated client (RLS-enforced). */
export default async function ActivitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Activity</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your organization activity.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Activity</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }

  const sp = await searchParams;
  const active = (FILTER_TYPES as readonly string[]).includes(sp.type ?? '') ? (sp.type as string) : null;

  return (
    <main className="wrap band">
      <p className="crumb">
        <Link href="/crm">← Pipeline</Link> · <Link href="/crm/tasks">Open follow-ups</Link>
      </p>
      <h1>Activity · {v.orgName || 'Your organization'}</h1>
      <div className="chips" role="group" aria-label="Filter by activity type">
        <Link
          className="chip"
          aria-pressed={active === null}
          href="/crm/activities"
        >
          all
        </Link>
        {FILTER_TYPES.map((t) => (
          <Link
            key={t}
            className="chip"
            aria-pressed={active === t}
            href={`/crm/activities?type=${t}`}
          >
            {t}
          </Link>
        ))}
      </div>
      <Suspense fallback={<LoadingActivities />}>
        <ActivityList orgId={v.orgId} type={active} />
      </Suspense>
    </main>
  );
}
