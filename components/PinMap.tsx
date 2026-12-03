'use client';
import dynamic from 'next/dynamic';
import type { MapPoint } from './MapView';
const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map map-loading" style={{ height: 460 }} /> });
export default function PinMap({ points, height = 460 }: { points: MapPoint[]; height?: number }) {
  return <MapView points={points} navigate height={height} maxZoom={16} />;
}
