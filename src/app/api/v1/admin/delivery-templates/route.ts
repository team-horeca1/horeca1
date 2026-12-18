// GET /api/v1/admin/delivery-templates — current standard delivery wording
// PUT /api/v1/admin/delivery-templates — save edits (admin, settings.edit)
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminOnly } from '@/middleware/rbac';
import { requirePermission } from '@/lib/permissions/engine';
import { errorResponse, Errors } from '@/middleware/errorHandler';
import { logAction, AUDIT_ACTIONS } from '@/lib/auditLog';
import {
  TEMPLATE_KEYS,
  validateTemplate,
  type DeliveryMessageTemplates,
} from '@/lib/deliveryMessageTemplates';
import { getDeliveryTemplates, saveDeliveryTemplates } from '@/modules/delivery/deliveryTemplates.service';

export const GET = adminOnly(async (_req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'settings.view');
    return NextResponse.json({ success: true, data: await getDeliveryTemplates() });
  } catch (error) {
    return errorResponse(error);
  }
});

const putSchema = z.object(
  Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, z.string()])) as Record<(typeof TEMPLATE_KEYS)[number], z.ZodString>,
);

export const PUT = adminOnly(async (req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'settings.edit');
    const body = putSchema.parse(await req.json());
    for (const key of TEMPLATE_KEYS) {
      const problem = validateTemplate(key, body[key]);
      if (problem) throw Errors.badRequest(`${key}: ${problem}`);
    }
    const before = await getDeliveryTemplates();
    const next = Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, body[k].trim()])) as DeliveryMessageTemplates;
    await saveDeliveryTemplates(next);
    logAction(ctx, req, {
      action: AUDIT_ACTIONS.settingsUpdate,
      entity: 'PlatformSetting',
      entityId: 'delivery-message-templates',
      before,
      after: next,
    });
    return NextResponse.json({ success: true, data: next });
  } catch (error) {
    return errorResponse(error);
  }
});
