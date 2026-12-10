// Cheapest-supplier pick for the express pay link. A line from a Quick Order List names one supplier's product. If the same master product is
// sold by other approved suppliers that serve the customer's pincode, have stock and meet their minimum order, the cheapest unit price wins.
// Prices come from the site's own resolver, so customer price lists, schemes and slabs count. Never throws: any doubt keeps the original line.
import { prisma } from '@/lib/prisma';
import { resolveUnitPrice, type CustomerContext } from '@/modules/pricing/pricing.service';
import { FulfillmentRouterService } from '@/modules/fulfillment/fulfillmentRouter.service';
import { storeDisplayName } from '@/lib/storeDisplayName';

export interface PickLine { productId: string; quantity: number }
export interface Swap { name: string; fromSupplier: string; toSupplier: string; fromPrice: number; toPrice: number; saving: number }

const router = new FulfillmentRouterService();

async function unitPrice(productId: string, vendorId: string, quantity: number, customer: CustomerContext): Promise<number | null> {
  try {
    const r = await resolveUnitPrice({ productId, vendorId, quantity, customer });
    return (r as { excluded?: boolean }).excluded ? null : Number(r.unitPrice);
  } catch {
    return null;
  }
}

export async function pickCheapest(lines: PickLine[], customer: CustomerContext): Promise<{ lines: PickLine[]; swaps: Swap[] }> {
  try {
    const products = await prisma.product.findMany({
      where: { id: { in: lines.map((l) => l.productId) } },
      select: { id: true, name: true, vendorId: true, masterProductId: true, vendor: { select: { displayName: true, businessName: true, minOrderValue: true } } },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    const o = (customer.outletId ? await prisma.outlet.findUnique({ where: { id: customer.outletId }, select: { pincode: true, latitude: true, longitude: true } }).catch(() => null) : null);
    const delivery = { pincode: o?.pincode ?? null, lat: o?.latitude ?? null, lng: o?.longitude ?? null };
    const proposals: Array<{ idx: number; toProductId: string; toVendorId: string; toPrice: number; fromPrice: number }> = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const p = byId.get(line.productId);
      if (!p || !p.vendorId || !p.masterProductId) continue;
      const fromPrice = await unitPrice(p.id, p.vendorId, line.quantity, customer);
      if (fromPrice == null) continue;
      const rivals = await prisma.product.findMany({
        where: {
          masterProductId: p.masterProductId, id: { not: p.id }, vendorId: { not: p.vendorId }, isActive: true, approvalStatus: 'approved',
          ...(customer.outletPincode ? { vendor: { serviceAreas: { some: { pincode: customer.outletPincode, isActive: true } } } } : {}),
        },
        select: { id: true, vendorId: true },
      });
      let best: { id: string; vendorId: string; price: number } | null = null;
      for (const r of rivals) {
        if (!r.vendorId) continue;
        const price = await unitPrice(r.id, r.vendorId, line.quantity, customer);
        if (price == null || price >= (best?.price ?? fromPrice)) continue;
        if (!(await canSupply(r.vendorId, r.id, line.quantity, delivery))) continue;
        best = { id: r.id, vendorId: r.vendorId, price };
      }
      if (best) proposals.push({ idx: i, toProductId: best.id, toVendorId: best.vendorId, toPrice: best.price, fromPrice });
    }

    // Apply swaps, then undo any that leave a supplier below its minimum order value.
    let working = lines.map((l) => ({ ...l }));
    const applied = new Set(proposals.map((p) => p.idx));
    const apply = () => working.map((l, i) => (applied.has(i) ? { ...l, productId: proposals.find((p) => p.idx === i)!.toProductId } : l));
    for (let round = 0; round < 3; round++) {
      working = apply();
      const ids = [...new Set(working.map((l) => l.productId))];
      const prods = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, vendorId: true, vendor: { select: { minOrderValue: true } } } });
      const pm = new Map(prods.map((p) => [p.id, p]));
      const subtotal = new Map<string, number>();
      for (const l of working) {
        const p = pm.get(l.productId);
        if (!p?.vendorId) continue;
        const price = (await unitPrice(l.productId, p.vendorId, l.quantity, customer)) ?? 0;
        subtotal.set(p.vendorId, (subtotal.get(p.vendorId) ?? 0) + price * l.quantity);
      }
      let reverted = false;
      for (const pr of proposals) {
        if (!applied.has(pr.idx)) continue;
        const min = Number(pm.get(pr.toProductId)?.vendor?.minOrderValue ?? 0);
        if ((subtotal.get(pr.toVendorId) ?? 0) < min) { applied.delete(pr.idx); reverted = true; }
      }
      if (!reverted) break;
    }
    const final = apply();
    const swaps: Swap[] = [];
    for (const pr of proposals) {
      if (!applied.has(pr.idx)) continue;
      const from = byId.get(lines[pr.idx].productId);
      const to = await prisma.product.findUnique({ where: { id: pr.toProductId }, select: { vendor: { select: { displayName: true, businessName: true } } } });
      swaps.push({
        name: from?.name ?? '',
        fromSupplier: from?.vendor ? storeDisplayName(from.vendor) : '',
        toSupplier: to?.vendor ? storeDisplayName(to.vendor) : '',
        fromPrice: pr.fromPrice,
        toPrice: pr.toPrice,
        saving: Math.round((pr.fromPrice - pr.toPrice) * lines[pr.idx].quantity * 100) / 100,
      });
    }
    return { lines: final, swaps };
  } catch (err) {
    console.error('[Express] Cheapest pick failed, keeping the original lines:', err);
    return { lines, swaps: [] };
  }
}

