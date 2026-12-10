'use client';

/**
 * S2 Save-to-CRM button (subscriber-only).
 *
 * Posts `facility_lead_id` + `org_id` to the existing `saveOpportunity`
 * server action (`app/crm/actions.ts`). Passes NO actor — the action resolves
 * the actor id from `getViewer()` itself. Renders nothing when there is no
 * org (anonymous visitors, platform admins, signed-in users without an org),
 * so callers only need the existing subscriber/`canSeePincode` gates on
 * their page. Shows the idempotent created/exists result and friendly
 * errors; never touches the database directly.
 */
import { useState } from 'react';
import { saveOpportunity } from '../../actions';

type Props = {
  /** Org the opportunity is saved into. Null hides the button. */
  orgId: string | null;
  /** Global facility lead id (msme_leads.lead_id), NOT a CRM row id. */
  facilityLeadId: number;
  /**
   * Who the new opportunity is assigned to. Pages pass the viewer's own id
   * so buyer self-assign works; owner/admin may assign anyone (RPC-enforced).
   */
  assignedTo?: string | null;
};

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; created: boolean }
  | { kind: 'error'; message: string };

function friendlyMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : 'save failed';
  return `Couldn't save to CRM: ${raw}`;
}

export default function SaveOpportunityButton({ orgId, facilityLeadId, assignedTo }: Props) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  if (!orgId) return null;

  const saving = status.kind === 'saving';

  async function onSave() {
    setStatus({ kind: 'saving' });
    const f = new FormData();
    f.set('org_id', orgId as string);
    f.set('facility_lead_id', String(facilityLeadId));
    if (assignedTo) f.set('assigned_to', assignedTo);
    try {
      const r = (await saveOpportunity(f)) as { ok: boolean; opportunity_id: string; created: boolean };
      setStatus({ kind: 'saved', created: r.created });
    } catch (e) {
      setStatus({ kind: 'error', message: friendlyMessage(e) });
    }
  }

  if (status.kind === 'saved') {
    return (
      <span className="note" role="status">
        {status.created ? 'Saved to CRM.' : 'Already in your CRM.'}
      </span>
    );
  }

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
      <button type="button" className="btn small" disabled={saving} onClick={onSave}>
        {saving ? 'Saving…' : 'Save to CRM'}
      </button>
      {status.kind === 'error' && (
        <span className="err" role="alert">
          {status.message}
        </span>
      )}
    </span>
  );
}
