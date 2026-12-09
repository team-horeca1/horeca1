// POST /api/v1/express/[token]/renew — public: Re-order from an expired pay link. Makes fresh draft POs for the same items and returns a new token.
import { NextRequest, NextResponse } from 'next/server';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const service = new ExpressService();

export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { allowed } = await checkRateLimit(`express-renew:${token.slice(0, 12)}`, 5, 10 * 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in a few minutes.' } }, { status: 429 });
    return NextResponse.json({ success: true, data: await service.renew(token) });
  } catch (error) {
    return errorResponse(error);
  }
}
