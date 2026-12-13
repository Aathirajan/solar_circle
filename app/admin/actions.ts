'use server';
import { revalidatePath } from 'next/cache';
import { authCallbackUrl } from '@/lib/site';
import { db } from '@/lib/supabase/admin';
import { requirePlatformAdmin, isEmail, isPincode, isUuid, seatGrantDecision, memberLinkDecision, transferDecision, isUniqueViolation, audit } from '@/lib/authz';

import { formResult, type FormResult } from '@/lib/form-result';

const admin = requirePlatformAdmin;
const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

export async function createOrg(_: FormResult, f: FormData): Promise<FormResult> {
  return formResult(async () => {
    await admin(); const name = s(f, 'name'); if (!name) throw new Error('enter a company name');
    const { error } = await db().from('organizations').insert({ name, phone: s(f, 'phone') || null, gstin: s(f, 'gstin') || null });
    if (error) { console.error(`company create failed: ${error.message}`); throw new Error('could not add the company, try again'); }
    await audit('org.created', { target: name });
    revalidatePath('/admin');
    return `${name} added.`;
  });
}
/** Link an email to a company. Invites the person by email if they have never signed in.
 * Never moves an already-linked user: re-linking into another organization
 * requires the explicit transferMember workflow below, so cross-org moves
 * stay visible and audited instead of silent. */
export async function addMember(_: FormResult, f: FormData): Promise<FormResult> {
  return formResult(() => linkMember(f));
}
async function linkMember(f: FormData): Promise<string> {
  await admin(); const email = s(f, 'email').toLowerCase(); const org = s(f, 'org');
  if (!isEmail(email) || !isUuid(org)) throw new Error('enter a valid email and pick a company');
  const { data: target } = await db().from('organizations').select('*').eq('id', org).maybeSingle();
  if (!target) throw new Error('that company no longer exists');
  if (target.personal_user_id) throw new Error('That is a personal workspace. Teammates can only join a company.');
  const { data: m } = await db().from('members').select('user_id, org_id').eq('email', email).maybeSingle();
  const link = memberLinkDecision((m as { org_id: string | null } | null)?.org_id, org);
  if (link === 'needs-transfer') throw new Error('This person is already linked to another company. Nothing was changed.');
  if (link === 'already-there') {
    await audit('member.linked', { orgId: org, target: email, detail: 'already linked; no change' });
    revalidatePath('/admin');
    return `${email} is already linked to this company.`;
  }
  let failed: string | undefined;
  if (m) failed = (await db().from('members').update({ org_id: org }).eq('user_id', (m as { user_id: string }).user_id)).error?.message;
  else {
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: authCallbackUrl() });
    if (error || !data.user) {
      console.error(`invite failed: ${error?.message ?? 'no user returned'}`);
      throw new Error(`the invite email could not be sent${error?.message ? ` (${error.message})` : ''}`);
    }
    failed = (await db().from('members').upsert({ user_id: data.user.id, email, org_id: org, role: 'buyer' })).error?.message;
  }
  if (failed) { console.error(`member link failed: ${failed}`); throw new Error('could not link this person, try again'); }
  await audit('member.linked', { orgId: org, target: email });
  revalidatePath('/admin');
  return m ? `${email} linked.` : `Invite sent to ${email}.`;
}

/** Explicit cross-org move. Requires the member's current org to match
 * `source`: the source AND destination are both recorded in audit metadata,
 * so no transfer is ever silent. Platform-admin only, like addMember. */
export async function transferMember(f: FormData) {
  await admin();
  const email = s(f, 'email').toLowerCase(); const source = s(f, 'source'); const dest = s(f, 'org');
  if (!isEmail(email) || transferDecision(source, dest) !== 'ok') return;
  const { data: target } = await db().from('organizations').select('*').eq('id', dest).maybeSingle();
  if (!target) return;
  if (target.personal_user_id) throw new Error('That is a personal workspace. Teammates can only join a company.');
  const { data: m } = await db().from('members').select('user_id, org_id').eq('email', email).maybeSingle();
  const row = m as { user_id: string; org_id: string | null } | null;
  if (!row || row.org_id !== source) throw new Error('Transfer refused: this person is not a member of the source company.');
  await db().from('members').update({ org_id: dest }).eq('user_id', row.user_id);
  await audit('member.transferred', { orgId: dest, target: email, detail: `from ${source} to ${dest}` });
  revalidatePath('/admin');
}
export async function grantSeat(_: FormResult, f: FormData): Promise<FormResult> {
  return formResult(() => grant(f));
}
async function grant(f: FormData): Promise<string> {
  await admin(); const org = s(f, 'org'); const pin = s(f, 'pincode'); const seat = s(f, 'seat') === 'shared' ? 'shared' : 'exclusive';
  if (!isUuid(org) || !isPincode(pin)) throw new Error('pick a company and enter a 6-digit pincode');
  const { data: target } = await db().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!target) throw new Error('that company no longer exists');
  const { data: p } = await db().from('pincodes').select('price_exclusive, price_shared').eq('pincode', pin).maybeSingle();
  if (!p) throw new Error(`${pin} is not one of our pincodes`);
  // Mutual exclusion, both directions: one active exclusive blocks everything,
  // and anything active blocks a new exclusive. Shared seats cap at three.
  // App-level pre-check; the partial unique indexes in 10_seat_identity.sql
  // close the check-then-insert window at the database once applied.
  const { count: ex } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'exclusive').eq('status', 'active');
  const { count: sh } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'shared').eq('status', 'active');
  if (seatGrantDecision(ex || 0, sh || 0, seat) !== 'ok') throw new Error(`no ${seat} seat is free on ${pin}: ${ex ? 'it is held exclusively' : `${sh} shared seat(s) are active`}`);
  const { error: insErr } = await db().from('subscriptions').insert({ org_id: org, pincode: pin, seat, price_monthly: seat === 'shared' ? p.price_shared : p.price_exclusive });
  if (insErr) {
    if (isUniqueViolation(insErr)) {
      // Lost the race (or a repeated click): re-read before deciding.
      const { data: existing } = await db().from('subscriptions').select('id, seat').eq('org_id', org).eq('pincode', pin).eq('status', 'active').maybeSingle();
      if (existing) {
        await audit('seat.granted', { orgId: org, target: `${pin}/${seat}`, detail: 'idempotent replay; row already active' });
        revalidatePath('/admin');
        return `They already hold a seat on ${pin}.`;
      }
      throw new Error('Seat conflict: another seat was granted concurrently. Reload and try again.');
    }
    console.error(`seat grant failed for ${org}/${pin}: ${insErr.message}`);
    throw new Error('Could not grant the seat. Try again.');
  }
  await audit('seat.granted', { orgId: org, target: `${pin}/${seat}` });
  revalidatePath('/admin');
  return `${pin} is unlocked for them.`;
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
