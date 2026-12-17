'use client';

/**
 * One pop-up for log in and sign up, on whatever page the visitor is on.
 *
 *   register:  choose type -> mobile -> OTP -> (details pop-up opens by itself)
 *   login:     mobile -> OTP
 *
 * Customers, suppliers and brands are all team accounts that sign in with a
 * mobile number and OTP. Supplier and Brand sign-up open their own pages.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, X, ArrowLeft } from 'lucide-react';
import { getSession, signIn } from 'next-auth/react';
import { cn } from '@/lib/utils';
import { FORM, FormLabel, inputClass } from '@/components/ui/form';
import { markLoginHandoff, clearLoginHandoff, prepareFreshLoginNavigation } from '@/lib/postLoginPicker';
import type { AuthModalRequest } from '@/lib/authModalLinks';

type Intent = 'login' | 'register';
type Stage = 'mobile' | 'otp' | 'exists' | 'noaccount';

const RESEND_COOLDOWN = 60;

function pretty(phone: string) {
  return phone.length === 10 ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

export function AuthModal({ request, onClose }: { request: AuthModalRequest | null; onClose: () => void }) {
  const router = useRouter();
  const [intent, setIntent] = useState<Intent>('login');
  const [stage, setStage] = useState<Stage>('mobile');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState<string[]>(['', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resend, setResend] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // A code works once. Typing the 4th digit, pasting and the button can all call verify, so only one call may run.
  const verifying = useRef(false);
  const otpRefs = [
    useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null),
  ];

  useEffect(() => {
    if (!request) return;
    setIntent(request.mode);
    setStage('mobile');
    setPhone(request.phone ?? '');
    setOtp(['', '', '', '']);
    setError('');
    setResend(0);
  }, [request]);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const startTimer = useCallback(() => {
    setResend(RESEND_COOLDOWN);
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      setResend((p) => {
        if (p <= 1) { if (timer.current) clearInterval(timer.current); return 0; }
        return p - 1;
      });
    }, 1000);
  }, []);

  if (!request) return null;
  const redirect = request.redirect;

  const sendOtp = async (mode: Intent) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'register' ? { phone, mode, intent: 'customer' } : { phone, mode }),
      });
      const data = await res.json();
      if (!data.success) {
        if (data.code === 'NO_ACCOUNT') { setStage('noaccount'); return; }
        setError(data.error || 'Could not send the OTP');
        return;
      }
      setIntent(mode);
      setStage('otp');
      startTimer();
      setTimeout(() => otpRefs[0].current?.focus(), 100);
    } catch {
      setError('Could not send the OTP. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const submitMobile = async () => {
    if (!/^[6-9]\d{9}$/.test(phone)) { setError('Enter a valid 10-digit mobile number'); return; }
    if (intent === 'login') { await sendOtp('login'); return; }
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/v1/auth/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, intent: 'customer' }),
      });
      const data = await res.json();
      if (data.success && data.data?.exists) { setStage('exists'); return; }
    } catch { /* fall through: the send call reports real problems */ }
    finally { setLoading(false); }
    await sendOtp('register');
  };

  const verify = async (code: string) => {
    if (code.length !== 4 || verifying.current) return;
    verifying.current = true;
    setLoading(true);
    setError('');
    markLoginHandoff();
    try {
      const result = await signIn('otp', {
        phone,
        loginEmail: '',
        code,
        fullName: '',
        businessName: '',
        role: 'customer',
        isRegister: intent === 'register' ? 'true' : 'false',
        redirect: false,
      });
      const alreadyIn = result?.error ? !!(await getSession())?.user : false;
      if (result?.error && !alreadyIn) {
        clearLoginHandoff();
        setError(result.code === 'locked'
          ? 'Too many wrong codes. Request a new code.'
          : 'Invalid or expired OTP. Try again.');
        setOtp(['', '', '', '']);
        setTimeout(() => otpRefs[0].current?.focus(), 50);
        return;
      }
      if (intent === 'register') {
        // New account: stay on this page. Close the pop-up so the details pop-up is the only one left.
        onClose();
        router.refresh();
        if (redirect) router.push(redirect);
      } else {
        // Return to the page the visitor was on, unless a link named a destination.
        const here = `${window.location.pathname}${window.location.search}`;
        await prepareFreshLoginNavigation(redirect ?? here, { picker: true });
        // Multi-business logins stay on this page for the account picker, so the
        // pop-up must close itself. A hard navigation simply discards it.
        onClose();
      }
    } catch {
      clearLoginHandoff();
      setError('Something went wrong. Try again.');
    } finally {
      verifying.current = false;
      setLoading(false);
    }
  };

  const onOtpInput = (i: number, value: string) => {
    if (value.length > 1) {
      const digits = value.replace(/\D/g, '').slice(0, 4);
      const next = ['', '', '', ''];
      for (let j = 0; j < digits.length; j++) next[j] = digits[j];
      setOtp(next);
      setError('');
      otpRefs[Math.min(digits.length, 3)].current?.focus();
      if (digits.length === 4) void verify(digits);
      return;
    }
    const digit = value.replace(/\D/g, '');
    const next = [...otp];
    next[i] = digit;
    setOtp(next);
    setError('');
    if (digit && i < 3) otpRefs[i + 1].current?.focus();
    if (digit && next.every((d) => d)) void verify(next.join(''));
  };

  const goPage = (path: string) => {
    const qs = new URLSearchParams();
    if (redirect) qs.set('redirect', redirect);
    if (phone.length === 10) qs.set('phone', phone);
    onClose();
    router.push(qs.size ? `${path}?${qs.toString()}` : path);
  };

  const title =
    stage === 'otp' ? 'Enter verification code'
      : stage === 'exists' ? 'You already have an account'
        : stage === 'noaccount' ? 'No account found'
          : intent === 'register' ? 'Create your account'
            : 'Log in';

  return (
    <div
      className="fixed inset-0 z-[13000] flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-full max-w-[400px] rounded-[16px] bg-white p-6 shadow-xl">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 rounded-full p-1.5 text-gray-400 hover:bg-gray-100">
          <X size={18} />
        </button>

        {stage === 'otp' && (
          <button type="button" onClick={() => { setStage('mobile'); setOtp(['', '', '', '']); setError(''); }}
            className="mb-3 flex items-center gap-1.5 text-[12px] font-bold text-gray-400 hover:text-primary">
            <ArrowLeft size={14} /> Back
          </button>
        )}

        <h2 id="auth-modal-title" className="pr-8 text-[20px] font-[800] leading-tight text-gray-900">{title}</h2>

        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}

        {stage === 'mobile' && (
          <form onSubmit={(e) => { e.preventDefault(); void submitMobile(); }} noValidate>
            <p className="mb-4 mt-1 text-[13px] text-gray-500">Enter your mobile number. We&apos;ll send an OTP.</p>
            <FormLabel htmlFor="am-phone" required>Mobile number</FormLabel>
            <input
              id="am-phone" type="tel" inputMode="numeric" autoComplete="tel-national" autoFocus maxLength={10}
              value={phone}
              onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setError(''); }}
              placeholder="10-digit mobile number"
              className={inputClass(false)}
            />
            <button type="submit" disabled={loading} className={cn(FORM.primaryBtn, 'mt-4 w-full')}>
              {loading && <Loader2 size={18} className="animate-spin" />}
              Send OTP
            </button>
            {intent === 'register' && (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <p className="mb-2 text-center text-[13px] font-bold text-gray-700">Supplier or Brand? Join here!</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => goPage('/vendor/register')}
                    className="flex-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-[800] text-amber-800 transition-colors hover:bg-amber-100">
                    Supplier
                  </button>
                  <button type="button" onClick={() => goPage('/brand/register')}
                    className="flex-1 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-[13px] font-[800] text-violet-800 transition-colors hover:bg-violet-100">
                    Brand
                  </button>
                </div>
              </div>
            )}
          </form>
        )}

        {stage === 'otp' && (
          <>
            <p className="mb-4 mt-1 text-[13px] text-gray-500">
              We sent a 4-digit code to <span className="font-bold text-gray-700">{pretty(phone)}</span>
            </p>
            <div className="my-5 flex justify-center gap-3">
              {otp.map((digit, i) => (
                <input key={i} ref={otpRefs[i]} type="text" inputMode="numeric" maxLength={4} value={digit}
                  onChange={(e) => onOtpInput(i, e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Backspace' && !otp[i] && i > 0) otpRefs[i - 1].current?.focus(); }}
                  disabled={loading}
                  className={cn(
                    'h-[56px] w-[56px] rounded-2xl border-2 text-center text-[22px] font-[800] outline-none transition-all',
                    digit ? 'border-primary bg-primary-light/40 text-primary' : 'border-[#7A8450] bg-white',
                    'focus:border-primary focus:ring-4 focus:ring-primary/10',
                    loading && 'opacity-60',
                  )}
                />
              ))}
            </div>
            <button type="button" onClick={() => void verify(otp.join(''))} disabled={loading || otp.join('').length !== 4}
              className={cn(FORM.primaryBtn, 'w-full')}>
              {loading && <Loader2 size={18} className="animate-spin" />}
              Verify and continue
            </button>
            <div className="mt-4 text-center text-[13px]">
              {resend > 0
                ? <span className="text-gray-400">Resend code in <b className="text-gray-600">{resend}s</b></span>
                : <button type="button" onClick={() => void sendOtp(intent)} disabled={loading} className="font-bold text-primary hover:underline">Resend code</button>}
            </div>
          </>
        )}

        {stage === 'exists' && (
          <>
            <p className="mb-5 mt-2 text-[14px] leading-relaxed text-gray-600">
              {pretty(phone)} is already registered with Horeca1. Log in with an OTP.
            </p>
            <button type="button" disabled={loading} onClick={() => void sendOtp('login')} className={cn(FORM.primaryBtn, 'w-full')}>
              {loading && <Loader2 size={18} className="animate-spin" />}
              Log in with OTP
            </button>
            <button type="button" onClick={() => { setStage('mobile'); setPhone(''); setError(''); }}
              className="mt-3 w-full text-center text-[13px] font-bold text-gray-500 hover:text-primary">
              Use a different number
            </button>
          </>
        )}

        {stage === 'noaccount' && (
          <>
            <p className="mb-5 mt-2 text-[14px] leading-relaxed text-gray-600">
              {pretty(phone)} isn&apos;t registered yet.
            </p>
            <button type="button" disabled={loading} onClick={() => void sendOtp('register')} className={cn(FORM.primaryBtn, 'w-full')}>
              {loading && <Loader2 size={18} className="animate-spin" />}
              Create account
            </button>
            <button type="button" onClick={() => { setStage('mobile'); setPhone(''); setError(''); }}
              className="mt-3 w-full text-center text-[13px] font-bold text-gray-500 hover:text-primary">
              Use a different number
            </button>
          </>
        )}

        {stage === 'mobile' && (
          <p className="mt-5 text-center text-[13px] text-gray-500">
            {intent === 'login' ? 'New to Horeca1? ' : 'Already have an account? '}
            <button type="button" className="font-[800] text-primary hover:underline"
              onClick={() => {
                const next: Intent = intent === 'login' ? 'register' : 'login';
                setIntent(next);
                setStage('mobile');
                setError('');
              }}>
              {intent === 'login' ? 'Create an account' : 'Log in'}
            </button>
          </p>
        )}

        {stage === 'mobile' && intent === 'login' && (
          <p className="mt-3 text-center text-[11px] text-gray-400">
            <Link href="/login?staff=1" className="hover:text-gray-600">Staff login</Link>
          </p>
        )}
      </div>
    </div>
  );
}
