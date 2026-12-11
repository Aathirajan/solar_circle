import { describe, expect, it } from 'vitest';
import { illustrativeEstimateHint } from '../../app/crm/_components/ui/CrmPageHead';

describe('illustrativeEstimateHint (S7 copy rule)', () => {
  it('marks kWp planning figures as illustrative, not verified', () => {
    const hint = illustrativeEstimateHint('kWp');
    expect(hint).toContain('illustrative');
    expect(hint).toContain('kWp');
    expect(hint).toMatch(/not verified/i);
  });

  it('marks kWh planning figures as illustrative, not verified', () => {
    const hint = illustrativeEstimateHint('kWh');
    expect(hint).toContain('illustrative');
    expect(hint).toContain('kWh');
    expect(hint).toMatch(/not verified/i);
  });

  it('echoes the given estimate kind', () => {
    expect(illustrativeEstimateHint('rooftop kWp')).toContain('rooftop kWp');
  });
});
