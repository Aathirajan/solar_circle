import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPORT_DAILY_QUOTA,
  DEFAULT_EXPORT_MAX_ROWS,
  clampExportRows,
  exportAuthDecision,
  exportMaxRowsFromEnv,
  exportQuotaDecision,
  exportQuotaFromEnv,
} from '../export-policy';

describe('export quota config', () => {
  it('defaults when env is absent or junk', () => {
    expect(exportQuotaFromEnv({})).toBe(DEFAULT_EXPORT_DAILY_QUOTA);
    expect(exportQuotaFromEnv({ EXPORT_DAILY_QUOTA: '0' })).toBe(DEFAULT_EXPORT_DAILY_QUOTA);
    expect(exportQuotaFromEnv({ EXPORT_DAILY_QUOTA: 'abc' })).toBe(DEFAULT_EXPORT_DAILY_QUOTA);
    expect(exportQuotaFromEnv({ EXPORT_DAILY_QUOTA: '25' })).toBe(25);
    expect(exportMaxRowsFromEnv({})).toBe(DEFAULT_EXPORT_MAX_ROWS);
    expect(exportMaxRowsFromEnv({ EXPORT_MAX_ROWS: '-5' })).toBe(DEFAULT_EXPORT_MAX_ROWS);
  });
});

describe('exportAuthDecision (subscriber gate)', () => {
  it('allows an admin for any well-formed pincode', () => {
    expect(exportAuthDecision({ signedIn: true, isAdmin: true, pincodes: [] }, '641001')).toBe('ok');
  });

  it('allows a subscriber for their own pincode only (cross-org blocked)', () => {
    const sub = { signedIn: true, isAdmin: false, pincodes: ['641001'] };
    expect(exportAuthDecision(sub, '641001')).toBe('ok');
    expect(exportAuthDecision(sub, '641002')).toBe('denied');
  });

  it('denies a missing user session', () => {
    expect(exportAuthDecision(null, '641001')).toBe('denied');
    expect(exportAuthDecision({ signedIn: false, isAdmin: false, pincodes: [] }, '641001')).toBe('denied');
  });

  it('denies malformed pincodes without leaking', () => {
    const sub = { signedIn: true, isAdmin: false, pincodes: ['641001'] };
    expect(exportAuthDecision(sub, '641001 OR 1=1')).toBe('denied');
    expect(exportAuthDecision(sub, '')).toBe('denied');
  });
});

describe('exportQuotaDecision (429 gate)', () => {
  it('allows below quota and exceeds at quota', () => {
    expect(exportQuotaDecision(0, 10)).toBe('ok');
    expect(exportQuotaDecision(9, 10)).toBe('ok');
    expect(exportQuotaDecision(10, 10)).toBe('exceeded');
    expect(exportQuotaDecision(11, 10)).toBe('exceeded');
  });
});

describe('clampExportRows (row cap)', () => {
  it('caps oversized requests at the maximum', () => {
    expect(clampExportRows(5000, 2000)).toBe(2000);
    expect(clampExportRows(2000, 2000)).toBe(2000);
    expect(clampExportRows(100, 2000)).toBe(100);
    expect(clampExportRows(undefined, 2000)).toBe(2000);
    expect(clampExportRows(NaN, 2000)).toBe(2000);
  });
});
