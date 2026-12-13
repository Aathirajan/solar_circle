import 'server-only';
import { db } from './supabase/admin';
import { getViewer, type Viewer } from './viewer';
import { isUuid, isOrgRole, type OrgRole } from './authz-pure';

/**
 * Platform administrators operate the marketplace (reservations, seats,
 * pipeline, caps). This is distinct from organization roles
 * (org owner / org admin / buyer): a members.role value must never be
 * treated as platform-wide authority on its own. Only
 * getViewer().isAdmin — role 'admin' on an UNASSIGNED row (org_id NULL)
 * or membership in ADMIN_EMAILS — gates the operations below. The existing
 * platform admin row has org_id NULL and must stay unassigned to any
 * organization.
 */
export async function requirePlatformAdmin(): Promise<Viewer> {
  const v = await getViewer();
  if (!v.isAdmin) throw new Error('admins only');
  return v;
}

/**
 * Organization roles. Distinct from platform administration: an org-level
 * 'admin' never confers platform authority — only requirePlatformAdmin (via
 * getViewer().isAdmin, which requires an unassigned members row or
 * ADMIN_EMAILS membership) gates operator operations.
 *
 * Pure primitives live in ./authz-pure (dependency-free, unit-tested) and
 * are re-exported here so server code keeps a single import surface.
 */
export { isUuid, isEmail, isPincode, isPositiveInt, isOrgRole, MAX_SHARED_SEATS, seatGrantDecision, memberLinkDecision, transferDecision, isUniqueViolation } from './authz-pure';
export type { MemberLink } from './authz-pure';
export type { Seat } from './authz-pure';

/** Membership as recorded in the database — the only trusted source. */
export async function getOrgMembership(userId: string, orgId: string): Promise<OrgRole | null> {
  const { data } = await db().from('members').select('role').eq('user_id', userId).eq('org_id', orgId).maybeSingle();
  const role = (data as { role: string } | null)?.role;
  if (role) return isOrgRole(role) ? role : null;
  // A personal workspace has no members row: its one user is the owner.
  const { data: own } = await db().from('organizations').select('id').eq('id', orgId).eq('personal_user_id', userId).maybeSingle();
  return own ? 'owner' : null;
}

/**
 * Require the signed-in user to hold one of the given roles in the
 * organization. Identity comes from the session, membership from the members
 * table — never from browser-supplied org ids or roles. Throws otherwise.
 */
export async function requireOrgRole(orgId: string, roles: OrgRole[]): Promise<{ v: Viewer; role: OrgRole }> {
  if (!isUuid(orgId)) throw new Error('unknown organization');
  const v = await getViewer();
  if (!v.userId) throw new Error('sign in first');
  const role = await getOrgMembership(v.userId, orgId);
  if (!role || !roles.includes(role)) throw new Error('not a member of this organization');
  return { v, role };
}

export const requireOrgMember = (orgId: string) => requireOrgRole(orgId, ['owner', 'admin', 'buyer']);

/**
 * Audit trail for sensitive mutations. Best-effort by design: the audit_log
 * table lands with migration 08, so this must never break the operation it
 * records when the table is absent. Never pass keys, tokens or passwords.
 */
export async function audit(action: string, fields: { orgId?: string | null; target?: string; detail?: string; email?: string | null } = {}): Promise<void> {
  try {
    await db().from('audit_log').insert({
      actor_email: fields.email ?? (await getViewer().catch(() => null))?.email ?? null,
      action,
      org_id: fields.orgId ?? null,
      target: fields.target ?? null,
      detail: fields.detail ?? null,
    });
  } catch (e) {
    console.error(`audit log failed for ${action}: ${e instanceof Error ? e.message : e}`);
  }
}
