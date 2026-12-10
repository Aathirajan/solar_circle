'use client';

import { useState } from 'react';
import { createContact } from '../../actions';
import { contactCreateError } from './contact-helpers';

/**
 * S5: inline create-contact form. Wraps the `createContact` server action
 * (owner/admin-gated in the action AND the `crm_create_contact` RPC).
 * Client validation mirrors the server parser for friendly messages only.
 */
export default function CreateContactForm({ orgId, canCreate }: { orgId: string; canCreate: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  if (!canCreate) {
    return <p className="note">Only owners or admins can create contacts — buyers link existing contacts to their assigned leads instead.</p>;
  }

  async function onSubmit(formData: FormData) {
    setError(null);
    setSaved(false);
    const blocker = contactCreateError({
      displayName: String(formData.get('display_name') ?? ''),
      phone: String(formData.get('phone') ?? '') || null,
      email: String(formData.get('email') ?? '') || null,
    });
    if (blocker) {
      setError(blocker);
      return;
    }
    setPending(true);
    try {
      await createContact(formData);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the contact.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form action={onSubmit}>
      <input type="hidden" name="org_id" value={orgId} />
      <p>
        <label htmlFor="cc-name">Name</label>
        <br />
        <input id="cc-name" name="display_name" maxLength={200} required placeholder="Full name" />
      </p>
      <p>
        <label htmlFor="cc-phone">Phone</label>
        <br />
        <input id="cc-phone" name="phone" maxLength={50} inputMode="tel" placeholder="+91 …" />
      </p>
      <p>
        <label htmlFor="cc-email">Email</label>
        <br />
        <input id="cc-email" name="email" maxLength={254} inputMode="email" placeholder="name@example.com" />
      </p>
      <p>
        <label htmlFor="cc-company">Company (optional)</label>
        <br />
        <input id="cc-company" name="company_name" maxLength={200} placeholder="Company" />
      </p>
      {error ? (
        <p className="note" role="alert">
          Could not save: {error}
        </p>
      ) : null}
      {saved ? <p className="note">Contact saved.</p> : null}
      <p>
        <button className="btn primary" type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save contact'}
        </button>
      </p>
    </form>
  );
}
