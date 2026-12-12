// POST /api/v1/cart/pay-link — the signed-in customer's own site cart becomes draft POs and a single-use pay token (Anna's site-cart card, Pay Now).
// PROTECTED: the visitor's own session decides whose cart it is, so no mobile, secret or token is ever handed to the browser or to Anna.
// Success: { token, total, cartTotal, orders: [orderNumber], unavailable: [name], paidProductIds, differs }. Failures carry a stable code in error.code.
import { NextResponse } from 'next/server';
import { withAuth } from '@/middleware/auth';
import { requireStorefrontAccess } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';
import { CartService, resolveCartContext } from '@/modules/cart/cart.service';
import { effectiveCustomerUserId } from '@/lib/resolveCustomerImpersonation';
import { prisma } from '@/lib/prisma';
import { ExpressService } from '@/modules/express/express.service';

const cartService = new CartService();
const express = new ExpressService();

function fail(code: string, message: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error: { code, message, ...extra } }, { status });
}

export const POST = withAuth(async (_req, ctx) => {
  try {
    requireStorefrontAccess(ctx, 'storefront.order');
    const { allowed } = await checkRateLimit(`cart-pay-link:${effectiveCustomerUserId(ctx)}`, 10, 60000);
    if (!allowed) return fail('RATE_LIMITED', 'Too many attempts. Please wait a minute.', 429);

    let cartCtx;
    try {
      cartCtx = await resolveCartContext(ctx);
    } catch {
      return fail('needs_address', 'Add a delivery address to pay.');
    }
    const cart = await cartService.getCart(cartCtx);
    const groups = cart.vendorGroups ?? [];
    const lines = groups.flatMap((g) => g.items.filter((i) => Number(i.unitPrice) > 0).map((i) => ({ productId: i.productId, quantity: i.quantity })));
    if (lines.length === 0) return fail('cart_empty', 'Your cart is empty.');

    const short = groups.find((g) => !g.meetsMov);
    if (short) {
      const need = Math.max(0, Number(short.vendor.minOrderValue) - short.subtotal);
      return fail('min_order', `Add Rs ${Math.ceil(need)} more to meet ${short.vendor.displayName || short.vendor.businessName}'s minimum order.`, 400, { vendor: short.vendor.displayName || short.vendor.businessName, shortBy: Math.ceil(need) });
    }

    const link = await express.createLinkForCart({ userId: cartCtx.userId, businessAccountId: cartCtx.businessAccountId, outletId: cartCtx.outletId }, lines);
    if (link.orders.length === 0) {
      return fail('out_of_stock', 'None of these items is in stock today.', 409, { unavailable: link.unavailable ?? [] });
    }
    const placed = await prisma.orderItem.findMany({ where: { order: { orderNumber: { in: link.orders.map((o) => o.orderNumber) } } }, select: { productId: true } });
    const cartTotal = Number(cart.total);
    return NextResponse.json({
      success: true,
      data: {
        token: link.token,
        total: link.total,
        cartTotal,
        orders: link.orders.map((o) => o.orderNumber),
        unavailable: link.unavailable ?? [],
        paidProductIds: [...new Set(placed.map((p) => p.productId))],
        differs: Math.abs(link.total - cartTotal) > 1 || (link.unavailable ?? []).length > 0,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
});
