/**
 * Pure follow-up helpers for the S4 tasks surface. Zero imports — safe for
 * server components, client components, and unit tests.
 *
 * The `done`/`archived` truth lives in `crm_activities` (`done_at`,
 * `archived_at`) and the `crm_log_activity` RPC; this file only buckets an
 * already-fetched `due_at` for display highlighting. It can never widen
 * access: overdue highlighting is presentational only.
 */

export type FollowupBucket = 'overdue' | 'due-today' | 'upcoming' | 'no-date';

const dayStartUtc = (d: Date): number =>
  Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/**
 * Bucket a follow-up `due_at` for display. Comparison is by calendar day
 * (UTC) so a task due later today is not flagged overdue. Unparseable or
 * missing values fall into `no-date` (rendered without highlighting, never
 * hidden — hiding is the list query's job via `done_at IS NULL`).
 */
export function bucketFollowup(
  dueAt: string | null | undefined,
  nowMs: number = Date.now(),
): FollowupBucket {
  if (!dueAt) return 'no-date';
  const t = Date.parse(dueAt);
  if (Number.isNaN(t)) return 'no-date';
  const diff = dayStartUtc(new Date(t)) - dayStartUtc(new Date(nowMs));
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'due-today';
  return 'upcoming';
}

/** True when the bucket means the follow-up needs attention now or past. */
export function isOverdueBucket(bucket: FollowupBucket): boolean {
  return bucket === 'overdue';
}

/**
 * Mirror of the contract rule `followup requires due_at`
 * (`parseLogActivityInput` in `app/crm/actions.ts` re-enforces it
 * server-side): a due-date string is valid only when non-blank and parseable.
 */
export function isValidDueAt(raw: string): boolean {
  const v = raw.trim();
  if (!v) return false;
  return !Number.isNaN(Date.parse(v));
}
