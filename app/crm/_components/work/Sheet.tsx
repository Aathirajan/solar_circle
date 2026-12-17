'use client';
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import BrandIcon from '@/components/BrandIcon';

/** A form over the page: from the bottom on phones, centred on larger screens. Mount it to open it. */
export default function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: (close: () => void) => React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  // Closing the dialog itself (not just unmounting it) hands focus back to the button that opened it.
  const close = () => ref.current?.close();
  return createPortal(
    <dialog ref={ref} className="sheet" aria-labelledby={id} onClose={onClose}>
      <header className="sheet-h">
        <div><h2 id={id}>{title}</h2>{sub && <p className="note">{sub}</p>}</div>
        <button type="button" className="sheet-x" aria-label="Close" onClick={close}><BrandIcon name="x" /></button>
      </header>
      {children(close)}
    </dialog>, document.body);
}
