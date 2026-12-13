import 'server-only';
import { lead as getLead, type Lead } from './data';
import { canSeePincode, type Viewer } from './viewer';

/** The lead, only if this viewer may see its pincode. Throws otherwise: every workspace
 * action that copies lead data goes through here, because the RPCs only check membership. */
export async function requireLeadAccess(v: Viewer, leadId: number): Promise<Lead> {
  const l = await getLead(leadId);
  if (!l || !canSeePincode(v, l.pincode)) throw new Error('not subscribed to this pincode');
  return l;
}
