/**
 * Minimum order value that applies to an order: the pincode's own value when the supplier set
 * one for that pincode, otherwise the supplier-wide value. Cart, checkout and order creation
 * all go through this so a customer never sees one number and is held to another.
 */

import { prisma } from '@/lib/prisma';

export function effectiveMov(supplierMov: number, pincodeMov: number | null | undefined): number {
  if (pincodeMov === null || pincodeMov === undefined || Number.isNaN(pincodeMov)) return supplierMov;
  return Math.max(0, pincodeMov);
}

type MovRow = { vendorId: string; minOrderValue: unknown };

/** Picks one value per vendor. If duplicate rows exist for a pincode, a row with a value wins. */
export function pickPincodeMovByVendor(rows: readonly MovRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.minOrderValue === null || r.minOrderValue === undefined) continue;
    if (!out.has(r.vendorId)) out.set(r.vendorId, Number(r.minOrderValue));
  }
  return out;
}

/** Per-pincode overrides for the given vendors. Vendors without an override are absent. */
export async function loadPincodeMovByVendor(
  vendorIds: readonly string[],
  pincode: string | null | undefined,
): Promise<Map<string, number>> {
  if (!pincode || vendorIds.length === 0) return new Map();
  const rows = await prisma.serviceArea.findMany({
    where: { vendorId: { in: [...vendorIds] }, pincode, isActive: true, minOrderValue: { not: null } },
    select: { vendorId: true, minOrderValue: true },
  });
  return pickPincodeMovByVendor(rows);
}

export { meetsMov } from './movCheck';
