'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { requirePlatformAdmin, isEmail, isPincode, isUuid, seatGrantDecision, memberLinkDecision, transferDecision, isUniqueViolation, audit } from '@/lib/authz';

const admin = requirePlatformAdmin;
const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

export async function createOrg(f: FormData) {
  await admin(); const name = s(f, 'name'); if (!name) return;
  await db().from('organizations').insert({ name, phone: s(f, 'phone') || null, gstin: s(f, 'gstin') || null });
  await audit('org.created', { target: name });
  revalidatePath('/admin');
}
/** Link an email to a company. Invites the person by email if they have never signed in.
 * Never moves an already-linked user: re-linking into another organization
 * requires the explicit transferMember workflow below, so cross-org moves
 * stay visible and audited instead of silent. */
export async function addMember(f: FormData) {
  await admin(); const email = s(f, 'email').toLowerCase(); const org = s(f, 'org');
  if (!isEmail(email) || !isUuid(org)) return;
  const { data: target } = await db().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!target) return;
  const { data: m } = await db().from('members').select('user_id, org_id').eq('email', email).maybeSingle();
  const link = memberLinkDecision((m as { org_id: string | null } | null)?.org_id, org);
  if (link === 'needs-transfer') throw new Error('This person is already linked to another company. Use Transfer to move them explicitly.');
  if (link === 'already-there') {
    await audit('member.linked', { orgId: org, target: email, detail: 'already linked; no change' });
    revalidatePath('/admin');
    return;
  }
  if (m) await db().from('members').update({ org_id: org }).eq('user_id', (m as { user_id: string }).user_id);
  else {
    const site = process.env.NEXT_PUBLIC_SITE_URL || '';
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/auth/callback` });
    if (!error && data.user) await db().from('members').upsert({ user_id: data.user.id, email, org_id: org, role: 'buyer' });
  }
  await audit('member.linked', { orgId: org, target: email });
  revalidatePath('/admin');
}

/** Explicit cross-org move. Requires the member's current org to match
 * `source`: the source AND destination are both recorded in audit metadata,
 * so no transfer is ever silent. Platform-admin only, like addMember. */
export async function transferMember(f: FormData) {
  await admin();
  const email = s(f, 'email').toLowerCase(); const source = s(f, 'source'); const dest = s(f, 'org');
  if (!isEmail(email) || transferDecision(source, dest) !== 'ok') return;
  const { data: target } = await db().from('organizations').select('id').eq('id', dest).maybeSingle();
  if (!target) return;
  const { data: m } = await db().from('members').select('user_id, org_id').eq('email', email).maybeSingle();
  const row = m as { user_id: string; org_id: string | null } | null;
  if (!row || row.org_id !== source) throw new Error('Transfer refused: this person is not a member of the source company.');
  await db().from('members').update({ org_id: dest }).eq('user_id', row.user_id);
  await audit('member.transferred', { orgId: dest, target: email, detail: `from ${source} to ${dest}` });
  revalidatePath('/admin');
}
export async function grantSeat(f: FormData) {
  await admin(); const org = s(f, 'org'); const pin = s(f, 'pincode'); const seat = s(f, 'seat') === 'shared' ? 'shared' : 'exclusive';
  if (!isUuid(org) || !isPincode(pin)) return;
  const { data: target } = await db().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!target) return;
  const { data: p } = await db().from('pincodes').select('price_exclusive, price_shared').eq('pincode', pin).maybeSingle();
  if (!p) return;
  // Mutual exclusion, both directions: one active exclusive blocks everything,
  // and anything active blocks a new exclusive. Shared seats cap at three.
  // App-level pre-check; the partial unique indexes in 10_seat_identity.sql
  // close the check-then-insert window at the database once applied.
  const { count: ex } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'exclusive').eq('status', 'active');
  const { count: sh } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'shared').eq('status', 'active');
  if (seatGrantDecision(ex || 0, sh || 0, seat) !== 'ok') return;
  const { error: insErr } = await db().from('subscriptions').insert({ org_id: org, pincode: pin, seat, price_monthly: seat === 'shared' ? p.price_shared : p.price_exclusive });
  if (insErr) {
    if (isUniqueViolation(insErr)) {
      // Lost the race (or a repeated click): re-read before deciding.
      const { data: existing } = await db().from('subscriptions').select('id, seat').eq('org_id', org).eq('pincode', pin).eq('status', 'active').maybeSingle();
      if (existing) {
        await audit('seat.granted', { orgId: org, target: `${pin}/${seat}`, detail: 'idempotent replay; row already active' });
        revalidatePath('/admin');
        return;
      }
      throw new Error('Seat conflict: another seat was granted concurrently. Reload and try again.');
    }
    console.error(`seat grant failed for ${org}/${pin}: ${insErr.message}`);
    throw new Error('Could not grant the seat. Try again.');
  }
  await audit('seat.granted', { orgId: org, target: `${pin}/${seat}` });
  revalidatePath('/admin');
}
export async function endSeat(f: FormData) {
  await admin(); const id = s(f, 'id'); if (!isUuid(id)) return;
  await db().from('subscriptions').update({ status: 'ended', ends_on: new Date().toISOString().slice(0, 10) }).eq('id', id);
  await audit('seat.ended', { target: id });
  revalidatePath('/admin');
}
export async function setRequestStatus(f: FormData) {
  await admin(); const st = s(f, 'status'); if (!['new', 'contacted', 'won', 'lost'].includes(st)) return;
  const id = s(f, 'id'); if (!isUuid(id)) return;
  await db().from('reservation_requests').update({ status: st }).eq('id', id);
  await audit('request.triaged', { target: `${id}/${st}` });
  revalidatePath('/admin');
}
