/**
 * EPC contact-form validation. Dependency-free so the trial follow-up form
 * (instant feedback) and its server action (authoritative) share one rule set.
 */
import { normalizeWhatsapp } from './trial-pure';

export type EpcFields = { phone: string; company: string; contactName: string };
export type EpcErrors = Partial<Record<keyof EpcFields, string>>;
export const MAX_TEXT = 200;

/** Field-level validation shared by the form (instant feedback) and the server (authoritative). */
export function validateEpc(f: EpcFields): { ok: true; phone: string; company: string; contactName: string } | { ok: false; errors: EpcErrors } {
  const errors: EpcErrors = {};
  const phone = normalizeWhatsapp(String(f.phone ?? ''));
  const company = String(f.company ?? '').trim();
  const contactName = String(f.contactName ?? '').trim();
  if (!String(f.phone ?? '').trim()) errors.phone = 'Enter the WhatsApp number.';
  else if (!phone) errors.phone = 'Enter a valid WhatsApp number, e.g. 98400 12345 or +91 98400 12345.';
  if (!company) errors.company = 'Enter the company name.';
  else if (company.length > MAX_TEXT) errors.company = `Keep it under ${MAX_TEXT} characters.`;
  if (!contactName) errors.contactName = 'Enter the contact name.';
  else if (contactName.length > MAX_TEXT) errors.contactName = `Keep it under ${MAX_TEXT} characters.`;
  if (Object.keys(errors).length || !phone) return { ok: false, errors };
  return { ok: true, phone, company, contactName };
}
