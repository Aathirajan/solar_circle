import Link from 'next/link';
import { loginHref } from '@/lib/next-path';

/** What a CRM page shows instead of its content: sign in first, or a read that failed. Failures say so; they never look like an empty list. */
export function CrmSignIn({ title, next }: { title: string; next: string }) {
  return <main className="wrap band"><h1>{title}</h1><p className="lede">Sign in to see your leads.</p><p><Link className="btn primary" href={loginHref(next)}>Sign in</Link></p></main>;
}
export function CrmFailed({ title }: { title: string }) {
  return <main className="wrap band"><h1>{title}</h1><p className="err" role="alert">This could not be loaded just now. Reload the page; if it keeps happening, contact SolarCircle.</p></main>;
}
