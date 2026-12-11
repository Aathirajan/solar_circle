'use client';
import { num } from '@/lib/format';
import type { PinRow } from '../Explorer';
import TerritoryRow from './TerritoryRow';

export default function TerritoryList({ list, total, tier, filtered, selectedId, onHover, onSelect, onClear }:
  { list: PinRow[]; total: number; tier: string; filtered: boolean; selectedId: string | null;
    onHover: (id: string | null) => void; onSelect: (id: string) => void; onClear: () => void }) {
  return (
    <div className="tlist">
      <p className="tlist-h" aria-live="polite">
        <span>{filtered ? `${num(list.length)} of ${num(total)} territories` : `${num(total)} territories`}</span>
      </p>
      {list.length ? (
        <ul className="trows">
          {list.map((r) => <TerritoryRow key={r.pincode} r={r} selected={selectedId === r.pincode} onHover={onHover} onSelect={onSelect} />)}
        </ul>
      ) : (
        <div className="tempty">
          <p>No territory matches these filters.</p>
          <button type="button" className="btn" onClick={onClear}>Clear filters</button>
        </div>
      )}
    </div>
  );
}
