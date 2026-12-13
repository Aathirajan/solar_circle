'use client';
import { useCallback, useState } from 'react';

const TICKS_MS = [50, 250, 700, 1500, 3000, 6000];

/**
 * Call after a server action that revalidates the page.
 *
 * The React build inside Next 15 can lose the wake-up for the refreshed page: the new data
 * has arrived, but nothing is painted until some other state changes, so people saw "Saved"
 * above old content. These few empty updates are that other state change.
 * Remove once on Next 16, after checking that a save repaints the page without it.
 */
export function useSettle(): () => void {
  const [, tick] = useState(0);
  return useCallback(() => { for (const ms of TICKS_MS) setTimeout(() => tick((n) => n + 1), ms); }, []);
}
