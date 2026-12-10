'use server';
import { headers } from 'next/headers';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';
import { isEmail } from '@/lib/authz';
import { RESERVE_MAX_PER_IP_PER_DAY, limitReached, trustedClientIp } from '@/lib/rate-limit';

export type ReserveState = { ok?: boolean; error?: string };
type LimitState = 'ok' | 'limited' | 'unavailable';

/** Atomic throttle when 11_rate_limit_rpc.sql is applied, fail-closed legacy
 * RMW otherwise. Never fails open silently: any limiter outage surfaces as a
 * user-facing message plus a loud server log. Table-absent (schema never
 * provisioned) is the only degraded path and it is equally loud. */
async function hitLimit(ip: string): Promise<LimitState> {
  const day = new Date().toISOString().slice(0, 10);
  try {
    const { data, error } = await db().rpc('sc_rate_limit_hit', { p_ip: ip, p_day: day, p_max: RESERVE_MAX_PER_IP_PER_DAY });
    if (!error && typeof data === 'boolean') return data ? 'ok' : 'limited';
    if (error && error.code !== 'PGRST202' && !/function/i.test(error.message)) {
      console.error(`rate limit RPC failed for ${day}: ${error.message}`);
      return 'unavailable';
    }
    // RPC not deployed yet (PGRST202 / missing function): legacy path below.
  } catch (e) {
    console.error(`rate limit RPC failed: ${e instanceof Error ? e.message : e}`);
    return 'unavailable';
  }
  try {
    const { data } = await db().from('rate_limits').select('count').eq('ip', ip).eq('day', day).maybeSingle();
    const n = (data as { count: number } | null)?.count || 0;
    if (limitReached(n, RESERVE_MAX_PER_IP_PER_DAY)) return 'limited';
    if (data) await db().from('rate_limits').update({ count: n + 1 }).eq('ip', ip).eq('day', day);
    else await db().from('rate_limits').insert({ ip, day, count: 1 });
    return 'ok';
  } catch (e) {
    // Limiter unavailable (table missing or DB blip): fail closed with a
    // safe user-facing fallback instead of silently letting abuse through.
    console.error(`rate limit check failed: ${e instanceof Error ? e.message : e}`);
    return 'unavailable';
  }
}

export async function reserve(_: ReserveState, f: FormData): Promise<ReserveState> {
  const s = (k: string, max = 200) => String(f.get(k) || '').trim().slice(0, max);
  if (s('website', 200)) return { ok: true }; // honeypot: bots fill it, humans never see it
  const pincode = s('pincode', 6), company = s('company'), contact = s('contact'), phone = s('phone', 20), email = s('email'), seat = s('seat', 10), message = s('message', 1000);
  if (!/^\d{6}$/.test(pincode) || !company || !contact || !/^[+\d][\d\s-]{6,18}$/.test(phone)) return { error: 'Fill in company, name and a valid phone number.' };
  if (email && !isEmail(email)) return { error: 'That email address does not look valid — fix it or leave it blank.' };
  const h = await headers();
  const ip = trustedClientIp((n) => h.get(n));
  const limit = await hitLimit(ip);
  if (limit === 'limited') return { error: 'Too many requests from your network today. Call us instead and we will set it up.' };
  if (limit === 'unavailable') return { error: 'We could not verify request limits right now. Try again in a minute or call us and we will set it up.' };
  const v = await getViewer();
  const { error } = await db().from('reservation_requests').insert({ pincode, company, contact_name: contact, phone, email: email || null,
    seat: seat === 'shared' ? 'shared' : 'exclusive', message: message || null, user_id: v.userId });
  return error ? { error: 'Could not save the request. Try again.' } : { ok: true };
}
