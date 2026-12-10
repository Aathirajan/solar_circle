/**
 * Booth UI/action helpers. Dependency-free (same pattern as lib/trial-pure.ts)
 * so the client component and the server actions share one set of rules and
 * the logic is unit-testable without a database.
 */
import { isPincode } from './authz-pure';
import { TRIAL_SIZE, normalizeWhatsapp, type Candidate } from './trial-pure';

/** What the booth renders for one lead. Only fields the card shows; nothing invented. */
export type TrialCard = {
  leadId: number;
  pincode: string;
  nearby: boolean;
  name: string | null;
  address: string | null;
  activity: string | null;
  grade: string;
  roofSqft: number | null;
  planningKwp: number | null;
  solarMaxKwp: number | null;
  kwhYear: number | null;
  solarImagery: string | null;
  satelliteGrade: string | null;
};

export function toCard(c: Candidate): TrialCard {
  const l = c.lead;
  return {
    leadId: l.lead_id,
    pincode: l.pincode,
    nearby: c.nearby,
    name: l.enterprise_name,
    address: l.address,
    activity: l.activity,
    grade: l.verified_grade,
    roofSqft: l.roof_sqft,
    planningKwp: l.planning_kwp,
    solarMaxKwp: l.solar_max_kwp,
    kwhYear: l.kwh_ac_year_est,
    solarImagery: l.solar_imagery,
    satelliteGrade: l.satellite_grade,
  };
}

/* ------------------------------------------------------------------ */
/* EPC form                                                            */
/* ------------------------------------------------------------------ */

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

export const pincodeError = (pin: string): string | null =>
  isPincode(String(pin ?? '').trim()) ? null : 'Enter a 6-digit pincode.';

/* ------------------------------------------------------------------ */
/* Lead id lists sent by the browser                                   */
/* ------------------------------------------------------------------ */

/** Upper bound on ids a single preview session may report as seen. */
export const MAX_SEEN = 300;

const isId = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** Validate swap arguments: 0-2 kept ids, a dropped id not among them, no duplicates, bounded seen list. */
export function checkSwapArgs(keepIds: unknown, dropId: unknown, seenIds: unknown): string | null {
  if (!Array.isArray(keepIds) || keepIds.length > TRIAL_SIZE - 1 || !keepIds.every(isId)) return 'invalid selection';
  if (new Set(keepIds).size !== keepIds.length) return 'invalid selection';
  if (!isId(dropId) || keepIds.includes(dropId)) return 'invalid selection';
  if (!Array.isArray(seenIds) || seenIds.length > MAX_SEEN || !seenIds.every(isId)) return 'invalid selection';
  return null;
}

/** Validate the ids submitted for sharing: 1-3 distinct non-negative integers. */
export function checkShareIds(ids: unknown): string | null {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > TRIAL_SIZE || !ids.every(isId)) return 'select between one and three leads';
  if (new Set(ids).size !== ids.length) return 'the same lead is selected twice';
  return null;
}

/* ------------------------------------------------------------------ */
/* Card replacement (client state)                                     */
/* ------------------------------------------------------------------ */

/** Put `next` at `index`, keeping every other card and its position. Refuses duplicates. */
export function replaceCard(cards: TrialCard[], index: number, next: TrialCard): TrialCard[] {
  if (index < 0 || index >= cards.length) return cards;
  if (cards.some((c, i) => i !== index && c.leadId === next.leadId)) return cards;
  return cards.map((c, i) => (i === index ? next : c));
}

/** Arguments for a swap of card `index`: the other ids in order, the dropped id, everything seen so far. */
export function swapArgs(cards: TrialCard[], index: number, seen: Iterable<number>) {
  const dropId = cards[index].leadId;
  const keepIds = cards.filter((_, i) => i !== index).map((c) => c.leadId);
  const seenIds = [...new Set([...seen, ...cards.map((c) => c.leadId)])].filter((id) => id !== dropId && !keepIds.includes(id));
  return { keepIds, dropId, seenIds };
}

/* ------------------------------------------------------------------ */
/* Public links                                                        */
/* ------------------------------------------------------------------ */

/** Normalised public site origin from NEXT_PUBLIC_SITE_URL, or null when unusable. */
export function publicSiteUrl(raw: string | undefined | null): string | null {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** Booth banner warning when links would not work on an EPC's phone. */
export function siteUrlWarning(raw: string | undefined | null): string | null {
  const site = publicSiteUrl(raw);
  if (!site) return 'NEXT_PUBLIC_SITE_URL is not set to a valid URL: sharing is disabled until it is.';
  const host = new URL(site).hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
    return `Share links point to ${site}, which an EPC's phone cannot open. Set NEXT_PUBLIC_SITE_URL to the public site before sharing.`;
  }
  return null;
}

export const trialUrl = (site: string, token: string) => `${site}/t/${token}`;
