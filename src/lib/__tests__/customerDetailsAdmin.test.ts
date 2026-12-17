import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/modules/vendor/vendor.service', () => ({ VendorService: class {} }));

import { mergeRow } from '../customerDetailsAdmin';

const none = { fullName: '', businessName: '', pincode: '', phone: '9892392597' };

describe('mergeRow', () => {
  it('fills only what is missing', () => {
    const r = mergeRow({ ...none, fullName: 'Anita Rao' }, { newName: 'Someone Else', newBusinessName: 'Spice Route', newPincode: '400001' });
    expect(r).toMatchObject({ fullName: 'Anita Rao', businessName: 'Spice Route', pincode: '400001', changed: true });
  });
  it('never overwrites a real value', () => {
    const cur = { fullName: 'Anita Rao', businessName: 'Spice Route', pincode: '400001', phone: '9892392597' };
    expect(mergeRow(cur, { newName: 'X Y', newBusinessName: 'Z Z', newPincode: '110001' }).changed).toBe(false);
  });
  it('rejects a mobile number or filler as a name', () => {
    expect(mergeRow(none, { newName: '9892392597' }).invalid).toBeTruthy();
    expect(mergeRow(none, { newBusinessName: 'My Business' }).invalid).toBeTruthy();
  });
  it('rejects a bad pincode and accepts digits with spaces', () => {
    expect(mergeRow(none, { newPincode: '4000' }).invalid).toBeTruthy();
    expect(mergeRow(none, { newPincode: '400 001' }).pincode).toBe('400001');
  });
  it('treats a blank row as no change', () => {
    expect(mergeRow(none, {}).changed).toBe(false);
  });
});
