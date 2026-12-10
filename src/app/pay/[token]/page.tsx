'use client';

import { use, useCallback, useEffect, useState } from 'react';
import { isRazorpayUserCancel } from '@/lib/razorpayClient';
import { payExpress } from '@/lib/expressPayment';
import { ANNA_CHAT_URL } from '@/lib/customerCare';

interface Line { productId: string; name: string; packSize: string | null; quantity: number; unitPrice: number; lineTotal: number }
interface PoView { orderId: string; orderNumber: string; vendor: string; subtotal: number; total: number; deliveryDate: string | null; lines: Line[] }
interface View { token: string; status: 'open' | 'paid'; customer: string; total: number; orders: PoView[] }
interface Envelope<T> { success: boolean; data?: T; error?: { code?: string; message?: string } }

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function PayLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/express/${token}`, { cache: 'no-store' });
    const body = (await res.json()) as Envelope<View>;
    if (body.success && body.data) setView(body.data);
    else if (body.error?.code === 'NOT_FOUND') setGone(true);
    else setError(body.error?.message ?? 'This pay link is not available.');
  }, [token]);

  useEffect(() => {
    // The WhatsApp button lands in Anna's pop-up on the home page with today's Draft PO. Anna sends a token it did not make back here with ?direct=1.
    if (!new URLSearchParams(window.location.search).has('direct')) {
      window.location.replace(`${ANNA_CHAT_URL}/p/${encodeURIComponent(token)}`);
      return;
    }
    Promise.resolve().then(load).catch(() => setError('This pay link is not available.'));
  }, [load, token]);

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      await payExpress(token, (view?.orders ?? []).map((o) => o.orderNumber));
      await load();
    } catch (e) {
      if (!isRazorpayUserCancel(e)) setError(e instanceof Error ? e.message : 'Payment failed');
    } finally {
      setBusy(false);
    }
  };

  if (!view && gone) {
    return (
      <main className="mx-auto max-w-[40rem] p-[clamp(1rem,4vw,2rem)] text-center">
        <h1 className="text-[clamp(1.25rem,3vw+0.5rem,1.75rem)] font-bold text-gray-900">This link is no longer active</h1>
        <p className="mt-2 text-gray-600">It has expired or a newer order has replaced it. Reply &quot;send my usual&quot; on WhatsApp and we will send you a fresh payment link.</p>
      </main>
    );
  }

  if (!view) {
    return <div className="p-[clamp(1rem,4vw,2rem)] text-center text-gray-600">{error ?? 'Loading your order...'}</div>;
  }

  return (
    <main className="mx-auto max-w-[40rem] p-[clamp(1rem,4vw,2rem)]">
      <h1 className="text-[clamp(1.25rem,3vw+0.5rem,1.75rem)] font-bold text-gray-900">
        {view.status === 'paid' ? 'Payment received' : 'Your order'}
      </h1>
      {view.customer && <p className="mb-4 text-gray-600">{view.customer}</p>}
      {view.orders.map((po) => (
        <section key={po.orderId} className="mb-4 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold text-gray-900">{po.vendor}</h2>
            <span className="text-xs text-gray-500">{po.orderNumber}</span>
          </div>
          {po.deliveryDate && <p className="text-sm text-gray-600">Delivery on {po.deliveryDate}</p>}
          <ul className="mt-2 divide-y divide-gray-100">
            {po.lines.map((l) => (
              <li key={l.productId} className="flex justify-between gap-3 py-2 text-sm">
                <span className="text-gray-800">{l.name}{l.packSize ? ` (${l.packSize})` : ''} × {l.quantity}</span>
                <span className="font-medium text-gray-900">{inr(l.lineTotal)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="flex items-center justify-between text-lg font-bold text-gray-900">
        <span>Total</span>
        <span>{inr(view.total)}</span>
      </div>
      {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {view.status === 'open' && (
        <button
          type="button"
          onClick={pay}
          disabled={busy}
          className="mt-4 w-full rounded-2xl bg-[#6B1D2E] p-[clamp(0.9rem,2vw,1.1rem)] font-bold text-white disabled:opacity-60"
        >
          {busy ? 'Please wait...' : `Pay ${inr(view.total)}`}
        </button>
      )}
    </main>
  );
}
