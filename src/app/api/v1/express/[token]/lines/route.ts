// PUT /api/v1/express/[token]/lines — server-to-server. Anna changes the products on an open pay link; the link stays the same,
// the draft POs behind it are rebuilt with real prices. AUTH: header x-express-secret (shared with Anna's server). No session.
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse, Errors } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const schema = z.object({
  lines: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(0).max(10000) })).max(60),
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

export async function PUT(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    if (!secretOk(req)) throw Errors.unauthorized();
    const { token } = await params;
    const { allowed } = await checkRateLimit('express-lines', 240, 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { status: 429 });
    const input = schema.parse(await req.json());
    return NextResponse.json({ success: true, data: await service.updateLink(token, input.lines) });
  } catch (error) {
    return errorResponse(error);
  }
}
