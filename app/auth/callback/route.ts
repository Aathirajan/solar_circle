import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { authClient } from '@/lib/supabase/server';
import { AFTER_SIGN_IN, NEXT_COOKIE, readNext } from '@/lib/next-path';

const LINK_TYPES: EmailOtpType[] = ['email', 'magiclink', 'signup', 'invite'];

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  try {
    const sb = await authClient();
    if (code) {
      const { error } = await sb.auth.exchangeCodeForSession(code);
      if (error) throw error;
    } else if (tokenHash && type && LINK_TYPES.includes(type)) {
      const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) throw error;
    } else if (!url.searchParams.has('error')) {
      // Invite emails put the session after the #, which never reaches a server. The browser keeps it
      // across this redirect and the login page finishes the sign-in (or says the link failed).
      return NextResponse.redirect(new URL('/login?from=link', url.origin));
    } else {
      throw new Error(url.searchParams.get('error_description') || 'sign-in link was refused');
    }
  } catch (e) {
    // Loud on purpose: a failed exchange otherwise lands the EPC on a bare
    // login screen with no explanation of what went wrong.
    console.error(`auth callback failed: ${e instanceof Error ? e.message : e}`);
    return NextResponse.redirect(new URL('/login?e=auth', url.origin));
  }
  // Back to the page they were opening; otherwise their list of who to call.
  const done = NextResponse.redirect(new URL(readNext(req.cookies.get(NEXT_COOKIE)?.value) ?? AFTER_SIGN_IN, url.origin));
  done.cookies.delete(NEXT_COOKIE);
  return done;
}
