// Wrong-attempt counter with lock-out, used for OTP guesses and password logins.
// Redis first, in-memory fallback so a Redis outage never opens the door.

import { redis } from './redis';

const mem = new Map<string, { count: number; expiresAt: number }>();
let redisDownUntil = 0;

function memGet(key: string): number {
  const e = mem.get(key);
  if (!e) return 0;
  if (e.expiresAt <= Date.now()) {
    mem.delete(key);
    return 0;
  }
  return e.count;
}

/** Number of recorded failures for this key (0 when none or expired). */
export async function failureCount(key: string): Promise<number> {
  if (Date.now() >= redisDownUntil) {
    try {
      return Number((await redis.get(`fg:${key}`)) ?? 0);
    } catch {
      redisDownUntil = Date.now() + 30_000;
    }
  }
  return memGet(key);
}

export async function isLockedOut(key: string, max: number): Promise<boolean> {
  return (await failureCount(key)) >= max;
}

/**
 * Record one failure. The counter lives for `ttlSeconds` from the first failure.
 * Reaching `max` restarts the clock, so the lock lasts a full `ttlSeconds`
 * from the failure that triggered it.
 */
export async function recordFailure(key: string, max: number, ttlSeconds: number): Promise<number> {
  if (Date.now() >= redisDownUntil) {
    try {
      const k = `fg:${key}`;
      const count = await redis.incr(k);
      if (count === 1 || count >= max) await redis.expire(k, ttlSeconds);
      return count;
    } catch {
      redisDownUntil = Date.now() + 30_000;
    }
  }
  const prev = memGet(key);
  const count = prev + 1;
  const old = mem.get(key);
  const expiresAt =
    count === 1 || count >= max || !old ? Date.now() + ttlSeconds * 1000 : old.expiresAt;
  mem.set(key, { count, expiresAt });
  return count;
}

export async function clearFailures(key: string): Promise<void> {
  mem.delete(key);
  if (Date.now() >= redisDownUntil) {
    try {
      await redis.del(`fg:${key}`);
    } catch {
      redisDownUntil = Date.now() + 30_000;
    }
  }
}

/** One OTP code allows this many wrong guesses. */
export const OTP_MAX_WRONG = 4;
/** Password login: wrong attempts before a lock, and how long the lock lasts. */
export const PASSWORD_MAX_WRONG = 4;
export const PASSWORD_LOCK_SECONDS = 15 * 60;

export const otpFailKey = (target: string) => `otp:${target}`;
export const passwordFailKey = (userId: string) => `pw:${userId}`;
