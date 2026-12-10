'use server';
/**
 * Follow-up triage from /booth/followups. Reuses the existing admin
 * setRequestStatus (same allowed statuses new/contacted/won/lost, same uuid
 * check, same audit entry); this wrapper only adds the explicit admin gate
 * up front and refreshes the follow-up pages.
 *
 * Relative imports on purpose: the Vitest config has no '@/' alias.
 */
import { revalidatePath } from 'next/cache';
import { requirePlatformAdmin } from '../../../lib/authz';
import { setRequestStatus } from '../../admin/actions';

export async function setFollowupStatus(f: FormData): Promise<void> {
  await requirePlatformAdmin();
  await setRequestStatus(f);
  revalidatePath('/booth/followups', 'layout');
}
