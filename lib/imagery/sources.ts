/**
 * Imagery and roof-data sources, mirrored from public.roof_sources (migration 14).
 * The database row is authoritative; this copy lets code refuse a forbidden action
 * before it spends a request or bytes. Terms read 2026-12-08:
 *  - Google Maps Platform ToS 3.2.3(a)/(b): no storing, pre-fetching, rehosting or caching of
 *    Google Maps Content except where Service Specific Terms allow it.
 *  - Service Specific Terms 21.2: Solar API data may be cached up to 30 consecutive days.
 *  - Open Buildings v3: CC BY 4.0 or ODbL 1.0 (polygons only, no imagery).
 */
export type Retention = 'permanent' | 'cache_30d' | 'reference_only';

export type SourceRule = {
  code: string;
  retention: Retention;
  mayStoreFiles: boolean;
  publicDisplay: boolean;
  attribution: string;
  /** api_caps sku charged per call, when the source is metered. */
  sku?: string;
};

export const SOURCES: Readonly<Record<string, SourceRule>> = Object.freeze({
  open_buildings_v3: { code: 'open_buildings_v3', retention: 'permanent', mayStoreFiles: false, publicDisplay: true,
    attribution: 'Building footprints: Google Open Buildings v3, CC BY 4.0' },
  google_solar_api: { code: 'google_solar_api', retention: 'cache_30d', mayStoreFiles: false, publicDisplay: true,
    attribution: 'Solar data © Google', sku: 'solar_building_insights' },
  google_maps_embed: { code: 'google_maps_embed', retention: 'reference_only', mayStoreFiles: false, publicDisplay: true, attribution: 'Imagery © Google' },
  google_maps_static: { code: 'google_maps_static', retention: 'reference_only', mayStoreFiles: false, publicDisplay: false, attribution: 'Imagery © Google' },
  bing_aerial_link: { code: 'bing_aerial_link', retention: 'reference_only', mayStoreFiles: false, publicDisplay: false, attribution: 'Imagery © Microsoft' },
  solarcircle_site_photo: { code: 'solarcircle_site_photo', retention: 'permanent', mayStoreFiles: true, publicDisplay: false, attribution: 'Photo: SolarCircle' },
});

export const CACHE_DAYS = 30;

export function sourceRule(code: string): SourceRule {
  const s = SOURCES[code];
  if (!s) throw new Error(`unknown imagery source: ${code}`);
  return s;
}

/** Image files may be stored only for sources whose terms allow it. */
export function canStoreFiles(code: string): boolean {
  return SOURCES[code]?.mayStoreFiles === true;
}

/** Latest date a cached record must be deleted or refreshed by (YYYY-MM-DD), or null when retention is permanent. */
export function retainUntil(code: string, acquiredOn: string): string | null {
  const s = sourceRule(code);
  if (s.retention === 'permanent') return null;
  if (s.retention === 'reference_only') throw new Error(`${code} is reference-only: nothing may be retained`);
  const d = new Date(`${acquiredOn}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error('bad acquiredOn');
  d.setUTCDate(d.getUTCDate() + CACHE_DAYS);
  return d.toISOString().slice(0, 10);
}
