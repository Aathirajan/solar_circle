'use client';
import { inr, num } from '@/lib/format';
import { offerPrice } from '@/lib/offer';
import type { PinRow } from '../Explorer';
import TerritoryRow from './TerritoryRow';

export default function TerritoryList({ list, total, tier, filtered, selectedId, onHover, onSelect, onClear }:
  { list: PinRow[]; total: number; tier: string; filtered: boolean; selectedId: string | null;
    onHover: (id: string | null) => void; onSelect: (id: string) => void; onClear: () => void }) {
  return (
    <div className="tlist">
      <p className="tlist-h" aria-live="polite">
        <span>{filtered ? `${num(list.length)} of ${num(total)} territories` : `${num(total)} territories`}</span>
        {tier && <span className="tlist-price"><span className={`tier t-${tier}`}>{tier}</span> {inr(offerPrice(tier))}/mo per pincode</span>}
      </p>
      {list.length ? (
        <ul className="trows">
          {list.map((r) => <TerritoryRow key={r.pincode} r={r} showPrice={!tier} selected={selectedId === r.pincode} onHover={onHover} onSelect={onSelect} />)}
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
