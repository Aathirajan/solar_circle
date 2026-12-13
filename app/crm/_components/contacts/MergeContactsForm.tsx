'use client';

import { useMemo, useState } from 'react';
import { useSettle } from '@/lib/use-settle';
import { mergeContactsForm } from '../../form-actions';
import { contactDuplicateHint } from './contact-helpers';
import type { ContactOption as PickerOption } from './ContactPicker';

/**
 * S5: human-confirmed contact merge. Wraps the `mergeContacts` server
 * action (owner/admin-gated in the action AND the `crm_merge_contacts`
 * RPC). Merging archives — never deletes — the duplicate contact and
 * re-links its leads to the survivor; history is preserved. The merge runs
 * only with an explicit confirmation checkbox plus two distinct picks.
 */
function Preview({ title, contact }: { title: string; contact: PickerOption | undefined }) {
  if (!contact) return null;
  return (
    <div>
      <h4>{title}</h4>
      <dl>
        <dt>Name</dt>
        <dd>{contact.display_name}</dd>
        <dt>Phone</dt>
        <dd>{contact.phone ?? '—'}</dd>
        <dt>Email</dt>
        <dd>{contact.email ?? '—'}</dd>
        <dt>Company</dt>
        <dd>{contact.company_name ?? '—'}</dd>
      </dl>
    </div>
  );
}

export default function MergeContactsForm({
  orgId,
  contacts,
  canMerge,
}: {
  orgId: string;
  contacts: PickerOption[];
  canMerge: boolean;
}) {
  const settle = useSettle();
  const [survivorId, setSurvivorId] = useState('');
  const [duplicateId, setDuplicateId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [merged, setMerged] = useState(false);
  const [pending, setPending] = useState(false);

  const survivor = useMemo(() => contacts.find((c) => c.id === survivorId), [contacts, survivorId]);
  const duplicate = useMemo(() => contacts.find((c) => c.id === duplicateId), [contacts, duplicateId]);
  const hint = survivor && duplicate ? contactDuplicateHint(survivor, duplicate) : null;

  if (!canMerge) {
    return <p className="note">Only owners or admins can merge contacts.</p>;
  }

  async function onSubmit(formData: FormData) {
    setError(null);
    setMerged(false);
    if (!survivorId || !duplicateId) {
      setError('Pick both a surviving contact and a duplicate.');
      return;
    }
    if (survivorId === duplicateId) {
      setError('Cannot merge a contact into itself — pick two different contacts.');
      return;
    }
    if (!confirmed) {
      setError('Tick the confirmation box to confirm this merge.');
      return;
    }
    setPending(true);
    try {
      const r = await mergeContactsForm(formData);
      if (r?.ok) { setMerged(true); settle(); } else setError(r?.message ?? 'try again');
    } catch {
      setError('no connection, try again');
    } finally {
      setPending(false);
    }
  }

  const options = (selected: string) => (
    <>
      <option value="" disabled>
        Choose a contact
      </option>
      {contacts.map((c) => (
        <option key={c.id} value={c.id} disabled={c.id === selected}>
          {c.display_name}
          {c.phone ? ` · ${c.phone}` : ''}
          {c.email ? ` · ${c.email}` : ''}
        </option>
      ))}
    </>
  );

  return (
    <form action={onSubmit}>
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="survivor_id" value={survivorId} />
      <input type="hidden" name="duplicate_id" value={duplicateId} />
      <p className="note">
        Merging archives the duplicate contact — it is never deleted — and re-links its leads to the survivor. History is preserved.
      </p>
      <p>
        <label htmlFor="mc-survivor">Surviving contact (kept)</label>
        <br />
        <select id="mc-survivor" value={survivorId} onChange={(e) => setSurvivorId(e.target.value)}>
          {options(duplicateId)}
        </select>
      </p>
      <p>
        <label htmlFor="mc-duplicate">Duplicate contact (archived)</label>
        <br />
        <select id="mc-duplicate" value={duplicateId} onChange={(e) => setDuplicateId(e.target.value)}>
          {options(survivorId)}
        </select>
      </p>
      {survivor && duplicate ? (
        <>
          <Preview title="Survivor" contact={survivor} />
          <Preview title="Duplicate" contact={duplicate} />
          <p className="note">
            {hint === 'same-phone'
              ? 'Hint: both share the same phone number — likely duplicates.'
              : hint === 'same-email'
                ? 'Hint: both share the same email address — likely duplicates.'
                : 'No matching phone or email — double-check these are really duplicates.'}
          </p>
        </>
      ) : null}
      <p>
        <label>
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I confirm
          these are duplicates and the duplicate should be archived into the survivor.
        </label>
      </p>
      {error ? (
        <p className="err" role="alert">
          Could not merge: {error}
        </p>
      ) : null}
      {merged ? <p className="note">Contacts merged — the duplicate is archived, its leads moved to the survivor.</p> : null}
      <p>
        <button className="btn primary" type="submit" disabled={pending}>
          {pending ? 'Merging…' : 'Merge contacts'}
        </button>
      </p>
    </form>
  );
}
