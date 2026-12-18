/**
 * Turns what a supplier typed in a Min order box into the value to store.
 * Blank, or a number equal to the supplier default, is stored as null so the row keeps
 * following the default. Returns undefined when the text is not a valid amount.
 */
export function movToStore(text: string, supplierMov: number): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n === supplierMov ? null : n;
}
