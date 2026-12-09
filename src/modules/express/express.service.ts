// Express pay link: lets Anna (or a salesperson, or an employee sharing with the owner) turn a list of products into draft POs and a
// single-use pay link. Orders are priced and checked by OrderService; nothing is reserved or notified until the payer taps Pay.
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { storeDisplayName } from '@/lib/storeDisplayName';
import { Errors } from '@/middleware/errorHandler';
import { phoneLookupVariants } from '@/lib/phone';
import { loadActiveContext } from '@/lib/activeContext';
import { loadNextDeliveryDate } from '@/modules/delivery/loadNextDeliveryDate';
import { toLocalYmd } from '@/modules/delivery/nextDeliveryDate';
import { orderService, type OrderContext } from '@/modules/order/order.service';
import { pickCheapest, type Swap } from '@/modules/express/cheapest';
import { PaymentService } from '@/modules/payment/payment.service';

const TTL_SECONDS = 24 * 60 * 60;
const KEY = (token: string) => `expresspay:${token}`;
const DRAFTS = (userId: string) => `expresspay:drafts:${userId}`;
// Kept after the pay link itself has expired, so the customer can tap Re-order on the dead link and get a fresh one for the same items.
const RENEW = (token: string) => `expresspay:renew:${token}`;
const RENEW_TTL_SECONDS = 7 * 24 * 60 * 60;
const paymentService = new PaymentService();

export interface ExpressLineInput { productId: string; quantity: number }

interface ExpressRecord {
  userId: string;
  ctx: OrderContext;
  orderIds: string[];
  status: 'open' | 'paid';
  createdAt: string;
}

interface RenewRecord {
  userId: string;
  lines: ExpressLineInput[];
  paid: boolean;
  renewedTo?: string;
}

export interface ExpressLinkView {
  token: string;
  swaps?: Swap[];
  status: 'open' | 'paid';
  customer: string;
  total: number;
  orders: Array<{
    orderId: string;
    orderNumber: string;
    vendor: string;
    subtotal: number;
    total: number;
    deliveryDate: string | null;
    lines: Array<{ productId: string; name: string; packSize: string | null; quantity: number; unitPrice: number; lineTotal: number }>;
  }>;
}

async function readRecord(token: string): Promise<ExpressRecord> {
  const raw = await redis.get(KEY(token));
  if (!raw) throw Errors.notFound('Pay link (it may have expired)');
  return JSON.parse(raw) as ExpressRecord;
}

