'use server';
/**
 * Founder booth server actions. Every entry point calls requirePlatformAdmin()
 * FIRST, before validating input or touching trial data; `server-only` on
 * lib/trial.ts is a bundling guard, not authorization.
 *
 * Errors come back as values ({ error }) instead of throws: Next.js replaces
 * thrown server-action messages with a generic one in production, so a
 * thrown "enter a valid WhatsApp number" would never reach the founder.
 * Unknown errors (database internals) are logged and replaced.
 *
 * Relative imports on purpose: the Vitest config has no '@/' alias.
 */
import { requirePlatformAdmin } from '../../lib/authz';
import { previewTrial, swapTrialLead, createShare } from '../../lib/trial';
import { TRIAL_SIZE, trialMessage, waLink } from '../../lib/trial-pure';
import {
  checkShareIds, checkSwapArgs, pincodeError, publicSiteUrl, toCard, trialUrl, validateEpc,
  type EpcErrors, type TrialCard,
} from '../../lib/booth-pure';

type Fail = { ok: false; error: string; fieldErrors?: EpcErrors };

export type PreviewResult =
  | { ok: true; pincode: string; corporation: string | null; verifiedLeads: number | null; cards: TrialCard[]; substituteNote: string | null; poolSize: number }
  | Fail;
export type SwapResult = { ok: true; card: TrialCard | null; substituteNote: string | null } | Fail;
export type ShareResult = { ok: true; token: string; shareUrl: string; waUrl: string; expiresAt: string; leadIds: number[] } | Fail;

/** Messages that originate in our own validation code and are safe to show. */
const SAFE = /^(enter a|select between|the same lead|a selected lead|invalid lead id|invalid selection)/i;

function failFrom(e: unknown, what: string): Fail {
  const msg = e instanceof Error ? e.message : String(e);
  if (SAFE.test(msg)) return { ok: false, error: msg };
  console.error(`booth ${what} failed: ${msg}`);
  return { ok: false, error: `Could not ${what}. Try again in a moment.` };
}

/** Gate: platform admins only. Returns a Fail instead of throwing so the UI can show it. */
async function gate(): Promise<{ email: string | null } | Fail> {
  try {
    const v = await requirePlatformAdmin();
    return { email: v.email };
  } catch {
    return { ok: false, error: 'Booth access is for SolarCircle admins only. Sign in with an admin account.' };
  }
}
const denied = (g: { email: string | null } | Fail): g is Fail => 'ok' in g;

export async function previewTrialAction(pincode: string): Promise<PreviewResult> {
  const g = await gate();
  if (denied(g)) return g;
  const pin = String(pincode ?? '').trim();
  const bad = pincodeError(pin);
  if (bad) return { ok: false, error: bad };
  try {
    const p = await previewTrial(pin);
    return {
      ok: true,
      pincode: pin,
      corporation: p.summary?.corporation ?? null,
      verifiedLeads: p.summary ? (p.summary.va || 0) + (p.summary.vb || 0) : null,
      cards: p.leads.map(toCard),
      substituteNote: p.substituteNote,
      poolSize: p.poolSize,
    };
  } catch (e) {
    return failFrom(e, 'load leads for this pincode');
  }
}

export async function swapTrialLeadAction(pincode: string, keepIds: number[], dropId: number, seenIds: number[]): Promise<SwapResult> {
  const g = await gate();
  if (denied(g)) return g;
  const pin = String(pincode ?? '').trim();
  const bad = pincodeError(pin) ?? checkSwapArgs(keepIds, dropId, seenIds);
  if (bad) return { ok: false, error: bad };
  try {
    const r = await swapTrialLead(pin, keepIds, dropId, seenIds);
    return { ok: true, card: r.lead ? toCard(r.lead) : null, substituteNote: r.substituteNote };
  } catch (e) {
    return failFrom(e, 'find a replacement lead');
  }
}

export async function createTrialShareAction(input: {
  pincode: string; leadIds: number[]; phone: string; company: string; contactName: string;
}): Promise<ShareResult> {
  const g = await gate();
  if (denied(g)) return g;
  const pin = String(input?.pincode ?? '').trim();
  const badPin = pincodeError(pin);
  if (badPin) return { ok: false, error: badPin };
  const badIds = checkShareIds(input?.leadIds);
  if (badIds) return { ok: false, error: badIds };
  const epc = validateEpc({ phone: input?.phone, company: input?.company, contactName: input?.contactName });
  if (!epc.ok) return { ok: false, error: 'Fix the highlighted fields.', fieldErrors: epc.errors };
  // Check the public link can be built BEFORE writing, so a misconfigured
  // deployment never leaves a share nobody can open.
  const site = publicSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
  if (!site) return { ok: false, error: 'The public site URL (NEXT_PUBLIC_SITE_URL) is not configured, so no share link can be made.' };
  try {
    const share = await createShare({
      pincode: pin,
      leadIds: input.leadIds.slice(0, TRIAL_SIZE),
      // Raw input, not epc.phone: createShare normalises it, and normalising
      // twice drops the '+' that marks an international number.
      phone: String(input.phone),
      company: epc.company,
      contactName: epc.contactName,
      sentBy: g.email, // from the session, never from the browser
    });
    const shareUrl = trialUrl(site, share.token);
    const text = trialMessage({ contactName: epc.contactName, company: epc.company, pincode: pin, leadCount: share.leadIds.length, url: shareUrl });
    return { ok: true, token: share.token, shareUrl, waUrl: waLink(share.phone, text), expiresAt: share.expiresAt, leadIds: share.leadIds };
  } catch (e) {
    return failFrom(e, 'create the trial share');
  }
}
