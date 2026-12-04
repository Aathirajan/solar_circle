/**
 * Key-shape guards for Supabase credentials.
 *
 * This module is intentionally free of `server-only` so the middleware
 * (edge runtime) can import it too. It is safe to import from client code:
 * it carries no credentials, only the public key-type prefixes that
 * Supabase itself documents (`sb_publishable_` / `sb_secret_`).
 *
 * Background: `NEXT_PUBLIC_*` values are inlined into browser bundles. If
 * the publishable variable ever holds a secret-type key, every browser
 * Supabase call transmits it and Supabase answers with
 * "Forbidden use of secret API key in browser". These guards fail fast
 * with a named variable instead of leaking the key first.
 */
const SECRET_PREFIX = 'sb_secret_';
const PUBLISHABLE_PREFIX = 'sb_publishable_';

/** Publishable keys may travel to the browser. Refuse secret-type values. */
export function publishableKey(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Set ${name}`);
  if (value.startsWith(SECRET_PREFIX)) {
    throw new Error(
      `${name} holds a SECRET API key. Browser Supabase clients must use the publishable key: ` +
        `copy the publishable key from the Supabase dashboard into ${name} and restart.`,
    );
  }
  return value;
}

/** Secret keys must never reach the browser. Refuse publishable values. */
export function secretKey(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Set ${name}`);
  if (value.startsWith(PUBLISHABLE_PREFIX)) {
    throw new Error(`${name} holds a publishable key where the secret key belongs.`);
  }
  return value;
}
