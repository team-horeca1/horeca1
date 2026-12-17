import { describe, expect, it } from 'vitest';
import { roundInvoiceTotal } from './invoiceRounding';

describe('roundInvoiceTotal', () => {
  it('rounds .50 to .99 up', () => {
    expect(roundInvoiceTotal(562.99)).toEqual({ exact: 562.99, roundOff: 0.01, rounded: 563 });
    expect(roundInvoiceTotal(100.5)).toEqual({ exact: 100.5, roundOff: 0.5, rounded: 101 });
  });
  it('rounds .01 to .49 down', () => {
    expect(roundInvoiceTotal(1305.01)).toEqual({ exact: 1305.01, roundOff: -0.01, rounded: 1305 });
    expect(roundInvoiceTotal(250.49)).toEqual({ exact: 250.49, roundOff: -0.49, rounded: 250 });
  });
  it('leaves whole rupees alone', () => {
    expect(roundInvoiceTotal(450)).toEqual({ exact: 450, roundOff: 0, rounded: 450 });
  });
  it('is not fooled by float noise', () => {
    expect(roundInvoiceTotal(536.19 + 13.4 + 13.4).rounded).toBe(563);
    expect(roundInvoiceTotal(0.1 + 0.2 + 99.2).rounded).toBe(100);
  });
});

import { payableTotal } from './invoiceRounding';
describe('payableTotal', () => {
  it('rounds the amount charged', () => {
    expect(payableTotal(562.99)).toBe(563);
    expect(payableTotal(1305.01)).toBe(1305);
  });
  it('keeps zero at zero and floors positive totals at 1', () => {
    expect(payableTotal(0)).toBe(0);
    expect(payableTotal(0.3)).toBe(1);
  });
});
