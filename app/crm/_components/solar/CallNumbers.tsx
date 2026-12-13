import { apolloContacts, lead as getLead, leadContacts } from '@/lib/data';
import { placeContact } from '@/lib/place-contact';
import { phoneHref, phoneKey, showPhone } from '@/lib/place-contact-pure';
import { canSeePincode, type Viewer } from '@/lib/viewer';

/** Every number known for this company, best first. Lead data, so it keeps the same pincode gate as the lead page. */
export default async function CallNumbers({ viewer, facility, contact }: { viewer: Viewer; facility: number | null; contact?: { display_name: string; phone: string | null } }) {
  const rows: { phone: string; from: string }[] = [];
  if (contact?.phone) rows.push({ phone: contact.phone, from: contact.display_name });
  const l = facility != null ? await getLead(facility) : null;
  if (l && canSeePincode(viewer, l.pincode)) {
    const [place, apollo, extra] = await Promise.all([placeContact(l.place_id), apolloContacts(l.lead_id), leadContacts(l.lead_id)]);
    if (place?.contact.phone) rows.push({ phone: place.contact.phone, from: 'Google Maps' });
    for (const p of apollo.people) if (p.phone) rows.push({ phone: p.phone, from: [p.name, p.title].filter(Boolean).join(', ') || 'Apollo' });
    for (const x of extra) if (x.kind === 'phone') rows.push({ phone: showPhone(x.value, x.phone_type), from: `${x.source === 'website' ? 'company website' : 'business directory'}${x.match === 'possible' ? ', possible match' : ''}` });
    if (apollo.company?.phone) rows.push({ phone: showPhone(apollo.company.phone), from: 'Apollo' });
  }
  const seen = new Set<string>();
  const list = rows.filter((r) => { const k = phoneKey(r.phone); return k && !seen.has(k) && seen.add(k); });
  if (list.length === 0) return <p className="note">No phone number on record. Add a contact below when you find one.</p>;
  return (
    <ul className="people" aria-label="Phone numbers">
      {list.map((r) => <li key={r.phone}><a href={phoneHref(r.phone)}><b>{r.phone}</b></a><span className="note"> {r.from}</span></li>)}
    </ul>
  );
}
