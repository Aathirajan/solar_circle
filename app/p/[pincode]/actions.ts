'use server';
import { headers } from 'next/headers';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';
import { isEmail } from '@/lib/authz';

export type ReserveState = { ok?: boolean; error?: string };
const MAX_PER_IP_PER_DAY = 5;

async function overLimit(ip: string): Promise<boolean> {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const { data } = await db().from('rate_limits').select('count').eq('ip', ip).eq('day', day).maybeSingle();
    const n = (data as { count: number } | null)?.count || 0;
    if (n >= MAX_PER_IP_PER_DAY) return true;
    if (data) await db().from('rate_limits').update({ count: n + 1 }).eq('ip', ip).eq('day', day);
    else await db().from('rate_limits').insert({ ip, day, count: 1 });
    return false;
  } catch (e) {
    // Table missing or DB blip: let the request through rather than breaking reservations, but say so loudly.
    console.error(`rate limit check failed: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export async function reserve(_: ReserveState, f: FormData): Promise<ReserveState> {
  const s = (k: string, max = 200) => String(f.get(k) || '').trim().slice(0, max);
  if (s('website', 200)) return { ok: true }; // honeypot: bots fill it, humans never see it
  const pincode = s('pincode', 6), company = s('company'), contact = s('contact'), phone = s('phone', 20), email = s('email'), seat = s('seat', 10), message = s('message', 1000);
  if (!/^\d{6}$/.test(pincode) || !company || !contact || !/^[+\d][\d\s-]{6,18}$/.test(phone)) return { error: 'Fill in company, name and a valid phone number.' };
  if (email && !isEmail(email)) return { error: 'That email address does not look valid — fix it or leave it blank.' };
  const ip = ((await headers()).get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 45) || 'unknown';
  if (await overLimit(ip)) return { error: 'Too many requests from your network today. Call us instead and we will set it up.' };
  const v = await getViewer();
  const { error } = await db().from('reservation_requests').insert({ pincode, company, contact_name: contact, phone, email: email || null,
    seat: seat === 'shared' ? 'shared' : 'exclusive', message: message || null, user_id: v.userId });
  return error ? { error: 'Could not save the request. Try again.' } : { ok: true };
}
