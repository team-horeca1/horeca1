// GET  /api/v1/me/mandatory-details  -> which of name / business name / pincode are still missing
// POST /api/v1/me/mandatory-details  -> save the three details, returns whether any supplier serves the pincode

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/middleware/auth';
import { Errors, errorResponse } from '@/middleware/errorHandler';
import { effectiveCustomerBusinessAccountId, effectiveCustomerUserId } from '@/lib/resolveCustomerImpersonation';
import { loadMandatoryDetails, saveMandatoryDetails } from '@/lib/mandatoryDetails';

export const dynamic = 'force-dynamic';

const Body = z.object({
  fullName: z.string().max(80),
  businessName: z.string().max(120),
  pincode: z.string().length(6),
});

export const GET = withAuth(async (_req: NextRequest, ctx) => {
  try {
    const data = await loadMandatoryDetails(effectiveCustomerUserId(ctx), effectiveCustomerBusinessAccountId(ctx));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return errorResponse(error);
  }
});

export const POST = withAuth(async (req: NextRequest, ctx) => {
  try {
    if (ctx.impersonatedBuyer) throw Errors.forbidden('Not available while viewing as a customer');
    const body = Body.parse(await req.json());
    const data = await saveMandatoryDetails(effectiveCustomerUserId(ctx), effectiveCustomerBusinessAccountId(ctx), body);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return errorResponse(error);
  }
});
