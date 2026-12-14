import { allPincodes } from '@/lib/data';

import { siteUrl } from '@/lib/site';

/** Public acquisition surface only: territories. Lead pages stay out (gated + noindex). */
export default async function sitemap() {
  const site = siteUrl();
  const pins = await allPincodes().catch(() => []);
  return [
    { url: `${site}/`, changeFrequency: 'weekly' as const, priority: 1 },
    { url: `${site}/calculator`, changeFrequency: 'monthly' as const, priority: 0.9 },
    { url: `${site}/privacy`, changeFrequency: 'yearly' as const, priority: 0.2 },
    { url: `${site}/terms`, changeFrequency: 'yearly' as const, priority: 0.2 },
    ...pins.filter((p) => p.price_exclusive).map((p) => ({
      url: `${site}/p/${p.pincode}`, changeFrequency: 'weekly' as const, priority: 0.8,
    })),
  ];
}
