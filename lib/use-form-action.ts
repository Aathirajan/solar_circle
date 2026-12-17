'use client';
import { useRef, useState, type FormEvent } from 'react';
import type { FormResult } from './form-result';
import { useSettle } from './use-settle';

/**
 * Submits a form to a server action and keeps its result.
 *
 * Deliberately not useActionState: when the action also revalidates the page, that
 * transition sometimes never finished in production builds and the button stayed on
 * "Saving…" although the save had worked. Awaiting the action itself does not depend on
 * the page refresh. It also keeps what was typed when saving fails, and ignores double clicks.
 */
export function useFormAction(action: (prev: FormResult, f: FormData) => Promise<FormResult>, onOk?: (form: HTMLFormElement, message: string) => void) {
  const [state, setState] = useState<FormResult>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const settle = useSettle();
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    const form = e.currentTarget, data = new FormData(form);
    setPending(true);
    setState(null);
    try {
      // `undefined` when the action redirects: the router is already leaving this page.
      const r = (await action(null, data)) ?? null;
      setState(r);
      if (r?.ok) { onOk?.(form, r.message); settle(); }
    } catch {
      setState({ ok: false, message: 'No connection, or the site was just updated. Reload the page and try again.' });
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { state, pending, onSubmit };
}
