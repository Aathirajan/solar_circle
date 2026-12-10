/**
 * S6 — pure-helper tests for the convert-to-project integration.
 *
 * No DOM, no database, no secrets: covers only the pure helpers exported
 * from the convert-helpers module used by ConvertToProjectButton (idempotency-key builder,
 * repeat-confirmation error detector, confirm-state machine).
 */
import { describe, expect, it } from 'vitest';
import {
  buildProjectIdempotencyKey,
  isRepeatConfirmationError,
  nextConvertUiStep,
} from '../../app/crm/_components/convert/convert-helpers';

const LEAD = '33333333-3333-3333-3333-333333333333';
const INTENT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

describe('buildProjectIdempotencyKey', () => {
  it('builds project-for:<leadId>:<intentUuid>', () => {
    expect(buildProjectIdempotencyKey(LEAD, INTENT)).toBe(`project-for:${LEAD}:${INTENT}`);
  });

  it('is stable for the same intent and distinct across intents', () => {
    expect(buildProjectIdempotencyKey(LEAD, INTENT)).toBe(buildProjectIdempotencyKey(LEAD, INTENT));
    expect(buildProjectIdempotencyKey(LEAD, INTENT)).not.toBe(
      buildProjectIdempotencyKey(LEAD, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
    );
  });

  it('scopes keys per lead', () => {
    expect(buildProjectIdempotencyKey(LEAD, INTENT)).not.toBe(
      buildProjectIdempotencyKey('44444444-4444-4444-4444-444444444444', INTENT),
    );
  });
});

describe('isRepeatConfirmationError', () => {
  it('detects the repeat_confirmation_required gate', () => {
    expect(isRepeatConfirmationError('repeat_confirmation_required')).toBe(true);
    expect(
      isRepeatConfirmationError('convert failed: repeat_confirmation_required: lead has active project'),
    ).toBe(true);
  });

  it('ignores unrelated failures', () => {
    expect(isRepeatConfirmationError('not a member of this organization')).toBe(false);
    expect(isRepeatConfirmationError('')).toBe(false);
  });
});

describe('nextConvertUiStep (two-step confirm machine)', () => {
  it('arms idle -> confirming on request', () => {
    expect(nextConvertUiStep('idle', 'request')).toBe('confirming');
  });

  it('submits confirming -> converting on submit', () => {
    expect(nextConvertUiStep('confirming', 'submit')).toBe('converting');
  });

  it('resolves converting -> done on resolve', () => {
    expect(nextConvertUiStep('converting', 'resolve')).toBe('done');
  });

  it('cancels any armed step back to idle', () => {
    expect(nextConvertUiStep('confirming', 'cancel')).toBe('idle');
    expect(nextConvertUiStep('converting', 'cancel')).toBe('idle');
    expect(nextConvertUiStep('idle', 'cancel')).toBe('idle');
  });

  it('holds the step on out-of-order events (no skipped confirms)', () => {
    expect(nextConvertUiStep('idle', 'submit')).toBe('idle');
    expect(nextConvertUiStep('idle', 'resolve')).toBe('idle');
    expect(nextConvertUiStep('confirming', 'resolve')).toBe('confirming');
    expect(nextConvertUiStep('done', 'request')).toBe('done');
  });
});
