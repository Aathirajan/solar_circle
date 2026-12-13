'use server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/admin';
import { crmViewer } from '@/lib/workspace';
import { requireOrgRole, audit } from '@/lib/authz';
import { parseBrandKit } from '@/lib/proposal-pure';
import type { FormResult } from '@/lib/form-result';

/** Owners and admins set how every proposal from this workspace looks. */
export async function saveBrandKit(_prev: FormResult, f: FormData): Promise<FormResult> {
  try {
    const v = await crmViewer();
    if (!v.userId || !v.orgId) throw new Error('sign in first');
    await requireOrgRole(v.orgId, ['owner', 'admin']);
    const { error } = await db().from('brand_kits').upsert({ org_id: v.orgId, ...parseBrandKit(f), updated_by: v.userId, updated_at: new Date().toISOString() });
    if (error) {
      console.error(`brand kit save failed: ${error.message}`);
      throw new Error('could not save the brand kit, try again');
    }
    await audit('brand_kit.saved', { orgId: v.orgId });
    revalidatePath('/crm/brand');
    return { ok: true, message: 'Saved. Every proposal now uses this brand.' };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'could not save the brand kit' };
  }
}
