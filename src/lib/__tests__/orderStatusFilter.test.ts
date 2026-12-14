import { describe, expect, it } from 'vitest';
import { buildOrderStatusWhere, buildPaymentMethodWhere } from '@/lib/orderStatusFilter';
import { isAbandonedCart, isAwaitingOnlinePayment } from '@/lib/abandonedOrder';
import { paymentModeLabel, paymentStatusLabel } from '@/lib/paymentMode';

type Row = {
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  abandonedAt: Date | null;
  viaExpress?: boolean;
};

/** Tiny evaluator for the Prisma where operators these filters use. */
function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'AND') return (cond as Record<string, unknown>[]).every((c) => matches(row, c));
    if (key === 'OR') return (cond as Record<string, unknown>[]).some((c) => matches(row, c));
    if (key === 'NOT') return !matches(row, cond as Record<string, unknown>);
    if (key === 'events') return !row.viaExpress; // { none: via express }
    const value = (row as unknown as Record<string, unknown>)[key];
    if (cond !== null && typeof cond === 'object') {
      const c = cond as { not?: unknown; in?: unknown[] };
      if ('in' in c) return (c.in as unknown[]).includes(value);
      if ('not' in c) return value !== c.not;
    }
    return value === cond;
  });
}

const base: Row = { status: 'pending', paymentStatus: 'unpaid', paymentMethod: 'online', abandonedAt: null };
const rows = {
  onlineClosedTab: { ...base },
  onlineAbandoned: { ...base, abandonedAt: new Date() },
  payByPo: { ...base, paymentMethod: 'po_number' },
  cod: { ...base, paymentMethod: 'cod' },
  credit: { ...base, paymentMethod: 'credit' },
  onlinePaid: { ...base, status: 'confirmed', paymentStatus: 'paid' },
  onlinePaidStillPending: { ...base, paymentStatus: 'paid' },
  delivered: { ...base, status: 'delivered', paymentStatus: 'paid', paymentMethod: 'po_number' },
  draft: { ...base, status: 'draft', paymentMethod: 'po_number' },
  expressAbandoned: { ...base, abandonedAt: new Date(), viaExpress: true },
} satisfies Record<string, Row>;

const inList = (tab: string | undefined, row: Row) => matches(row, buildOrderStatusWhere(tab));

describe('All orders list', () => {
  it('keeps unconfirmed online orders out, flagged or not', () => {
    expect(inList('all', rows.onlineClosedTab)).toBe(false);
    expect(inList(undefined, rows.onlineAbandoned)).toBe(false);
  });
  it('keeps confirmed orders, including Pay by PO, COD and credit awaiting payment', () => {
    for (const r of [rows.payByPo, rows.cod, rows.credit, rows.onlinePaid, rows.onlinePaidStillPending, rows.delivered]) {
      expect(inList('all', r)).toBe(true);
    }
  });
  it('never lists drafts', () => {
    expect(inList('all', rows.draft)).toBe(false);
  });
});

describe('Pending tab', () => {
  it('shows Pay by PO but not unpaid online orders', () => {
    expect(inList('pending', rows.payByPo)).toBe(true);
    expect(inList('pending', rows.onlineClosedTab)).toBe(false);
    expect(inList('pending', rows.onlineAbandoned)).toBe(false);
  });
});

describe('Abandoned list', () => {
  it('holds unflagged and flagged unpaid online orders only', () => {
    expect(inList('abandoned', rows.onlineClosedTab)).toBe(true);
    expect(inList('abandoned', rows.onlineAbandoned)).toBe(true);
    for (const r of [rows.payByPo, rows.cod, rows.credit, rows.onlinePaid, rows.onlinePaidStillPending, rows.draft]) {
      expect(inList('abandoned', r)).toBe(false);
    }
  });
  it("keeps Anna's closed Pay Now off the list", () => {
    expect(inList('abandoned', rows.expressAbandoned)).toBe(false);
  });
});

describe('row helpers and labels', () => {
  it('tells abandoned from awaiting payment', () => {
    expect(isAbandonedCart(rows.onlineAbandoned)).toBe(true);
    expect(isAwaitingOnlinePayment(rows.onlineAbandoned)).toBe(false);
    expect(isAwaitingOnlinePayment(rows.onlineClosedTab)).toBe(true);
    expect(isAwaitingOnlinePayment(rows.payByPo)).toBe(false);
  });
  it('labels payment mode and status without reusing "Pending"', () => {
    expect(paymentModeLabel('po_number')).toBe('Pay by PO');
    expect(paymentModeLabel('razorpay')).toBe('Online (UPI / Card)');
    expect(paymentModeLabel(null)).toBe('Not set');
    expect(paymentStatusLabel('unpaid')).toBe('Unpaid');
    expect(paymentStatusLabel('partial')).toBe('Part paid');
  });
  it('maps the wallet filter to both stored names', () => {
    expect(buildPaymentMethodWhere('wallet')).toEqual({ paymentMethod: { in: ['wallet', 'h1_wallet'] } });
    expect(buildPaymentMethodWhere('online')).toEqual({ paymentMethod: { in: ['online', 'razorpay'] } });
    expect(buildPaymentMethodWhere('po_number')).toEqual({ paymentMethod: 'po_number' });
  });
});

describe('other tabs are unchanged', () => {
  it('New maps to confirmed', () => {
    expect(buildOrderStatusWhere('new')).toEqual({ status: 'confirmed' });
  });
});
