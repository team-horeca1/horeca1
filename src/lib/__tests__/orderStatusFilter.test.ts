import { describe, expect, it } from 'vitest';
import { buildOrderStatusWhere } from '@/lib/orderStatusFilter';

describe('buildOrderStatusWhere', () => {
  it('All Orders leaves out abandoned carts and drafts', () => {
    const w = buildOrderStatusWhere('all');
    expect(w.status).toEqual({ not: 'draft' });
    expect(w.NOT).toEqual({ status: 'pending', abandonedAt: { not: null }, paymentStatus: { not: 'paid' } });
    expect(buildOrderStatusWhere(undefined).NOT).toBeDefined();
  });

  it('the Abandoned list shows abandoned carts but not closed Anna payments', () => {
    const w = buildOrderStatusWhere('abandoned');
    expect(w.status).toBe('pending');
    expect(w.abandonedAt).toEqual({ not: null });
    expect(w.paymentStatus).toEqual({ not: 'paid' });
    expect(w.events).toEqual({ none: { payload: { path: ['via'], equals: 'express' } } });
  });

  it('other tabs are unchanged', () => {
    expect(buildOrderStatusWhere('pending')).toEqual({ status: 'pending', abandonedAt: null });
    expect(buildOrderStatusWhere('new')).toEqual({ status: 'confirmed' });
  });
});
