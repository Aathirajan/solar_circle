import { unstable_rethrow } from 'next/navigation';

/** What a form action tells the person who pressed the button. `null` before the first submit. */
export type FormResult = { ok: boolean; message: string } | null;

/**
 * Runs a form action and returns its error instead of throwing it: production
 * builds hide thrown messages from the browser and replace the page with the
 * error screen. redirect() and notFound() still work. Server code only.
 */
export async function formResult(run: () => Promise<string>, fallback = 'that did not work, try again'): Promise<FormResult> {
  try {
    return { ok: true, message: await run() };
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, message: (e instanceof Error && e.message) || fallback };
  }
}
