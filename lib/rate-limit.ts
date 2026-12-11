/**
 * Reservation-throttle primitives. Dependency-free (same pattern as
 * lib/authz-pure.ts) so the IP-trust decision is unit-testable.
 */

export const RESERVE_MAX_PER_IP_PER_DAY = 5;

const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6_RE = /^[0-9a-f:.]+$/i;
const clean = (ip: string): string | null => {
  const v = ip.trim().slice(0, 45);
  if (IPV4_RE.test(v)) return v;
  if (v.length >= 3 && v.length <= 45 && IPV6_RE.test(v) && v.includes(':')) return v;
  return null;
};

/**
 * Trusted client IP behind exactly one edge proxy (Vercel). The edge
 * appends the real connecting IP to x-forwarded-for, so only the LAST
 * entry is platform-set — earlier entries are client-controlled and must
 * never be trusted. Falls back to x-real-ip, then 'unknown'.
 * If the proxy topology ever changes, revisit this function first.
 */
export function trustedClientIp(get: (name: string) => string | null): string {
  const xff = get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map((p) => p.trim()).filter(Boolean);
    const last = parts.length ? clean(parts[parts.length - 1]) : null;
    if (last) return last;
  }
  const real = get('x-real-ip');
  if (real) {
    const v = clean(real);
    if (v) return v;
  }
  return 'unknown';
}

/** Quota check: at or above the daily maximum counts as limited. */
export function limitReached(used: number, max: number): boolean {
  return used >= max;
}
