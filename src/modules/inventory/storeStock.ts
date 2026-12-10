import { prisma } from '@/lib/prisma';

/**
 * Store-level stock truth for the Anna / express pay-link flow.
 *
 * Rules (founder's brief):
 *  - Stock is held per STORE outlet. A store (Vendor) has exactly one default outlet and every product belongs to one store.
 *  - Never fall back to the business account or its primary outlet. A store without an outlet is a data fault and is reported as one.
 *  - Only the store's own inventory row decides the verdict. Rows found at other outlets are reported for diagnosis, never counted.
 */

export type StockVerdict = 'ok' | 'out' | 'fault';

export interface StoreStockRow {
  productId: string;
  productName: string;
  storeId: string | null;
  storeName: string | null;
  outletId: string | null;
  quantityWanted: number;
  onHand: number;
  reserved: number;
  available: number;
  /** null = pincode not supplied, so not checked */
  servesPincode: boolean | null;
  /** stock found for this product at outlets other than the store's own; for diagnosis only */
  elsewhere: Array<{ outletId: string; available: number }>;
  verdict: StockVerdict;
  reason: string;
}

export async function checkStoreStock(
  items: Array<{ productId: string; quantity: number }>,
  pincode: string | null,
): Promise<StoreStockRow[]> {
  const ids = [...new Set(items.map((i) => i.productId))];
  if (ids.length === 0) return [];

  const products = await prisma.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, vendorId: true, vendor: { select: { id: true, businessName: true, displayName: true, defaultOutletId: true } } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const storeIds = [...new Set(products.map((p) => p.vendorId).filter((v): v is string => !!v))];

  const [inventory, areas] = await Promise.all([
    prisma.inventory.findMany({
      where: { productId: { in: ids } },
      select: { productId: true, vendorId: true, outletId: true, qtyAvailable: true, qtyReserved: true },
    }),
    pincode && storeIds.length
      ? prisma.serviceArea.findMany({ where: { vendorId: { in: storeIds }, pincode, isActive: true }, select: { vendorId: true } })
      : Promise.resolve([] as Array<{ vendorId: string }>),
  ]);
  const serving = new Set(areas.map((a) => a.vendorId));

  return items.map((item) => {
    const p = byId.get(item.productId);
    const base = {
      productId: item.productId, quantityWanted: item.quantity, onHand: 0, reserved: 0, available: 0,
      elsewhere: [] as Array<{ outletId: string; available: number }>,
    };
    if (!p) return { ...base, productName: 'Item', storeId: null, storeName: null, outletId: null, servesPincode: null, verdict: 'fault' as const, reason: 'Product not found' };
    const store = p.vendor;
    if (!p.vendorId || !store) {
      return { ...base, productName: p.name, storeId: null, storeName: null, outletId: null, servesPincode: null, verdict: 'fault' as const, reason: 'Product has no store' };
    }
    const storeName = store.displayName || store.businessName;
    const servesPincode = pincode ? serving.has(p.vendorId) : null;
    if (!store.defaultOutletId) {
      return { ...base, productName: p.name, storeId: p.vendorId, storeName, outletId: null, servesPincode, verdict: 'fault' as const, reason: `Store "${storeName}" has no outlet set (data fault, not guessed)` };
    }
    const mine = inventory.filter((r) => r.productId === item.productId);
    const own = mine.find((r) => r.outletId === store.defaultOutletId);
    const elsewhere = mine.filter((r) => r.outletId !== store.defaultOutletId).map((r) => ({ outletId: r.outletId, available: r.qtyAvailable - r.qtyReserved }));
    const onHand = own?.qtyAvailable ?? 0;
    const reserved = own?.qtyReserved ?? 0;
    const available = onHand - reserved;
    const row = { ...base, productName: p.name, storeId: p.vendorId, storeName, outletId: store.defaultOutletId, onHand, reserved, available, servesPincode, elsewhere };
    if (available >= item.quantity) return { ...row, verdict: 'ok' as const, reason: `Store "${storeName}": ${available} available, ${item.quantity} wanted` };
    const note = elsewhere.some((e) => e.available > 0) ? '; stock exists at another outlet, which is not counted' : '';
    return { ...row, verdict: 'out' as const, reason: `Store "${storeName}": on hand ${onHand}, reserved ${reserved}, ${item.quantity} wanted${note}` };
  });
}
