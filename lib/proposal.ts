import 'server-only';
import { authClient } from './supabase/server';
import type { Viewer } from './viewer';
import type { BrandKit, Proposal } from './proposal-pure';

const KIT = 'company_name, tagline, about, phone, email, website, address, logo, primary_color, accent_color, price_per_kwp, tariff, yield_kwh';
const PROPOSAL = 'client_name, contact_name, client_website, client_logo, client_color, kwp, price_per_kwp, tariff, yield_kwh, valid_until, note, updated_at';
export type SavedProposal = Proposal & { updated_at: string };

/** A workspace's saved brand kit, or null. Read as the signed-in user, so RLS decides. */
export async function savedBrandKit(orgId: string): Promise<BrandKit | null> {
  const { data, error } = await (await authClient()).from('brand_kits').select(KIT).eq('org_id', orgId).maybeSingle();
  if (error) throw new Error(`brand kit unavailable: ${error.message}`);
  return data as BrandKit | null;
}
export async function savedProposal(orgId: string, leadId: number): Promise<SavedProposal | null> {
  const { data, error } = await (await authClient()).from('proposals').select(PROPOSAL).eq('org_id', orgId).eq('facility_lead_id', leadId).maybeSingle();
  if (error) throw new Error(`proposal unavailable: ${error.message}`);
  return data as SavedProposal | null;
}

export type OurBrand = BrandKit & { company_name: string; primary_color: string; accent_color: string };
/**
 * Our side of the brochure. Colours fall back to the SolarCircle kit. The SolarCircle name and logo are only
 * filled in for SolarCircle's own admins: a customer's proposal must never go out under our name by accident.
 */
export function ourBrand(v: Pick<Viewer, 'isAdmin' | 'personal' | 'orgName'>, kit: BrandKit | null): OurBrand {
  const solarCircle = v.isAdmin && (!kit?.company_name || kit.company_name === 'SolarCircle');
  return {
    ...(kit ?? { tagline: null, about: null, phone: null, email: null, website: null, address: null, price_per_kwp: null, tariff: null, yield_kwh: null }),
    company_name: kit?.company_name || (solarCircle ? 'SolarCircle' : (!v.personal && v.orgName) || 'Your company'),
    logo: kit?.logo ?? (solarCircle ? '/brand/solarcircle-logo-on-light.svg' : null),
    primary_color: kit?.primary_color || '#0a3b2a',
    accent_color: kit?.accent_color || '#b8e62e',
  };
}
