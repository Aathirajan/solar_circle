'use client';

import { useState } from 'react';
import { logActivity } from '../../actions';

/** Void-returning form wrapper: the RPC result is surfaced by revalidation, not by the form. */
async function logAction(formData: FormData): Promise<void> {
  await logActivity(formData);
}

const TYPES = ['note', 'call', 'visit', 'whatsapp', 'followup'] as const;

/**
 * S4 activity form. Wraps the `logActivity` server action (which validates
 * inputs, pre-checks buyer assignment, and calls `crm_log_activity`) — this
 * component only collects fields. `stage_change` is omitted: stages move via
 * the stage action, never by hand-typing. Follow-ups require a due date,
 * mirroring the contract; the server parser re-enforces it.
 */
export default function LogActivityForm({
  orgId,
  leadId,
  opportunityId,
}: {
  orgId: string;
  leadId?: string | null;
  opportunityId?: string | null;
}) {
  const [type, setType] = useState<(typeof TYPES)[number]>('note');
  const needsDue = type === 'followup';

  return (
    <form action={logAction} className="stack">
      <input type="hidden" name="org_id" value={orgId} />
      {leadId ? <input type="hidden" name="lead_id" value={leadId} /> : null}
      {opportunityId ? <input type="hidden" name="opportunity_id" value={opportunityId} /> : null}
      <label htmlFor="log-type">Activity type</label>
      <select
        id="log-type"
        name="type"
        value={type}
        onChange={(e) => setType(e.target.value as (typeof TYPES)[number])}
      >
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {t === 'followup' ? 'followup (needs a due date)' : t}
          </option>
        ))}
      </select>
      <label htmlFor="log-body">Details</label>
      <textarea id="log-body" name="body" required maxLength={4000} placeholder="What happened or needs to happen?" />
      <label htmlFor="log-due">Due date{needsDue ? ' (required for follow-ups)' : ' (follow-ups only)'}</label>
      <input id="log-due" name="due_at" type="date" required={needsDue} />
      <button className="btn primary" style={{ justifySelf: 'start' }}>
        {needsDue ? 'Schedule follow-up' : 'Log activity'}
      </button>
      {leadId ? (
        <p className="note">
          Buyer flows pre-check the assigned lead: buyers may only log on leads assigned to them.
        </p>
      ) : null}
    </form>
  );
}
