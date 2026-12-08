// POST /api/v1/express/links — server-to-server. Anna (or a salesperson tool) sends a mobile number and product lines;
// the site creates draft POs for that customer and returns a single-use pay link token plus the priced preview.
// AUTH: header x-express-secret must equal env EXPRESS_LINK_SECRET (shared with Anna's server). No session.
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse, Errors } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const schema = z.object({
  mobile: z.string().min(10).max(20),
  lines: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(0).max(10000) })).min(1).max(60),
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
    const { allowed } = await checkRateLimit('express-links', 120, 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { status: 429 });
    const input = schema.parse(await req.json());
    const data = await service.createLink({ mobile: input.mobile, lines: input.lines });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
