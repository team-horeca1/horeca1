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
import { checkStoreStock } from '@/modules/inventory/storeStock';
import { pickCheapest, settleStock, type Swap, type Unavailable } from '@/modules/express/cheapest';
import { PaymentService } from '@/modules/payment/payment.service';

const TTL_SECONDS = 24 * 60 * 60;
const KEY = (token: string) => `expresspay:${token}`;
const DRAFTS = (userId: string) => `expresspay:drafts:${userId}`;
const TOKENS = (userId: string) => `expresspay:tokens:${userId}`;
const paymentService = new PaymentService();

export interface ExpressLineInput { productId: string; quantity: number }

interface ExpressRecord {
  userId: string;
  ctx: OrderContext;
  orderIds: string[];
  status: 'open' | 'paid';
  /** 'cart' = built from the customer's own site cart; absent or 'daily' = the WhatsApp daily order. */
  kind?: 'daily' | 'cart';
  createdAt: string;
}

export interface ExpressLinkView {
  token: string;
  swaps?: Swap[];
  /** Items left off because no supplier that serves the customer has stock today. */
  unavailable?: string[];
  /** Why each item was left off: store, outlet and quantities seen. */
  unavailableDetail?: Unavailable[];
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

    const active = await loadActiveContext(user.id, null, null);
    if (!active || !active.activeOutletId) throw Errors.badRequest('Customer has no saved delivery address');
    await this.clearOpenDrafts(user.id, 'daily');
    const ctx: OrderContext = { userId: user.id, businessAccountId: active.activeBusinessAccountId, outletId: active.activeOutletId };

    const requested = new Map<string, number>();
    for (const l of input.lines) {
      if (l.quantity > 0) requested.set(l.productId, (requested.get(l.productId) ?? 0) + Math.floor(l.quantity));
    }
    if (requested.size === 0) throw Errors.badRequest('No items to order');

    const { created, swaps, unavailable, unavailableDetail } = await this.buildDrafts(user.id, ctx, requested);
    const token = crypto.randomBytes(24).toString('base64url');
    const rec: ExpressRecord = {
      userId: user.id,
      ctx,
      orderIds: created.orders.map((o) => o.id),
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    await redis.set(KEY(token), JSON.stringify(rec), 'EX', TTL_SECONDS);
    if (rec.orderIds.length) {
      await redis.sadd(DRAFTS(user.id), ...rec.orderIds);
      await redis.expire(DRAFTS(user.id), 7 * 24 * 60 * 60);
    }
    await redis.sadd(TOKENS(user.id), token);
    await redis.expire(TOKENS(user.id), TTL_SECONDS);
    return { ...(await view(token, rec)), swaps, unavailable, unavailableDetail };
  }


  /**
   * Pay link for a signed-in customer's own site cart (Anna's site-cart card). The cart owner is known from the login, so no mobile or secret is
   * involved. The suppliers the customer chose are kept (no cheapest swap) so the POs match the cart; lines with no stock are left off and reported.
   * Earlier unpaid links and drafts of this customer are replaced.
   */
  async createLinkForCart(ctx: OrderContext, lines: ExpressLineInput[]): Promise<ExpressLinkView> {
    const requested = new Map<string, number>();
    for (const l of lines) {
      if (l.quantity > 0) requested.set(l.productId, (requested.get(l.productId) ?? 0) + Math.floor(l.quantity));
    }
    if (requested.size === 0) throw Errors.badRequest('No items to order');
    await this.clearOpenDrafts(ctx.userId, 'cart');
    const { created, unavailable, unavailableDetail } = await this.buildDrafts(ctx.userId, ctx, requested, { keepSuppliers: true });
    const token = crypto.randomBytes(24).toString('base64url');
    const rec: ExpressRecord = { userId: ctx.userId, ctx, orderIds: created.orders.map((o) => o.id), status: 'open', kind: 'cart', createdAt: new Date().toISOString() };
    await redis.set(KEY(token), JSON.stringify(rec), 'EX', TTL_SECONDS);
    if (rec.orderIds.length) {
      await redis.sadd(DRAFTS(ctx.userId), ...rec.orderIds);
      await redis.expire(DRAFTS(ctx.userId), 7 * 24 * 60 * 60);
    }
    await redis.sadd(TOKENS(ctx.userId), token);
    await redis.expire(TOKENS(ctx.userId), TTL_SECONDS);
    return { ...(await view(token, rec)), unavailable, unavailableDetail };
  }

  /** Read-only: what the stock check sees for these products, for the customer who owns `mobile` (their delivery pincode). Store, outlet, quantities, verdict. */
  async stockCheck(input: { mobile: string; lines: ExpressLineInput[] }) {
    const variants = phoneLookupVariants(input.mobile);
    if (variants.length === 0) throw Errors.badRequest('Invalid mobile number');
    const user = await prisma.user.findFirst({ where: { phone: { in: variants } }, select: { id: true } });
    if (!user) throw Errors.notFound('Customer account for this mobile');
    const active = await loadActiveContext(user.id, null, null);
    const outlet = active?.activeOutletId ? await prisma.outlet.findUnique({ where: { id: active.activeOutletId }, select: { pincode: true } }) : null;
    const pincode = outlet?.pincode ?? null;
    const rows = await checkStoreStock(input.lines.filter((l) => l.quantity > 0).map((l) => ({ productId: l.productId, quantity: Math.floor(l.quantity) })), pincode);
    return { pincode, checkedAt: new Date().toISOString(), rows };
  }

