'use server';
import { revalidatePath } from 'next/cache';
import { audit, isPincode, isUniqueViolation } from '@/lib/authz';
import { formResult, type FormResult } from '@/lib/form-result';
import { payOffer } from '@/lib/payments';
import { cleanUtr, upiPayee } from '@/lib/seats-pure';
import { db } from '@/lib/supabase/admin';
import { getViewer } from '@/lib/viewer';

/** "I have paid": records the UPI reference for an admin to check. Opens nothing by itself.
 * Company and amount come from the session and the database, never from the form. */
export async function submitUpi(_: FormResult, f: FormData): Promise<FormResult> {
  return formResult(async () => {
    const v = await getViewer();
    if (!v.userId || !v.orgId) throw new Error('sign in first');
    const pin = String(f.get('pincode') || '');
    const offer = isPincode(pin) ? await payOffer(v.orgId, pin) : null;
    if (!offer || !upiPayee()) throw new Error('this pincode is not ready for payment. Call us');
    const utr = cleanUtr(String(f.get('utr') || ''));
    if (!utr) throw new Error('enter the 12-digit UPI reference number from your UPI app');
    const { error } = await db().from('upi_payments').insert({ org_id: v.orgId, pincode: pin, seat: offer.seat, amount_inr: offer.amount, utr, paid_by: v.email });
    if (isUniqueViolation(error)) throw new Error('we already have this reference, or a payment for this pincode is still being checked');
    if (error) { console.error(`upi submit failed: ${error.message}`); throw new Error('could not save the reference. Do not pay again: try once more, or call us'); }
    await audit('upi.submitted', { orgId: v.orgId, target: `${pin}/${utr}`, detail: `amount=${offer.amount}`, email: v.email });
    revalidatePath(`/pay/${pin}`);
    return 'Thank you. We will check the payment and open your month.';
  });
}
