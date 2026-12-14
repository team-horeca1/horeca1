/** How the customer chose to pay. Labels for the Payment Mode column. */
const PAYMENT_MODE_LABELS: Record<string, string> = {
  online: 'Online (UPI / Card)',
  razorpay: 'Online (UPI / Card)',
  cod: 'Cash on delivery',
  cash: 'Cash on delivery',
  po_number: 'Pay by PO',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  credit: 'Credit line',
  vendor_credit: 'Supplier credit',
  discco: 'DiSCCO credit',
  wallet: 'Horeca1 wallet',
  h1_wallet: 'Horeca1 wallet',
  prepaid: 'Prepaid',
  replacement: 'Replacement',
};

export function paymentModeLabel(method: string | null | undefined): string {
  if (!method) return 'Not set';
  return PAYMENT_MODE_LABELS[method] ?? method.replace(/_/g, ' ');
}

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  paid: 'Paid',
  unpaid: 'Unpaid',
  partial: 'Part paid',
  refunded: 'Refunded',
};

/** "Unpaid", not "Pending", so it never reads like the Order Status column. */
export function paymentStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Unpaid';
  return PAYMENT_STATUS_LABELS[status] ?? status;
}
