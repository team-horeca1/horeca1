type OrderLike = {
  abandonedAt?: Date | string | null;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  status?: string | null;
} | null | undefined;

/** Unpaid online order whose payment window was closed or failed. */
export function isAbandonedCart(order: OrderLike): boolean {
  if (!order?.abandonedAt) return false;
  if (order.paymentStatus === 'paid') return false;
  return !order.status || order.status === 'pending';
}

/**
 * Online order that was submitted but never paid and is not flagged abandoned yet
 * (the customer closed the tab). It is not a confirmed order, so it belongs on the Abandoned list.
 */
export function isAwaitingOnlinePayment(order: OrderLike): boolean {
  if (!order || order.abandonedAt) return false;
  if (order.paymentMethod !== 'online' || order.paymentStatus === 'paid') return false;
  return !order.status || order.status === 'pending';
}

export function abandonedCartLabel(): { label: string; hint: string } {
  return {
    label: 'Abandoned',
    hint: 'Payment was not completed. Call the customer. If they pay, this becomes a normal order.',
  };
}
