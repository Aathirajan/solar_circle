'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '@/lib/supabase/admin';
import { getViewer, canSeePincode } from '@/lib/viewer';
import { lead as getLead } from '@/lib/data';

const s = (f: FormData, k: string) => String(f.get(k) || '').trim();

/** A subscriber (or admin) records what the current map shows: solar panels or not.
 * Redirects back with ?v=ok or ?v=err so the EPC sees whether the check landed. */
export async function submitVerification(f: FormData) {
  const v = await getViewer();
  if (!v.userId) throw new Error('sign in first');
  const id = Number(s(f, 'lead_id'));
  if (!Number.isInteger(id) || id < 0) return;
  const l = await getLead(id);
  if (!l || !canSeePincode(v, l.pincode)) throw new Error('not subscribed to this pincode');
  const verdict = s(f, 'verdict');
  if (!['has_solar', 'no_solar', 'unclear'].includes(verdict)) redirect(`/leads/${id}?v=err`);
  const seenRaw = s(f, 'imagery_seen_on');
  const seen = /^\d{4}-(0[1-9]|1[0-2])$/.test(seenRaw) ? seenRaw : null;
  const mapLink = s(f, 'map_link').slice(0, 500) || null;
  if (mapLink && !/^https?:\/\//i.test(mapLink)) redirect(`/leads/${id}?v=err`);
  const { error } = await db().from('lead_verifications').insert({
    lead_id: id,
    roof_id: l.roof_id,
    verdict,
    imagery_seen_on: seen,
    map_link: mapLink,
    note: s(f, 'note').slice(0, 1000) || null,
    checked_by_email: v.email,
    checked_by_org: v.orgName,
  });
  if (error) console.error(`verification save failed for lead ${id}: ${error.message}`);
  revalidatePath(`/leads/${id}`);
  redirect(error ? `/leads/${id}?v=err` : `/leads/${id}?v=ok`);
}
