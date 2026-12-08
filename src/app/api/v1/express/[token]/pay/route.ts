// POST /api/v1/express/[token]/pay — public: submits the draft POs and opens the Razorpay order for this pay link.
import { NextRequest, NextResponse } from 'next/server';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const service = new ExpressService();

export async function POST(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { allowed } = await checkRateLimit(`express-pay:${token.slice(0, 12)}`, 10, 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { status: 429 });
    return NextResponse.json({ success: true, data: await service.startPayment(token) });
  } catch (error) {
    return errorResponse(error);
  }
}
