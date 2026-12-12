// POST /api/v1/express/stock — server-to-server, READ ONLY. Anna's HQ asks what the store-level stock check sees for a customer's products:
// store, outlet, on hand, reserved, verdict and the reason. AUTH: header x-express-secret (shared with Anna's server). No session. Writes nothing.
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse, Errors } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const schema = z.object({
  mobile: z.string().min(8).max(20),
  lines: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(10000) })).min(1).max(80),
});

const service = new ExpressService();

function secretOk(req: NextRequest): boolean {
  const expected = process.env.EXPRESS_LINK_SECRET;
  const got = req.headers.get('x-express-secret');
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  try {
    if (!secretOk(req)) throw Errors.unauthorized();
    const { allowed } = await checkRateLimit('express-stock', 120, 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { status: 429 });
    const input = schema.parse(await req.json());
    return NextResponse.json({ success: true, data: await service.stockCheck(input) });
  } catch (error) {
    return errorResponse(error);
  }
}
