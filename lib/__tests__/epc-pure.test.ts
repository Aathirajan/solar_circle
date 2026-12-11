import { describe, expect, it } from 'vitest';
import { validateEpc } from '../epc-pure';

describe('EPC form validation', () => {
  it('accepts valid details and normalises the phone', () => {
    expect(validateEpc({ phone: '+91 98400 12345', company: ' Sunpeak ', contactName: 'Ravi' }))
      .toEqual({ ok: true, phone: '919840012345', company: 'Sunpeak', contactName: 'Ravi' });
  });
  it('reports every missing or invalid field', () => {
    const r = validateEpc({ phone: '', company: '', contactName: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['company', 'contactName', 'phone']);
    const bad = validateEpc({ phone: '12345', company: 'x'.repeat(201), contactName: 'Ravi' });
    if (!bad.ok) { expect(bad.errors.phone).toMatch(/valid/); expect(bad.errors.company).toMatch(/200/); }
  });
});
