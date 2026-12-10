/**
 * EPC trial-reservation rules. Dependency-free (same pattern as
 * lib/trial-pure.ts / lib/booth-pure.ts) so the exact row written to
 * reservation_requests and every validation decision is unit-testable.
 *
 * Model (existing, unchanged): reservation_requests is ONE row per request
 * for a pincode; there are no per-lead rows. Migration 13 adds
 * trial_share_id, which ties that single row to the share whose lead_ids
 * (in their stored order) are what was requested. One insert = atomic.
 */
import { validateEpc, type EpcErrors } from './booth-pure';

/** Explicit source for requests coming from an expo trial link. */
export const TRIAL_RESERVATION_SOURCE = 'expo_trial';
/** Existing triage status every new request starts in (admin flow: new/contacted/won/lost). */
export const NEW_REQUEST_STATUS = 'new';
/**
 * Existing NON-exclusive seat value. A trial request must never look like an
 * exclusive territory claim; 'shared' is the only other value the existing
 * writers use, and the live column may be NOT NULL (unverified).
 */
export const TRIAL_REQUEST_SEAT = 'shared';
export const MAX_MESSAGE = 1000;

export type JoinFields = { company: string; contactName: string; phone: string; message: string };
export type JoinErrors = EpcErrors & { message?: string };
export type JoinInput = { company: string; contactName: string; phone: string; message: string | null };

/** Field validation: the booth's EPC rules (phone normalised, names required) plus an optional note. */
export function validateJoin(f: Partial<JoinFields>): { ok: true; value: JoinInput } | { ok: false; errors: JoinErrors } {
  const epc = validateEpc({ phone: String(f.phone ?? ''), company: String(f.company ?? ''), contactName: String(f.contactName ?? '') });
  const message = String(f.message ?? '').trim();
  const errors: JoinErrors = epc.ok ? {} : { ...epc.errors };
  if (message.length > MAX_MESSAGE) errors.message = `Keep the note under ${MAX_MESSAGE} characters.`;
  if (!epc.ok || errors.message) return { ok: false, errors };
  return { ok: true, value: { company: epc.company, contactName: epc.contactName, phone: epc.phone, message: message || null } };
}

/**
 * The single reservation_requests row for a trial request. Pincode and the
 * share link come from the stored share, never from the browser; no lead ids
 * are written here (they live on the share, in order). Never exclusive,
 * never held/active, no user, no email.
 */
export function reservationRow(share: { id: string; pincode: string }, input: JoinInput) {
  return {
    pincode: share.pincode,
    seat: TRIAL_REQUEST_SEAT,
    company: input.company,
    contact_name: input.contactName,
    phone: input.phone,
    email: null,
    message: input.message,
    user_id: null,
    status: NEW_REQUEST_STATUS,
    source: TRIAL_RESERVATION_SOURCE,
    trial_share_id: share.id,
  };
}

export type JoinResult =
  | { status: 'created' | 'already'; leadCount: number }
  | { status: 'invalid'; errors: JoinErrors }
  | { status: 'unavailable' }
  | { status: 'error' };

/**
 * What the /join form area shows. A result from this request's own submission
 * wins: after a no-JavaScript submit the page re-renders with the request
 * already saved, and React hands the form that submission's result, so the
 * person who just sent it sees "Request received", not "already with us".
 * With no fresh result, an existing request means a later visit.
 */
export type JoinView = { kind: 'confirm'; already: boolean; leadCount: number } | { kind: 'unavailable' } | { kind: 'form' };
export function joinView(state: JoinResult | { status: 'idle' }, requested: boolean, leadCount: number): JoinView {
  if (state.status === 'created' || state.status === 'already') return { kind: 'confirm', already: state.status === 'already', leadCount: state.leadCount };
  if (state.status === 'unavailable') return { kind: 'unavailable' };
  if (requested) return { kind: 'confirm', already: true, leadCount };
  return { kind: 'form' };
}