  /** Price and store draft POs (one per supplier) for these products: cheapest supplier per product, real prices and bulk slabs from OrderService. */
  private async buildDrafts(userId: string, ctx: OrderContext, requested: Map<string, number>, opts: { keepSuppliers?: boolean } = {}) {
    const outletRow = await prisma.outlet.findUnique({ where: { id: ctx.outletId }, select: { pincode: true, city: true, state: true } });
    // Cheapest supplier per product (same master product, serves this pincode, in stock, supplier minimum still met).
    // A site cart keeps the suppliers the customer chose (keepSuppliers); a WhatsApp daily list takes the cheapest supplier.
    const requestedLines = [...requested].map(([productId, quantity]) => ({ productId, quantity }));
    const picked = opts.keepSuppliers
      ? { lines: requestedLines, swaps: [] as Swap[] }
      : await pickCheapest(
          requestedLines,
          { userId: userId, businessAccountId: ctx.businessAccountId, outletId: ctx.outletId, outletPincode: outletRow?.pincode ?? null, outletCity: outletRow?.city ?? null, outletState: outletRow?.state ?? null, tags: [] },
        );
    const customer = { userId: userId, businessAccountId: ctx.businessAccountId, outletId: ctx.outletId, outletPincode: outletRow?.pincode ?? null, outletCity: outletRow?.city ?? null, outletState: outletRow?.state ?? null, tags: [] };
    const settled = await settleStock(picked.lines, customer, { allowSwap: !opts.keepSuppliers });
    const wanted = new Map<string, number>();
    for (const l of settled.lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.quantity);
    if (wanted.size === 0) return { created: { orders: [] as Array<{ id: string }> }, swaps: picked.swaps, unavailable: settled.unavailable, unavailableDetail: settled.detail };

    const products = await prisma.product.findMany({
      where: { id: { in: [...wanted.keys()] } },
      select: { id: true, vendorId: true, name: true },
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

    const detail = [...settled.detail];
    const names = new Map(products.map((p) => [p.id, p.name]));
    // Safety net: if the order engine still refuses a line the store check passed, drop that line, say why, and build the rest. One line never fails the order.
    for (let attempt = 0; ; attempt++) {
      const vendorOrders = [];
      for (const [vendorId, items] of byVendor) {
        if (items.length === 0) continue;
        const next = outlet?.pincode ? await loadNextDeliveryDate({ vendorId, pincode: outlet.pincode }) : null;
        vendorOrders.push({ vendorId, items, deliveryMode: 'supplier_delivery' as const, deliveryDate: next ? toLocalYmd(next) : null });
      }
      if (vendorOrders.length === 0) return { created: { orders: [] as Array<{ id: string }> }, swaps: picked.swaps, unavailable: detail.map((d) => d.name), unavailableDetail: detail };
      try {
        const created = await orderService.create(ctx, { vendorOrders, paymentMethod: 'online', saveDraft: true });
        return { created, swaps: picked.swaps, unavailable: detail.map((d) => d.name), unavailableDetail: detail };
      } catch (err) {
        const code = (err as { code?: string } | null)?.code;
        const msg = err instanceof Error ? err.message : '';
        const hit = code === 'OUT_OF_STOCK' && attempt < 8 ? [...names].find(([, n]) => msg.startsWith(n)) : undefined;
        if (!hit) throw err;
        for (const [vendorId, items] of byVendor) byVendor.set(vendorId, items.filter((i) => i.productId !== hit[0]));
        detail.push({ name: hit[1], store: null, outletId: null, reason: `Order engine: ${msg}` });
      }
    }
  }


  /**
   * Change the products on an open pay link and keep the SAME link: the draft POs are rebuilt (real prices, bulk slabs, cheapest supplier) and
   * the token now points at them. Zero lines empties the order. A paid link is never changed.
   */
  async updateLink(token: string, lines: ExpressLineInput[]): Promise<ExpressLinkView> {
    const rec = await readRecord(token);
    if (rec.status !== 'open') throw Errors.badRequest('This pay link has already been paid');
    for (const id of rec.orderIds) {
      try {
        const stillDraft = await prisma.order.findFirst({ where: { id, userId: rec.userId, status: 'draft' }, select: { id: true } });
        if (stillDraft) await orderService.delete(id, rec.userId);
      } catch (err) {
        console.error('[Express] Could not clear a draft while changing a link:', err);
      }
    }
    if (rec.orderIds.length) await redis.srem(DRAFTS(rec.userId), ...rec.orderIds);
    const requested = new Map<string, number>();
    for (const l of lines) {
      if (l.quantity > 0) requested.set(l.productId, (requested.get(l.productId) ?? 0) + Math.floor(l.quantity));
    }
    let swaps: Swap[] = [];
    let unavailable: string[] = [];
    let unavailableDetail: Unavailable[] = [];
    if (requested.size === 0) {
      rec.orderIds = [];
    } else {
      const built = await this.buildDrafts(rec.userId, rec.ctx, requested);
      rec.orderIds = built.created.orders.map((o) => o.id);
      swaps = built.swaps;
      unavailable = built.unavailable;
      unavailableDetail = built.unavailableDetail;
      await redis.sadd(DRAFTS(rec.userId), ...rec.orderIds);
      await redis.expire(DRAFTS(rec.userId), 7 * 24 * 60 * 60);
    }
    const left = await redis.ttl(KEY(token));
    await redis.set(KEY(token), JSON.stringify(rec), 'EX', left > 0 ? left : TTL_SECONDS);
    return { ...(await view(token, rec)), swaps, unavailable, unavailableDetail };
  }

  /** A new link replaces the customer's earlier unpaid express drafts, so abandoned links do not pile up in their order list. Paid orders are never touched. */
  /**
   * Replaces this customer's older unpaid pay links of ONE kind, with their drafts. The daily WhatsApp order and the customer's own site cart are
   * separate orders: building one must never wipe the other. A paid link is kept. Links made before kinds existed count as daily.
   */
  private async clearOpenDrafts(userId: string, kind: 'daily' | 'cart') {
    const drop: string[] = [];
    for (const t of await redis.smembers(TOKENS(userId))) {
      const raw = await redis.get(KEY(t));
      if (!raw) { await redis.srem(TOKENS(userId), t); continue; }
      const rec = JSON.parse(raw) as ExpressRecord;
      if (rec.status !== 'open' || (rec.kind ?? 'daily') !== kind) continue;
      await redis.del(KEY(t));
      await redis.srem(TOKENS(userId), t);
      drop.push(...rec.orderIds);
    }
    for (const id of drop) {
      try {
        const stillDraft = await prisma.order.findFirst({ where: { id, userId, status: 'draft' }, select: { id: true } });
        if (stillDraft) await orderService.delete(id, userId);
      } catch (err) {
        console.error('[Express] Could not clear an old draft:', err);
      }
      await redis.srem(DRAFTS(userId), id);
    }
  }

  async preview(token: string): Promise<ExpressLinkView> {
    const rec = await readRecord(token);
    const v = await view(token, rec);
    // Links made before old links were removed can outlive their deleted drafts: treat those as gone, never show an empty order.
    if (rec.status === 'open' && v.orders.length < rec.orderIds.length) throw Errors.notFound('Pay link (it may have expired)');
    return v;
  }

  /** Submit the drafts (checks stock, MOV, cutoff; reserves; notifies the supplier) and open the Razorpay order. Safe to call again. */
  async startPayment(token: string) {
    const rec = await readRecord(token);
    if (rec.status === 'paid') throw Errors.badRequest('This pay link has already been paid');
    const orders = await prisma.order.findMany({ where: { id: { in: rec.orderIds }, userId: rec.userId }, select: { id: true, status: true } });
    if (orders.length !== rec.orderIds.length) throw Errors.notFound('Order');
    for (const o of orders) {
      if (o.status === 'draft') await orderService.submitDraft(o.id, rec.ctx, 'online', undefined, { source: 'express' });
    }
    const result = await paymentService.initiate(rec.orderIds, rec.userId);
    return result;
  }

  /**
   * The customer closed Razorpay or the payment failed in the browser. Parks the link's unpaid submitted POs as abandoned
   * (stock released, hidden from the supplier's list) so nothing unpaid sits with a supplier. Tapping Pay Now again resumes them.
   */
  async abandonPayment(token: string, razorpayOrderId: string) {
    const rec = await readRecord(token);
    if (rec.status === 'paid') return { processed: false, alreadyPaid: true };
    const payments = await prisma.payment.findMany({ where: { razorpayOrderId }, select: { orderId: true } });
    if (payments.length === 0 || payments.some((p) => !rec.orderIds.includes(p.orderId))) {
      throw Errors.forbidden('This payment does not belong to this pay link');
    }
    return paymentService.failUnpaidCheckout(razorpayOrderId, 'Payment cancelled by customer');
  }

  async confirmPayment(token: string, razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string) {
    const rec = await readRecord(token);
    const linked = await prisma.payment.count({ where: { razorpayOrderId, orderId: { in: rec.orderIds } } });
    if (linked !== rec.orderIds.length) throw Errors.forbidden('This payment does not belong to this pay link');
    const result = await paymentService.verify(razorpayOrderId, razorpayPaymentId, razorpaySignature, rec.userId);
    rec.status = 'paid';
    await redis.set(KEY(token), JSON.stringify(rec), 'EX', TTL_SECONDS);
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
