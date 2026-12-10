/**
 * Open Buildings v3 footprint import (CC BY 4.0 / ODbL). Reads rows from the published CSV tiles,
 * which the operator downloads (free) after approval; this module makes no network requests.
 * CSV columns: latitude, longitude, area_in_meters, confidence, geometry (WKT), full_plus_code.
 * Rows are matched to existing roofs by plus code (roofs.plus_code came from the same dataset), and
 * a footprint is only (re)written when the incoming dataset version is not older than the stored one.
 */
export type ObRow = { lat: number; lng: number; areaM2: number; confidence: number; wkt: string; plusCode: string };
export type FootprintRow = { roof_id: number; footprint: string; area_m2: number; confidence: number; plus_code: string; source_id: number; source_version: string };

/** Minimal RFC 4180 line split (geometry is quoted and contains commas). */
export function splitCsvLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const PLUS = /^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2,7}$/;
const NUMS = /^-?\d+(\.\d+)?(e-?\d+)?\s+-?\d+(\.\d+)?(e-?\d+)?$/i;

/** POLYGON or MULTIPOLYGON WKT -> EWKT MULTIPOLYGON in SRID 4326, or null when malformed. */
export function toMultiPolygonEwkt(wkt: string): string | null {
  const s = wkt.trim().replace(/\s+/g, ' ');
  let body: string;
  if (/^POLYGON ?\(\(/i.test(s)) body = `(${s.replace(/^POLYGON ?/i, '')})`;
  else if (/^MULTIPOLYGON ?\(\(\(/i.test(s)) body = s.replace(/^MULTIPOLYGON ?/i, '');
  else return null;
  if (!/^[()0-9eE.,\s-]+$/.test(body)) return null;
  // every ring: >= 4 coordinate pairs, closed, coordinates in range
  const rings = body.match(/\(([^()]+)\)/g) || [];
  if (!rings.length) return null;
  for (const r of rings) {
    const pts = r.slice(1, -1).split(',').map((p) => p.trim());
    if (pts.length < 4 || pts[0] !== pts[pts.length - 1] || !pts.every((p) => NUMS.test(p))) return null;
    for (const p of pts) { const [x, y] = p.split(' ').map(Number); if (Math.abs(x) > 180 || Math.abs(y) > 90) return null; }
  }
  return `SRID=4326;MULTIPOLYGON${body}`;
}

/** Parse one data row given the header's column positions. Returns null for anything incomplete: never guessed. */
export function parseObRow(cols: string[], idx: Record<string, number>): ObRow | null {
  const g = (k: string) => (idx[k] != null ? cols[idx[k]] : undefined);
  const lat = Number(g('latitude')), lng = Number(g('longitude')), areaM2 = Number(g('area_in_meters')), confidence = Number(g('confidence'));
  const wkt = g('geometry') ?? '', plusCode = (g('full_plus_code') ?? '').trim().toUpperCase();
  if (![lat, lng, areaM2, confidence].every(Number.isFinite)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || areaM2 <= 0 || confidence <= 0 || confidence > 1) return null;
  if (!PLUS.test(plusCode) || !toMultiPolygonEwkt(wkt)) return null;
  return { lat, lng, areaM2, confidence, wkt, plusCode };
}

export function headerIndex(header: string): Record<string, number> {
  const idx: Record<string, number> = {};
  splitCsvLine(header).forEach((h, i) => { idx[h.trim().toLowerCase()] = i; });
  for (const k of ['latitude', 'longitude', 'area_in_meters', 'confidence', 'geometry', 'full_plus_code']) {
    if (idx[k] == null) throw new Error(`Open Buildings CSV is missing column ${k}`);
  }
  return idx;
}

/** Compare dataset versions like "v3", "v3.1": true when incoming is the same or newer. */
export function notOlder(incoming: string, existing: string | null | undefined): boolean {
  if (!existing) return true;
  const n = (v: string) => (v.match(/\d+/g) || []).map(Number);
  const a = n(incoming), b = n(existing);
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d > 0; }
  return true;
}

/**
 * Build footprint rows for roofs we already have. Rows whose plus code matches no roof are ignored
 * (we do not create new roofs here); a roof whose stored footprint is from a newer version is skipped.
 */
export function matchFootprints(rows: ObRow[], roofsByPlusCode: Map<string, number>, existingVersion: Map<number, string>,
  sourceId: number, version: string): { upserts: FootprintRow[]; unmatched: number; skippedOlder: number; duplicates: number } {
  const seen = new Set<number>(); const upserts: FootprintRow[] = []; let unmatched = 0, skippedOlder = 0, duplicates = 0;
  for (const r of rows) {
    const roofId = roofsByPlusCode.get(r.plusCode);
    if (roofId == null) { unmatched++; continue; }
    if (seen.has(roofId)) { duplicates++; continue; }
    if (!notOlder(version, existingVersion.get(roofId))) { skippedOlder++; continue; }
    seen.add(roofId);
    upserts.push({ roof_id: roofId, footprint: toMultiPolygonEwkt(r.wkt)!, area_m2: Math.round(r.areaM2 * 100) / 100,
      confidence: r.confidence, plus_code: r.plusCode, source_id: sourceId, source_version: version });
  }
  return { upserts, unmatched, skippedOlder, duplicates };
}

/** plus code -> roof id, leaving out any code shared by more than one roof (ambiguous: never guessed). */
export function plusCodeIndex(roofs: { roof_id: number; plus_code: string | null }[]): { index: Map<string, number>; ambiguous: number } {
  const index = new Map<string, number>(); const bad = new Set<string>();
  for (const r of roofs) {
    const c = r.plus_code?.trim().toUpperCase();
    if (!c) continue;
    if (index.has(c) && index.get(c) !== r.roof_id) bad.add(c); else index.set(c, r.roof_id);
  }
  for (const c of bad) index.delete(c);
  return { index, ambiguous: bad.size };
}

export const OB_VERSION = 'v3';
export const OB_INFERENCE = '2023-05';
export const MAX_AREA_DIFF = 0.02;   // 2%: same building, same dataset, our area is a rounded copy
export const MAX_CENTRE_M = 5;

const metres = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = Math.PI / 180, x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371008.8;
};

/**
 * A plus-code match is accepted only if the Open Buildings record also agrees with the roof we hold
 * (area within 2%, centre within 5 m). Anything else is reported, never written.
 */
export function checkAgainstRoof(ob: ObRow, roof: { lat: number; lng: number; area_m2: number | null }):
  { ok: true } | { ok: false; reason: 'area_mismatch' | 'centre_mismatch' | 'no_roof_area' } {
  if (roof.area_m2 == null || roof.area_m2 <= 0) return { ok: false, reason: 'no_roof_area' };
  if (Math.abs(ob.areaM2 - roof.area_m2) / roof.area_m2 > MAX_AREA_DIFF) return { ok: false, reason: 'area_mismatch' };
  if (metres(ob.lat, ob.lng, roof.lat, roof.lng) > MAX_CENTRE_M) return { ok: false, reason: 'centre_mismatch' };
  return { ok: true };
}
