'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';

async function admin() { const v = await getViewer(); if (!v.isAdmin) throw new Error('admins only'); return v; }
const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

export async function createOrg(f: FormData) {
  await admin(); const name = s(f, 'name'); if (!name) return;
  await db().from('organizations').insert({ name, phone: s(f, 'phone') || null, gstin: s(f, 'gstin') || null });
  revalidatePath('/admin');
}
/** Link an email to a company. Invites the person by email if they have never signed in. */
export async function addMember(f: FormData) {
  await admin(); const email = s(f, 'email').toLowerCase(); const org = s(f, 'org');
  if (!email || !org) return;
  const { data: m } = await db().from('members').select('user_id').eq('email', email).maybeSingle();
  if (m) await db().from('members').update({ org_id: org }).eq('user_id', m.user_id);
  else {
    const site = process.env.NEXT_PUBLIC_SITE_URL || '';
    const { data, error } = await db().auth.admin.inviteUserByEmail(email, { redirectTo: `${site}/auth/callback` });
    if (!error && data.user) await db().from('members').upsert({ user_id: data.user.id, email, org_id: org, role: 'buyer' });
  }
  revalidatePath('/admin');
}
export async function grantSeat(f: FormData) {
  await admin(); const org = s(f, 'org'); const pin = s(f, 'pincode'); const seat = s(f, 'seat') === 'shared' ? 'shared' : 'exclusive';
  if (!org || !/^\d{6}$/.test(pin)) return;
  const { data: p } = await db().from('pincodes').select('price_exclusive, price_shared').eq('pincode', pin).maybeSingle();
  if (!p) return;
  if (seat === 'shared') {
    const { count } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'shared').eq('status', 'active');
    const { count: ex } = await db().from('subscriptions').select('id', { count: 'exact', head: true }).eq('pincode', pin).eq('seat', 'exclusive').eq('status', 'active');
    if ((count || 0) >= 3 || (ex || 0) > 0) return;
  }
  await db().from('subscriptions').insert({ org_id: org, pincode: pin, seat, price_monthly: seat === 'shared' ? p.price_shared : p.price_exclusive });
  revalidatePath('/admin');
}
export async function endSeat(f: FormData) {
  await admin(); await db().from('subscriptions').update({ status: 'ended', ends_on: new Date().toISOString().slice(0, 10) }).eq('id', s(f, 'id'));
  revalidatePath('/admin');
}
export async function setRequestStatus(f: FormData) {
  await admin(); const st = s(f, 'status'); if (!['new', 'contacted', 'won', 'lost'].includes(st)) return;
  await db().from('reservation_requests').update({ status: st }).eq('id', s(f, 'id'));
  revalidatePath('/admin');
}
