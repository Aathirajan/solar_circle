import 'server-only';
import { cache } from 'react';
import { isPlaceId, parsePlaceContact, placeListingUrl, type PlaceContact } from './place-contact-pure';

const DETAILS_URL = 'https://places.googleapis.com/v1/places/';
// Contact fields only. Each extra field changes the billed SKU, so keep this list short.
const FIELD_MASK = 'nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri';

/**
 * Live phone and website for a Google listing. Server only: GOOGLE_PLACES_API_KEY is a
 * server key (Places API enabled), never the public Maps Embed key.
 *
 * Returns { live: false } with just the listing link when no key is set or the call fails,
 * so the page always has something to show. Never throws and never logs the key.
 * Cached per request: a lead page needs it twice, and the lookup is billed.
 */
export const placeContact = cache(async (placeId: string | null | undefined): Promise<{ live: boolean; contact: PlaceContact } | null> => {
  if (!isPlaceId(placeId)) return null;
  const fallback = { live: false, contact: { phone: null, phoneIntl: null, website: null, mapsUrl: placeListingUrl(placeId) } };
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return fallback;
  try {
    const r = await fetch(DETAILS_URL + encodeURIComponent(placeId), {
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK },
      // Google allows caching listing content for up to 30 days; one day keeps numbers fresh and calls low.
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      console.error(`place contact lookup failed: HTTP ${r.status}`);
      return fallback;
    }
    return { live: true, contact: parsePlaceContact(placeId, await r.json()) };
  } catch (e) {
    console.error(`place contact lookup failed: ${e instanceof Error ? e.name : 'error'}`);
    return fallback;
  }
});
