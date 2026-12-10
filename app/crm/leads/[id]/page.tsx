import Link from 'next/link';
import { getViewer } from '../../../../lib/viewer';
import { authClient } from '../../../../lib/supabase/server';
import { getOrgMembership } from '../../../../lib/authz';
import { isUuid } from '../../../../lib/authz-pure';
import {
  CRM_STAGE_LABEL,
  allowedStageTargets,
  buyerStageAllowed,
  isCrmStage,
  stageFieldGate,
} from '../../../../lib/crm-stages';
import { convertOpportunity, setLeadStage } from '../../actions';
import ConfirmButton from '../../../../components/ConfirmButton';
import ConvertToProjectButton from '../../_components/convert/ConvertToProjectButton';

export const dynamic = 'force-dynamic';

type Lead = {
  id: string;
  org_id: string;
  stage: string;
  owner_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  lost_reason: string | null;
  expected_value_inr: number | null;
  expected_close_on: string | null;
  next_follow_up_at: string | null;
  created_at: string | null;
};

type Activity = {
  id: string;
  type: string;
  body: string;
  occurred_at: string | null;
  due_at: string | null;
  done_at: string | null;
  created_at: string | null;
};

/** S3: lead detail. Header from an authenticated read, timeline from
 * `crm_activities` via the authenticated client, stage moves through the
 * `setLeadStage` server action only, and opportunity conversion through the
 * `convertOpportunity` server action with the deterministic idempotency key
 * `lead-for:<opportunityId>`. `won` is never offered (only via conversion);
 * `lost` requires a reason and owner/admin (mirrors action validation). */
