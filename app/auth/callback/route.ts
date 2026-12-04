import { NextResponse, type NextRequest } from 'next/server';
import { authClient } from '@/lib/supabase/server';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  try {
    const sb = await authClient();
    if (code) {
      const { error } = await sb.auth.exchangeCodeForSession(code);
      if (error) throw error;
    } else if (tokenHash && (type === 'email' || type === 'magiclink')) {
      const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) throw error;
    } else {
      throw new Error('sign-in link is missing its code');
    }
  } catch (e) {
    // Loud on purpose: a failed exchange otherwise lands the EPC on a bare
    // login screen with no explanation of what went wrong.
    console.error(`auth callback failed: ${e instanceof Error ? e.message : e}`);
    return NextResponse.redirect(new URL('/login?e=auth', url.origin));
  }
  return NextResponse.redirect(new URL('/account', url.origin));
}
