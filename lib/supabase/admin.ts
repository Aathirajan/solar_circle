import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { secretKey } from './keys';

let client: SupabaseClient | null = null;
/** Service-role client. Server only: it bypasses row level security. */
export function db(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = secretKey(process.env.SUPABASE_SECRET_KEY, 'SUPABASE_SECRET_KEY');
    if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY');
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}
