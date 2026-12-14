import 'server-only';
import { db } from './supabase/admin';
import { isTrial, seatLive } from './seats-pure';

export type PayOffer = { seat: 'exclusive' | 'shared'; amount: number; live: boolean; trial: boolean; endsOn: string | null };

/** What this company would pay for this pincode. Null unless an admin has given them a trial or
 * seat there before: prices are shared with customers we have spoken to, not published. */
export async function payOffer(orgId: string, pin: string): Promise<PayOffer | null> {
  const [{ data: subs }, { data: p }] = await Promise.all([
    db().from('subscriptions').select('seat, price_monthly, status, ends_on').eq('org_id', orgId).eq('pincode', pin).order('created_at', { ascending: false }),
    db().from('pincodes').select('price_shared, price_exclusive').eq('pincode', pin).maybeSingle(),
  ]);
  const s = (subs || []).find((x) => seatLive(x)) ?? subs?.[0];
  if (!s || !p) return null;
  const seat = s.seat === 'exclusive' ? 'exclusive' : 'shared';
  const amount = Number(s.price_monthly || (seat === 'exclusive' ? p.price_exclusive : p.price_shared));
  return amount > 0 ? { seat, amount, live: seatLive(s), trial: isTrial(s), endsOn: s.ends_on } : null;
}

export type UpiPayment = { id: string; org_id: string; pincode: string; seat: string; amount_inr: number; utr: string; paid_by: string | null; status: string; created_at: string };
