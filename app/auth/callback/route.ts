import { NextResponse, type NextRequest } from 'next/server';
import { authClient } from '@/lib/supabase/server';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const sb = await authClient();
  if (code) await sb.auth.exchangeCodeForSession(code);
  else if (tokenHash && type) await sb.auth.verifyOtp({ token_hash: tokenHash, type: type as 'email' | 'magiclink' });
  return NextResponse.redirect(new URL('/account', url.origin));
}
