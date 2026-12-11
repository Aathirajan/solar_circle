import { describe, expect, it } from 'vitest';
import { isPlaceId, parsePlaceContact, phoneHref, placeListingUrl } from '../place-contact-pure';

const ID = 'ChIJN1t_tDeuEmsRUsoyG83frY4';

describe('place contact', () => {
  it('accepts real-looking place ids and refuses anything else', () => {
    expect(isPlaceId(ID)).toBe(true);
    for (const bad of ['', 'short', 'has space in it', '../../etc/passwd', null, 42, 'x'.repeat(301)]) expect(isPlaceId(bad)).toBe(false);
  });
  it('builds a keyless Google Maps listing link', () => {
    expect(placeListingUrl(ID)).toBe(`https://www.google.com/maps/place/?q=place_id:${ID}`);
  });
  it('maps a Places response to phone, website and listing link', () => {
    expect(parsePlaceContact(ID, {
      nationalPhoneNumber: '044 2234 5678', internationalPhoneNumber: '+91 44 2234 5678',
      websiteUri: 'https://example.in/', googleMapsUri: 'https://maps.google.com/?cid=1',
    })).toEqual({ phone: '044 2234 5678', phoneIntl: '+91 44 2234 5678', website: 'https://example.in/', mapsUrl: 'https://maps.google.com/?cid=1' });
  });
  it('handles missing fields and drops unsafe links', () => {
    const c = parsePlaceContact(ID, { websiteUri: 'javascript:alert(1)', googleMapsUri: 'not a url' });
    expect(c).toEqual({ phone: null, phoneIntl: null, website: null, mapsUrl: placeListingUrl(ID) });
    expect(parsePlaceContact(ID, null).mapsUrl).toBe(placeListingUrl(ID));
  });
  it('falls back between phone formats', () => {
    expect(parsePlaceContact(ID, { internationalPhoneNumber: '+91 98400 12345' }).phone).toBe('+91 98400 12345');
  });
  it('tel links keep digits and a leading plus only', () => {
    expect(phoneHref('+91 44 2234-5678')).toBe('tel:+914422345678');
  });
});
