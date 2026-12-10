import { describe, expect, it } from 'vitest';
import {
  CRM_STAGES,
  CRM_STAGE_INDEX,
  allowedStageTargets,
  buyerStageAllowed,
  crmStageIndex,
  isCrmStage,
  isTerminalStage,
  lostRequiresAdmin,
  stageFieldGate,
  convertLeadGate,
} from '../crm-stages';

describe('stage chain (mirrors crm_stage_index + §5)', () => {
  it('orders new→contacted→qualified→proposal→negotiation→won/lost', () => {
    expect([...CRM_STAGES]).toEqual(['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost']);
    expect(CRM_STAGE_INDEX.new).toBe(0);
    expect(CRM_STAGE_INDEX.negotiation).toBe(4);
    expect(CRM_STAGE_INDEX.won).toBe(5);
    expect(CRM_STAGE_INDEX.lost).toBe(6);
  });

  it('indexes unknown stages as -1', () => {
    expect(crmStageIndex('pursuing')).toBe(-1);
    expect(crmStageIndex('')).toBe(-1);
    expect(isCrmStage('pursuing')).toBe(false);
    expect(isCrmStage('won')).toBe(true);
  });

  it('marks only won/lost terminal', () => {
    expect(isTerminalStage('won')).toBe(true);
    expect(isTerminalStage('lost')).toBe(true);
    expect(isTerminalStage('negotiation')).toBe(false);
    expect(isTerminalStage('nope')).toBe(false);
  });
});

describe('owner/admin transition mirror', () => {
  it('never leaves won (terminal)', () => {
    expect(allowedStageTargets('won')).toEqual([]);
  });

  it('reopens lost only to qualified', () => {
    expect(allowedStageTargets('lost')).toEqual(['qualified']);
  });

  it('allows backward moves but never a direct won', () => {
    const fromNegotiation = allowedStageTargets('negotiation');
    expect(fromNegotiation).toContain('new');
    expect(fromNegotiation).toContain('lost');
    expect(fromNegotiation).not.toContain('won');
    expect(fromNegotiation).not.toContain('negotiation');
    expect(allowedStageTargets('new')).toContain('lost');
    expect(allowedStageTargets('new')).not.toContain('won');
  });

  it('returns no targets for unknown stages', () => {
    expect(allowedStageTargets('pursuing')).toEqual([]);
  });
});

describe('buyer forward-only rule', () => {
  const owner = '11111111-1111-1111-1111-111111111111';
  const stranger = '22222222-2222-2222-2222-222222222222';

  it('allows strictly forward moves on assigned leads', () => {
    expect(buyerStageAllowed('new', 'contacted', owner, owner)).toBe(true);
    expect(buyerStageAllowed('contacted', 'negotiation', owner, owner)).toBe(true);
  });

  it('denies backward, same-stage, won, and lost targets', () => {
    expect(buyerStageAllowed('proposal', 'contacted', owner, owner)).toBe(false);
    expect(buyerStageAllowed('proposal', 'proposal', owner, owner)).toBe(false);
    expect(buyerStageAllowed('negotiation', 'won', owner, owner)).toBe(false);
    expect(buyerStageAllowed('contacted', 'lost', owner, owner)).toBe(false);
  });

  it('denies foreign or unassigned leads', () => {
    expect(buyerStageAllowed('new', 'contacted', stranger, owner)).toBe(false);
    expect(buyerStageAllowed('new', 'contacted', null, owner)).toBe(false);
    expect(buyerStageAllowed('new', 'contacted', undefined, owner)).toBe(false);
  });

  it('denies unknown stages and moves out of won', () => {
    expect(buyerStageAllowed('new', 'pursuing', owner, owner)).toBe(false);
    expect(buyerStageAllowed('won', 'qualified', owner, owner)).toBe(false);
  });
});

describe('lost gating', () => {
  it('restricts lost to owner/admin', () => {
    expect(lostRequiresAdmin('owner')).toBe(false);
    expect(lostRequiresAdmin('admin')).toBe(false);
    expect(lostRequiresAdmin('buyer')).toBe(true);
    expect(lostRequiresAdmin('')).toBe(true);
  });

  it('requires a non-blank lost reason', () => {
    expect(stageFieldGate('lost', { lostReason: 'went solar with competitor' })).toBeNull();
    expect(stageFieldGate('lost', { lostReason: null })).toBe('a lost reason is required');
    expect(stageFieldGate('lost', { lostReason: '   ' })).toBe('a lost reason is required');
  });
});

describe('required-field gates', () => {
  it('gates qualified on contact_id', () => {
    expect(stageFieldGate('qualified', {})).toBe('qualification requires a contact');
    expect(stageFieldGate('qualified', { contactId: 'c1' })).toBeNull();
  });

  it('gates proposal on value + close date together', () => {
    expect(stageFieldGate('proposal', {})).toBe('proposal requires expected value and close date');
    expect(stageFieldGate('proposal', { expectedValueInr: 500000 })).toBe(
      'proposal requires expected value and close date',
    );
    expect(stageFieldGate('proposal', { expectedCloseOn: '2026-03-01' })).toBe(
      'proposal requires expected value and close date',
    );
    expect(
      stageFieldGate('proposal', { expectedValueInr: 500000, expectedCloseOn: '2026-03-01' }),
    ).toBeNull();
  });

  it('gates negotiation on owner', () => {
    expect(stageFieldGate('negotiation', {})).toBe('negotiation requires an owner');
    expect(stageFieldGate('negotiation', { ownerId: 'o1' })).toBeNull();
  });

  it('rejects direct won and unknown stages instead of field gates', () => {
    expect(stageFieldGate('won', {})).toBe('direct won transition is not allowed');
    expect(stageFieldGate('pursuing', {})).toBe('unknown stage');
  });

  it('passes stages with no field requirement', () => {
    expect(stageFieldGate('contacted', {})).toBeNull();
    expect(stageFieldGate('new', {})).toBeNull();
  });
});

describe('convertLeadGate (negotiation + fields before won)', () => {
  const ready = {
    stage: 'negotiation',
    contactId: 'c1',
    expectedValueInr: 100,
    expectedCloseOn: '2026-01-01',
    ownerId: 'o1',
  };

  it('admits a negotiation lead with all fields', () => {
    expect(convertLeadGate(ready)).toBeNull();
  });

  it('rejects anything below negotiation', () => {
    for (const stage of ['new', 'contacted', 'qualified', 'proposal', 'lost', 'won', null]) {
      expect(convertLeadGate({ ...ready, stage })).toBe(
        'only leads in negotiation can be converted to a project',
      );
    }
  });

  it('rejects missing contact, value, date, or owner', () => {
    expect(convertLeadGate({ ...ready, contactId: null })).toBe('qualification requires a contact');
    expect(convertLeadGate({ ...ready, expectedValueInr: null })).toBe(
      'proposal requires expected value and close date',
    );
    expect(convertLeadGate({ ...ready, ownerId: null })).toBe('negotiation requires an owner');
  });
});
