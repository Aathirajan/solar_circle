'use client';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import maplibregl, { type Map as MLMap, type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

export type MapPoint = { id: string; lat: number; lng: number; color: string; radius: number; label: string; sub?: string; href?: string; ring?: boolean };

const STYLE = process.env.NEXT_PUBLIC_MAP_STYLE || 'https://tiles.openfreemap.org/styles/liberty';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export default function MapView({ points, height = 520, navigate = false, maxZoom = 15 }:
  { points: MapPoint[]; height?: number; navigate?: boolean; maxZoom?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const router = useRouter();
  const fc = () => ({ type: 'FeatureCollection' as const, features: points.map((p) => ({
    type: 'Feature' as const, id: p.id, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
    properties: { id: p.id, color: p.color, radius: p.radius, label: p.label, sub: p.sub || '', href: p.href || '', ring: p.ring ? 1 : 0 } })) });

  useEffect(() => {
    if (!box.current || map.current) return;
    const m = new maplibregl.Map({ container: box.current, style: STYLE, center: [78.6, 10.9], zoom: 6, attributionControl: { compact: true } });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => {
      m.addSource('pts', { type: 'geojson', data: fc() });
      m.addLayer({ id: 'pts', type: 'circle', source: 'pts', paint: {
        'circle-color': ['get', 'color'], 'circle-radius': ['get', 'radius'], 'circle-opacity': 0.85,
        'circle-stroke-color': ['case', ['==', ['get', 'ring'], 1], '#10131a', '#ffffff'],
        'circle-stroke-width': ['case', ['==', ['get', 'ring'], 1], 2, 1] } });
      fit(m);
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
        const href = (e.features?.[0]?.properties as Record<string, string>)?.href;
        if (href && navigate) router.push(href);
      });
    });
    return () => { m.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current; if (!m || !m.isStyleLoaded()) return;
    (m.getSource('pts') as GeoJSONSource | undefined)?.setData(fc());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  function fit(m: MLMap) {
    if (!points.length) return;
    const b = new maplibregl.LngLatBounds();
    points.forEach((p) => b.extend([p.lng, p.lat]));
    m.fitBounds(b, { padding: 40, maxZoom, duration: 0 });
  }
  return <div ref={box} className="map" style={{ height }} role="region" aria-label="Map" />;
}
