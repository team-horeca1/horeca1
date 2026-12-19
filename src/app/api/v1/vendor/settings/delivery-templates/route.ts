// GET /api/v1/vendor/settings/delivery-templates — standard customer wording (read-only for suppliers)
import { NextResponse } from 'next/server';
import { vendorOnly } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { requirePermission } from '@/lib/permissions/engine';
import { getDeliveryTemplates } from '@/modules/delivery/deliveryTemplates.service';

export const GET = vendorOnly(async (_req, ctx) => {
  try {
    requirePermission(ctx, 'settings.view');
    return NextResponse.json({ success: true, data: await getDeliveryTemplates() });
  } catch (error) {
    return errorResponse(error);
  }
});
