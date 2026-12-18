/**
 * Supplier-level delivery defaults (Vendor.deliveryDefaults JSON) and the rule that a
 * pincode row inherits them for same-day settings. Pure helpers, no DB access.
 */

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export type DeliveryDefaults = {
  days: Record<DayKey, boolean>;
  cutoffTime: string;
  sameDay: boolean;
  sameDayCutoffTime: string | null;
};

const HHMM = /^\d{2}:\d{2}$/;

/** Parse the stored JSON. Returns null when nothing usable is stored. */
export function parseDeliveryDefaults(raw: unknown): DeliveryDefaults | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const daysRaw = r.days && typeof r.days === 'object' ? (r.days as Record<string, unknown>) : null;
  if (!daysRaw) return null;
  const days = {} as Record<DayKey, boolean>;
  for (const k of DAY_KEYS) days[k] = daysRaw[k] === true;
  const cutoffTime = typeof r.cutoffTime === 'string' && HHMM.test(r.cutoffTime) ? r.cutoffTime : '16:00';
  const sameDayCutoffTime =
    typeof r.sameDayCutoffTime === 'string' && HHMM.test(r.sameDayCutoffTime) ? r.sameDayCutoffTime : null;
  return { days, cutoffTime, sameDay: r.sameDay !== false, sameDayCutoffTime };
}

export type SameDayInputs = {
  sameDayAvailable: boolean | null | undefined;
  sameDayCutoffTime: string | null | undefined;
};

/** Pincode value wins, then the supplier default, then the legacy behaviour (same-day on). */
export function resolveSameDay(
  area: SameDayInputs,
  defaults: DeliveryDefaults | null,
): { sameDay: boolean; sameDayCutoffTime: string | null } {
  return {
    sameDay: area.sameDayAvailable ?? defaults?.sameDay ?? true,
    sameDayCutoffTime: area.sameDayCutoffTime ?? defaults?.sameDayCutoffTime ?? null,
  };
}
