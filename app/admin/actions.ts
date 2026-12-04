'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { requirePlatformAdmin, isEmail, isPincode, isUuid, seatGrantDecision, MAX_SHARED_SEATS, audit } from '@/lib/authz';

const admin = requirePlatformAdmin;
const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

export async function createOrg(f: FormData) {
  await admin(); const name = s(f, 'name'); if (!name) return;
  await db().from('organizations').insert({ name, phone: s(f, 'phone') || null, gstin: s(f, 'gstin') || null });
  await audit('org.created', { target: name });
  revalidatePath('/admin');
}
/** Link an email to a company. Invites the person by email if they have never signed in. */
export async function addMember(f: FormData) {
  await admin(); const email = s(f, 'email').toLowerCase(); const org = s(f, 'org');
  if (!isEmail(email) || !isUuid(org)) return;
  const { data: target } = await db().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!target) return;
  const { data: m } = await db().from('members').select('user_id').eq('email', email).maybeSingle();
  if (m) await db().from('members').update({ org_id: org }).eq('user_id', m.user_id);
  else {
    const site = process.env.NEXT_PUBLIC_SITE_URL || '';
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/auth/callback` });
    if (!error && data.user) await db().from('members').upsert({ user_id: data.user.id, email, org_id: org, role: 'buyer' });
  }
  await audit('member.linked', { orgId: org, target: email });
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
  const { count: ex } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'exclusive').eq('status', 'active');
  const { count: sh } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'shared').eq('status', 'active');
  if (seatGrantDecision(ex || 0, sh || 0, seat) !== 'ok') return;
  await db().from('subscriptions').insert({ org_id: org, pincode: pin, seat, price_monthly: seat === 'shared' ? p.price_shared : p.price_exclusive });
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
