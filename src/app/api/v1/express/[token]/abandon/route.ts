// POST /api/v1/express/[token]/abandon — public: the customer closed Razorpay or the payment failed. Parks the link's unpaid POs as abandoned and releases their stock.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const schema = z.object({ razorpay_order_id: z.string().min(1) });
const service = new ExpressService();

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { allowed } = await checkRateLimit(`express-abandon:${token.slice(0, 12)}`, 10, 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { status: 429 });
    const b = schema.parse(await req.json());
    return NextResponse.json({ success: true, data: await service.abandonPayment(token, b.razorpay_order_id) });
  } catch (error) {
    return errorResponse(error);
  }
}
