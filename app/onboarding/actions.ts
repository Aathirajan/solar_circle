'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';
import { audit } from '@/lib/authz';
import { formResult, type FormResult } from '@/lib/form-result';

const s = (f: FormData, k: string) => String(f.get(k) || '').trim();
const PHONE_RE = /^[+\d][\d\s-]{6,18}$/;

/**
 * Self-serve organization creation for a signed-in user with no org yet.
 * Creates the organization and links the caller's OWN membership row as
 * owner — restricted to rows that are still unlinked (org_id IS NULL) so
 * one user can never steal or overwrite another organization's roster.
 */
export async function createMyOrg(_: FormResult, f: FormData): Promise<FormResult> {
  return formResult(() => createOrg(f));
}

async function createOrg(f: FormData): Promise<never> {
  const v = await getViewer();
  if (!v.userId) throw new Error('sign in first');
  if (v.isAdmin || (v.orgId && !v.personal)) throw new Error('account already set up');
  const name = s(f, 'name').slice(0, 200);
  const phone = s(f, 'phone');
  const gstin = s(f, 'gstin').toUpperCase().replace(/\s+/g, '');
  if (!name) throw new Error('company name is required');
  if (phone && !PHONE_RE.test(phone)) throw new Error('that phone number does not look valid');
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw new Error('GSTIN must be 15 letters and digits');

  // Already using the CRM on their own: that workspace becomes the company, CRM records included.
  if (v.personal && v.orgId) {
    const { count, error } = await db().from('members')
      .update({ org_id: v.orgId, role: 'owner' }, { count: 'exact' })
      .eq('user_id', v.userId).is('org_id', null);
    if (error || (count || 0) !== 1) throw new Error('could not link your account, try signing in again');
    const { error: nameError } = await db().from('organizations')
      .update({ name, phone: phone || null, gstin: gstin || null, personal_user_id: null })
      .eq('id', v.orgId).eq('personal_user_id', v.userId);
    if (nameError) {
      await db().from('members').update({ org_id: null, role: 'buyer' }).eq('user_id', v.userId).eq('org_id', v.orgId);
      throw new Error('could not create the organization, try again');
    }
    await audit('org.created', { orgId: v.orgId, target: name, detail: 'from personal workspace' });
    revalidatePath('/account');
    redirect('/account');
  }

  const { data: org, error: orgError } = await db().from('organizations')
    .insert({ name, phone: phone || null, gstin: gstin || null })
    .select('id').single();
  if (orgError || !org) throw new Error('could not create the organization, try again');
  const orgId = (org as { id: string }).id;

  const { count, error: linkError } = await db().from('members')
    .update({ org_id: orgId, role: 'owner' }, { count: 'exact' })
    .eq('user_id', v.userId).is('org_id', null);
  if (linkError || (count || 0) !== 1) {
    // Roll back the orphaned organization rather than leaving a company
    // no one belongs to.
    await db().from('organizations').delete().eq('id', orgId);
    throw new Error('could not link your account, try signing in again');
  }
  await audit('org.created', { orgId, target: name });
  revalidatePath('/account');
  redirect('/account');
}