export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Lead</h1>
        <p>
          <Link href="/login">Sign in</Link> to view this lead.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Lead</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }
  const orgId = v.orgId;
  const userId = v.userId;
  const { id } = await params;
  if (!isUuid(id)) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="note">Lead not found in this organization.</p>
      </main>
    );
  }

  const role = await getOrgMembership(userId, orgId);
  if (!role) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="note">You are not a member of this organization.</p>
      </main>
    );
  }
  const isManager = role === 'owner' || role === 'admin';

  const client = await authClient();
  const [{ data: leadData, error: leadErr }, { data: activityData, error: activityErr }] = await Promise.all([
    client
      .from('crm_leads')
      .select(
        'id, org_id, stage, owner_id, contact_id, opportunity_id, lost_reason, expected_value_inr, expected_close_on, next_follow_up_at, created_at',
      )
      .eq('id', id)
      .eq('org_id', orgId)
      .is('archived_at', null)
      .maybeSingle(),
    client
      .from('crm_activities')
      .select('id, type, body, occurred_at, due_at, done_at, created_at')
      .eq('org_id', orgId)
      .eq('lead_id', id)
      .is('archived_at', null)
      .order('occurred_at', { ascending: false })
      .limit(100),
  ]);

  if (leadErr) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="err" role="alert">
          Lead is unavailable: {leadErr.message} — no data is shown rather than a partial record.
        </p>
      </main>
    );
  }
  const lead = leadData as Lead | null;
  if (!lead) {
    return (
      <main className="wrap band">
        <p className="crumb">
          <Link href="/crm/leads">← Leads</Link>
        </p>
        <h1>Lead</h1>
        <p className="note">Lead not found in this organization.</p>
      </main>
    );
  }

  // Form-compatible wrappers: the shared actions return result objects, while
  // the `action` prop requires `void | Promise<void>`.
  async function moveStage(formData: FormData): Promise<void> {
    'use server';
    await setLeadStage(formData);
  }
  async function convertOpp(formData: FormData): Promise<void> {
    'use server';
    await convertOpportunity(formData);
  }

  const activities = ((activityData || []) as Activity[]).filter((a) => a && typeof a.id === 'string');

  // Active project check feeds the S6 slot contract below (display only here).
  const { data: projectData } = await client
    .from('projects')
    .select('id')
    .eq('org_id', orgId)
    .eq('lead_id', lead.id)
    .is('archived_at', null)
    .limit(1);
  const hasActiveProject = !!projectData && projectData.length > 0;

  // Stage options mirror the action/RPC validation: `won` is never offered
  // (allowedStageTargets already excludes it; the explicit filter is a second
  // layer). Buyers see only forward moves on their assigned leads.
  const gateCtx = {
    contactId: lead.contact_id,
    expectedValueInr: lead.expected_value_inr,
    expectedCloseOn: lead.expected_close_on,
    ownerId: lead.owner_id,
  };
  const targets = allowedStageTargets(lead.stage)
    .filter((s) => s !== 'won')
    .filter((s) => (isManager ? true : buyerStageAllowed(lead.stage, s, lead.owner_id, userId)));
  const options = targets.map((s) => ({
    stage: s,
    // `lost` collects its reason from the form input, so it is never
    // disabled for a missing reason here; the action enforces it.
    gate: s === 'lost' ? null : stageFieldGate(s, gateCtx),
  }));
  const unmetGates = options.filter((o) => o.gate).map((o) => `${o.stage}: ${o.gate}`);
  const canMove = isManager || lead.owner_id === userId;

  return (
    <main className="wrap band">
      <p className="crumb">
        <Link href="/crm/leads">← Leads</Link> · <Link href="/crm/pipeline">Pipeline</Link>
      </p>
      <h1>
        Lead {lead.id.slice(0, 8)}…{' '}
        <span className="badge">{isCrmStage(lead.stage) ? CRM_STAGE_LABEL[lead.stage] : lead.stage}</span>
      </h1>
      <dl className="kv panel">
        <dt>Owner</dt>
        <dd>{lead.owner_id === userId ? 'you' : lead.owner_id ? 'assigned' : 'unassigned'}</dd>
        <dt>Contact</dt>
        <dd>{lead.contact_id ?? '— required before qualification'}</dd>
        <dt>Expected value</dt>
        <dd>{lead.expected_value_inr != null ? `₹${Number(lead.expected_value_inr).toLocaleString('en-IN')}` : '—'}</dd>
        <dt>Expected close</dt>
        <dd>{lead.expected_close_on ?? '—'}</dd>
        <dt>Next follow-up</dt>
        <dd>{lead.next_follow_up_at ?? '—'}</dd>
        {lead.stage === 'lost' && (
          <>
            <dt>Lost reason</dt>
            <dd>{lead.lost_reason ?? '—'}</dd>
          </>
        )}
      </dl>

      <h2>Move stage</h2>
      {!canMove ? (
        <p className="note">This lead is assigned to someone else — buyers may only move their assigned leads.</p>
      ) : options.length === 0 ? (
        <p className="note">
          No stage moves available{lead.stage === 'won' ? ' — won is terminal.' : ' for your role on this lead.'}
        </p>
      ) : (
        <form action={moveStage} className="stack">
          <input type="hidden" name="org_id" value={orgId} />
          <input type="hidden" name="lead_id" value={lead.id} />
          <label>
            New stage
            <select name="stage" defaultValue={options[0].stage}>
              {options.map((o) => (
                <option key={o.stage} value={o.stage} disabled={o.gate !== null} title={o.gate ?? undefined}>
                  {CRM_STAGE_LABEL[o.stage]}
                  {o.gate ? ` — ${o.gate}` : ''}
                </option>
              ))}
            </select>
          </label>
          {options.some((o) => o.stage === 'lost') && (
            <label>
              Lost reason (required when setting lost)
              <input name="lost_reason" maxLength={2000} placeholder="Why was this lead lost?" />
            </label>
          )}
          {unmetGates.length > 0 && <p className="note">Blocked by missing requirements: {unmetGates.join('; ')}.</p>}
          <div>
            <button type="submit" className="btn primary">
              Move stage
            </button>
          </div>
        </form>
      )}

      <h2>Convert linked opportunity</h2>
      {!lead.opportunity_id ? (
        <p className="note">No linked opportunity on this lead — nothing to convert.</p>
      ) : !isManager ? (
        <p className="note">Only owners or admins convert opportunities.</p>
      ) : (
        <form action={convertOpp} className="stack">
          <input type="hidden" name="org_id" value={orgId} />
          <input type="hidden" name="opportunity_id" value={lead.opportunity_id} />
          <input type="hidden" name="idempotency_key" value={`lead-for:${lead.opportunity_id}`} />
          <p className="note">
            Converts opportunity {lead.opportunity_id.slice(0, 8)}… (idempotency key{' '}
            <code>lead-for:{lead.opportunity_id}</code> — safe to retry).
          </p>
          <div>
            <ConfirmButton label="Convert opportunity" message="Confirm convert" />
          </div>
        </form>
      )}

      <ConvertToProjectButton leadId={lead.id} orgId={orgId} hasActiveProject={hasActiveProject} />

      <h2>Timeline ({activities.length})</h2>
      {activityErr ? (
        <p className="err" role="alert">
          Timeline is unavailable: {activityErr.message}
        </p>
      ) : activities.length === 0 ? (
        <p className="note">No activity yet — notes, calls, visits, and stage changes will appear here.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {activities.map((a) => (
            <li key={a.id} className="panel" style={{ padding: 12 }}>
              <span className="badge">{a.type}</span>
              <span className="note">
                {a.occurred_at ? new Date(a.occurred_at).toLocaleString() : ''}
                {a.due_at ? ` · due ${new Date(a.due_at).toLocaleString()}` : ''}
              </span>
              <span className="strong">{a.body}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
