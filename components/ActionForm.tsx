'use client';
import type { FormResult } from '@/lib/form-result';
import { useFormAction } from '@/lib/use-form-action';

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A form whose result appears next to its button, with the fields disabled while it runs. */
export default function ActionForm({ action, className, style, clearOnOk, onOk, children }: {
  action: (prev: FormResult, f: FormData) => Promise<FormResult>;
  className?: string; style?: React.CSSProperties; clearOnOk?: boolean; onOk?: (message: string) => void; children: React.ReactNode;
}) {
  const { state, pending, onSubmit } = useFormAction(action, (f, message) => { if (clearOnOk) f.reset(); onOk?.(message); });
  return (
    <form className={className} style={style} aria-busy={pending} onSubmit={onSubmit}>
      <fieldset disabled={pending} style={{ display: 'contents' }}>{children}</fieldset>
      {state && <p className={state.ok ? 'msg' : 'err'} role={state.ok ? 'status' : 'alert'}>{sentence(state.message)}</p>}
    </form>
  );
}
