import 'server-only';
import { cache } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { authClient } from './supabase/server';
import { db } from './supabase/admin';
import { isUniqueViolation } from './authz-pure';
import { liveFilter } from './seats-pure';

export type Viewer = {
  userId: string | null;
  email: string | null;
  isAdmin: boolean;
  orgId: string | null;
  orgName: string | null;
  /** True when orgId is the person's own private workspace, not a company (supabase/sql/11b). */
  personal?: boolean;
  pincodes: Set<string>;
};

const adminEmails = () =>
  (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/** Who is looking, and which pincodes they have paid for. One lookup per request.
 * Never throws: the root layout renders the navbar from this, so any auth/DB
 * outage must fall back to a logged-out viewer instead of 500ing every page. */
export const getViewer = cache(async (): Promise<Viewer> => {
  const empty: Viewer = {
    userId: null,
    email: null,
    isAdmin: false,
    orgId: null,
    orgName: null,
    pincodes: new Set(),
  };

  let user: { id: string; email?: string | null } | null = null;

  try {
    ({ data: { user } } = await (await authClient()).auth.getUser());
  } catch (e) {
    unstable_rethrow(e); // Next's own "render this per request" signal, not an outage
    console.error(
      `auth lookup failed: ${e instanceof Error ? e.message : e}`
    );
    return empty;
  }

  if (!user) return empty;

  const email = (user.email || '').toLowerCase();

  try {
    type M = {
      role: string;
      org_id: string | null;
      organizations?: unknown;
    };

    let { data: m } = (await db()
      .from('members')
      .select('role, org_id, organizations(name)')
      .eq('user_id', user.id)
      .maybeSingle()) as { data: M | null };

    if (!m) {
      const role = adminEmails().includes(email) ? 'admin' : 'buyer';

      // First-login provisioning. The unique index in
      // supabase/sql/10_seat_identity.sql (members_user_id_unique, NOT APPLIED
      // yet) closes the select-then-insert race at the database; until it is
      // applied, concurrent first logins may both insert and the reselect
      // below degrades gracefully. Never auto-assign the existing
      // org_id-NULL admin row.
      const { error: insErr } = await db()
        .from('members')
        .insert({ user_id: user.id, email, role });
      if (insErr && isUniqueViolation(insErr)) {
        // Lost the first-login race: collapse onto the winner's row.
        try {
          const { data: raced } = (await db()
            .from('members')
            .select('role, org_id, organizations(name)')
            .eq('user_id', user.id)
            .maybeSingle()) as { data: M | null };
          if (raced) m = raced;
        } catch {
          // fall through to the default below
        }
      } else if (insErr) {
        throw insErr;
      }

      if (!m) {
        m = {
          role,
          org_id: null,
          organizations: null,
        };
      }
    }

    // Platform admin authority is separate from organization-level roles.
    const isAdmin =
      (m!.role === 'admin' && m!.org_id === null) ||
      adminEmails().includes(email);

    const pincodes = new Set<string>();

    // No company: fall back to their personal workspace, if they have opened the CRM before.
    // A missing column (11b not applied) reads as "none", so this can never break the page.
    let personalOrg: { id: string; name: string } | null = null;
    if (!m!.org_id) {
      const { data } = await db()
        .from('organizations')
        .select('id, name')
        .eq('personal_user_id', user.id)
        .maybeSingle();
      personalOrg = (data as { id: string; name: string } | null) ?? null;
    }
    const orgId = m!.org_id ?? personalOrg?.id ?? null;

    if (orgId) {
      const { data: subs } = await db()
        .from('subscriptions')
        .select('pincode')
        .eq('org_id', orgId)
        .eq('status', 'active')
        .or(liveFilter());

      subs?.forEach((s) => pincodes.add(s.pincode));
    }

    const org = (
      m as unknown as {
        organizations?: { name?: string } | null;
      }
    ).organizations;

    return {
      userId: user.id,
      email,
      isAdmin,
      orgId,
      orgName: org?.name ?? personalOrg?.name ?? null,
      personal: !!personalOrg,
      pincodes,
    };
  } catch (e) {
    // Signed in, but the membership lookup failed: still render the navbar,
    // just without org/seat data, instead of breaking every page.
    console.error(
      `viewer lookup failed for ${email}: ${e instanceof Error ? e.message : e}`
    );

    return {
      ...empty,
      userId: user.id,
      email,
    };
  }
});

export const canSeePincode = (v: Viewer, pin: string) =>
  v.isAdmin || v.pincodes.has(pin);
