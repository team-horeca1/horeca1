'use client';

/**
 * Lets the Anna chat pop-up (an iframe from ANNA_CHAT_URL) work on the customer's real cart.
 *
 * Anna's server never touches the cart or the database. This component runs in the customer's own browser and login and calls the same
 * CartContext the rest of the storefront uses, so a draft PO made in the chat IS the cart PO: same code, same data, same checkout.
 *
 * Inert unless a message arrives from the Anna origin. Only the actions listed in `handle` exist. The payment actions are `pay` (a pay link the chat holds) and `payCart` (the visitor's own site cart); `pay` runs the same
 * express payment as /pay/[token] for a pay link token the chat holds; everything else goes through the normal cart and checkout.
 */

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useOptionalCart } from '@/context/CartContext';
import { dal } from '@/lib/dal';
import { ANNA_CHAT_URL } from '@/lib/customerCare';
import { payExpress } from '@/lib/expressPayment';
import { isRazorpayUserCancel } from '@/lib/razorpayClient';

const ANNA_ORIGIN = (() => {
    try { return new URL(ANNA_CHAT_URL).origin; } catch { return ''; }
})();

const MAX_ADD_LINES = 10;
const MAX_OPS_PER_MINUTE = 60;
const OPEN_PATHS = new Set(['/cart']);

type Msg = { h1anna: 'cart'; id?: string; op: string; items?: unknown; productId?: unknown; qty?: unknown; path?: unknown; token?: unknown; orders?: unknown };

function isMsg(v: unknown): v is Msg {
    if (typeof v !== 'object' || v === null) return false;
    const m = v as Record<string, unknown>;
    return m.h1anna === 'cart' && typeof m.op === 'string';
}

