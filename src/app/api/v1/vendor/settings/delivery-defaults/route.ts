// GET /api/v1/vendor/settings/delivery-defaults — supplier delivery defaults
// PUT /api/v1/vendor/settings/delivery-defaults — save them (and optionally apply to all pincodes)

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { vendorOnly } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { resolveVendorOutletContext } from '@/lib/resolveVendorOutletContext';
import { requirePermission } from '@/lib/permissions/engine';
import { parseDeliveryDefaults } from '@/modules/delivery/deliveryDefaults';

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM');

const putSchema = z.object({
  days: z.object({
    mon: z.boolean(), tue: z.boolean(), wed: z.boolean(), thu: z.boolean(),
    fri: z.boolean(), sat: z.boolean(), sun: z.boolean(),
  }),
  cutoffTime: hhmm,
  sameDay: z.boolean(),
  sameDayCutoffTime: hhmm.nullable(),
  /** Overwrite days and cut-off on every existing pincode row too. Default false. */
  applyToAllPincodes: z.boolean().optional(),
});

export const GET = vendorOnly(async (req: NextRequest, ctx) => {
  try {
    const outletCtx = await resolveVendorOutletContext(ctx, req);
    requirePermission(ctx, 'settings.view');
    const vendor = await prisma.vendor.findUnique({
      where: { id: outletCtx.vendorId },
      select: { deliveryDefaults: true },
    });
    return NextResponse.json({ success: true, data: parseDeliveryDefaults(vendor?.deliveryDefaults) });
  } catch (error) {
    return errorResponse(error);
  }
});

export const PUT = vendorOnly(async (req: NextRequest, ctx) => {
  try {
    const outletCtx = await resolveVendorOutletContext(ctx, req);
    requirePermission(ctx, 'settings.edit');
    const { applyToAllPincodes, ...defaults } = putSchema.parse(await req.json());

    await prisma.vendor.update({
      where: { id: outletCtx.vendorId },
      data: { deliveryDefaults: defaults },
    });

    let updated = 0;
    if (applyToAllPincodes) {
      const res = await prisma.serviceArea.updateMany({
        where: { vendorId: outletCtx.vendorId },
        data: {
          deliversMon: defaults.days.mon,
          deliversTue: defaults.days.tue,
          deliversWed: defaults.days.wed,
          deliversThu: defaults.days.thu,
          deliversFri: defaults.days.fri,
          deliversSat: defaults.days.sat,
          deliversSun: defaults.days.sun,
          cutoffTime: defaults.cutoffTime,
          sameDayAvailable: null,
          sameDayCutoffTime: null,
        },
      });
      updated = res.count;
    }
    return NextResponse.json({ success: true, data: { defaults, updatedPincodes: updated } });
  } catch (error) {
    return errorResponse(error);
  }
});
