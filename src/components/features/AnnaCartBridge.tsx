'use client';

/**
 * Lets the Anna chat pop-up (an iframe from ANNA_CHAT_URL) work on the customer's real cart.
 *
 * Anna's server never touches the cart or the database. This component runs in the customer's own browser and login and calls the same
 * CartContext the rest of the storefront uses, so a draft PO made in the chat IS the cart PO: same code, same data, same checkout.
 *
 * Inert unless a message arrives from the Anna origin. Only the actions listed in `handle` exist. The one payment action, `pay`, runs the same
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
