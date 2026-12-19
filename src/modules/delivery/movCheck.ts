/**
 * Minimum-order check shared by server and browser (no database imports).
 * Stored prices are before GST, so a cart the customer sees as Rs 1,800 can add up to 1,799.97.
 * A shortfall of less than one rupee is treated as met.
 */
export const MOV_TOLERANCE_PAISE = 99;

export function meetsMov(subtotal: number, mov: number): boolean {
  if (!(mov > 0)) return true;
  return Math.round(mov * 100) - Math.round(subtotal * 100) <= MOV_TOLERANCE_PAISE;
}

/** Whole-rupee shortfall to show the customer, or 0 when the minimum is met. */
export function movShortfall(subtotal: number, mov: number): number {
  if (meetsMov(subtotal, mov)) return 0;
  return Math.max(1, Math.round(mov - subtotal));
}
