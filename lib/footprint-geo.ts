/**
 * Pure helpers for displaying a stored building footprint (public.roof_footprints).
 * The polygon is a DETECTED building outline (Google Open Buildings model), not a surveyed roof boundary
 * and not a usable solar area. Nothing here invents or alters geometry: input that is not a well-formed
 * (Multi)Polygon in lng/lat is rejected and the UI shows no outline.
 */
export type Ring = [number, number][];
export type MultiPolygonGeo = { type: 'MultiPolygon'; coordinates: Ring[][] };

const okPoint = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0] as number) <= 180 && Math.abs(p[1] as number) <= 90;
const okRing = (r: unknown): r is Ring => Array.isArray(r) && r.length >= 4 && r.every(okPoint)
  && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1];
const okPoly = (p: unknown): p is Ring[] => Array.isArray(p) && p.length >= 1 && p.every(okRing);

/** Accepts GeoJSON (object or JSON text) or PostGIS hex (E)WKB; returns a validated MultiPolygon or null. */
export function toFootprintGeo(v: unknown): MultiPolygonGeo | null {
  if (typeof v === 'string') {
    const s = v.trim();
    if (s.startsWith('{')) { try { return toFootprintGeo(JSON.parse(s)); } catch { return null; } }
    return /^[0-9a-fA-F]+$/.test(s) && s.length % 2 === 0 ? fromWkbHex(s) : null;
  }
  if (!v || typeof v !== 'object') return null;
  const g = v as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Polygon' && okPoly(g.coordinates)) return { type: 'MultiPolygon', coordinates: [g.coordinates as Ring[]] };
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.length >= 1 && g.coordinates.every(okPoly)) {
    return { type: 'MultiPolygon', coordinates: g.coordinates as Ring[][] };
  }
  return null;
}

/** Minimal (E)WKB reader for Polygon / MultiPolygon, 2D (Z/M dropped only if flagged). Anything else → null. */
export function fromWkbHex(hex: string): MultiPolygonGeo | null {
  try {
    const b = new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
    const dv = new DataView(b.buffer);
    let o = 0;
    const geom = (): { type: number; polys: Ring[][] } => {
      const le = dv.getUint8(o) === 1; o += 1;
      let t = dv.getUint32(o, le); o += 4;
      const hasSrid = (t & 0x20000000) !== 0, hasZ = (t & 0x80000000) !== 0 || Math.floor((t & 0xffff) / 1000) % 2 === 1, hasM = (t & 0x40000000) !== 0;
      t = t & 0xffff; t = t % 1000;
      if (hasSrid) { const srid = dv.getUint32(o, le); o += 4; if (srid !== 4326) throw new Error('srid'); }
      const dims = 2 + (hasZ ? 1 : 0) + (hasM ? 1 : 0);
      const ring = (): Ring => { const n = dv.getUint32(o, le); o += 4; const r: Ring = []; for (let i = 0; i < n; i++) { r.push([dv.getFloat64(o, le), dv.getFloat64(o + 8, le)]); o += 8 * dims; } return r; };
      const poly = (): Ring[] => { const n = dv.getUint32(o, le); o += 4; return Array.from({ length: n }, ring); };
      if (t === 3) return { type: 3, polys: [poly()] };
      if (t === 6) { const n = dv.getUint32(o, le); o += 4; const polys: Ring[][] = []; for (let i = 0; i < n; i++) { const g = geom(); if (g.type !== 3) throw new Error('part'); polys.push(...g.polys); } return { type: 6, polys }; }
      throw new Error('type');
    };
    const g = geom();
    if (o !== b.length) return null;
    return toFootprintGeo({ type: 'MultiPolygon', coordinates: g.polys });
  } catch { return null; }
}

export const SQFT_PER_M2 = 10.7639;
