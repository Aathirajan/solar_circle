import { allPincodes } from '@/lib/data';

const site = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

/** Public acquisition surface only: territories. Lead pages stay out (gated + noindex). */
export default async function sitemap() {
  const pins = await allPincodes().catch(() => []);
  return [
    { url: `${site}/`, changeFrequency: 'weekly' as const, priority: 1 },
    ...pins.filter((p) => p.price_exclusive).map((p) => ({
      url: `${site}/p/${p.pincode}`, changeFrequency: 'weekly' as const, priority: 0.8,
    })),
  ];
}
