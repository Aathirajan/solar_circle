'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Sticky navbar with active-section state. Sign-out stays a plain form POST so it works even when client JS fails. */
export default function Nav({ signedIn, label, isAdmin }: { signedIn: boolean; label: string | null; isAdmin: boolean }) {
  const path = usePathname();
  const cur = (href: string) => {
    const on = href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
    return on ? ({ 'aria-current': 'page' } as const) : {};
  };
  return (
    <header className="sitehead">
      <nav className="wrap nav" aria-label="Main">
        <Link href="/" className="brand">SolarCircle</Link>
        <Link href="/" {...cur('/')}>Territories</Link>
        {signedIn ? <Link href="/account" {...cur('/account')}>{label || 'My account'}</Link> : <Link href="/login" {...cur('/login')}>Sign in</Link>}
        {isAdmin && <Link href="/admin" {...cur('/admin')}>Admin</Link>}
        {signedIn && <form action="/auth/signout" method="post"><button className="btn small" type="submit">Sign out</button></form>}
      </nav>
    </header>
  );
}