/**
 * Can this supplier cover the line for this customer? Asks the same router the order engine uses to pick the warehouse (it depends on the delivery
 * address and each warehouse's stock), so this check and the order can never disagree. Only a clear "out of stock" answer returns false.
 */
async function canSupply(vendorId: string, productId: string, quantity: number, delivery: { pincode: string | null; lat: number | null; lng: number | null }): Promise<boolean> {
  try {
    await router.resolveFulfillmentOutlet({ vendorId, deliveryPincode: delivery.pincode, deliveryLat: delivery.lat, deliveryLng: delivery.lng, items: [{ productId, quantity }] });
    return true;
  } catch (err) {
    const code = (err as { code?: string; statusCode?: number } | null)?.code ?? '';
    const msg = err instanceof Error ? err.message : '';
    return !(/OUT_OF_STOCK|only \d+ units/i.test(`${code} ${msg}`));
  }
}

/**
 * Stock gate for the express pay link. A line whose supplier cannot cover the quantity is moved to the cheapest approved supplier of the same
 * master product that serves the pincode and has the stock; if there is none the line is dropped and its name is reported, so one empty shelf
 * never blocks the rest of the customer's order. Never throws: any doubt keeps the line (the order engine still checks stock when it builds the draft).
 */
export async function settleStock(lines: PickLine[], customer: CustomerContext): Promise<{ lines: PickLine[]; unavailable: string[] }> {
  const kept: PickLine[] = [];
  const unavailable: string[] = [];
  const o = (customer.outletId ? await prisma.outlet.findUnique({ where: { id: customer.outletId }, select: { pincode: true, latitude: true, longitude: true } }).catch(() => null) : null);
  const delivery = { pincode: o?.pincode ?? null, lat: o?.latitude ?? null, lng: o?.longitude ?? null };
  for (const line of lines) {
    try {
      const p = await prisma.product.findUnique({ where: { id: line.productId }, select: { id: true, name: true, vendorId: true, masterProductId: true } });
      if (!p || !p.vendorId) { kept.push(line); continue; }
      if (await canSupply(p.vendorId, p.id, line.quantity, delivery)) { kept.push(line); continue; }

      let best: { id: string; price: number } | null = null;
      if (p.masterProductId) {
        const rivals = await prisma.product.findMany({
          where: {
            masterProductId: p.masterProductId, id: { not: p.id }, vendorId: { not: p.vendorId }, isActive: true, approvalStatus: 'approved',
            ...(customer.outletPincode ? { vendor: { serviceAreas: { some: { pincode: customer.outletPincode, isActive: true } } } } : {}),
          },
          select: { id: true, vendorId: true },
        });
        for (const r of rivals) {
          if (!r.vendorId) continue;
          const price = await unitPrice(r.id, r.vendorId, line.quantity, customer);
          if (price == null || price >= (best?.price ?? Infinity)) continue;
          if (!(await canSupply(r.vendorId, r.id, line.quantity, delivery))) continue;
          best = { id: r.id, price };
        }
      }
      if (best) kept.push({ ...line, productId: best.id });
      else unavailable.push(p.name);
    } catch (err) {
      console.error('[Express] Stock check failed, keeping the line:', err);
      kept.push(line);
    }
  }
  return { lines: kept, unavailable };
}
