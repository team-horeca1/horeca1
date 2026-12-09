// POST /api/v1/admin/quick-order-import — bulk create Quick Order Lists from sheet rows (the page reads the file and sends rows).
// Body: { rows: [{ mobile, sku, qty, customer?, listName? }], commit: boolean }. commit=false is a dry run that writes nothing.
// PROTECTED: Admin only
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminOnly } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { requirePermission } from '@/lib/permissions/engine';
import { importQuickOrderLists } from '@/modules/list/list-import.service';
import { logAction } from '@/lib/auditLog';

const schema = z.object({
  commit: z.boolean(),
  rows: z.array(z.object({
    mobile: z.union([z.string(), z.number()]).transform(String),
    sku: z.union([z.string(), z.number()]).transform(String),
    qty: z.union([z.number(), z.string()]).transform(Number),
    customer: z.string().optional(),
    listName: z.string().optional(),
  })).min(1).max(5000),
});

export const POST = adminOnly(async (req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'customers.view');
    const body = schema.parse(await req.json());
    const report = await importQuickOrderLists(body.rows, { commit: body.commit });
    if (body.commit) {
      logAction(ctx, req, { action: 'quick_order_import', entity: 'quick_order_list', entityId: 'bulk', after: report.totals });
    }
    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    return errorResponse(error);
  }
});
