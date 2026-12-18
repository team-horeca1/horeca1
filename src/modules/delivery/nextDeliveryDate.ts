/**
 * Pure next-delivery-date walker for Delivery Plan.
 * No DB writes — safe to call from checkout without side effects.
 */

export type DeliveryPlanSchedule = {
  deliversMon: boolean;
  deliversTue: boolean;
  deliversWed: boolean;
  deliversThu: boolean;
  deliversFri: boolean;
  deliversSat: boolean;
  deliversSun: boolean;
  /** Orders for a delivery day close at this time (HH:MM). */
  cutoffTime: string;
  /**
   * Which day the cut-off falls on, counted back from the delivery day.
   * 0 = the delivery day itself (same-day delivery), 1 = the day before, 2 = two days before.
   * undefined or null behaves as 0, which is how plans worked before this field existed.
   */
  cutoffDaysBefore?: number | null;
};

export type ComputeNextDeliveryDateInput = {
  plan: DeliveryPlanSchedule | null;
  /** Order timestamp (local or absolute — weekday/time are taken from this Date). */
  orderAt: Date;
  deliverThroughPublicHolidays: boolean;
  /** ISO date strings YYYY-MM-DD (UTC calendar date of the holiday). */
  holidayDates: ReadonlySet<string> | readonly string[];
  /** Max calendar days to walk (inclusive of start). Default 14. */
  maxDays?: number;
};

const DAY_FLAGS: Array<keyof Pick<
  DeliveryPlanSchedule,
  | 'deliversMon'
  | 'deliversTue'
  | 'deliversWed'
  | 'deliversThu'
  | 'deliversFri'
  | 'deliversSat'
  | 'deliversSun'
>> = [
  'deliversSun', // JS getDay() 0
  'deliversMon',
  'deliversTue',
  'deliversWed',
  'deliversThu',
  'deliversFri',
  'deliversSat',
];

/** Calendar YYYY-MM-DD in local timezone of `d`. */
export function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseCutoffMinutes(cutoffTime: string): number {
  const match = cutoffTime.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return 16 * 60;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

function asHolidaySet(
  holidayDates: ReadonlySet<string> | readonly string[],
): ReadonlySet<string> {
  return holidayDates instanceof Set ? holidayDates : new Set(holidayDates);
}

export type DeliveryQuote = {
  /** Delivery calendar date (local midnight). */
  date: Date;
  /** Moment the order window for that delivery date closes. */
  cutoffAt: Date;
};

/**
 * One rule: delivery day D accepts orders until (D minus cutoffDaysBefore days) at cutoffTime.
 * Returns the earliest ticked, non-holiday day whose window is still open, plus when it closes.
 */
export function computeDeliveryQuote(input: ComputeNextDeliveryDateInput): DeliveryQuote | null {
  const { plan, orderAt, deliverThroughPublicHolidays } = input;
  if (!plan) return null;

  const maxDays = input.maxDays ?? 14;
  const holidays = asHolidaySet(input.holidayDates);

  const anyDay =
    plan.deliversMon ||
    plan.deliversTue ||
    plan.deliversWed ||
    plan.deliversThu ||
    plan.deliversFri ||
    plan.deliversSat ||
    plan.deliversSun;
  if (!anyDay) return null;

  const daysBefore = Math.min(Math.max(plan.cutoffDaysBefore ?? 0, 0), 7);
  const cutoffMinutes = parseCutoffMinutes(plan.cutoffTime);
  const orderMinuteMs = Math.floor(orderAt.getTime() / 60000) * 60000;
  const today = startOfLocalDay(orderAt);

  for (let i = 0; i < maxDays; i++) {
    const candidate = addDays(today, i);
    const flag = DAY_FLAGS[candidate.getDay()];
    if (!plan[flag]) continue;

    const ymd = toLocalYmd(candidate);
    if (!deliverThroughPublicHolidays && holidays.has(ymd)) continue;

    const cutoffAt = addDays(candidate, -daysBefore);
    cutoffAt.setHours(Math.floor(cutoffMinutes / 60), cutoffMinutes % 60, 0, 0);
    if (orderMinuteMs > cutoffAt.getTime()) continue;

    return { date: candidate, cutoffAt };
  }

  return null;
}

/** Next valid delivery calendar date (local midnight Date), or null within the search cap. */
export function computeNextDeliveryDate(input: ComputeNextDeliveryDateInput): Date | null {
  return computeDeliveryQuote(input)?.date ?? null;
}
