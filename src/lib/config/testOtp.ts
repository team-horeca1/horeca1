/**
 * Demo-only test OTP for the Tech Auditor (TECH-02).
 *
 * When switched on, ONE named test number gets a fixed code and no SMS is sent.
 * Every other number is untouched. The code check at login is unchanged: the
 * fixed code is stored like any other OTP and verified the normal way.
 *
 * Needs all three variables, and refuses to run on the live site:
 *   DEMO_TEST_OTP_ENABLED = "true"
 *   DEMO_TEST_PHONE       = 10-digit test mobile number
 *   DEMO_TEST_OTP_CODE    = 4-digit code
 * Live never has these variables. As a second lock, the code also refuses
 * to run when AUTH_URL points at horeca1.com or www.horeca1.com.
 */

const LIVE_HOSTS = new Set(['horeca1.com', 'www.horeca1.com']);

function authHost(env: NodeJS.ProcessEnv): string {
  try {
    return new URL(env.AUTH_URL ?? '').hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function testOtpFor(phone: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.DEMO_TEST_OTP_ENABLED !== 'true') return null;
  const testPhone = (env.DEMO_TEST_PHONE ?? '').replace(/\D/g, '').slice(-10);
  const code = (env.DEMO_TEST_OTP_CODE ?? '').trim();
  if (!/^\d{10}$/.test(testPhone) || !/^\d{4}$/.test(code)) return null;
  if (LIVE_HOSTS.has(authHost(env))) return null;
  const given = phone.replace(/\D/g, '').slice(-10);
  return given === testPhone ? code : null;
}
