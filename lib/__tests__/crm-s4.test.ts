import { describe, expect, it } from 'vitest';
import { bucketFollowup, isOverdueBucket, isValidDueAt } from '../../app/crm/_components/activity/followups';

// Fixed reference: 2026-08-12T12:00:00Z (a Wednesday) — avoids wall-clock flakiness.
const NOON = Date.parse('2026-08-12T12:00:00.000Z');

describe('bucketFollowup (S4 due-date highlighting)', () => {
  it('flags past calendar days overdue', () => {
    expect(bucketFollowup('2026-08-11T18:29:59.000Z', NOON)).toBe('overdue');
    expect(bucketFollowup('2026-06-01T00:00:00.000Z', NOON)).toBe('overdue');
    expect(isOverdueBucket(bucketFollowup('2026-08-11T18:29:59.000Z', NOON))).toBe(true);
  });

  it('buckets the same calendar day as due-today, never overdue', () => {
    expect(bucketFollowup('2026-08-12T00:00:00.000Z', NOON)).toBe('due-today');
    expect(bucketFollowup('2026-08-12T18:29:59.000Z', NOON)).toBe('due-today');
    // 02:00 in India on the 12th is still the 11th in UTC: a follow-up saved for the 12th is due today.
    expect(bucketFollowup('2026-08-12T00:00:00.000Z', Date.parse('2026-08-11T20:30:00.000Z'))).toBe('due-today');
    expect(isOverdueBucket(bucketFollowup('2026-08-12T12:00:00.000Z', NOON))).toBe(false);
  });

  it('buckets future days as upcoming', () => {
    expect(bucketFollowup('2026-08-13T00:00:00.000Z', NOON)).toBe('upcoming');
    expect(bucketFollowup('2027-01-01T00:00:00.000Z', NOON)).toBe('upcoming');
  });

  it('falls into no-date for missing or unparseable values (shown, never hidden)', () => {
    expect(bucketFollowup(null, NOON)).toBe('no-date');
    expect(bucketFollowup(undefined, NOON)).toBe('no-date');
    expect(bucketFollowup('', NOON)).toBe('no-date');
    expect(bucketFollowup('not-a-date', NOON)).toBe('no-date');
    expect(isOverdueBucket('no-date')).toBe(false);
  });
});

describe('isValidDueAt (mirrors the followup-requires-due_at contract rule)', () => {
  it('accepts non-blank parseable dates', () => {
    expect(isValidDueAt('2026-09-01')).toBe(true);
    expect(isValidDueAt('2026-09-01T10:00:00.000Z')).toBe(true);
  });

  it('rejects blank or unparseable input', () => {
    expect(isValidDueAt('')).toBe(false);
    expect(isValidDueAt('   ')).toBe(false);
    expect(isValidDueAt('someday')).toBe(false);
  });
});
