import { describe, expect, it } from 'vitest';
import { movToStore } from '../movInput';

describe('movToStore', () => {
  it('stores blank when the amount equals the default', () => {
    expect(movToStore('1150', 1150)).toBeNull();
    expect(movToStore(' 1150 ', Number('1150.00'))).toBeNull();
  });
  it('keeps an override, including zero', () => {
    expect(movToStore('5000', 1150)).toBe(5000);
    expect(movToStore('0', 1150)).toBe(0);
  });
  it('treats blank as follow-the-default and rejects junk', () => {
    expect(movToStore('', 1150)).toBeNull();
    expect(movToStore('abc', 1150)).toBeUndefined();
    expect(movToStore('-5', 1150)).toBeUndefined();
  });
  it('a zero default makes a typed 0 follow the default', () => {
    expect(movToStore('0', 0)).toBeNull();
  });
});
