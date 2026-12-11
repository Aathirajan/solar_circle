/**
 * S2 save-to-CRM input validation.
 *
 * Exercises ONLY the pure `parseSaveOpportunityInput` parser reused by the
 * `SaveOpportunityButton` client component (via the `saveOpportunity`
 * action). No button disabled/loading-state tests: those are React behavior,
 * not pure logic. Module-level mocks mirror crm-actor.test.ts because
 * importing `app/crm/actions` pulls server-only/auth/admin imports.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../lib/viewer', () => ({ getViewer: vi.fn() }));
vi.mock('../../lib/supabase/admin', () => ({ db: vi.fn() }));
vi.mock('../../lib/supabase/server', () => ({ authClient: vi.fn() }));

import { parseSaveOpportunityInput } from '../crm-input';

const ORG = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const USER = '11111111-1111-1111-1111-111111111111';

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

describe('parseSaveOpportunityInput', () => {
  it('accepts a minimal valid save (org + facility lead, no assignee/estimates)', () => {
    expect(parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '42' }))).toEqual({
      orgId: ORG,
      facilityLeadId: 42,
      assignedTo: null,
      estKwp: null,
      estValueInr: null,
    });
  });

  it('accepts a fully populated save', () => {
    expect(
      parseSaveOpportunityInput(
        fd({
          org_id: ORG,
          facility_lead_id: '7',
          assigned_to: USER,
          est_kwp: '25.5',
          est_value_inr: '1200000',
        }),
      ),
    ).toEqual({
      orgId: ORG,
      facilityLeadId: 7,
      assignedTo: USER,
      estKwp: 25.5,
      estValueInr: 1200000,
    });
  });

  it('rejects a missing or non-numeric facility lead id', () => {
    expect(() => parseSaveOpportunityInput(fd({ org_id: ORG }))).toThrow('facility lead is required');
    expect(() => parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: 'abc' }))).toThrow(
      'facility lead is required',
    );
    // Note: '0' is accepted — isPositiveInt allows >= 0 (existing parser contract).
    expect(() => parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '-3' }))).toThrow(
      'facility lead is required',
    );
    expect(() => parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '4.5' }))).toThrow(
      'facility lead is required',
    );
  });

  it('rejects a non-uuid org id', () => {
    expect(() => parseSaveOpportunityInput(fd({ org_id: 'not-a-uuid', facility_lead_id: '42' }))).toThrow(
      'unknown organization',
    );
  });

  it('rejects a malformed assignee but allows an absent one', () => {
    expect(() =>
      parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '42', assigned_to: 'nope' })),
    ).toThrow('unknown organization');
  });

  it('rejects non-positive kwp and negative value estimates', () => {
    expect(() =>
      parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '42', est_kwp: '0' })),
    ).toThrow('estimate must be positive');
    expect(() =>
      parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '42', est_kwp: '-5' })),
    ).toThrow('estimate must be positive');
    expect(() =>
      parseSaveOpportunityInput(fd({ org_id: ORG, facility_lead_id: '42', est_value_inr: '-1' })),
    ).toThrow('estimate must be non-negative');
  });

  it('reads no actor field from the form (actor comes from the session only)', () => {
    const parsed = parseSaveOpportunityInput(
      fd({ org_id: ORG, facility_lead_id: '42', actor_user_id: USER, p_actor_user_id: USER }),
    );
    expect(parsed).not.toHaveProperty('actorId');
    expect(JSON.stringify(parsed)).not.toContain(USER);
  });
});
