/** Seat dates, free trials and UPI details. Dependency-free, so it is unit-testable. */

/** Today's date in India, as YYYY-MM-DD. Vercel and Postgres both run on UTC. */
export const todayIST = (now = Date.now()) => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

type SeatDates = { ends_on?: string | null };
/** `ends_on` is the last day of access. No end date: the seat runs until an admin ends it. */
export const seatLive = (s: SeatDates & { status: string }, today = todayIST()) => s.status === 'active' && (!s.ends_on || s.ends_on >= today);
/** The same rule as a PostgREST `or` filter, used together with status = active. */
export const liveFilter = (today = todayIST()) => `ends_on.is.null,ends_on.gte.${today}`;
/** A trial is a seat with no price and an end date. */
export const isTrial = (s: SeatDates & { price_monthly?: number | null }) => !s.price_monthly && !!s.ends_on;

export const TRIAL_DAYS = [3, 7, 14] as const;
export const trialDays = (raw: string): number | null => TRIAL_DAYS.find((d) => String(d) === raw) ?? null;

const VPA_RE = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/i;
/** Where UPI money goes. Null until a valid UPI_VPA is set, so the page never shows a wrong address. */
export function upiPayee(env: Record<string, string | undefined> = process.env): { vpa: string; name: string } | null {
  const vpa = (env.UPI_VPA || '').trim();
  return VPA_RE.test(vpa) ? { vpa, name: (env.UPI_NAME || '').trim() || 'SolarCircle' } : null;
}
/** Standard UPI link: opens a UPI app on a phone, and is what the QR code holds. */
export const upiLink = (p: { vpa: string; name: string }, amount: number, note: string) =>
  `upi://pay?pa=${p.vpa}&pn=${encodeURIComponent(p.name)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
/** The 12-digit UPI reference (UTR) every UPI app shows after paying. */
export const cleanUtr = (raw: string): string | null => { const d = raw.replace(/\s/g, ''); return /^\d{12}$/.test(d) ? d : null; };
