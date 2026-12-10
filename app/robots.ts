import type { Metadata } from 'next';

const site = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

export default function robots() {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/account', '/api/', '/booth', '/t/', '/join'] }],
    sitemap: `${site}/sitemap.xml`,
  };
}
