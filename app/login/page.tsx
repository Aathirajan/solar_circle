'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { browserClient } from '@/lib/supabase/browser';

function AuthError() {
  const failed = useSearchParams().get('e') === 'auth';
  if (!failed) return null;
  return <p className="err" role="alert">That sign-in link did not work — it may have expired or already been used. Enter your email below for a fresh one.</p>;
}

export default function Login() {
  const [email, setEmail] = useState(''); const [sent, setSent] = useState(false); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      // Back to the site the visitor is on (the project URL in production, localhost in dev).
      const { error } = await browserClient().auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
      if (error) setErr(error.message); else setSent(true);
    } catch (err) {
      // Misconfiguration (e.g. a secret key in the publishable variable) surfaces here, never as a silent hang.
      setErr(err instanceof Error ? err.message : 'Could not start sign-in. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="wrap band narrow">
      <p className="eyebrow">SolarCircle</p>
      <h1>Sign in</h1>
      <p className="lede" style={{ margin: '8px 0 20px' }}>We email you a sign-in link. Subscribers see every lead in their pincodes.</p>
      <Suspense><AuthError /></Suspense>
      {sent ? <p className="msg">Check {email} for the sign-in link.</p> : (
        <form onSubmit={send} className="stack">
          <label htmlFor="email">Work email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Email me a link'}</button>
        </form>)}
    </main>
  );
}
