import { describe, expect, it } from 'vitest';
import { effectiveMov, pickPincodeMovByVendor } from '../effectiveMov';

describe('effectiveMov', () => {
  it('uses the supplier MOV when the pincode has none', () => {
    expect(effectiveMov(1000, null)).toBe(1000);
    expect(effectiveMov(1000, undefined)).toBe(1000);
  });

  it('lets a pincode lower the MOV, including to zero (Navi Mumbai case)', () => {
    expect(effectiveMov(1000, 0)).toBe(0);
    expect(effectiveMov(1000, 500)).toBe(500);
  });

  it('lets a pincode raise the MOV', () => {
    expect(effectiveMov(0, 2500)).toBe(2500);
  });

  it('never returns a negative MOV', () => {
    expect(effectiveMov(1000, -5)).toBe(0);
  });
});

describe('pickPincodeMovByVendor', () => {
  it('skips rows without a value and keeps one value per vendor', () => {
    const m = pickPincodeMovByVendor([
      { vendorId: 'a', minOrderValue: null },
      { vendorId: 'a', minOrderValue: '750.00' },
      { vendorId: 'b', minOrderValue: 0 },
      { vendorId: 'c', minOrderValue: undefined },
    ]);
    expect(m.get('a')).toBe(750);
    expect(m.get('b')).toBe(0);
    expect(m.has('c')).toBe(false);
  });
});

describe('meetsMov', () => {
  it('accepts a shortfall under one rupee', async () => {
    const { meetsMov, movShortfall } = await import('../movCheck');
    expect(meetsMov(1799.97, 5000)).toBe(false);
    expect(meetsMov(4999.01, 5000)).toBe(true);
    expect(meetsMov(1199.99, 1200)).toBe(true);
    expect(meetsMov(4999.0, 5000)).toBe(false);
    expect(meetsMov(0, 0)).toBe(true);
    expect(meetsMov(600, 0)).toBe(true);
    expect(movShortfall(1799.97, 5000)).toBe(3200);
    expect(movShortfall(1199.99, 1200)).toBe(0);
  });
});
