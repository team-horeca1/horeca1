/**
 * Invoice total rounding, the way the Zoho sales invoices do it.
 * Only the invoice total is rounded. Line items and tax amounts are never touched.
 *   .01 to .49 goes down to the whole rupee below.
 *   .50 to .99 goes up to the next whole rupee.
 * Works in whole paise so float noise (562.9899999) cannot flip a result.
 */
export interface InvoiceRounding {
  /** Total before rounding, in rupees (2 decimals). */
  exact: number;
  /** Signed round-off to add, in rupees (for example 0.01 or -0.01). */
  roundOff: number;
  /** Final invoice amount, a whole number of rupees. */
  rounded: number;
}

export function roundInvoiceTotal(total: number): InvoiceRounding {
  const paise = Math.round(total * 100);
  const rupees = Math.floor(paise / 100);
  const frac = paise - rupees * 100;
  const roundedRupees = frac >= 50 ? rupees + 1 : rupees;
  const roundOffPaise = roundedRupees * 100 - paise;
  return {
    exact: paise / 100,
    roundOff: roundOffPaise / 100,
    rounded: roundedRupees,
  };
}
