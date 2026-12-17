import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/redis', () => ({
  redis: {
    get: () => Promise.reject(new Error('down')),
    incr: () => Promise.reject(new Error('down')),
    expire: () => Promise.reject(new Error('down')),
    del: () => Promise.reject(new Error('down')),
  },
}));

import { clearFailures, isLockedOut, recordFailure } from '../failureGuard';
import { getClientIp } from '../utils';

const req = (h: Record<string, string>) => ({ headers: { get: (k: string) => h[k.toLowerCase()] ?? null } });

describe('failureGuard (memory fallback)', () => {
  beforeEach(async () => { await clearFailures('k'); });

  it('locks on the 4th wrong attempt and not before', async () => {
    for (let i = 0; i < 3; i++) {
      await recordFailure('k', 4, 60);
      expect(await isLockedOut('k', 4)).toBe(false);
    }
    await recordFailure('k', 4, 60);
    expect(await isLockedOut('k', 4)).toBe(true);
  });

  it('clearFailures lifts the lock', async () => {
    for (let i = 0; i < 4; i++) await recordFailure('k', 4, 60);
    await clearFailures('k');
    expect(await isLockedOut('k', 4)).toBe(false);
  });

  it('keys are independent', async () => {
    for (let i = 0; i < 4; i++) await recordFailure('k', 4, 60);
    expect(await isLockedOut('other', 4)).toBe(false);
  });
});

describe('getClientIp', () => {
  it('prefers x-real-ip over anything the visitor sends', () => {
    expect(getClientIp(req({ 'x-real-ip': '1.2.3.4', 'x-forwarded-for': '9.9.9.9, 1.2.3.4' }))).toBe('1.2.3.4');
  });
  it('without x-real-ip uses the LAST forwarded entry, not the first', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '9.9.9.9, 1.2.3.4' }))).toBe('1.2.3.4');
  });
  it('falls back to unknown', () => {
    expect(getClientIp(req({}))).toBe('unknown');
  });
});
