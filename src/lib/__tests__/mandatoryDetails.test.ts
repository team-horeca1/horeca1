import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/modules/vendor/vendor.service', () => ({ VendorService: class {} }));

import { evaluateMandatoryDetails, isRealName, isValidPincode } from '../mandatoryDetails';

describe('isRealName', () => {
  it('rejects blank, one character and digits-only', () => {
    expect(isRealName('', '9892392597')).toBe(false);
    expect(isRealName('A', '9892392597')).toBe(false);
    expect(isRealName('9892392597', '9892392597')).toBe(false);
    expect(isRealName('+91 98923 92597', '9892392597')).toBe(false);
    expect(isRealName('12345', null)).toBe(false);
  });
  it('accepts real names, including non-Latin scripts', () => {
    expect(isRealName('Sri Balaji Dosa', '9892392597')).toBe(true);
    expect(isRealName('रमेश कुमार', null)).toBe(true);
    expect(isRealName('3 Brothers Cafe', '9892392597')).toBe(true);
  });
});

describe('placeholders and pre-fill', () => {
  it('treats system fillers as missing', () => {
    expect(isRealName('My Business', '8779088910')).toBe(false);
    expect(isRealName('  my   business ', null)).toBe(false);
  });
  it('hands back empty strings for fillers and the mobile number', () => {
    const r = evaluateMandatoryDetails({ fullName: '8779088910', businessName: 'My Business', pincode: '', phone: '8779088910' });
    expect(r.fullName).toBe('');
    expect(r.businessName).toBe('');
    expect(r.pincode).toBe('');
    expect(r.missing).toEqual(['fullName', 'businessName', 'pincode']);
  });
});

describe('isValidPincode', () => {
  it('needs exactly 6 digits', () => {
    expect(isValidPincode('400705')).toBe(true);
    expect(isValidPincode('40070')).toBe(false);
    expect(isValidPincode('4007055')).toBe(false);
    expect(isValidPincode('40070a')).toBe(false);
    expect(isValidPincode(null)).toBe(false);
  });
});

describe('evaluateMandatoryDetails', () => {
  it('lists exactly what is missing', () => {
    const r = evaluateMandatoryDetails({ fullName: '9892392597', businessName: 'Sri Balaji Dosa', pincode: '', phone: '9892392597' });
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual(['fullName', 'pincode']);
  });
  it('is complete when all three are real', () => {
    const r = evaluateMandatoryDetails({ fullName: 'Ramesh Kumar', businessName: 'Sri Balaji Dosa', pincode: '400705', phone: '9892392597' });
    expect(r.complete).toBe(true);
    expect(r.missing).toEqual([]);
  });
  it('treats a business name equal to the mobile as missing', () => {
    const r = evaluateMandatoryDetails({ fullName: 'Ramesh', businessName: '9892392597', pincode: '400705', phone: '+919892392597' });
    expect(r.missing).toEqual(['businessName']);
  });
});
