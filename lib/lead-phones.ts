import 'server-only';
import { apolloContacts, leadContacts, type Lead } from './data';
import { placeContact } from './place-contact';
import { phoneHref, phoneKey, showPhone } from './place-contact-pure';
import { db } from './supabase/admin';

/** One number to call. `keep` is false for live Google Maps numbers: their terms do not allow storing them, so they are never prefilled into a form. */
export type Phone = { show: string; href: string; from: string; person: string | null; whatsapp: string | null; keep: boolean };

const phone = (raw: string, from: string, o: { person?: string | null; type?: string | null; keep?: boolean } = {}): Phone => {
  const key = phoneKey(raw);
  const mobile = key.length === 10 && /^[6-9]/.test(key) && o.type !== 'landline';
  return { show: showPhone(raw, o.type), href: phoneHref(raw), from, person: o.person ?? null, whatsapp: mobile ? `91${key}` : null, keep: o.keep !== false };
};
const distinct = (list: Phone[]) => {
  const seen = new Set<string>();
  return list.filter((p) => { const k = phoneKey(p.show); return k.length >= 6 && !seen.has(k) && !!seen.add(k); });
};
type Contact = { name: string | null; phone: string | null } | null | undefined;
const own = (c: Contact): Phone[] => (c?.phone ? [phone(c.phone, c.name || 'Your contact', { person: c.name })] : []);
const extraFrom = (source: string, match: string) => `${source === 'website' ? 'Company website' : 'Business directory'}${match === 'possible' ? ', possible match' : ''}`;

/**
 * Every number for one lead, best first, including the live Google Maps one. Call only after
 * the pincode check: pass `lead` null when the viewer may not see it.
 */
export async function leadPhones(lead: Pick<Lead, 'lead_id' | 'place_id'> | null, contact?: Contact): Promise<Phone[]> {
  if (!lead) return own(contact);
  const [place, apollo, extra] = await Promise.all([placeContact(lead.place_id), apolloContacts(lead.lead_id), leadContacts(lead.lead_id)]);
  return distinct([...own(contact),
    ...(place?.contact.phone ? [phone(place.contact.phone, 'Google Maps', { keep: false })] : []),
    ...apollo.people.filter((p) => p.phone).map((p) => phone(p.phone!, [p.name, p.title].filter(Boolean).join(', ') || 'Apollo', { person: p.name })),
    ...extra.filter((x) => x.kind === 'phone').map((x) => phone(x.value, extraFrom(x.source, x.match), { type: x.phone_type })),
    ...(apollo.company?.phone ? [phone(apollo.company.phone, 'Apollo')] : [])]);
}

/**
 * Stored numbers for many leads at once. No Google lookup: that one is live and billed per lead.
 * Call only with facility ids in pincodes the viewer holds.
 */
export async function storedPhones(ids: number[]): Promise<Map<number, Phone[]>> {
  const out = new Map<number, Phone[]>();
  const add = (id: number, p: Phone) => out.set(id, [...(out.get(id) ?? []), p]);
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const [people, extra, companies] = await Promise.all([
      db().from('apollo_contacts').select('lead_id, name, title, phone').in('lead_id', part).not('phone', 'is', null).order('id').limit(1000),
      db().from('lead_contacts').select('lead_id, value, phone_type, source, match').in('lead_id', part).eq('kind', 'phone').order('match').order('rank').order('id').limit(1000),
      db().from('apollo_companies').select('lead_id, phone').in('lead_id', part).not('phone', 'is', null).not('match', 'in', '("not found","check failed")').limit(1000),
    ]);
    for (const r of [people, extra, companies]) if (r.error) console.error(`stored phones lookup failed: ${r.error.message}`);
    for (const p of people.data || []) add(Number(p.lead_id), phone(p.phone, [p.name, p.title].filter(Boolean).join(', ') || 'Apollo', { person: p.name }));
    for (const x of extra.data || []) add(Number(x.lead_id), phone(x.value, extraFrom(x.source, x.match), { type: x.phone_type }));
    for (const c of companies.data || []) add(Number(c.lead_id), phone(c.phone, 'Apollo'));
  }
  for (const [id, list] of out) out.set(id, distinct(list));
  return out;
}
/** Which of these leads have a stored number. Only used to list them first, so a failed read is logged and means "none". */
export async function leadsWithPhone(ids: number[]): Promise<Set<number>> {
  const parts = Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200));
  const found = await Promise.all(parts.map(async (part) => {
    const [people, extra, companies] = await Promise.all([
      db().from('apollo_contacts').select('lead_id').in('lead_id', part).not('phone', 'is', null).limit(1000),
      db().from('lead_contacts').select('lead_id').in('lead_id', part).eq('kind', 'phone').limit(1000),
      db().from('apollo_companies').select('lead_id').in('lead_id', part).not('phone', 'is', null).not('match', 'in', '("not found","check failed")').limit(1000),
    ]);
    for (const r of [people, extra, companies]) if (r.error) console.error(`phone check failed: ${r.error.message}`);
    return [people.data, extra.data, companies.data].flatMap((rows) => (rows || []).map((x) => Number(x.lead_id)));
  }));
  return new Set(found.flat());
}
/** A lead's numbers for a list row: the contact the customer saved first, then ours. */
export const rowPhones = (contact: Contact, stored: Phone[] | undefined) => distinct([...own(contact), ...(stored ?? [])]);
