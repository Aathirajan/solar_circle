'use server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';
import { pokeWorker } from '@/lib/pipeline';

async function admin() { const v = await getViewer(); if (!v.isAdmin) throw new Error('admins only'); return v; }
const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

export async function enqueue(f: FormData) {
  const v = await admin(); const pins = s(f, 'pincodes').split(/[\s,]+/).filter((p) => /^\d{6}$/.test(p));
  for (const p of pins) await db().rpc('sc_enqueue', { p_pin: p, p_by: v.email });
  await pokeWorker(); revalidatePath('/admin'); revalidateTag('pincode-stats'); pins.forEach((p) => revalidatePath(`/p/${p}`));
}
export async function retryJob(f: FormData) {
  await admin(); await db().from('pipeline_queue').update({ status: 'queued', error: null, locked_until: null }).eq('id', s(f, 'id')).in('status', ['failed', 'paused']);
  await pokeWorker(); revalidatePath('/admin'); revalidateTag('pincode-stats');
}
export async function cancelJob(f: FormData) {
  await admin(); await db().from('pipeline_queue').update({ status: 'cancelled', locked_until: null, finished_at: new Date().toISOString() }).eq('id', s(f, 'id')).in('status', ['queued', 'paused', 'failed']);
  revalidatePath('/admin');
}
export async function runNow() { await admin(); await pokeWorker(); revalidatePath('/admin'); }
export async function setCap(f: FormData) {
  await admin(); const cap = Number(s(f, 'cap')); if (!Number.isInteger(cap) || cap < 0 || cap > 1_000_000) return;
  await db().from('api_caps').update({ free_cap: cap }).eq('sku', s(f, 'sku')); revalidatePath('/admin');
}
