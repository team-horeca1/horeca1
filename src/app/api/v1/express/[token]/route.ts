// GET /api/v1/express/[token] — public: the priced preview behind a pay link. The token is the credential.
import { NextRequest, NextResponse } from 'next/server';
import { ExpressService } from '@/modules/express/express.service';
import { errorResponse } from '@/middleware/errorHandler';
import { checkRateLimit } from '@/lib/rateLimit';

const service = new ExpressService();

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { allowed } = await checkRateLimit(`express-view:${token.slice(0, 12)}`, 60, 60000);
    if (!allowed) return NextResponse.json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { status: 429 });
    return NextResponse.json({ success: true, data: await service.preview(token) });
  } catch (error) {
    return errorResponse(error);
  }
}
