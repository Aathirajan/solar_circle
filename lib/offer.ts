/**
 * EPC-facing offer price per territory, by tier. Display only: the database prices
 * (price_exclusive / price_shared) are untouched and still drive admin seat grants.
 */
export const OFFER_MONTHLY: Record<string, number> = { Platinum: 7999, Gold: 4999, Silver: 3999, Bronze: 3999 };
export const OFFER_LABEL = 'Expo offer';
export const offerPrice = (tier?: string | null): number => OFFER_MONTHLY[tier || ''] ?? 3999;
