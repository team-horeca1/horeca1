// Runs the whole express payment in the customer's browser: starts the payment on the server, opens Razorpay, then has the server verify it.
// Used by the /pay/[token] page and by the Anna chat bridge, so both behave the same.
import { loadRazorpayScript, openRazorpayPopup, shouldAbandonAfterVerifyFailure } from '@/lib/razorpayClient';

interface Envelope<T> { success: boolean; data?: T; error?: { code?: string; message?: string } }

export async function payExpress(token: string, orderNumbers: string[]): Promise<void> {
  const res = await fetch(`/api/v1/express/${token}/pay`, { method: 'POST' });
  const body = (await res.json()) as Envelope<{ razorpay_order_id: string; amount: number; currency: string; key_id: string }>;
  if (!body.success || !body.data) throw new Error(body.error?.message ?? 'Could not start the payment');
  const abandon = () =>
    fetch(`/api/v1/express/${token}/abandon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ razorpay_order_id: body.data!.razorpay_order_id }),
    }).catch(() => undefined);
  await loadRazorpayScript();
  let paid: Awaited<ReturnType<typeof openRazorpayPopup>>;
  try {
    paid = await openRazorpayPopup({
      key: body.data.key_id,
      amount: body.data.amount,
      currency: body.data.currency,
      order_id: body.data.razorpay_order_id,
      // The description is stored on the Razorpay payment, so the dashboard shows which Horeca1 orders this payment covers.
      description: `Horeca1 ${orderNumbers.join(', ')}`.slice(0, 250),
    });
  } catch (e) {
    // Closed or failed: nothing unpaid may stay with the suppliers.
    await abandon();
    throw e;
  }
  const vr = await fetch(`/api/v1/express/${token}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paid),
  });
  const vb = (await vr.json()) as Envelope<unknown>;
  if (!vb.success) {
    if (shouldAbandonAfterVerifyFailure(vb.error?.code)) await abandon();
    throw new Error(vb.error?.message ?? 'Payment could not be confirmed');
  }
}
