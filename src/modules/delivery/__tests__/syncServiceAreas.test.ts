import { describe, expect, it } from 'vitest';
import { syncVendorPincodes } from '../syncServiceAreas';

type Row = { id: string; vendorId: string; pincode: string; isActive: boolean; minOrderValue?: number | null; outletId?: string | null };

function fakeDb(rows: Row[]) {
  let n = 100;
  return {
    rows,
    db: {
      serviceArea: {
        findMany: async ({ where }: { where: { vendorId: string } }) => rows.filter((r) => r.vendorId === where.vendorId),
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          for (const id of where.id.in) rows.splice(rows.findIndex((r) => r.id === id), 1);
        },
        update: async ({ where, data }: { where: { id: string }; data: { isActive: boolean } }) => {
          Object.assign(rows.find((r) => r.id === where.id)!, data);
        },
        createMany: async ({ data }: { data: Array<{ vendorId: string; pincode: string; isActive: boolean; outletId: string | null }> }) => {
          for (const d of data) rows.push({ id: `n${n++}`, ...d });
        },
      },
    } as never,
  };
}

describe('syncVendorPincodes', () => {
  it('keeps per-pincode settings, adds new and removes missing', async () => {
    const rows: Row[] = [
      { id: 'a', vendorId: 'v', pincode: '400705', isActive: true, minOrderValue: 5000 },
      { id: 'b', vendorId: 'v', pincode: '400703', isActive: true, minOrderValue: 0 },
    ];
    const { db } = fakeDb(rows);
    const r = await syncVendorPincodes(db, 'v', [{ pincode: '400705' }, { pincode: ' 400111 ' }, { pincode: '400111' }]);
    expect(r).toEqual({ added: 1, removed: 1, kept: 1 });
    expect(rows.find((x) => x.pincode === '400705')?.minOrderValue).toBe(5000);
    expect(rows.some((x) => x.pincode === '400703')).toBe(false);
    expect(rows.filter((x) => x.pincode === '400111')).toHaveLength(1);
  });

  it('follows isActive without touching the row otherwise', async () => {
    const rows: Row[] = [{ id: 'a', vendorId: 'v', pincode: '400705', isActive: true, minOrderValue: 5000 }];
    const { db } = fakeDb(rows);
    await syncVendorPincodes(db, 'v', [{ pincode: '400705', isActive: false }]);
    expect(rows[0]).toMatchObject({ isActive: false, minOrderValue: 5000 });
  });
});
