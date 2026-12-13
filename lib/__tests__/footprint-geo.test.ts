import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromWkbHex, toFootprintGeo } from '../footprint-geo';

const ring: [number, number][] = [[77.819, 12.751], [77.8195, 12.751], [77.8195, 12.7514], [77.819, 12.7514], [77.819, 12.751]];

/** Build little-endian EWKB hex for a MultiPolygon with SRID, the shape PostGIS returns. */
function ewkbHex(polys: [number, number][][][], srid = 4326): string {
  const parts: number[] = [];
  const u8 = (n: number) => parts.push(n);
  const u32 = (n: number) => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, n, true); parts.push(...new Uint8Array(b.buffer)); };
  const f64 = (n: number) => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, n, true); parts.push(...new Uint8Array(b.buffer)); };
  u8(1); u32(6 | 0x20000000); u32(srid); u32(polys.length);
  for (const p of polys) { u8(1); u32(3); u32(p.length); for (const r of p) { u32(r.length); for (const [x, y] of r) { f64(x); f64(y); } } }
  return parts.map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('footprint geometry for display', () => {
  it('accepts GeoJSON MultiPolygon, Polygon (wrapped) and JSON text', () => {
    expect(toFootprintGeo({ type: 'MultiPolygon', coordinates: [[ring]] })).toEqual({ type: 'MultiPolygon', coordinates: [[ring]] });
    expect(toFootprintGeo({ type: 'Polygon', coordinates: [ring] })).toEqual({ type: 'MultiPolygon', coordinates: [[ring]] });
    expect(toFootprintGeo(JSON.stringify({ type: 'MultiPolygon', coordinates: [[ring]] }))?.coordinates[0][0]).toEqual(ring);
  });
  it('reads PostGIS EWKB hex exactly, without altering coordinates', () => {
    expect(fromWkbHex(ewkbHex([[ring]]))).toEqual({ type: 'MultiPolygon', coordinates: [[ring]] });
    expect(toFootprintGeo(ewkbHex([[ring], [ring]]))!.coordinates).toHaveLength(2);
  });
  it('rejects anything that is not a well-formed lng/lat polygon: no outline rather than a wrong one', () => {
    const open = ring.slice(0, 4);
    for (const bad of [null, undefined, 42, '', 'zz', '{bad json', { type: 'Point', coordinates: [77, 12] },
      { type: 'MultiPolygon', coordinates: [[open]] }, { type: 'MultiPolygon', coordinates: [] },
      { type: 'Polygon', coordinates: [[[200, 12], [201, 12], [201, 13], [200, 12]]] },
      { type: 'Polygon', coordinates: [[[77, 'x'], [78, 12], [78, 13], [77, 'x']]] }]) {
      expect(toFootprintGeo(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(fromWkbHex(ewkbHex([[ring]], 3857))).toBeNull();        // other SRID
    expect(fromWkbHex(ewkbHex([[ring]]) + '00')).toBeNull();       // trailing bytes
    expect(fromWkbHex(ewkbHex([[ring]]).slice(0, 40))).toBeNull(); // truncated
  });
});

describe('lead page footprint display', () => {
  const page = readFileSync(join(__dirname, '../../app/leads/[id]/page.tsx'), 'utf8');
  it('reads the footprint only after the subscriber gate', () => {
    expect(page.indexOf('if (!l || !canSeePincode(v, l.pincode))')).toBeGreaterThan(0);
    expect(page.indexOf('roofFootprint(l.roof_id)')).toBeGreaterThan(page.indexOf('if (!l || !canSeePincode(v, l.pincode))'));
  });
  it('labels the outline as detected, not a roof boundary or usable solar area', () => {
    expect(page).toContain('not a surveyed roof boundary and not the usable solar area');
    expect(page).toContain('tag det');
    expect(page).not.toMatch(/verified (roof )?outline|usable roof area/i);
  });
  it('the public trial page does not read stored footprints or imagery tables', () => {
    const t = readFileSync(join(__dirname, '../../app/t/[token]/page.tsx'), 'utf8');
    expect(t).not.toMatch(/roofFootprint|roof_footprints/);
  });
});
