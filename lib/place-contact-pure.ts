/**
 * Company contact details from a Google Maps listing. Dependency-free so the
 * parsing and link rules are unit-testable without network access.
 *
 * Google Maps Platform terms: only the place_id may be stored indefinitely.
 * Phone and website are fetched live for display on the lead page, cached for
 * at most a day by the fetch layer, and never written to the database or put
 * in an export.
 */

export type PlaceContact = {
  phone: string | null;     // national format, e.g. "044 2234 5678"
  phoneIntl: string | null; // international format, used for the tel: link
  website: string | null;
  mapsUrl: string;          // the listing on Google Maps
};

/** Google place ids are URL-safe base64-like tokens. Anything else is refused before a request is made. */
export const isPlaceId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{10,300}$/.test(s);

/** Public Google Maps link for a place id. Needs no API key; the listing shows phone, hours and reviews. */
export const placeListingUrl = (placeId: string) => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`;

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Only http(s) links are shown; anything else from the response is dropped. */
const safeUrl = (v: unknown): string | null => {
  const s = text(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Map a Places API (New) Place Details response to what the page shows. */
export function parsePlaceContact(placeId: string, body: unknown): PlaceContact {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    phone: text(b.nationalPhoneNumber) ?? text(b.internationalPhoneNumber),
    phoneIntl: text(b.internationalPhoneNumber) ?? text(b.nationalPhoneNumber),
    website: safeUrl(b.websiteUri),
    mapsUrl: safeUrl(b.googleMapsUri) ?? placeListingUrl(placeId),
  };
}

/** Last 10 digits: the same Indian number however it is written (0 / +91 / spaces). */
export const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-10);

/** "+919750957913" -> "+91 97509 57913"; Sivakasi-style landlines keep their 4-digit area code. */
export const showPhone = (p: string, type?: string | null) => {
  const m = /^\+91(\d{10})$/.exec(p);
  if (!m) return p;
  return type === 'landline' ? `0${m[1].slice(0, 4)} ${m[1].slice(4)}` : `+91 ${m[1].slice(0, 5)} ${m[1].slice(5)}`;
};

/** tel: href from a displayed number: digits and a leading + only. */
export const phoneHref = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
