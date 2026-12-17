'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { loginHref, safeNext } from '@/lib/next-path';

/** Application bar with active-section state. Sign-out stays a plain form POST so it works even when client JS fails.
 * On narrow screens the section links drop to their own scrollable row, so nothing wraps unpredictably. */
export default function Nav({ signedIn, label, isAdmin }: { signedIn: boolean; label: string | null; isAdmin: boolean }) {
  const path = usePathname();
  const cur = (href: string) => {
    const on = href === '/' ? path === '/' || path.startsWith('/p/') : href === '/crm' ? path.startsWith('/crm') || path.startsWith('/leads/') : path === href || path.startsWith(`${href}/`);
    return on ? ({ 'aria-current': 'page' } as const) : {};
  };
  const logo = <Link href="/" className="brand" aria-label="SolarCircle home">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="brand-logo" src="/brand/solarcircle-logo-on-dark.svg" alt="SolarCircle" width={132} height={26} /></Link>;
  // Public landing page: a slim marketing nav, never the app sections (and never Admin).
  if (path === '/') return (
    <header className="sitehead">
      <nav className="wrap nav nav-slim" aria-label="Main">
        {logo}
        <div className="navlinks">
          <a href="#how">How it works</a>
          <a href="#pricing">Pricing</a>
          <Link href="/calculator">Savings calculator</Link>
        </div>
        <div className="navright">
          {signedIn ? <Link href="/crm">My leads</Link> : <Link href="/login">Sign in</Link>}
          <a className="btn primary small" href="#territories">Claim my pincode</a>
        </div>
      </nav>
    </header>
  );
  return (
    <header className="sitehead">
      <nav className="wrap nav" aria-label="Main">
        {logo}
        <div className="navlinks">
          {signedIn && <Link href="/crm" {...cur('/crm')}>My leads</Link>}
          <Link href="/" {...cur('/')}>Territories</Link>
          <Link href="/calculator" {...cur('/calculator')}>Calculator</Link>
          {signedIn && <Link href="/account" {...cur('/account')}>Account</Link>}
          {isAdmin && <Link href="/admin" {...cur('/admin')}>Admin</Link>}
        </div>
        <div className="navright">
          {signedIn ? (<>
            {label && <span className="navwho" title={label}>{label}</span>}
            <form action="/auth/signout" method="post"><button className="btn small" type="submit">Sign out</button></form>
          </>) : <Link href={safeNext(path) ? loginHref(path) : '/login'} className="btn small" {...cur('/login')}>Sign in</Link>}
        </div>
      </nav>
    </header>
  );
}
