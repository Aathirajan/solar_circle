/**
 * S6 — pure helpers for the convert-to-project integration.
 *
 * No DOM, no database, no secrets. Imported by ConvertToProjectButton and
 * unit-tested in lib/__tests__/crm-s6.test.ts.
 */

/** Deterministic per-intent idempotency key for project converts. */
export function buildProjectIdempotencyKey(leadId: string, intentUuid: string): string {
  return `project-for:${leadId}:${intentUuid}`;
}

/** True when an RPC/action failure is the repeat-project confirmation gate. */
export function isRepeatConfirmationError(message: string): boolean {
  return message.includes('repeat_confirmation_required');
}

export type ConvertUiStep = 'idle' | 'confirming' | 'converting' | 'done';
export type ConvertUiEvent = 'request' | 'cancel' | 'submit' | 'resolve';

/**
 * Minimal confirm-state machine: idle -> confirming (request) -> converting
 * (submit) -> done (resolve). Cancel returns to idle from any armed step.
 * Unknown transitions hold the current step (a confirm can never be skipped).
 */
export function nextConvertUiStep(step: ConvertUiStep, event: ConvertUiEvent): ConvertUiStep {
  if (event === 'cancel') return 'idle';
  if (step === 'idle' && event === 'request') return 'confirming';
  if (step === 'confirming' && event === 'submit') return 'converting';
  if (step === 'converting' && event === 'resolve') return 'done';
  return step;
}
