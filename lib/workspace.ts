import 'server-only';
import { cache } from 'react';
import { db } from './supabase/admin';
import { getViewer, type Viewer } from './viewer';

/**
 * The viewer, with a workspace to keep CRM records in. People in a company get
 * their company; everyone else gets a private workspace, created on first use
 * (sc_ensure_personal_workspace, supabase/sql/11b). Signed-out viewers are
 * returned unchanged, and orgId stays null only if the workspace call fails.
 */
export const crmViewer = cache(async (): Promise<Viewer> => {
  const v = await getViewer();
  if (!v.userId || v.orgId) return v;
  const { data, error } = await db().rpc('sc_ensure_personal_workspace', { p_user_id: v.userId });
  if (error || typeof data !== 'string') {
    console.error(`personal workspace failed: ${error?.message ?? 'no id returned'}`);
    return v;
  }
  return { ...v, orgId: data, orgName: v.email, personal: true };
});
