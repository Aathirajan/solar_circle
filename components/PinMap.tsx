'use client';
import dynamic from 'next/dynamic';
import type { MapOutline, MapPoint } from './MapView';
const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map map-loading" style={{ height: 460, display: 'grid', placeItems: 'center' }}><p className="note" role="status">Loading map…</p></div> });
export default function PinMap({ points, height = 460, outlines, maxZoom = 16 }: { points: MapPoint[]; height?: number; outlines?: MapOutline[]; maxZoom?: number }) {
  return <MapView points={points} navigate height={height} maxZoom={maxZoom} outlines={outlines} />;
}
