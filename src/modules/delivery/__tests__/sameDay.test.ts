import { describe, expect, it } from 'vitest';
import { computeNextDeliveryDate, toLocalYmd, type DeliveryPlanSchedule } from '../nextDeliveryDate';
import { parseDeliveryDefaults, resolveSameDay } from '../deliveryDefaults';

const mwf: DeliveryPlanSchedule = {
  deliversMon: true, deliversTue: false, deliversWed: true, deliversThu: false,
  deliversFri: true, deliversSat: false, deliversSun: false,
  cutoffTime: '16:00',
};
const everyDay: DeliveryPlanSchedule = {
  ...mwf, deliversTue: true, deliversThu: true, deliversSat: true, deliversSun: true,
};
const ymd = (d: Date | null) => (d ? toLocalYmd(d) : null);
const run = (plan: DeliveryPlanSchedule, orderAt: Date) =>
  ymd(computeNextDeliveryDate({ plan, orderAt, deliverThroughPublicHolidays: false, holidayDates: [] }));

// Wed 16 Sep 2026
const wed10 = new Date(2026, 8, 16, 10, 0);
const wed1530 = new Date(2026, 8, 16, 15, 30);
const wed17 = new Date(2026, 8, 16, 17, 0);

describe('same-day delivery', () => {
  it('legacy plans (sameDay undefined) still deliver same day before cut-off', () => {
    expect(run(mwf, wed10)).toBe('2026-09-16');
  });

  it('sameDay false pushes a morning order to the next delivery day', () => {
    expect(run({ ...mwf, sameDay: false }, wed10)).toBe('2026-09-18'); // Fri
  });

  it('sameDay false with every-day delivery gives tomorrow before cut-off', () => {
    expect(run({ ...everyDay, sameDay: false }, wed10)).toBe('2026-09-17');
  });

  it('sameDay false after cut-off skips one more day', () => {
    expect(run({ ...everyDay, sameDay: false }, wed17)).toBe('2026-09-18');
  });

  it('same-day cut-off earlier than the main cut-off ends same-day early', () => {
    const plan = { ...everyDay, sameDay: true, sameDayCutoffTime: '12:00' };
    expect(run(plan, wed10)).toBe('2026-09-16');
    expect(run(plan, wed1530)).toBe('2026-09-17');
  });

  it('same-day cut-off falls back to the main cut-off', () => {
    const plan = { ...everyDay, sameDay: true, sameDayCutoffTime: null };
    expect(run(plan, wed1530)).toBe('2026-09-16');
    expect(run(plan, wed17)).toBe('2026-09-17');
  });
});

describe('delivery defaults', () => {
  const defaults = parseDeliveryDefaults({
    days: { mon: true, tue: false, wed: true, thu: false, fri: true, sat: false, sun: false },
    cutoffTime: '15:00',
    sameDay: false,
    sameDayCutoffTime: null,
  });

  it('parses stored JSON and ignores junk', () => {
    expect(defaults?.cutoffTime).toBe('15:00');
    expect(defaults?.days.wed).toBe(true);
    expect(parseDeliveryDefaults(null)).toBeNull();
    expect(parseDeliveryDefaults({ days: 'x' })).toBeNull();
  });

  it('pincode value wins over the supplier default', () => {
    expect(resolveSameDay({ sameDayAvailable: true, sameDayCutoffTime: '11:00' }, defaults)).toEqual({
      sameDay: true, sameDayCutoffTime: '11:00',
    });
  });

  it('null pincode value inherits the supplier default', () => {
    expect(resolveSameDay({ sameDayAvailable: null, sameDayCutoffTime: null }, defaults).sameDay).toBe(false);
  });

  it('no defaults at all keeps the legacy same-day behaviour', () => {
    expect(resolveSameDay({ sameDayAvailable: null, sameDayCutoffTime: null }, null).sameDay).toBe(true);
  });
});
