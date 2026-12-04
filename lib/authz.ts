import 'server-only';
import { getViewer, type Viewer } from './viewer';

/**
 * Platform administrators operate the marketplace (reservations, seats,
 * pipeline, caps). This is distinct from future organization roles
 * (org owner / org admin / buyer): a members.role value must never be
 * treated as platform-wide authority on its own. Only
 * getViewer().isAdmin — role 'admin' on the platform row or membership in
 * ADMIN_EMAILS — gates the operations below. The existing platform admin
 * row has org_id NULL and must stay unassigned to any organization.
 */
export async function requirePlatformAdmin(): Promise<Viewer> {
  const v = await getViewer();
  if (!v.isAdmin) throw new Error('admins only');
  return v;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID_RE.test(s);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (s: string) => s.length > 0 && s.length <= 254 && EMAIL_RE.test(s);

export const isPincode = (s: string) => /^\d{6}$/.test(s);

export const isPositiveInt = (n: number) => Number.isInteger(n) && n >= 0;
