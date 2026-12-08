// GET /api/v1/express/lists?mobile=... — server-to-server, read only. Returns the customer's Quick Order Lists so Anna can build a PO.
// AUTH: header x-express-secret must equal env EXPRESS_LINK_SECRET.
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { readCustomerLists } from '@/modules/express/express.service';
import { errorResponse, Errors } from '@/middleware/errorHandler';

function secretOk(req: NextRequest): boolean {
  const expected = process.env.EXPRESS_LINK_SECRET;
  const got = req.headers.get('x-express-secret');
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  try {
    if (!secretOk(req)) throw Errors.unauthorized();
    const mobile = req.nextUrl.searchParams.get('mobile') ?? '';
    return NextResponse.json({ success: true, data: await readCustomerLists(mobile) });
  } catch (error) {
    return errorResponse(error);
  }
}
