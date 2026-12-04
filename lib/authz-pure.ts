/**
 * Pure authorization primitives. Dependency-free on purpose: the server-only
 * modules (lib/authz.ts, lib/supabase/*) re-export these, and the automated
 * security tests import them directly without dragging in server clients.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID_RE.test(s);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s: string) => s.length > 0 && s.length <= 254 && EMAIL_RE.test(s);

export const isPincode = (s: string) => /^\d{6}$/.test(s);

export const isPositiveInt = (n: number) => Number.isInteger(n) && n >= 0;

export type OrgRole = 'owner' | 'admin' | 'buyer';
const ORG_ROLES: OrgRole[] = ['owner', 'admin', 'buyer'];
export const isOrgRole = (s: string): s is OrgRole => (ORG_ROLES as string[]).includes(s);

/**
 * Pure seat-conflict decision. One active exclusive blocks everything;
 * anything active blocks a new exclusive; shared seats cap at three.
 */
export type Seat = 'exclusive' | 'shared';
export const MAX_SHARED_SEATS = 3;
export function seatGrantDecision(exclusiveActive: number, sharedActive: number, seat: Seat): 'ok' | 'conflict' {
  if (seat === 'exclusive') return exclusiveActive > 0 || sharedActive > 0 ? 'conflict' : 'ok';
  return exclusiveActive > 0 || sharedActive >= MAX_SHARED_SEATS ? 'conflict' : 'ok';
}
