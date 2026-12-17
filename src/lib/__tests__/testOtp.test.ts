import { describe, it, expect } from 'vitest';
import { testOtpFor } from '../config/testOtp';

const base = {
  DEMO_TEST_OTP_ENABLED: 'true',
  DEMO_TEST_PHONE: '9000000001',
  DEMO_TEST_OTP_CODE: '1234',
  AUTH_URL: 'https://demo.horeca1.com',
} as unknown as NodeJS.ProcessEnv;

describe('testOtpFor', () => {
  it('returns the fixed code for the test number only', () => {
    expect(testOtpFor('9000000001', base)).toBe('1234');
    expect(testOtpFor('+919000000001', base)).toBe('1234');
    expect(testOtpFor('9000000002', base)).toBeNull();
  });
  it('is off unless the flag is exactly true', () => {
    expect(testOtpFor('9000000001', { ...base, DEMO_TEST_OTP_ENABLED: '1' })).toBeNull();
    expect(testOtpFor('9000000001', { ...base, DEMO_TEST_OTP_ENABLED: undefined })).toBeNull();
    expect(testOtpFor('9000000001', {} as NodeJS.ProcessEnv)).toBeNull();
  });
  it('is off when the number or code is malformed or missing', () => {
    expect(testOtpFor('9000000001', { ...base, DEMO_TEST_OTP_CODE: '12' })).toBeNull();
    expect(testOtpFor('9000000001', { ...base, DEMO_TEST_PHONE: '123' })).toBeNull();
    expect(testOtpFor('9000000001', { ...base, DEMO_TEST_OTP_CODE: undefined })).toBeNull();
  });
  it('refuses on the live host even with every variable set', () => {
    expect(testOtpFor('9000000001', { ...base, AUTH_URL: 'https://horeca1.com' })).toBeNull();
    expect(testOtpFor('9000000001', { ...base, AUTH_URL: 'https://www.horeca1.com/' })).toBeNull();
  });
});
