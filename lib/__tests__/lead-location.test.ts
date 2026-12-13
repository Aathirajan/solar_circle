import { describe, expect, it } from 'vitest';
import { OTHER_SITE_KM, kmBetween, tidyAddress } from '../territory';

describe('kmBetween', () => {
  const coimbatore = { lat: 10.96, lng: 76.98 }, chennai = { lat: 13.08, lng: 80.27 };
  it('flags a roof in another city and not one nearby', () => {
    const far = kmBetween(coimbatore, chennai)!;
    expect(far).toBeGreaterThan(400); expect(far).toBeLessThan(450);
    expect(kmBetween(coimbatore, { lat: 10.99, lng: 77.0 })!).toBeLessThan(OTHER_SITE_KM);
  });
  it('is null, not zero, when a coordinate is missing', () => {
    expect(kmBetween(coimbatore, { lat: null, lng: 77 })).toBeNull();
  });
});

it('tidyAddress shows repeated parts once', () => {
  expect(tidyAddress('A-9 SIDCO, ESTATE, Coimbatore,, A-9 SIDCO, Coimbatore')).toBe('A-9 SIDCO, ESTATE, Coimbatore');
});
