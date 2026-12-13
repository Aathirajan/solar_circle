'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { crmViewer } from '@/lib/workspace';
import { requireOrgMember, audit } from '@/lib/authz';
import { requireLeadAccess } from '@/lib/lead-access';
import { fetchBrand } from '@/lib/brand-fetch';
import { parseProposal } from '@/lib/proposal-pure';
import type { FormResult } from '@/lib/form-result';

/** Signed in, allowed to see this lead, and a member of the workspace it is saved in. */
async function gate(leadId: number) {
  const v = await crmViewer();
  if (!v.userId) throw new Error('sign in first');
  if (!Number.isSafeInteger(leadId) || leadId < 0) throw new Error('unknown lead');
  await requireLeadAccess(v, leadId);
  if (!v.orgId) throw new Error('your workspace could not be opened, try again');
  await requireOrgMember(v.orgId);
  return { orgId: v.orgId, userId: v.userId };
}

export async function saveProposal(leadId: number, _prev: FormResult, f: FormData): Promise<FormResult> {
  try {
    const { orgId, userId } = await gate(leadId);
    const { error } = await db().from('proposals').upsert(
      { org_id: orgId, facility_lead_id: leadId, ...parseProposal(f), created_by: userId, updated_at: new Date().toISOString() },
      { onConflict: 'org_id,facility_lead_id' });
    if (error) {
      console.error(`proposal save failed: ${error.message}`);
      throw new Error('could not save the proposal, try again');
    }
    await audit('proposal.saved', { orgId, target: String(leadId) });
    revalidatePath(`/leads/${leadId}/proposal`);
    return { ok: true, message: 'Saved. The brochure is up to date.' };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'could not save the proposal' };
  }
}

/** Fills the form from the client's website. Nothing is stored until the user saves. */
export async function readClientBrand(leadId: number, website: string): Promise<{ logo: string | null; color: string | null; message: string }> {
  const none = { logo: null, color: null };
  try {
    await gate(leadId);
  } catch (e) {
    return { ...none, message: e instanceof Error ? e.message : 'not allowed' };
  }
  const site = String(website).trim().slice(0, 200);
  if (!site) return { ...none, message: 'Enter their website first.' };
  try {
    const b = await fetchBrand(site);
    const found = [b.logo && 'logo', b.color && 'colour'].filter(Boolean).join(' and ');
    return { ...b, message: found ? `Found their ${found}. Check it, then save.` : 'No logo or colour found there. Upload the logo instead.' };
  } catch (e) {
    console.error(`brand read failed: ${e instanceof Error ? e.message : e}`);
    return { ...none, message: 'Could not read that website. Upload the logo instead.' };
  }
}
