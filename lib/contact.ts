/**
 * Sales contact shown next to the final CTA.
 * Owner-supplied sales number; NEXT_PUBLIC_SALES_PHONE / NEXT_PUBLIC_SALES_WHATSAPP override it.
 * PHONE is shown as written; WHATSAPP is digits only with country code (wa.me format).
 */
export const SALES_PHONE = process.env.NEXT_PUBLIC_SALES_PHONE || '+91 63746 54894';
export const SALES_WHATSAPP = (process.env.NEXT_PUBLIC_SALES_WHATSAPP || '916374654894').replace(/\D/g, '');
/** Buttons render only for a real number: never a placeholder on a live page. */
export const hasRealNumber = (digits: string) => digits.replace(/\D/g, '').length >= 10 && !/^(91)?0+$/.test(digits.replace(/\D/g, ''));
export const WHATSAPP_TEXT = 'Hi SolarCircle, I would like to claim a pincode.';
export const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
export const waHref = (digits: string, text = WHATSAPP_TEXT) => `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
