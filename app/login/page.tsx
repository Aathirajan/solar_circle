'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { browserClient } from '@/lib/supabase/browser';

/**
 * Invite links arrive with the session after the # (see app/auth/callback). Store it and move on.
 * The # part is removed from the address bar at once, so it is not left in the history.
 */
function LinkSignIn() {
  const params = useSearchParams();
  const fromLink = params.get('from') === 'link';
  const [failed, setFailed] = useState(params.get('e') === 'auth');
  useEffect(() => {
    if (!fromLink) return;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get('access_token'), refresh_token = hash.get('refresh_token');
    window.history.replaceState(null, '', '/login');
    if (!access_token || !refresh_token) { setFailed(true); return; }
    browserClient().auth.setSession({ access_token, refresh_token })
      .then(({ error }) => { if (error) setFailed(true); else window.location.assign('/account'); }, () => setFailed(true));
  }, [fromLink]);
  if (fromLink && !failed) return <p className="msg" role="status">Signing you in…</p>;
  if (!failed) return null;
  return <p className="err" role="alert">That sign-in link did not work. It may have expired or already been used. Enter your email below for a fresh one.</p>;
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
      <Suspense><LinkSignIn /></Suspense>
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
