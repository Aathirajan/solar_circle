/**
 * The site's public address. One place for every absolute URL the app builds
 * (sitemap, robots, invite emails, link previews).
 *
 * NEXT_PUBLIC_SITE_URL overrides it (e.g. http://localhost:3000 in local dev).
 * A localhost value is ignored on a Vercel production build, so a dev value
 * copied into Vercel can never send sign-in links or the sitemap to localhost.
 */
export const PROJECT_URL = 'https://solar-circle.vercel.app';

/** Origin + path without a trailing slash, or null when the value is not an http(s) URL. */
export function normalizeSiteUrl(raw: string | undefined | null): string | null {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

const isLocal = (url: string) => {
  const h = new URL(url).hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h.endsWith('.local');
};

export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const configured = normalizeSiteUrl(env.NEXT_PUBLIC_SITE_URL);
  if (!configured) return PROJECT_URL;
  if (isLocal(configured) && env.VERCEL_ENV === 'production') return PROJECT_URL;
  return configured;
}

/** Where Supabase sends people back to after a sign-in or invite link. */
export const authCallbackUrl = (env?: Record<string, string | undefined>) => `${siteUrl(env)}/auth/callback`;
