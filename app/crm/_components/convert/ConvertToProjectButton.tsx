'use client';

/**
 * S6 — Convert-to-project button.
 *
 * Two-step confirm: arm ("Convert to project") -> explicit confirm panel with
 * irreversible-action copy -> server action. When the lead already has an
 * active project (`hasActiveProject`), the confirm button stays disabled until
 * the repeat-confirm checkbox is ticked, and `confirm_repeat=true` is sent so
 * the `crm_convert_lead_to_project` RPC authorizes the repeat project.
 * Otherwise `confirm_repeat=false` and a twin-project collision surfaces the
 * `repeat_confirmation_required` error with guidance.
 *
 * Owner/admin-only: `convertLeadToProject` enforces the role gate (action +
 * RPC); this component only renders the affordance.
 */

import { useState } from 'react';
import { convertLeadToProject } from '../../actions';
import {
  buildProjectIdempotencyKey,
  isRepeatConfirmationError,
  nextConvertUiStep,
  type ConvertUiStep,
} from './convert-helpers';

export type ConvertToProjectButtonProps = {
  leadId: string;
  orgId: string;
  hasActiveProject: boolean;
  disabled?: boolean;
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ConvertToProjectButton({
  leadId,
  orgId,
  hasActiveProject,
  disabled = false,
}: ConvertToProjectButtonProps) {
  const [step, setStep] = useState<ConvertUiStep>('idle');
  const [repeatChecked, setRepeatChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // One idempotency key per user intent: stable across retries of THIS
  // confirmation, fresh on each new arm cycle (regenerated below on request).
  const [intentUuid, setIntentUuid] = useState<string>(() => crypto.randomUUID());

  const busy = step === 'converting' || disabled;
  const confirmBlocked = hasActiveProject && !repeatChecked;

  function handleRequest() {
    setIntentUuid(crypto.randomUUID());
    setRepeatChecked(false);
    setError(null);
    setNotice(null);
    setStep(nextConvertUiStep('idle', 'request'));
  }

  function handleCancel() {
    setStep(nextConvertUiStep(step, 'cancel'));
    setError(null);
  }

  async function handleConfirm() {
    setStep(nextConvertUiStep('confirming', 'submit'));
    setError(null);
    setNotice(null);
    const form = new FormData();
    form.set('org_id', orgId);
    form.set('lead_id', leadId);
    form.set('idempotency_key', buildProjectIdempotencyKey(leadId, intentUuid));
    form.set('confirm_repeat', hasActiveProject && repeatChecked ? 'true' : 'false');
    try {
      const result = await convertLeadToProject(form);
      if (!result.created) {
        setNotice('Already converted: this request replayed the existing project (idempotent replay, no duplicate created).');
      } else {
        setNotice(null);
      }
      setStep(nextConvertUiStep('converting', 'resolve'));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (isRepeatConfirmationError(message)) {
        setError(
          'This lead already has an active project. To create an additional project, ' +
            'tick the repeat-project checkbox and confirm again.',
        );
      } else {
        setError(message || 'Conversion failed. No project was created; you can retry safely.');
      }
      // Back to confirming so the user can correct (checkbox) and retry with
      // the SAME idempotency key — a safe retry, never a duplicate.
      setStep('confirming');
    }
  }

  if (step === 'done') {
    return (
      <p role="status">
        {notice ?? 'Converted: lead marked won and project created.'}
      </p>
    );
  }

  if (step === 'idle') {
    return (
      <button type="button" onClick={handleRequest} disabled={disabled}>
        Convert to project
      </button>
    );
  }

  return (
    <div>
      <p>
        <strong>This cannot be undone.</strong> Converting marks this lead as{' '}
        <code>won</code> (terminal — it can never leave <code>won</code>) and
        creates a project. Corrections happen via repeat projects, not by
        reverting. Owners and admins only.
      </p>
      {hasActiveProject ? (
        <label>
          <input
            type="checkbox"
            checked={repeatChecked}
            onChange={(e) => setRepeatChecked(e.target.checked)}
            disabled={busy}
          />
          This lead already has an active project. I understand a repeat
          project will be created.
        </label>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <button type="button" onClick={handleConfirm} disabled={busy || confirmBlocked}>
        {busy ? 'Converting…' : 'Confirm conversion'}
      </button>
      <button type="button" onClick={handleCancel} disabled={busy}>
        Cancel
      </button>
    </div>
  );
}