async function view(token: string, rec: ExpressRecord): Promise<ExpressLinkView> {
  const orders = await prisma.order.findMany({
    where: { id: { in: rec.orderIds }, userId: rec.userId },
    include: { items: true, vendor: { select: { displayName: true, businessName: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const user = await prisma.user.findUnique({ where: { id: rec.userId }, select: { businessName: true, fullName: true } });
  return {
    token,
    status: rec.status,
    customer: user?.businessName || user?.fullName || '',
    total: orders.reduce((s, o) => s + Number(o.totalAmount), 0),
    orders: orders.map((o) => ({
      orderId: o.id,
      orderNumber: o.orderNumber,
      vendor: storeDisplayName(o.vendor),
      subtotal: Number(o.subtotal),
      total: Number(o.totalAmount),
      deliveryDate: o.deliveryDate ? o.deliveryDate.toISOString().slice(0, 10) : null,
      lines: o.items.map((i) => ({
        productId: i.productId,
        name: i.productName,
        packSize: i.packSize ?? null,
        quantity: i.quantity,
        unitPrice: Number(i.unitPrice),
        lineTotal: Number(i.totalPrice),
      })),
    })),
  };
}

export class ExpressService {
  /** Create draft POs (one per vendor) for the customer who owns `mobile` and return a single-use pay link token. */
  async createLink(input: { mobile: string; lines: ExpressLineInput[] }): Promise<ExpressLinkView> {
    const variants = phoneLookupVariants(input.mobile);
    if (variants.length === 0) throw Errors.badRequest('Invalid mobile number');
    const user = await prisma.user.findFirst({ where: { phone: { in: variants } }, select: { id: true } });
    if (!user) throw Errors.notFound('Customer account for this mobile');
    return this.createLinkForUser(user.id, input.lines);
  }

  private async createLinkForUser(userId: string, lines: ExpressLineInput[]): Promise<ExpressLinkView> {
    const active = await loadActiveContext(userId, null, null);
    if (!active || !active.activeOutletId) throw Errors.badRequest('Customer has no saved delivery address');
    await this.clearOpenDrafts(userId);
    const ctx: OrderContext = { userId, businessAccountId: active.activeBusinessAccountId, outletId: active.activeOutletId };

    const requested = new Map<string, number>();
    for (const l of lines) {
      if (l.quantity > 0) requested.set(l.productId, (requested.get(l.productId) ?? 0) + Math.floor(l.quantity));
    }
    if (requested.size === 0) throw Errors.badRequest('No items to order');

    const outletRow = await prisma.outlet.findUnique({ where: { id: ctx.outletId }, select: { pincode: true, city: true, state: true } });
    // Cheapest supplier per product (same master product, serves this pincode, in stock, supplier minimum still met).
    const picked = await pickCheapest(
      [...requested].map(([productId, quantity]) => ({ productId, quantity })),
      { userId, businessAccountId: ctx.businessAccountId, outletId: ctx.outletId, outletPincode: outletRow?.pincode ?? null, outletCity: outletRow?.city ?? null, outletState: outletRow?.state ?? null, tags: [] },
    );
    const wanted = new Map<string, number>();
    for (const l of picked.lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.quantity);

    const products = await prisma.product.findMany({
      where: { id: { in: [...wanted.keys()] } },
      select: { id: true, vendorId: true },
    });
    if (products.length !== wanted.size) throw Errors.badRequest('Some products are no longer available');

    const outlet = outletRow;
    const byVendor = new Map<string, Array<{ productId: string; quantity: number }>>();
    for (const p of products) {
      if (!p.vendorId) throw Errors.badRequest('A product has no supplier');
      const arr = byVendor.get(p.vendorId) ?? [];
      arr.push({ productId: p.id, quantity: wanted.get(p.id) ?? 0 });
      byVendor.set(p.vendorId, arr);
    }

    const vendorOrders = [];
    for (const [vendorId, items] of byVendor) {
      const next = outlet?.pincode ? await loadNextDeliveryDate({ vendorId, pincode: outlet.pincode }) : null;
      vendorOrders.push({
        vendorId,
        items,
        deliveryMode: 'supplier_delivery' as const,
        deliveryDate: next ? toLocalYmd(next) : null,
      });
    }

    const created = await orderService.create(ctx, { vendorOrders, paymentMethod: 'online', saveDraft: true });
    const token = crypto.randomBytes(24).toString('base64url');
    const rec: ExpressRecord = {
      userId,
      ctx,
      orderIds: created.orders.map((o) => o.id),
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    await redis.set(KEY(token), JSON.stringify(rec), 'EX', TTL_SECONDS);
    await redis.sadd(DRAFTS(userId), ...rec.orderIds);
    await redis.expire(DRAFTS(userId), 7 * 24 * 60 * 60);
    const renew: RenewRecord = { userId, lines: [...requested].map(([productId, quantity]) => ({ productId, quantity })), paid: false };
    await redis.set(RENEW(token), JSON.stringify(renew), 'EX', RENEW_TTL_SECONDS);
    return { ...(await view(token, rec)), swaps: picked.swaps };
  }

  /**
   * Re-order from an expired pay link: same items, priced and stock-checked afresh, new draft POs, new single-use link.
   * A link that is still live (or was already renewed) returns its live token; a paid one is refused.
   */
  async renew(token: string): Promise<{ token: string }> {
    const live = await redis.get(KEY(token));
    if (live) {
      if ((JSON.parse(live) as ExpressRecord).status === 'paid') throw Errors.badRequest('This order is already paid. Thank you.');
      return { token };
    }
    const raw = await redis.get(RENEW(token));
    if (!raw) throw Errors.notFound('Order to re-order');
    const prev = JSON.parse(raw) as RenewRecord;
    if (prev.paid) throw Errors.badRequest('This order is already paid. Thank you.');
    if (prev.renewedTo) {
      const next = await redis.get(KEY(prev.renewedTo));
      if (next && (JSON.parse(next) as ExpressRecord).status === 'open') return { token: prev.renewedTo };
    }
    const fresh = await this.createLinkForUser(prev.userId, prev.lines);
    prev.renewedTo = fresh.token;
    await redis.set(RENEW(token), JSON.stringify(prev), 'EX', RENEW_TTL_SECONDS);
    return { token: fresh.token };
  }

  /** A new link replaces the customer's earlier unpaid express drafts, so abandoned links do not pile up in their order list. Paid orders are never touched. */
  private async clearOpenDrafts(userId: string) {
    const ids = await redis.smembers(DRAFTS(userId));
    for (const id of ids) {
      try {
        const stillDraft = await prisma.order.findFirst({ where: { id, userId, status: 'draft' }, select: { id: true } });
        if (stillDraft) await orderService.delete(id, userId);
      } catch (err) {
        console.error('[Express] Could not clear an old draft:', err);
      }
    }
    await redis.del(DRAFTS(userId));
  }

  async preview(token: string): Promise<ExpressLinkView> {
    return view(token, await readRecord(token));
  }

  /** Submit the drafts (checks stock, MOV, cutoff; reserves; notifies the supplier) and open the Razorpay order. Safe to call again. */
  async startPayment(token: string) {
    const rec = await readRecord(token);
    if (rec.status === 'paid') throw Errors.badRequest('This pay link has already been paid');
    const orders = await prisma.order.findMany({ where: { id: { in: rec.orderIds }, userId: rec.userId }, select: { id: true, status: true } });
    if (orders.length !== rec.orderIds.length) throw Errors.notFound('Order');
    for (const o of orders) {
      if (o.status === 'draft') await orderService.submitDraft(o.id, rec.ctx, 'online');
    }
    const result = await paymentService.initiate(rec.orderIds, rec.userId);
    return result;
  }

  async confirmPayment(token: string, razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string) {
    const rec = await readRecord(token);
    const linked = await prisma.payment.count({ where: { razorpayOrderId, orderId: { in: rec.orderIds } } });
    if (linked !== rec.orderIds.length) throw Errors.forbidden('This payment does not belong to this pay link');
    const result = await paymentService.verify(razorpayOrderId, razorpayPaymentId, razorpaySignature, rec.userId);
    rec.status = 'paid';
    await redis.set(KEY(token), JSON.stringify(rec), 'EX', TTL_SECONDS);
    const renewRaw = await redis.get(RENEW(token));
    if (renewRaw) {
      const renew = JSON.parse(renewRaw) as RenewRecord;
      renew.paid = true;
      await redis.set(RENEW(token), JSON.stringify(renew), 'EX', RENEW_TTL_SECONDS);
    }
    return result;
  }
}

export interface ExpressListLine {
  productId: string;
  vendorId: string;
  vendor: string;
  name: string;
  packSize: string | null;
  quantity: number;
  unitPrice: number | null;
  inStock: boolean;
}
export interface ExpressList { listId: string; name: string; lines: ExpressListLine[] }

/** The customer's Quick Order Lists (multi-vendor, with default quantities) for Anna to turn into a PO. Read only. */
export async function readCustomerLists(mobile: string): Promise<ExpressList[]> {
  const variants = phoneLookupVariants(mobile);
  if (variants.length === 0) throw Errors.badRequest('Invalid mobile number');
  const user = await prisma.user.findFirst({ where: { phone: { in: variants } }, select: { id: true } });
  if (!user) throw Errors.notFound('Customer account for this mobile');
  const active = await loadActiveContext(user.id, null, null);
  if (!active) throw Errors.badRequest('Customer has no active business account');
  const lists = await prisma.quickOrderList.findMany({
    where: { businessAccountId: active.activeBusinessAccountId },
    orderBy: { updatedAt: 'desc' },
    include: {
      items: {
        orderBy: { sortOrder: 'asc' },
        include: {
          product: { select: { id: true, name: true, packSize: true, basePrice: true, isActive: true } },
          vendor: { select: { id: true, displayName: true, businessName: true } },
        },
      },
    },
  });
  return lists.map((l) => ({
    listId: l.id,
    name: l.name,
    lines: l.items
      .filter((i) => i.product.isActive && i.defaultQty > 0)
      .map((i) => ({
        productId: i.productId,
        vendorId: i.vendorId,
        vendor: storeDisplayName(i.vendor),
        name: i.product.name,
        packSize: i.product.packSize ?? null,
        quantity: i.defaultQty,
        unitPrice: i.product.basePrice == null ? null : Number(i.product.basePrice),
        inStock: true,
      })),
  }));
}
