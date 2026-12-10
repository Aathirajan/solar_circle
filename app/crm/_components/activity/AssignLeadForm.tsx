import { getViewer } from '../../../../lib/viewer';
import { authClient } from '../../../../lib/supabase/server';
import { assignLead } from '../../actions';

/** Void-returning form wrapper: the RPC result is surfaced by revalidation, not by the form. */
async function assignAction(formData: FormData): Promise<void> {
  'use server';
  await assignLead(formData);
}

type MemberRow = { user_id: string; email: string | null; role: string };

/**
 * S4 assign form. Wraps the `assignLead` server action (which re-checks
 * owner/admin via `requireOrgRole` and membership in-RPC) — this component
 * only lists candidates and gates the UI. Buyers see an explanatory note,
 * never the form.
 */
export default async function AssignLeadForm({
  orgId,
  leadId,
  currentOwnerId,
}: {
  orgId: string;
  leadId: string;
  currentOwnerId?: string | null;
}) {
  const v = await getViewer();
  if (!v.userId || !v.orgId || v.orgId !== orgId) {
    return <p className="note">Sign in with your organization account to assign this lead.</p>;
  }

  const client = await authClient();
  const { data, error } = await client
    .from('members')
    .select('user_id, email, role')
    .eq('org_id', orgId)
    .order('email');
  if (error) {
    return (
      <p className="err">
        Could not load organization members: {error.message} — assignment is unavailable.
      </p>
    );
  }

  const members = ((data || []) as MemberRow[]).filter((m) => m && typeof m.user_id === 'string');
  const myRole = members.find((m) => m.user_id === v.userId)?.role;
  if (myRole !== 'owner' && myRole !== 'admin') {
    return (
      <p className="note">
        Only owners or admins can assign leads{myRole ? ` (you are ${myRole})` : ''} — ask your
        org admin to assign this lead.
      </p>
    );
  }

  return (
    <form action={assignAction} className="stack">
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="lead_id" value={leadId} />
      <label htmlFor="assign-owner">Assign to</label>
      <select id="assign-owner" name="owner_id" defaultValue={currentOwnerId ?? ''} required>
        <option value="" disabled>
          Select a teammate…
        </option>
        {members.map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {m.email || m.user_id} · {m.role}
            {m.user_id === currentOwnerId ? ' (current)' : ''}
          </option>
        ))}
      </select>
      <button className="btn primary" style={{ justifySelf: 'start' }}>
        Assign lead
      </button>
      <p className="note">
        Buyers can never assign — not even to themselves. The action and the RPC enforce this.
      </p>
    </form>
  );
}
