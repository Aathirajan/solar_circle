'use client';
import { useEffect, useState } from 'react';

const EVENT = 'sc-toast';
/** Says what was saved, even when the row it was about has left the page. */
export const showToast = (message: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));

export default function Toast() {
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setToast((t) => ({ text: String((e as CustomEvent).detail), n: (t?.n ?? 0) + 1 }));
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  return <div className="toast-at" role="status" aria-live="polite">{toast && <p key={toast.n} className="toast">{toast.text}</p>}</div>;
}