export function AnnaCartBridge() {
    const cartCtx = useOptionalCart();
    const router = useRouter();
    const source = useRef<Window | null>(null);
    const ctxRef = useRef(cartCtx);
    const opTimes = useRef<number[]>([]);
    useEffect(() => { ctxRef.current = cartCtx; });   // keeps handlers on the latest cart without re-subscribing

    const snapshot = useCallback(() => {
        const c = ctxRef.current;
        if (!c) return null;
        return {
            groups: c.groups.map((g) => ({
                vendorId: g.vendorId,
                vendorName: g.vendorName,
                subtotal: g.subtotal,
                subtotalTaxable: g.subtotalTaxable,
                totalGST: g.totalGST,
                minOrderValue: g.minOrderValue,
                meetsMinOrder: g.meetsMinOrder,
                items: g.items.map((i) => ({
                    productId: i.productId,
                    name: i.product.displayName || i.product.name,
                    pack: i.product.packSize || '',
                    image: i.product.images?.[0] || '',
                    quantity: i.quantity,
                    unitPrice: i.product.price,
                })),
            })),
            totalItems: c.totalItems,
            totalAmount: c.totalAmount,
            vendorCount: c.vendorCount,
            loading: c.isCartLoading,
            canBuy: c.purchaseAccess.allowed,
        };
    }, []);

    const post = useCallback((payload: Record<string, unknown>) => {
        if (!source.current || !ANNA_ORIGIN) return;
        try { source.current.postMessage({ h1anna: 'cart.result', ...payload }, ANNA_ORIGIN); } catch { /* the chat window went away */ }
    }, []);

    // Tell the chat whenever the cart changes, wherever the change came from (chat or storefront).
    useEffect(() => {
        const snap = snapshot();
        if (snap) post({ op: 'changed', cart: snap });
    }, [cartCtx?.cart, cartCtx?.isCartLoading, snapshot, post]);

    useEffect(() => {
        if (!ANNA_ORIGIN) return;
        const handle = async (m: Msg): Promise<Record<string, unknown>> => {
            const c = ctxRef.current;
            if (!c) return { ok: false, error: 'no_cart' };
            switch (m.op) {
                case 'hello':
                case 'get':
                    return { ok: true, cart: snapshot() };
                case 'add': {
                    if (!c.purchaseAccess.allowed) return { ok: false, error: 'not_allowed', message: c.purchaseAccess.message };
                    const lines = Array.isArray(m.items) ? m.items.slice(0, MAX_ADD_LINES) : [];
                    const results: Array<{ productId: string; added: boolean }> = [];
                    for (const raw of lines) {
                        const l = raw as { productId?: unknown; qty?: unknown };
                        const id = typeof l.productId === 'string' ? l.productId : '';
                        const qty = Math.floor(Number(l.qty));
                        if (!id || !(qty >= 1 && qty <= 9999)) { results.push({ productId: id, added: false }); continue; }
                        try {
                            const product = await dal.products.getById(id);
                            results.push({ productId: id, added: ctxRef.current ? ctxRef.current.addToCart(product, Math.max(qty, product.minOrderQuantity || 1)) : false });
                        } catch {
                            results.push({ productId: id, added: false });
                        }
                    }
                    // addToCart answers before the server has saved the line, so check the server's own cart for each line before saying "added".
                    const wanted = results.filter((r) => r.added).map((r) => r.productId);
                    if (wanted.length) {
                        let saved = new Set<string>();
                        for (let attempt = 0; attempt < 5; attempt++) {
                            await new Promise((r) => setTimeout(r, 500));
                            try {
                                const srv = (await dal.cart.get()) as { vendorGroups: Array<{ items: Array<{ productId: string }> }> };
                                saved = new Set(srv.vendorGroups.flatMap((g) => g.items.map((i) => i.productId)));
                            } catch { continue; }
                            if (wanted.every((id) => saved.has(id))) break;
                        }
                        for (const r of results) if (r.added && !saved.has(r.productId)) r.added = false;
                    }
                    return { ok: true, results };
                }
                case 'setQty': {
                    const id = typeof m.productId === 'string' ? m.productId : '';
                    const qty = Math.floor(Number(m.qty));
                    if (!id || !(qty >= 1 && qty <= 9999)) return { ok: false, error: 'bad_qty' };
                    c.updateQuantity(id, qty);
                    return { ok: true };
                }
                case 'remove': {
                    const id = typeof m.productId === 'string' ? m.productId : '';
                    if (!id) return { ok: false, error: 'bad_item' };
                    c.removeFromCart(id);
                    return { ok: true };
                }
                case 'pay': {
                    // Pay Now on today's order: opens Razorpay right here on the storefront page. The pay link token is only ever known to the customer it was made for.
                    const token = typeof m.token === 'string' ? m.token : '';
                    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { ok: false, error: 'bad_token' };
                    const nums = Array.isArray(m.orders) ? m.orders.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
                    try {
                        await payExpress(token, nums);
                        return { ok: true, paid: true };
                    } catch (e) {
                        if (isRazorpayUserCancel(e)) return { ok: false, error: 'cancelled', message: 'Payment cancelled. Your order is still here.' };
                        return { ok: false, error: 'pay_failed', message: e instanceof Error ? e.message : 'Payment failed' };
                    }
                }
                case 'payCart': {
                    // Pay Now on the site-cart card: the server turns this visitor's own cart into draft POs (same suppliers, same prices), then Razorpay opens here as a pop-up.
                    const c = ctxRef.current;
                    if (!c || !c.purchaseAccess.allowed) return { ok: false, error: 'needs_login', message: 'Please sign in to pay.' };
                    type PayLinkData = { token: string; total: number; cartTotal: number; orders: string[]; unavailable: string[]; paidProductIds: string[]; differs: boolean };
                    let link: { success: boolean; data?: PayLinkData; error?: { code?: string; message?: string; vendor?: string; shortBy?: number; unavailable?: string[] } };
                    try {
                        const res = await fetch('/api/v1/cart/pay-link', { method: 'POST' });
                        link = (await res.json()) as typeof link;
                        if (res.status === 401) return { ok: false, error: 'needs_login', message: 'Please sign in to pay.' };
                    } catch {
                        return { ok: false, error: 'pay_failed', message: 'Could not start the payment. Please try again.' };
                    }
                    if (!link.success || !link.data) {
                        const er = link.error ?? {};
                        return { ok: false, error: er.code ?? 'pay_failed', message: er.message ?? 'Could not start the payment', vendor: er.vendor, shortBy: er.shortBy, unavailable: er.unavailable };
                    }
                    const d = link.data;
                    try {
                        await payExpress(d.token, d.orders);
                        for (const id of d.paidProductIds) c.removeFromCart(id);
                        return { ok: true, paid: true, total: d.total, orders: d.orders, unavailable: d.unavailable };
                    } catch (e) {
                        if (isRazorpayUserCancel(e)) return { ok: false, error: 'cancelled', message: 'Payment cancelled. Your cart is still here.' };
                        return { ok: false, error: 'pay_failed', message: e instanceof Error ? e.message : 'Payment failed' };
                    }
                }
                case 'open': {
                    const path = typeof m.path === 'string' ? m.path : '';
                    if (!OPEN_PATHS.has(path)) return { ok: false, error: 'bad_path' };
                    router.push(path);
                    return { ok: true };
                }
                default:
                    return { ok: false, error: 'unknown_op' };
            }
        };

        const onMessage = (e: MessageEvent) => {
            if (e.origin !== ANNA_ORIGIN || !isMsg(e.data)) return;
            const now = Date.now();
            opTimes.current = opTimes.current.filter((t) => now - t < 60_000);
            if (opTimes.current.length >= MAX_OPS_PER_MINUTE) return;
            opTimes.current.push(now);
            source.current = e.source as Window;
            const m = e.data;
            void handle(m).then((r) => post({ id: m.id, op: m.op, ...r }));
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [post, router, snapshot]);

    return null;
}
