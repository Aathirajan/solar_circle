'use client';
import { createBrowserClient } from '@supabase/ssr';
import { publishableKey } from './keys';

/** Browser client: publishable key only. Throws before any request if the
 * configured value is a secret-type key, instead of transmitting it and
 * tripping Supabase's "forbidden in browser" rejection. */
export const browserClient = () =>
  createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    publishableKey(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
  );
