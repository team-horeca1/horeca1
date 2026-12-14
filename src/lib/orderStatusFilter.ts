/**
 * An order that is not confirmed yet: an online order whose payment has not been captured.
 * It is either flagged abandoned (Razorpay closed, payment failed) or still unflagged because the
 * customer simply closed the tab. Offline methods (COD, Pay by PO, credit, cheque, bank transfer)
 * are confirmed at placement and never count here.
 */
const unconfirmedOrderWhere = {
  AND: [
    { status: 'pending' },
    { paymentStatus: { not: 'paid' } },
    { OR: [{ abandonedAt: { not: null } }, { paymentMethod: 'online' }] },
  ],
};
// Anna's Pay Now that was closed is not a lost cart: keep those off the Abandoned list.
const abandonedListWhere = { AND: [...unconfirmedOrderWhere.AND, { events: { none: { payload: { path: ['via'], equals: 'express' } } } }] };

/**
 * Shared status-tab → Prisma where fragment for vendor + admin order lists.
 * Mirrors the brief filter aliases used on /vendor/orders.
 */
export function buildOrderStatusWhere(statusParam?: string | null, excludeAbandoned = true): Record<string, unknown> {
  if (statusParam === 'abandoned') return abandonedListWhere;
  // Order lists show confirmed orders only. Unconfirmed online orders live on the Abandoned list.
  const scope = excludeAbandoned ? { NOT: unconfirmedOrderWhere } : {};
  let statusWhere: Record<string, unknown> = { status: { not: 'draft' } };
  if (!statusParam || statusParam === 'all' || statusParam === 'draft') {
    return { ...scope, ...statusWhere };
  }

  switch (statusParam) {
    case 'new':
      statusWhere = { status: 'confirmed' };
      break;
    case 'processing':
      statusWhere = {
        status: { in: ['processing', 'ready_for_dispatch', 'shipped', 'partially_delivered'] },
      };
      break;
    case 'accepted':
      statusWhere = { status: 'confirmed' };
      break;
    case 'partially_accepted':
      statusWhere = { isPartial: true, status: { not: 'draft' } };
      break;
    case 'packed':
      statusWhere = { status: 'processing' };
      break;
    case 'dispatched':
      statusWhere = { status: 'shipped' };
      break;
    case 'completed':
      statusWhere = { status: 'delivered' };
      break;
    case 'pending':
      statusWhere = { status: 'pending' };
      break;
    default:
      statusWhere = { status: statusParam };
      break;
  }

  return { ...scope, ...statusWhere };
}

export function buildCreatedAtFilter(
  dateFrom?: string | null,
  dateTo?: string | null,
): { gte?: Date; lte?: Date } | undefined {
  if (!dateFrom && !dateTo) return undefined;
  const createdAtFilter: { gte?: Date; lte?: Date } = {};
  if (dateFrom) createdAtFilter.gte = new Date(dateFrom);
  if (dateTo) createdAtFilter.lte = new Date(`${dateTo}T23:59:59Z`);
  return createdAtFilter;
}

export function buildPaymentMethodWhere(
  paymentMethod?: string | null,
): Record<string, unknown> | undefined {
  if (!paymentMethod) return undefined;
  if (paymentMethod === 'credit') {
    return { paymentMethod: { in: ['credit', 'vendor_credit', 'discco'] } };
  }
  if (paymentMethod === 'cash' || paymentMethod === 'cod') {
    return { paymentMethod: { in: ['cod', 'cash'] } };
  }
  if (paymentMethod === 'online') {
    return { paymentMethod: { in: ['online', 'razorpay'] } };
  }
  if (paymentMethod === 'wallet') {
    return { paymentMethod: { in: ['wallet', 'h1_wallet'] } };
  }
  return { paymentMethod };
}
