/**
 * Supplier-level delivery preset (Vendor.deliveryDefaults JSON). It only supplies the starting
 * values for new pincodes; each pincode row keeps its own copy. Pure helpers, no DB access.
 */

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export type DeliveryDefaults = {
  days: Record<DayKey, boolean>;
  cutoffTime: string;
  /** 0 = same day as delivery, 1 = day before, 2 = two days before. */
  cutoffDaysBefore: number;
};

const HHMM = /^\d{2}:\d{2}$/;

export const FALLBACK_DEFAULTS: DeliveryDefaults = {
  days: { mon: true, tue: false, wed: true, thu: false, fri: true, sat: false, sun: false },
  cutoffTime: '09:00',
  cutoffDaysBefore: 0,
};

/** Parse the stored JSON. Returns null when nothing usable is stored. */
export function parseDeliveryDefaults(raw: unknown): DeliveryDefaults | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const daysRaw = r.days && typeof r.days === 'object' ? (r.days as Record<string, unknown>) : null;
  if (!daysRaw) return null;
  const days = {} as Record<DayKey, boolean>;
  for (const k of DAY_KEYS) days[k] = daysRaw[k] === true;
  const cutoffTime = typeof r.cutoffTime === 'string' && HHMM.test(r.cutoffTime) ? r.cutoffTime : '09:00';
  const n = typeof r.cutoffDaysBefore === 'number' ? Math.round(r.cutoffDaysBefore) : 0;
  return { days, cutoffTime, cutoffDaysBefore: Math.min(Math.max(n, 0), 2) };
}
