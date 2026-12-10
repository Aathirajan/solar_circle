'use server';
/**
 * Public EPC follow-up request for a trial link. No sign-in by design: the
 * token is the only credential, and everything else (pincode, share, leads)
 * is read from the stored share on the server. Lead ids are never accepted
 * from the form. Errors come back as values so the form can show them.
 *
 * Relative imports on purpose: the Vitest config has no '@/' alias.
 */
import { createTrialReservation } from '../../lib/trial';
import type { JoinResult } from '../../lib/join-pure';

export type JoinState = JoinResult | { status: 'idle' };

const field = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').slice(0, max);

export async function submitJoin(_: JoinState, f: FormData): Promise<JoinState> {
  return createTrialReservation(field(f, 't', 64), {
    company: field(f, 'company', 400),
    contactName: field(f, 'contact_name', 400),
    phone: field(f, 'phone', 40),
    message: field(f, 'message', 2000),
  });
}
