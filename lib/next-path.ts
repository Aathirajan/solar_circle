/** Where to go after signing in. Pure. */
export const NEXT_COOKIE = 'sc_next';
export const AFTER_SIGN_IN = '/crm';

/** A path on this site, or null. Refuses other sites, protocol-relative links and the sign-in pages themselves. */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 300 || !/^\/(?![/\\])[^\\\u0000- \u007f]*$/.test(raw)) return null;
  try {
    const u = new URL(raw, 'https://site.invalid');
    if (u.origin !== 'https://site.invalid' || u.pathname.startsWith('//') || /^\/(login|auth)(\/|$)/.test(u.pathname)) return null;
    return u.pathname + u.search + u.hash;
  } catch {
    return null;
  }
}
export const loginHref = (next: string) => `/login?next=${encodeURIComponent(next)}`;
/** The cookie as a link holds it. Unreadable values count as none. */
export function readNext(value: string | null | undefined): string | null {
  try { return safeNext(value ? decodeURIComponent(value) : null); } catch { return null; }
}
