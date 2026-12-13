'use client';

/**
 * Save-to-CRM button, shown to anyone signed in who can see the lead. Sends only
 * the facility lead id: the server works out who is asking and which workspace
 * (company or personal) it goes into.
 */
import { useState } from 'react';
import Link from 'next/link';
import { saveLead } from '../../actions';

type Props = {
  signedIn: boolean;
  /** Global facility lead id (msme_leads.lead_id), NOT a CRM row id. */
  facilityLeadId: number;
};

type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; created: boolean }
  | { kind: 'error'; message: string };

export default function SaveOpportunityButton({ signedIn, facilityLeadId }: Props) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  if (!signedIn) return null;

  const saving = status.kind === 'saving';

  async function onSave() {
    setStatus({ kind: 'saving' });
    const r = await saveLead(facilityLeadId).catch(() => ({ ok: false as const, error: 'no connection, try again' }));
    setStatus(r.ok ? { kind: 'saved', created: r.created } : { kind: 'error', message: `Couldn't save to CRM: ${r.error}` });
  }

  if (status.kind === 'saved') {
    return (
      <span className="note" role="status">
        {status.created ? 'Saved. ' : 'Already in your CRM. '}<Link href="/crm">Open CRM</Link>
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
