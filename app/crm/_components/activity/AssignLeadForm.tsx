import { crmViewer } from '../../../../lib/workspace';
import { authClient } from '../../../../lib/supabase/server';
import ActionForm from '@/components/ActionForm';
import { assignForm } from '../../form-actions';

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
  const v = await crmViewer();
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
    console.error(`team list failed: ${error.message}`);
    return <p className="err" role="alert">Your team could not be loaded. Reload the page to try again.</p>;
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
    <ActionForm action={assignForm} className="stack">
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="lead_id" value={leadId} />
      <label htmlFor="assign-owner">Assign to</label>
      <select id="assign-owner" name="owner_id" defaultValue={currentOwnerId ?? ''} required>
        <option value="" disabled>
          Select a teammate…
        </option>
        {members.map((m) => (
          <option key={m.user_id} value={m.user_id}>
            {m.email || 'Teammate'}
            {m.user_id === currentOwnerId ? ' (current)' : ''}
          </option>
        ))}
      </select>
      <button className="btn primary" style={{ justifySelf: 'start' }}>
        Assign lead
      </button>
    </ActionForm>
  );
}
