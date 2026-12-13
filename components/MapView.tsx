'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import maplibregl, { type Map as MLMap, type GeoJSONSource, type LngLatBoundsLike } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

/** Optional polygon outlines (e.g. a detected building footprint). Drawn under the points; never interactive. */
export type MapOutline = { id: string; geometry: { type: 'MultiPolygon'; coordinates: [number, number][][][] } };
export type MapPoint = { id: string; lat: number; lng: number; color: string; radius: number; label: string; sub?: string; href?: string; ring?: boolean };

/** Basemap follows the page's colour scheme so the map never reads as a bright hole in a dark page (or the reverse).
 * NEXT_PUBLIC_MAP_STYLE still overrides both. Only ever evaluated in the browser (this module loads with ssr: false). */
const styleFor = (dark: boolean) => process.env.NEXT_PUBLIC_MAP_STYLE || `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`;
/** Satellite basemap: raster tiles from NEXT_PUBLIC_SATELLITE_TILES ({z}/{x}/{y} template), default Esri World Imagery.
 * Attribution is required by the provider and is always shown expanded. */
const SAT_TILES = process.env.NEXT_PUBLIC_SATELLITE_TILES || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SAT_ATTRIBUTION = process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION || 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community';
// maxzoom 18: Esri has no level 19 outside the big cities (61 of 63 Sivakasi roofs) and shows "Map data not yet available"; MapLibre enlarges level 18 instead.
const satelliteStyle = (): maplibregl.StyleSpecification => ({
  version: 8,
  sources: { sat: { type: 'raster', tiles: [SAT_TILES], tileSize: 256, maxzoom: 18, attribution: SAT_ATTRIBUTION } },
  layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
});
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function boundsOf(points: MapPoint[], outlines: MapOutline[]): maplibregl.LngLatBounds | null {
  if (!points.length && !outlines.length) return null;
  const b = new maplibregl.LngLatBounds();
  points.forEach((p) => b.extend([p.lng, p.lat]));
  outlines.forEach((o) => o.geometry.coordinates.forEach((poly) => poly[0].forEach(([x, y]) => b.extend([x, y]))));
  return b;
}

