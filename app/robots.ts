import type { Metadata } from 'next';

import { siteUrl } from '@/lib/site';

export default function robots() {
  const site = siteUrl();
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/account', '/api/', '/t/', '/join'] }],
    sitemap: `${site}/sitemap.xml`,
  };
}
