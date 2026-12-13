'use client';

import { useMemo, useState } from 'react';
import { useSettle } from '@/lib/use-settle';
import { linkContactForm } from '../../form-actions';

export type ContactOption = {
  id: string;
  display_name: string;
  phone: string | null;
  email: string | null;
  company_name: string | null;
};

/**
 * S5: searchable org-contact dropdown that links an existing contact to a
 * lead via the `linkContact` server action. The parent passes ONLY active
 * (archived_at IS NULL) same-org contacts — archived/merged contacts are
 * never offered, and the `crm_link_contact` RPC rejects them regardless.
 * Buyers may link only to their assigned leads: the parent pre-checks
 * `owner_id === session` and passes `canLink`.
 */
export default function ContactPicker({
  orgId,
  leadId,
  contacts,
  currentContactId,
  canLink,
}: {
  orgId: string;
  leadId: string;
  contacts: ContactOption[];
  currentContactId: string | null;
  canLink: boolean;
}) {
  const settle = useSettle();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [pending, setPending] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      [c.display_name, c.phone, c.email, c.company_name].some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  }, [contacts, query]);

  if (!canLink) {
    return <p className="note">This lead is assigned to someone else, so only they or an admin can change its contact.</p>;
  }

  async function onSubmit(formData: FormData) {
    setError(null);
    setLinked(false);
    const contactId = String(formData.get('contact_id') ?? '');
    if (!contactId) {
      setError('Choose a contact first.');
      return;
    }
    setPending(true);
    try {
      const r = await linkContactForm(formData);
      if (r?.ok) { setLinked(true); settle(); } else setError(r?.message ?? 'try again');
    } catch {
      setError('no connection, try again');
    } finally {
      setPending(false);
    }
  }

  return (
    <form action={onSubmit}>
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="lead_id" value={leadId} />
      {currentContactId ? (
        <p className="note">Currently linked: {contacts.find((c) => c.id === currentContactId)?.display_name ?? 'a contact'}.</p>
      ) : (
        <p className="note">No contact linked yet. Link one to move this lead to Qualified.</p>
      )}
      <p>
        <label htmlFor="cp-search">Search contacts</label>
        <br />
        <input
          id="cp-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name, phone, email, or company"
        />
      </p>
      <p>
        <label htmlFor="cp-select">Contact</label>
        <br />
        <select id="cp-select" name="contact_id" defaultValue="">
          <option value="" disabled>
            {matches.length === 0 ? 'No contacts match' : `Choose from ${matches.length} contact${matches.length === 1 ? '' : 's'}`}
          </option>
          {matches.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
              {c.company_name ? ` · ${c.company_name}` : ''}
              {c.phone ? ` · ${c.phone}` : ''}
              {c.email ? ` · ${c.email}` : ''}
            </option>
          ))}
        </select>
      </p>
      {error ? (
        <p className="err" role="alert">
          Could not link: {error}
        </p>
      ) : null}
      {linked ? <p className="note">Contact linked.</p> : null}
      <p>
        <button className="btn primary" type="submit" disabled={pending || matches.length === 0}>
          {pending ? 'Linking…' : 'Link contact'}
        </button>
      </p>
    </form>
  );
}
