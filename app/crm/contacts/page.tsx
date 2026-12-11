import Link from 'next/link';
import { getViewer } from '../../../lib/viewer';
import { requireOrgRole } from '../../../lib/authz';
import { authClient } from '../../../lib/supabase/server';
import { isUuid } from '../../../lib/authz-pure';
import CreateContactForm from '../_components/contacts/CreateContactForm';
import ContactPicker, { type ContactOption } from '../_components/contacts/ContactPicker';
import MergeContactsForm from '../_components/contacts/MergeContactsForm';

export const dynamic = 'force-dynamic';

/**
 * S5: org contact directory. All reads go through the authenticated client
 * so RLS enforces tenant boundaries; only active (archived_at IS NULL)
 * same-org contacts are listed or offered. Create/merge forms are
 * owner/admin-gated in the UI (and re-gated in the actions + RPCs); linking
 * is allowed for buyers on assigned leads (owner_id === session pre-check).
 * There is no per-contact detail route by design — link back to lead
 * context instead. Merged contacts are archived, never deleted.
 */
export default async function ContactsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const v = await getViewer();
  if (!v.userId) {
    return (
      <main className="wrap band">
        <h1>Contacts</h1>
        <p>
          <Link href="/login">Sign in</Link> to view your organization contacts.
        </p>
      </main>
    );
  }
  if (!v.orgId) {
    return (
      <main className="wrap band">
        <h1>Contacts</h1>
        <p className="note">Your account is not linked to an organization yet — ask your org admin to add you.</p>
      </main>
    );
  }

  let role: 'owner' | 'admin' | 'buyer';
  try {
    ({ role } = await requireOrgRole(v.orgId, ['owner', 'admin', 'buyer']));
  } catch (e) {
    return (
      <main className="wrap band">
        <h1>Contacts</h1>
        <p className="note" role="alert">
          Contacts are unavailable: {e instanceof Error ? e.message : 'not a member of this organization'}
        </p>
      </main>
    );
  }
  const canManage = role === 'owner' || role === 'admin';

  const client = await authClient();
  const { data: rows, error } = await client
    .from('contacts')
    .select('id, display_name, phone, email, company_name')
    .eq('org_id', v.orgId)
    .is('archived_at', null)
    .order('display_name', { ascending: true })
    .limit(200);
  if (error) {
    return (
      <main className="wrap band">
        <h1>Contacts</h1>
        <p className="note" role="alert">
          Contacts are unavailable: {error.message} — the CRM tables or migrations may not be applied yet. No data
          is shown rather than a partial list.
        </p>
      </main>
    );
  }
  const contacts = ((rows ?? []) as ContactOption[]).filter((c) => c && typeof c.id === 'string');

  // Optional lead context: ?lead_id=<uuid> shows the link picker for that lead.
  const params = (await searchParams) ?? {};
  const leadParam = params.lead_id;
  const leadId = typeof leadParam === 'string' && isUuid(leadParam) ? leadParam : null;
  let leadOwnerId: string | null = null;
  let leadContactId: string | null = null;
  let leadError: string | null = null;
  if (leadId) {
    const { data: lead, error: leadErr } = await client
      .from('crm_leads')
      .select('owner_id, contact_id')
      .eq('id', leadId)
      .eq('org_id', v.orgId)
      .is('archived_at', null)
      .maybeSingle();
    if (leadErr) {
      leadError = leadErr.message;
    } else if (!lead) {
      leadError = 'lead not found in this organization';
    } else {
      leadOwnerId = (lead as { owner_id: string | null }).owner_id;
      leadContactId = (lead as { contact_id: string | null }).contact_id;
    }
  }
  const canLinkLead =
    leadId !== null && leadError === null && (canManage || (role === 'buyer' && !!leadOwnerId && leadOwnerId === v.userId));

  return (
    <main className="wrap band">
      <p className="crumb">
        <Link href="/crm">← Pipeline</Link> · <Link href="/crm/leads">Lead context</Link>
      </p>
      <h1>Contacts · {v.orgName || 'Your organization'}</h1>

      {leadId ? (
        <section>
          <h2>Link a contact to this lead</h2>
          {leadError ? (
            <p className="note" role="alert">
              Lead unavailable: {leadError}
            </p>
          ) : (
            <ContactPicker
              orgId={v.orgId}
              leadId={leadId}
              contacts={contacts}
              currentContactId={leadContactId}
              canLink={canLinkLead}
            />
          )}
        </section>
      ) : null}

      <h2>Directory ({contacts.length})</h2>
      {contacts.length === 0 ? (
        <p className="note">No contacts yet. Owners and admins can save the first one below.</p>
      ) : (
        <ul>
          {contacts.map((c) => (
            <li key={c.id}>
              {c.display_name}
              {c.company_name ? ` · ${c.company_name}` : ''}
              {c.phone ? ` · ${c.phone}` : ''}
              {c.email ? ` · ${c.email}` : ''} ·{' '}
              <Link href="/crm/leads">view in lead context</Link>
            </li>
          ))}
        </ul>
      )}

      <section>
        <h2>Add a contact</h2>
        <CreateContactForm orgId={v.orgId} canCreate={canManage} />
      </section>

      <section>
        <h2>Merge duplicates</h2>
        <MergeContactsForm orgId={v.orgId} contacts={contacts} canMerge={canManage} />
      </section>
    </main>
  );
}
