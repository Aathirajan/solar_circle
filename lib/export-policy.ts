/**
 * Export policy primitives. Dependency-free on purpose (same pattern as
 * lib/authz-pure.ts): the route adapts the session Viewer to plain data so
 * every decision below is unit-testable without a database.
 */
import { isPincode } from './authz-pure';

export const DEFAULT_EXPORT_DAILY_QUOTA = 10;
export const DEFAULT_EXPORT_MAX_ROWS = 2000;

const toPositiveInt = (raw: string | undefined, fallback: number): number => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/** Daily per-user export quota. Configurable via EXPORT_DAILY_QUOTA. */
export function exportQuotaFromEnv(env: Record<string, string | undefined> = process.env): number {
  return toPositiveInt(env.EXPORT_DAILY_QUOTA, DEFAULT_EXPORT_DAILY_QUOTA);
}

/** Hard cap on exported rows per request. Configurable via EXPORT_MAX_ROWS. */
export function exportMaxRowsFromEnv(env: Record<string, string | undefined> = process.env): number {
  return toPositiveInt(env.EXPORT_MAX_ROWS, DEFAULT_EXPORT_MAX_ROWS);
}

/** Clamp a requested row count into [1, maxRows]. Rejects NaN/infinity. */
export function clampExportRows(requested: number | undefined, maxRows: number): number {
  if (!Number.isFinite(requested) || (requested as number) <= 0) return maxRows;
  return Math.min(Math.floor(requested as number), maxRows);
}

/** Minimal viewer shape the export gate needs. No org ids are trusted. */
export type ExportViewer = {
  signedIn: boolean;
  isAdmin: boolean;
  pincodes: string[];
};

/**
 * Subscriber authorization for CSV export. The ONLY trusted inputs are the
 * session-derived seat set and the platform-admin flag — the pincode comes
 * from the query string and is validated, never any org id. Returns 'ok'
 * only for a well-formed pincode the viewer's own seats (or admin) cover,
 * so one organization can never export another's pincode.
 */
export function exportAuthDecision(v: ExportViewer | null, pin: string): 'ok' | 'denied' {
  if (!v || !v.signedIn) return 'denied';
  if (!isPincode(pin)) return 'denied';
  if (v.isAdmin) return 'ok';
  return v.pincodes.includes(pin) ? 'ok' : 'denied';
}

/** Quota gate: 'exceeded' at or above the daily quota. */
export function exportQuotaDecision(used: number, quota: number): 'ok' | 'exceeded' {
  return used >= quota ? 'exceeded' : 'ok';
}
