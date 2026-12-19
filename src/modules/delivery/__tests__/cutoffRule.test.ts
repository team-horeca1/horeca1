import { describe, expect, it } from 'vitest';
import { computeDeliveryQuote, computeNextDeliveryDate, toLocalYmd, type DeliveryPlanSchedule } from '../nextDeliveryDate';
import { parseDeliveryDefaults } from '../deliveryDefaults';

const mwf: DeliveryPlanSchedule = {
  deliversMon: true, deliversTue: false, deliversWed: true, deliversThu: false,
  deliversFri: true, deliversSat: false, deliversSun: false,
  cutoffTime: '09:00', cutoffDaysBefore: 0,
};
const everyDay: DeliveryPlanSchedule = { ...mwf, deliversTue: true, deliversThu: true, deliversSat: true, deliversSun: true };
const ymd = (d: Date | null) => (d ? toLocalYmd(d) : null);
const next = (plan: DeliveryPlanSchedule, orderAt: Date) =>
  ymd(computeNextDeliveryDate({ plan, orderAt, deliverThroughPublicHolidays: false, holidayDates: [] }));

// Thursday 17 Dec 2026 is the delivery day in the examples below.
const wed2300 = new Date(2026, 11, 16, 23, 0);
const thu0800 = new Date(2026, 11, 17, 8, 0);
const thu0900 = new Date(2026, 11, 17, 9, 0);
const thu0930 = new Date(2026, 11, 17, 9, 30);

describe('single cut-off rule', () => {
  it('same day 9 AM: late-night and early-morning orders go out that day', () => {
    expect(next(everyDay, wed2300)).toBe('2026-12-17');
    expect(next(everyDay, thu0800)).toBe('2026-12-17');
    expect(next(everyDay, thu0900)).toBe('2026-12-17');
  });

  it('same day 9 AM: 9:30 AM misses the day and goes to the next delivery day', () => {
    expect(next(everyDay, thu0930)).toBe('2026-12-18');
    expect(next(mwf, thu0930)).toBe('2026-12-18'); // Friday
  });

  it('day before 5 PM: an 8 AM order on the day is too late for that day', () => {
    const plan = { ...everyDay, cutoffTime: '17:00', cutoffDaysBefore: 1 };
    expect(next(plan, new Date(2026, 11, 16, 16, 59))).toBe('2026-12-17');
    expect(next(plan, new Date(2026, 11, 16, 18, 0))).toBe('2026-12-18');
    expect(next(plan, thu0800)).toBe('2026-12-18');
  });

  it('two days before 12 PM works for transporter lead times', () => {
    const plan = { ...everyDay, cutoffTime: '12:00', cutoffDaysBefore: 2 };
    expect(next(plan, new Date(2026, 11, 15, 11, 0))).toBe('2026-12-17');
    expect(next(plan, new Date(2026, 11, 15, 14, 0))).toBe('2026-12-18');
  });

  it('plans stored before the field existed behave as same day', () => {
    const legacy = { ...everyDay, cutoffTime: '16:00', cutoffDaysBefore: undefined };
    expect(next(legacy, new Date(2026, 11, 17, 15, 59))).toBe('2026-12-17');
    expect(next(legacy, new Date(2026, 11, 17, 16, 1))).toBe('2026-12-18');
  });

  it('skips unticked days and holidays', () => {
    const r = computeNextDeliveryDate({
      plan: mwf, orderAt: thu0930, deliverThroughPublicHolidays: false, holidayDates: ['2026-12-18'],
    });
    expect(ymd(r)).toBe('2026-12-21'); // Friday is a holiday, next ticked day is Monday
  });

  it('reports when the window for the chosen date closes', () => {
    const q = computeDeliveryQuote({ plan: everyDay, orderAt: thu0800, deliverThroughPublicHolidays: false, holidayDates: [] });
    expect(q && q.cutoffAt.getHours()).toBe(9);
    expect(q && toLocalYmd(q.cutoffAt)).toBe('2026-12-17');
  });

  it('no ticked days means no date', () => {
    const none = { ...mwf, deliversMon: false, deliversWed: false, deliversFri: false };
    expect(next(none, thu0800)).toBeNull();
  });
});

describe('supplier preset parsing', () => {
  it('reads days, cut-off time and cut-off day, and ignores junk', () => {
    const d = parseDeliveryDefaults({ days: { mon: true }, cutoffTime: '09:00', cutoffDaysBefore: 1 });
    expect(d?.days.mon).toBe(true);
    expect(d?.days.tue).toBe(false);
    expect(d?.cutoffDaysBefore).toBe(1);
    expect(parseDeliveryDefaults({ days: 'x' })).toBeNull();
    expect(parseDeliveryDefaults({ days: {}, cutoffDaysBefore: 9 })?.cutoffDaysBefore).toBe(2);
  });
});
