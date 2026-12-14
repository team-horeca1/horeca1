// GET /api/v1/admin/orders — List all orders (admin view)
// WHY: Admin order management — view all orders across all vendors and customers,
//      filter by status tabs, dates, payment, vendor, with full payment info
// PROTECTED: Admin only
// SUPPORTS: ?status=&vendorId=&customerId=&q=&dateFrom=&dateTo=&paymentStatus=&paymentMethod=&cursor=&limit=20

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminOnly } from '@/middleware/rbac';
import { errorResponse } from '@/middleware/errorHandler';
import { requirePermission } from '@/lib/permissions/engine';
import { storeDisplayName } from '@/lib/storeDisplayName';
import {
  buildCreatedAtFilter,
  buildOrderStatusWhere,
  buildPaymentMethodWhere,
} from '@/lib/orderStatusFilter';

export const GET = adminOnly(async (req: NextRequest, ctx) => {
  requirePermission(ctx, 'orders.view');
  try {
    const params = req.nextUrl.searchParams;
    const statusParam = params.get('status') || undefined;
    const vendorId = params.get('vendorId') || undefined;
    const customerId = params.get('customerId') || undefined;
    const q = params.get('q')?.trim() || undefined;
    const cursor = params.get('cursor') || undefined;
    const limit = Math.min(Number(params.get('limit')) || 20, 100);
    const dateFrom = params.get('dateFrom') || undefined;
    const dateTo = params.get('dateTo') || undefined;
    const paymentStatus = params.get('paymentStatus') || undefined;
    const paymentMethod = params.get('paymentMethod') || undefined;

    const statusWhere = buildOrderStatusWhere(statusParam, params.get('excludeAbandoned') !== 'false');
    const createdAtFilter = buildCreatedAtFilter(dateFrom, dateTo);

    // Every filter except the status tab, so the summary tiles stay the same on every tab.
    const filterWhere: Record<string, unknown> = {
      ...(createdAtFilter && { createdAt: createdAtFilter }),
      ...(vendorId && { vendorId }),
      ...(customerId && { userId: customerId }),
      ...(q && {
        OR: [
          { orderNumber: { contains: q, mode: 'insensitive' } },
          { user: { fullName: { contains: q, mode: 'insensitive' } } },
          { user: { email: { contains: q, mode: 'insensitive' } } },
          { vendor: { businessName: { contains: q, mode: 'insensitive' } } },
          { vendor: { displayName: { contains: q, mode: 'insensitive' } } },
        ],
      }),
      ...(paymentStatus && { paymentStatus }),
      ...buildPaymentMethodWhere(paymentMethod),
    };

    const where: Record<string, unknown> = { ...statusWhere, ...filterWhere };

    // Summary tiles: whole result set across all pages, confirmed orders only (no abandoned, no drafts).
    let stats: { totalOrders: number; pending: number; delivered: number; totalValue: number } | null = null;
    if (!cursor && statusParam !== 'abandoned') {
      const grouped = await prisma.order.groupBy({
        by: ['status'],
        where: { ...buildOrderStatusWhere(undefined, true), ...filterWhere },
        _count: { _all: true },
        _sum: { totalAmount: true },
      });
      stats = { totalOrders: 0, pending: 0, delivered: 0, totalValue: 0 };
      for (const g of grouped) {
        stats.totalOrders += g._count._all;
        if (g.status === 'pending') stats.pending += g._count._all;
        if (g.status === 'delivered') stats.delivered += g._count._all;
        if (g.status !== 'cancelled') stats.totalValue += Number(g._sum.totalAmount ?? 0);
      }
    }

    const orders = await prisma.order.findMany({
      where,
      take: limit + 1,
      ...(cursor && {
        cursor: { id: cursor },
        skip: 1,
      }),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        subtotal: true,
        taxAmount: true,
        totalAmount: true,
        paymentMethod: true,
        paymentStatus: true,
        customerPoNumber: true,
        abandonedAt: true,
        deliveryDate: true,
        createdAt: true,
        vendor: {
          select: { id: true, businessName: true, displayName: true },
        },
        user: {
          select: { id: true, fullName: true, email: true, businessName: true },
        },
        outlet: { select: { id: true, name: true } },
        items: {
          select: {
            id: true,
            productName: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
          },
        },
      },
    });

    const hasMore = orders.length > limit;
    if (hasMore) orders.pop();

    const nextCursor = hasMore ? orders[orders.length - 1].id : null;

    return NextResponse.json({
      success: true,
      data: {
        orders: orders.map((o) => ({
          ...o,
          vendor: {
            ...o.vendor,
            businessName: storeDisplayName(o.vendor),
          },
        })),
        nextCursor,
        hasMore,
        stats,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
});
