import type { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, 'serviceArea'>;

export interface IncomingPincode {
  pincode: string;
  isActive?: boolean;
}

/**
 * Brings a vendor's pincode list in line with an incoming list WITHOUT wiping the settings that
 * live on each row (per-pincode MOV, cut-off, delivery days, rider, message).
 *  - pincodes already present keep their row; only isActive follows the incoming value
 *  - pincodes missing from the incoming list are deleted
 *  - new pincodes are created with defaults
 * Rows are matched by pincode, so duplicate rows for a pincode are all kept or all removed together.
 */
export async function syncVendorPincodes(
  db: Db,
  vendorId: string,
  incoming: IncomingPincode[],
  newRowOutletId: string | null = null,
): Promise<{ added: number; removed: number; kept: number }> {
  const wanted = new Map<string, boolean>();
  for (const sa of incoming) {
    const pin = sa.pincode.trim();
    if (pin) wanted.set(pin, sa.isActive !== false);
  }

  const existing = await db.serviceArea.findMany({
    where: { vendorId },
    select: { id: true, pincode: true, isActive: true },
  });
  const have = new Set(existing.map((r) => r.pincode));

  const removeIds = existing.filter((r) => !wanted.has(r.pincode)).map((r) => r.id);
  if (removeIds.length > 0) await db.serviceArea.deleteMany({ where: { id: { in: removeIds } } });

  for (const r of existing) {
    const active = wanted.get(r.pincode);
    if (active !== undefined && active !== r.isActive) {
      await db.serviceArea.update({ where: { id: r.id }, data: { isActive: active } });
    }
  }

  const toAdd = [...wanted.keys()].filter((p) => !have.has(p));
  if (toAdd.length > 0) {
    await db.serviceArea.createMany({
      data: toAdd.map((pincode) => ({
        vendorId,
        outletId: newRowOutletId,
        pincode,
        isActive: wanted.get(pincode) !== false,
      })),
    });
  }
  return { added: toAdd.length, removed: removeIds.length, kept: existing.length - removeIds.length };
}
