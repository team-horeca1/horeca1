// GET /api/v1/vendor/settings/pincode-directory
//   (no params)            → { states }
//   ?state=X               → { cities: [{city, count}] }
//   ?state=X&city=Y        → { pincodes: [{pincode, localities}] }
//   ?q=text                → { results } (pincode prefix or locality search)

import { NextRequest, NextResponse } from 'next/server';
import { vendorOnly } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { requirePermission } from '@/lib/permissions/engine';
import {
  listCities,
  listPincodes,
  listStates,
  searchPincodes,
} from '@/modules/delivery/pincodeDirectory';

export const GET = vendorOnly(async (req: NextRequest, ctx) => {
  try {
    requirePermission(ctx, 'settings.view');
    const sp = req.nextUrl.searchParams;
    const q = sp.get('q');
    const state = sp.get('state');
    const city = sp.get('city');
    if (q) return NextResponse.json({ success: true, data: { results: searchPincodes(q) } });
    if (state && city) return NextResponse.json({ success: true, data: { pincodes: listPincodes(state, city) } });
    if (state) return NextResponse.json({ success: true, data: { cities: listCities(state) } });
    return NextResponse.json({ success: true, data: { states: listStates() } });
  } catch (error) {
    return errorResponse(error);
  }
});
