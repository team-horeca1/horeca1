// GET  /api/v1/admin/customer-details — customers still missing real name, business name or pincode.
// POST /api/v1/admin/customer-details — fill them from sheet rows. commit=false is a dry run that writes nothing.
// Body: { rows: [{ userId?, mobile?, newName?, newBusinessName?, newPincode? }], commit: boolean }
// PROTECTED: Admin only. Only ever fills a missing field; never overwrites a real value; never deletes.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminOnly } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { requirePermission } from '@/lib/permissions/engine';
import { logAction } from '@/lib/auditLog';
import { importCustomerDetails, listCustomersMissingDetails, MAX_IMPORT_ROWS } from '@/lib/customerDetailsAdmin';

const cell = z.union([z.string(), z.number()]).optional().transform((v) => (v == null ? '' : String(v)));

const schema = z.object({
  commit: z.boolean(),
  rows: z.array(z.object({
    userId: cell,
    mobile: cell,
    newName: cell,
    newBusinessName: cell,
    newPincode: cell,
  })).min(1).max(MAX_IMPORT_ROWS),
});

export const GET = adminOnly(async (_req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'customers.view');
    const rows = await listCustomersMissingDetails();
    return NextResponse.json({ success: true, data: { total: rows.length, rows } });
  } catch (error) {
    return errorResponse(error);
  }
});

export const POST = adminOnly(async (req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'users.create');
    const body = schema.parse(await req.json());
    const { changedUserIds, ...report } = await importCustomerDetails(body.rows, { commit: body.commit });
    if (body.commit) {
      logAction(ctx, req, {
        action: 'customer_details.import',
        entity: 'user',
        entityId: 'bulk',
        after: { ...report.totals, userIds: changedUserIds.slice(0, 500) },
      });
    }
    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    return errorResponse(error);
  }
});
