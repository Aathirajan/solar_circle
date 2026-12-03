import { NextResponse, type NextRequest } from 'next/server';
import { authClient } from '@/lib/supabase/server';
export async function POST(req: NextRequest) {
  await (await authClient()).auth.signOut();
  return NextResponse.redirect(new URL('/', req.url), { status: 303 });
}
