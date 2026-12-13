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
import { useSettle } from '@/lib/use-settle';
import { convertLeadForm } from '../../form-actions';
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
  const settle = useSettle();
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
      const result = await convertLeadForm(form);
      if (!result?.ok) throw new Error(result?.message);
      setNotice(result.message);
      settle();
      setStep(nextConvertUiStep('converting', 'resolve'));
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      if (isRepeatConfirmationError(message)) {
        setError(
          'This lead already has an active project. To create an additional project, ' +
            'tick the repeat-project checkbox and confirm again.',
        );
      } else {
        setError(message ? message.charAt(0).toUpperCase() + message.slice(1) : 'That did not work. It is safe to try again.');
      }
      // Back to confirming so the user can correct (checkbox) and retry with
      // the SAME idempotency key — a safe retry, never a duplicate.
      setStep('confirming');
    }
  }

  if (step === 'done') {
    return (
      <p className="msg" role="status">
        {notice ?? 'Won. The project has been created.'}
      </p>
    );
  }

  if (step === 'idle') {
    return (
      <button type="button" className="btn" onClick={handleRequest} disabled={disabled}>
        Mark as won
      </button>
    );
  }

  return (
    <div>
      <p>
        <strong>This cannot be undone.</strong> The lead is marked as won and a project is created.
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
      {error ? <p className="err" role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <span className="toolbar"><button type="button" className="btn primary" onClick={handleConfirm} disabled={busy || confirmBlocked}>
        {busy ? 'Saving…' : 'Yes, mark as won'}
      </button>
      <button type="button" className="btn" onClick={handleCancel} disabled={busy}>
        Cancel
      </button></span>
    </div>
  );
}