export default function MapView({ points, height = 520, navigate = false, maxZoom = 15, outlines = [], fitOnChange = false,
  highlightId = null, focusId = null, onPointClick, label = 'Map', satellite = false }:
  { points: MapPoint[]; height?: number | string; navigate?: boolean; maxZoom?: number; outlines?: MapOutline[]; fitOnChange?: boolean;
    highlightId?: string | null; focusId?: string | null; onPointClick?: (id: string) => void; label?: string; satellite?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const ready = useRef(false);
  const hl = useRef<string | null>(null);
  const clickRef = useRef(onPointClick); clickRef.current = onPointClick;
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const fc = () => ({ type: 'FeatureCollection' as const, features: points.map((p) => ({
    type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
    properties: { id: p.id, color: p.color, radius: p.radius, label: p.label, sub: p.sub || '', href: p.href || '', ring: p.ring ? 1 : 0 } })) });
  const fit = (m: MLMap, animate: boolean) => {
    const b = boundsOf(points, outlines); if (!b) return;
    m.fitBounds(b, { padding: 48, maxZoom, duration: animate && !reducedMotion() ? 600 : 0 });
  };

  useEffect(() => {
    if (!box.current || map.current) return;
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const ink = dark ? '#EAF3EE' : '#0A3B2A', edge = dark ? 'rgba(255,255,255,0.85)' : 'rgba(10,59,42,0.7)';
    const b = boundsOf(points, outlines);
    const m = new maplibregl.Map({ container: box.current, style: satellite ? satelliteStyle() : styleFor(dark), attributionControl: { compact: !satellite },
      ...(b ? { bounds: b as LngLatBoundsLike, fitBoundsOptions: { padding: 48, maxZoom } } : { center: [78.6, 10.9] as [number, number], zoom: 6 }) });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    // Fallback only when tiles or the style really fail, never pre-emptively.
    let anyTile = false;
    m.on('data', (e) => { if ((e as { tile?: unknown }).tile) anyTile = true; });
    m.on('error', (e) => { const src = (e as { sourceId?: string }).sourceId; if (src !== 'pts' && src !== 'fp' && !anyTile) setFailed(true); });
    m.on('load', () => {
      if (outlines.length) {
        m.addSource('fp', { type: 'geojson', data: { type: 'FeatureCollection', features: outlines.map((o) => ({ type: 'Feature' as const, id: o.id, geometry: o.geometry, properties: {} })) } });
        m.addLayer({ id: 'fp-fill', type: 'fill', source: 'fp', paint: { 'fill-color': '#B8E62E', 'fill-opacity': satellite ? 0.12 : 0.18 } });
        m.addLayer({ id: 'fp-line', type: 'line', source: 'fp', paint: { 'line-color': satellite || dark ? '#B8E62E' : '#5E7F0C', 'line-width': satellite ? 3 : 2 } });
      }
      m.addSource('pts', { type: 'geojson', data: fc(), promoteId: 'id' });
      const on: maplibregl.ExpressionSpecification = ['boolean', ['feature-state', 'hl'], false];
      m.addLayer({ id: 'pts', type: 'circle', source: 'pts', paint: {
        'circle-color': ['get', 'color'],
        'circle-radius': ['+', ['get', 'radius'], ['case', on, 4, 0]],
        'circle-opacity': ['case', on, 1, 0.82],
        // Thin outline lifts every circle off the basemap; owned territories get the thick ring the legend shows.
        'circle-stroke-color': ['case', ['==', ['get', 'ring'], 1], ink, on, ink, edge],
        'circle-stroke-width': ['case', ['==', ['get', 'ring'], 1], 3, on, 2, 1] } });
      ready.current = true;
      if (hl.current) m.setFeatureState({ source: 'pts', id: hl.current }, { hl: true });
      const pop = new maplibregl.Popup({ closeButton: false, offset: 10 });
      m.on('mouseenter', 'pts', (e) => {
        m.getCanvas().style.cursor = 'pointer';
        const f = e.features?.[0]; if (!f) return;
        const pr = f.properties as Record<string, string>;
        pop.setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
          .setHTML(`<b>${esc(pr.label)}</b>${pr.sub ? `<br><span>${esc(pr.sub)}</span>` : ''}`).addTo(m);
      });
      m.on('mouseleave', 'pts', () => { m.getCanvas().style.cursor = ''; pop.remove(); });
      m.on('click', 'pts', (e) => {
        const pr = e.features?.[0]?.properties as Record<string, string> | undefined; if (!pr) return;
        if (clickRef.current) clickRef.current(pr.id);
        else if (pr.href && navigate) router.push(pr.href);
      });
    });
    return () => { m.remove(); map.current = null; ready.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New point set (filters changed): swap data, and refit to what is visible when asked.
  useEffect(() => {
    const m = map.current; if (!m || !ready.current) return;
    (m.getSource('pts') as GeoJSONSource | undefined)?.setData(fc());
    if (hl.current) m.setFeatureState({ source: 'pts', id: hl.current }, { hl: true });
    if (fitOnChange) fit(m, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  // Highlighted point (list row hover / selection).
  useEffect(() => {
    const m = map.current;
    if (m && ready.current && hl.current) m.setFeatureState({ source: 'pts', id: hl.current }, { hl: false });
    hl.current = highlightId;
    if (m && ready.current && highlightId) m.setFeatureState({ source: 'pts', id: highlightId }, { hl: true });
  }, [highlightId]);

  // Pan to a point (list row click).
  useEffect(() => {
    const m = map.current; if (!m || !focusId) return;
    const p = points.find((x) => x.id === focusId); if (!p) return;
    m.easeTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 10), duration: reducedMotion() ? 0 : 500 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId]);

  return (
    <div className="map-wrap" style={{ height }}>
      <div ref={box} className="map" style={{ height: '100%' }} role="region" aria-label={label} />
      {failed && <p className="map-fail" role="status">The map could not load here. Every territory is still in the list.</p>}
    </div>
  );
}
