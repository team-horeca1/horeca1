// GET /api/v1/vendors/[id]/delivery-plan?pincode=XXXXXX
// Returns available delivery modes + computed supplier-delivery date for checkout.

import { renderTemplate } from '@/lib/deliveryMessageTemplates';
import { getDeliveryTemplates } from '@/modules/delivery/deliveryTemplates.service';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { errorResponse, Errors } from '@/middleware/errorHandler';
import {
  computeDeliveryQuote,
  toLocalYmd,
} from '@/modules/delivery/nextDeliveryDate';

function extractVendorId(req: NextRequest): string {
  const parts = new URL(req.url).pathname.split('/');
  // .../vendors/:id/delivery-plan
  const idx = parts.indexOf('vendors');
  return parts[idx + 1] ?? '';
}

export async function GET(req: NextRequest) {
  try {
    const vendorId = extractVendorId(req);
    const pincode = (req.nextUrl.searchParams.get('pincode') || '').trim();
    if (!vendorId) throw Errors.badRequest('Missing vendor id');
    if (!/^\d{4,10}$/.test(pincode)) throw Errors.badRequest('Valid pincode required');

    const [vendor, area, holidays] = await Promise.all([
      prisma.vendor.findUnique({
        where: { id: vendorId },
        select: {
          id: true,
          selfPickupOffered: true,
          deliverThroughPublicHolidays: true,
        },
      }),
      prisma.serviceArea.findFirst({
        where: { vendorId, pincode, isActive: true },
        select: {
          deliversMon: true,
          deliversTue: true,
          deliversWed: true,
          deliversThu: true,
          deliversFri: true,
          deliversSat: true,
          deliversSun: true,
          cutoffTime: true,
          cutoffDaysBefore: true,
          thirdPartyDeliveryAvailable: true,
        },
      }),
      prisma.platformHoliday.findMany({
        where: {
          // Only upcoming / today — avoid dropping future holidays when past rows grow past `take`.
          holidayDate: { gte: new Date(toLocalYmd(new Date()) + 'T00:00:00.000Z') },
        },
        select: { holidayDate: true },
        take: 60,
        orderBy: { holidayDate: 'asc' },
      }),
    ]);

    if (!vendor) throw Errors.notFound('Vendor');

    const templates = await getDeliveryTemplates();
    const orderAt = new Date();
    const holidayDates = holidays.map((h) => h.holidayDate.toISOString().slice(0, 10));

    const hasSupplierDays = !!(
      area &&
      (area.deliversMon ||
        area.deliversTue ||
        area.deliversWed ||
        area.deliversThu ||
        area.deliversFri ||
        area.deliversSat ||
        area.deliversSun)
    );

    let supplierDeliveryDate: string | null = null;
    let supplierDeliveryMessage: string | null = null;
    let supplierCutoffAt: string | null = null;

    if (area && hasSupplierDays) {
      const quote = computeDeliveryQuote({
        plan: area,
        orderAt,
        deliverThroughPublicHolidays: vendor.deliverThroughPublicHolidays,
        holidayDates,
      });
      if (quote) {
        const next = quote.date;
        supplierDeliveryDate = toLocalYmd(next);
        supplierCutoffAt = quote.cutoffAt.toISOString();
        const mins = Math.max(0, Math.round((quote.cutoffAt.getTime() - orderAt.getTime()) / 60000));
        const left =
          mins >= 1440
            ? `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h`
            : mins >= 60
              ? `${Math.floor(mins / 60)}h ${mins % 60}m`
              : `${mins}m`;
        const weekday = next.toLocaleDateString('en-IN', { weekday: 'short' });
        const pretty = next.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
        supplierDeliveryMessage = renderTemplate(templates.checkoutSupplier, {
          date: `${weekday}, ${pretty}`,
          timeLeft: left,
        });
      }
    }

    const modes: Array<{
      mode: 'supplier_delivery' | 'third_party' | 'self_pickup';
      title: string;
      description: string;
      deliveryDate: string | null;
      cutoffAt?: string | null;
    }> = [];

    if (hasSupplierDays && supplierDeliveryDate) {
      modes.push({
        mode: 'supplier_delivery',
        title: 'Supplier Delivery',
        description: supplierDeliveryMessage!,
        deliveryDate: supplierDeliveryDate,
        cutoffAt: supplierCutoffAt,
      });
    }

    if (area?.thirdPartyDeliveryAvailable) {
      modes.push({
        mode: 'third_party',
        title: '3rd-Party Delivery',
        description: templates.checkoutRider,
        deliveryDate: null,
      });
    }

    if (vendor.selfPickupOffered) {
      modes.push({
        mode: 'self_pickup',
        title: 'Self-Pickup',
        description:
          "Your order will be ready for pickup in 2 hours. We'll notify you the moment it's packed.",
        deliveryDate: null,
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        vendorId,
        pincode,
        modes,
        hasAnyMode: modes.length > 0,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
