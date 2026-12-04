'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';
import { requireOrgRole, isEmail, audit } from '@/lib/authz';
import type { OrgRole } from '@/lib/authz-pure';

const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

/**
 * Self-serve teammate invite. The organization ALWAYS comes from the
 * caller's session (never from form input), and only org owners may invite.
 * - Unlinked accounts (no org yet) are linked into the caller's org.
 * - Accounts already in another org are refused, never re-linked.
 * - Brand-new emails get a Supabase invite and a member row in this org.
 * - Invites can only grant 'admin' or 'buyer': ownership transfer and
 *   platform roles are out of scope here by design.
 */
export async function inviteMember(f: FormData) {
  const v0 = await getViewer();
  if (!v0.userId || !v0.orgId) throw new Error('sign in with a workspace account first');
  const { v } = await requireOrgRole(v0.orgId, ['owner']);
  const email = s(f, 'email').toLowerCase();
  const roleRaw = s(f, 'role');
  if (!isEmail(email)) throw new Error('that email address does not look valid');
  if (roleRaw !== 'admin' && roleRaw !== 'buyer') throw new Error('role must be admin or buyer');
  const role: OrgRole = roleRaw;

  const { data: existing } = await db().from('members').select('user_id, org_id').eq('email', email).maybeSingle();
  const row = existing as { user_id: string; org_id: string | null } | null;
  if (row) {
    if (row.org_id && row.org_id !== v.orgId) throw new Error('that account already belongs to another organization');
    if (row.org_id === v.orgId) throw new Error('that account is already on your team');
    await db().from('members').update({ org_id: v.orgId, role }).eq('user_id', row.user_id).is('org_id', null);
  } else {
    const site = process.env.NEXT_PUBLIC_SITE_URL || '';
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/auth/callback` });
    if (error || !data.user) throw new Error('could not send the invite, try again');
    await db().from('members').insert({ user_id: data.user.id, email, org_id: v.orgId, role });
  }
  await audit('member.invited', { orgId: v.orgId, target: `${email} (${role})`, email: v.email });
  revalidatePath('/account');
}
