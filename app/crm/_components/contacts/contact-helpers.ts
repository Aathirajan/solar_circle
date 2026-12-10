import { isEmail } from '../../../../lib/authz-pure';

/**
 * S5 contacts pure helpers. Client-side mirrors of the server contract only:
 * - `normalizeContactPhone` mirrors the `phone_norm` generated column in
 *   `supabase/sql/09_crm_foundation.sql` (strip non-digits, strip a leading
 *   Indian `91` / trunk `0` so `+91-98…`, `098…` and `98…` compare equal).
 * - `normalizeContactEmail` mirrors the `email_norm` generated column
 *   (trim + lowercase, empty becomes null).
 * - `contactCreateError` mirrors `parseCreateContactInput` in
 *   `app/crm/actions.ts` for friendly pre-submit messages. The server and
 *   the `crm_create_contact` RPC re-enforce everything, so drift here can
 *   only soften messages, never widen access.
 */

export function normalizeContactPhone(phone: string | null | undefined): string | null {
  if (phone == null) return null;
  const digits = phone.replace(/\D/g, '');
  let norm = digits;
  if (/^91[0-9]{10}$/.test(digits)) norm = digits.slice(2);
  else if (/^0[0-9]{10}$/.test(digits)) norm = digits.slice(1);
  return norm === '' ? null : norm;
}

export function normalizeContactEmail(email: string | null | undefined): string | null {
  if (email == null) return null;
  const norm = email.trim().toLowerCase();
  return norm === '' ? null : norm;
}

export type ContactIdentity = {
  phone?: string | null;
  email?: string | null;
};

/** Duplicate hint for merge-picker UX: same normalized phone wins over same email. */
export function contactDuplicateHint(
  a: ContactIdentity,
  b: ContactIdentity,
): 'same-phone' | 'same-email' | null {
  const aPhone = normalizeContactPhone(a.phone);
  const bPhone = normalizeContactPhone(b.phone);
  if (aPhone && bPhone && aPhone === bPhone) return 'same-phone';
  const aEmail = normalizeContactEmail(a.email);
  const bEmail = normalizeContactEmail(b.email);
  if (aEmail && bEmail && aEmail === bEmail) return 'same-email';
  return null;
}

export type ContactDraft = {
  displayName: string;
  phone: string | null;
  email: string | null;
};

/**
 * Returns the friendly blocker message for a create-contact draft, or null
 * when the draft passes the client mirror. Mirrors `parseCreateContactInput`
 * (`org, actor and display name are required` / `contact email is invalid`)
 * plus the SQL `contacts_channel_check` (phone OR email required).
 */
export function contactCreateError(draft: ContactDraft): string | null {
  if (!draft.displayName.trim()) return 'Give the contact a name.';
  const email = (draft.email ?? '').trim();
  if (email && !isEmail(email.slice(0, 254))) return 'That email address is invalid.';
  const phone = (draft.phone ?? '').trim();
  if (!phone && !email) return 'Add a phone number or an email address.';
  return null;
}
