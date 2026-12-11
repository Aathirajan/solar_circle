import { describe, expect, it } from 'vitest';
import { memberLinkDecision, transferDecision } from '../authz-pure';

const ORG_A = '123e4567-e89b-12d3-a456-426614174000';
const ORG_B = '223e4567-e89b-12d3-a456-426614174001';

describe('memberLinkDecision (CB-06: no silent cross-org moves)', () => {
  it('links unlinked users (null or missing org)', () => {
    expect(memberLinkDecision(null, ORG_A)).toBe('link');
    expect(memberLinkDecision(undefined, ORG_A)).toBe('link');
  });

  it('treats re-linking into the same org as a no-op', () => {
    expect(memberLinkDecision(ORG_A, ORG_A)).toBe('already-there');
  });

  it('forces linked users through the explicit transfer workflow', () => {
    expect(memberLinkDecision(ORG_B, ORG_A)).toBe('needs-transfer');
  });
});

describe('transferDecision (explicit transfer validation)', () => {
  it('accepts two distinct well-formed orgs', () => {
    expect(transferDecision(ORG_B, ORG_A)).toBe('ok');
  });

  it('rejects same-org transfers', () => {
    expect(transferDecision(ORG_A, ORG_A)).toBe('same-org');
  });

  it('rejects malformed org ids (injection-safe)', () => {
    expect(transferDecision('1', ORG_A)).toBe('invalid');
    expect(transferDecision(ORG_A, '1 OR 1=1')).toBe('invalid');
    expect(transferDecision('', '')).toBe('invalid');
  });
});
