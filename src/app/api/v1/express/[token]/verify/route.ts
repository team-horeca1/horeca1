// POST /api/v1/express/[token]/verify — public: verifies the Razorpay signature for this pay link and marks the orders paid.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse } from '@/middleware/errorHandler';

const schema = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

const service = new ExpressService();

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const b = schema.parse(await req.json());
    const result = await service.confirmPayment(token, b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature);
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return errorResponse(error);
  }
}
