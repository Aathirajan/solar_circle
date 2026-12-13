/** Pure display helpers for the public territory explorer. No data access. */

export const TIERS = ['Platinum', 'Gold', 'Silver', 'Bronze'] as const;

/**
 * Display grouping for the region filter. The stored `corporation` value is the pipeline's assignment
 * and is unreliable inside the Chennai metro: e.g. 600026 (Vadapalani), 600116 (Porur) and 600050 (Padi)
 * are stored under "Avadi". Until the data is re-assigned, the three Chennai-metro corporations are shown
 * as one "Chennai region" so no pincode is shown under the wrong city. Data unchanged.
 */
const REGION_ALIAS: Record<string, string> = { Avadi: 'Chennai region', Chennai: 'Chennai region', Tambaram: 'Chennai region' };
export const regionOf = (corporation: string) => REGION_ALIAS[corporation] ?? corporation;

/** Post-office list ("Veeraraghavapuram BO; Ayapakkam BO; Thiruverkadu SO") → clean area names. */
export function areaNames(postOffices: string | null | undefined): string[] {
  if (!postOffices) return [];
  return postOffices.split(';')
    .map((s) => s.trim().replace(/\s+(B\.?O|S\.?O|H\.?O|G\.?P\.?O)\.?$/i, '').trim())
    .filter(Boolean);
}

/** Row title: first area, then region. "Veeraraghavapuram, Chennai region". Falls back to the region alone. */
export function areaTitle(postOffices: string | null | undefined, corporation: string): string {
  const first = areaNames(postOffices)[0];
  const region = regionOf(corporation);
  return first ? `${first}, ${region}` : region;
}

/** Full hover text: every area in the pincode. */
export function areaTooltip(postOffices: string | null | undefined, corporation: string): string {
  const all = areaNames(postOffices);
  return all.length ? `${all.join(', ')} · ${regionOf(corporation)}` : regionOf(corporation);
}

/** A matched roof further than this from the centre of its pincode is almost always another site of the same company. */
export const OTHER_SITE_KM = 30;
/** Straight-line distance in km, or null when a coordinate is missing. */
export function kmBetween(a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }): number | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const rad = Math.PI / 180, x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad), y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6371;
}

/** Registry addresses often repeat whole parts ("Solipalayam Road,, Solipalayam Road"); show each once. */
export const tidyAddress = (a: string) => [...new Map(a.replace(/^\s*regd\.?\s*office\s*:?/i, '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()].join(', ');

/** Capacity label. Never "0 MWp": unsized pincodes say so, tiny ones read "<0.1 MWp". */
export function mwpText(kwp: number | null | undefined): string {
  const k = Number(kwp) || 0;
  if (k <= 0) return 'not yet sized';
  if (k < 100) return '<0.1 MWp';
  return `${(k / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} MWp`;
}

/** "2026-11-28" → "November 2026". Fixed locale and UTC so server and client agree. */
export function monthYear(isoDate: string | null | undefined): string | null {
  if (!isoDate || !/^\d{4}-\d{2}/.test(isoDate)) return null;
  const [y, m] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Company name for a public sample: first word's first two letters only, the rest masked. Never the full name. */
export function maskName(name: string | null | undefined): { shown: string; hidden: string } {
  // Skip honorifics such as "M/s." or "Messrs" so the two letters shown come from the name itself.
  const n = (name || '').trim().replace(/^(m\/s\.?|messrs\.?)\s*/i, '').trim();
  if (!n) return { shown: '', hidden: '•••••• ••••••' };
  return { shown: n.slice(0, 2), hidden: '••••••• •••••• ••••' };
}

/** Footprint rings (lng/lat) → SVG path in a 0..100 box, keeping aspect ratio (equirectangular, cos-lat scaled). */
export function footprintPath(rings: [number, number][][], pad = 8): string | null {
  const pts = rings.flat();
  if (pts.length < 3) return null;
  const lat0 = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = pts.map((p) => p[0] * kx), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY);
  if (!(span > 0)) return null;
  const s = (100 - pad * 2) / span;
  const ox = pad + (100 - pad * 2 - (maxX - minX) * s) / 2, oy = pad + (100 - pad * 2 - (maxY - minY) * s) / 2;
  const P = (p: [number, number]) => `${(ox + (p[0] * kx - minX) * s).toFixed(2)} ${(oy + (maxY - p[1]) * s).toFixed(2)}`;
  return rings.map((r) => 'M' + r.map(P).join('L') + 'Z').join(' ');
}
