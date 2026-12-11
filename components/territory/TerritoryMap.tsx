'use client';
import dynamic from 'next/dynamic';
import type { MapPoint } from '../MapView';
import { TIER_COLOR } from '@/lib/format';
import { TIERS } from '@/lib/territory';

// Client-only: MapLibre touches window/WebGL, so it never renders on the server (no hydration mismatch).
const MapView = dynamic(() => import('../MapView'), { ssr: false,
  loading: () => <div className="map map-loading" style={{ height: '100%', display: 'grid', placeItems: 'center' }}><p className="note" role="status">Loading map…</p></div> });

export default function TerritoryMap({ points, highlightId, focusId, onPick }:
  { points: MapPoint[]; highlightId: string | null; focusId: string | null; onPick: (pincode: string) => void }) {
  return (
    <div className="terr-map">
      <MapView points={points} height="var(--terr-map-h)" maxZoom={11} fitOnChange highlightId={highlightId} focusId={focusId}
        onPointClick={onPick} label="Map of territories. Every territory on the map is also in the list." />
      <div className="legend" aria-label="Map legend">
        {TIERS.map((t) => <span key={t}><i className="dot" style={{ background: TIER_COLOR[t] }} />{t}</span>)}
        <span>Circle size = verified MWp</span>
        <span><i className="dot ring" />Your territories</span>
      </div>
      {/* Tier is a stored column (pincodes.tier) set when territories were priced; in the data it follows the pincode's
          list-price band (price_exclusive), not rooftop capacity. TODO(owner): confirm the pricing rule and reword if needed. */}
      <p className="note legend-note">Tier is the pincode&apos;s price band, set per territory. It is not a capacity ranking, so compare leads and MWp on each row.</p>
    </div>
  );
}
