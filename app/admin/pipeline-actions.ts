'use server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { requirePlatformAdmin, isPositiveInt } from '@/lib/authz';
import { pokeWorker } from '@/lib/pipeline';

const admin = requirePlatformAdmin;
const s = (f: FormData, k: string) => String(f.get(k) || '').trim();
/** pipeline_queue ids are bigints, not uuids: accept integer ids only. */
const queueId = (f: FormData) => { const id = Number(s(f, 'id')); return isPositiveInt(id) ? id : null; };

export async function enqueue(f: FormData) {
  const v = await admin(); const pins = s(f, 'pincodes').split(/[\s,]+/).filter((p) => /^\d{6}$/.test(p));
  for (const p of pins) await db().rpc('sc_enqueue', { p_pin: p, p_by: v.email });
  await pokeWorker(); revalidatePath('/admin'); revalidateTag('pincode-stats'); pins.forEach((p) => revalidatePath(`/p/${p}`));
}
export async function retryJob(f: FormData) {
  await admin(); const id = queueId(f); if (id == null) return;
  await db().from('pipeline_queue').update({ status: 'queued', error: null, locked_until: null }).eq('id', id).in('status', ['failed', 'paused']);
  await pokeWorker(); revalidatePath('/admin'); revalidateTag('pincode-stats');
}
export async function cancelJob(f: FormData) {
  await admin(); const id = queueId(f); if (id == null) return;
  await db().from('pipeline_queue').update({ status: 'cancelled', locked_until: null, finished_at: new Date().toISOString() }).eq('id', id).in('status', ['queued', 'paused', 'failed']);
  revalidatePath('/admin');
}
export async function runNow() { await admin(); await pokeWorker(); revalidatePath('/admin'); }
export async function setCap(f: FormData) {
  await admin(); const cap = Number(s(f, 'cap')); if (!Number.isInteger(cap) || cap < 0 || cap > 1_000_000) return;
  const sku = s(f, 'sku').slice(0, 120); if (!sku) return;
  const { data: known } = await db().from('api_caps').select('sku').eq('sku', sku).maybeSingle();
  if (!known) return;
  await db().from('api_caps').update({ free_cap: cap }).eq('sku', sku); revalidatePath('/admin');
}
