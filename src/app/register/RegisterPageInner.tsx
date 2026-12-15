'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { signIn, useSession } from 'next-auth/react';
import { Loader2, ArrowLeft, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FORM, FormField, inputClass } from '@/components/ui/form';
import { RegisterRolePicker } from '@/components/auth/RegisterRolePicker';
import { ExistingPhoneModal } from '@/components/auth/ExistingPhoneModal';
import { accountLabelFromCheck, existingPhoneRedirect } from '@/lib/auth/phoneCheckLabels';
import type { PhoneCheckResult } from '@/lib/auth/checkPhoneLookup';

const RESEND_COOLDOWN = 60;

type Step = 'form' | 'otp' | 'success';

/**
 * Customer sign-up: mobile number, then OTP. Nothing else is asked here.
 * Name, business name and pincode are collected by the permanent pop-up
 * (MandatoryDetailsGate) the moment the new customer lands on the site.
 */
export default function RegisterPageInner() {
  const params = useSearchParams();
  const router = useRouter();
  const redirectTo = params?.get('redirect') || null;
  const role = params?.get('role');
  const prefilledPhone = params?.get('phone')?.replace(/\D/g, '').slice(-10) ?? '';
  const prefilledEmail = (params?.get('email') ?? '').trim().toLowerCase();
  const { status: sessionStatus } = useSession();

  useEffect(() => {
    if (role === 'vendor') {
      const qs = redirectTo ? `?redirect=${encodeURIComponent(redirectTo)}` : '';
      router.replace(`/vendor/register${qs}`);
    } else if (role === 'brand') {
      const qs = redirectTo ? `?redirect=${encodeURIComponent(redirectTo)}` : '';
      router.replace(`/brand/register${qs}`);
    }
  }, [role, redirectTo, router]);

  const [step, setStep] = useState<Step>('form');

  useEffect(() => {
    if (sessionStatus !== 'authenticated') return;
    if (step === 'otp' || step === 'success') return;
    if (role === 'customer') {
      window.location.href = '/businesses?add=buyer';
      return;
    }
    window.location.href = '/businesses';
  }, [sessionStatus, step, role]);

  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [phone, setPhone] = useState(prefilledPhone);
  const [phoneError, setPhoneError] = useState('');

  const [existingPhoneModal, setExistingPhoneModal] = useState<{
    phone: string;
    hcidDisplay?: string;
    accountLabel: string;
    suggestedAction: 'login_to_link' | 'login_only';
  } | null>(null);

  const [otp, setOtp] = useState<string[]>(['', '', '', '']);
  const otpRefs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const [resendTimer, setResendTimer] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startResendTimer = useCallback(() => {
    setResendTimer(RESEND_COOLDOWN);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendTimer(prev => {
        if (prev <= 1) { if (timerRef.current) clearInterval(timerRef.current); return 0; }
        return prev - 1;
      });
    }, 1000);
  }, []);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  const goPostLogin = useCallback(() => {
    window.location.href = redirectTo || '/';
  }, [redirectTo]);

  const handleSendOtp = async () => {
    setApiError('');
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setPhoneError('Enter a valid 10-digit mobile number');
      return;
    }
    setPhoneError('');

    setIsLoading(true);
    try {
      const checkRes = await fetch('/api/v1/auth/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, intent: 'customer' }),
      });
      const checkData = await checkRes.json();
      if (checkData.success && checkData.data?.exists) {
        const data = checkData.data as PhoneCheckResult;
        setExistingPhoneModal({
          phone,
          hcidDisplay: data.hcidDisplay,
          accountLabel: accountLabelFromCheck(data),
          suggestedAction: data.suggestedAction === 'login_only' ? 'login_only' : 'login_to_link',
        });
        return;
      }

      const res = await fetch('/api/v1/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, mode: 'register', intent: 'customer' }),
      });
      const data = await res.json();
      if (!data.success) {
        setApiError(data.error || 'Failed to send OTP');
        return;
      }
      setStep('otp');
      startResendTimer();
      setTimeout(() => otpRefs[0].current?.focus(), 100);
    } catch { setApiError('Failed to send OTP. Please try again.'); }
    finally { setIsLoading(false); }
  };

  const handleVerifyOtp = async (code: string) => {
    if (code.length !== 4 || isLoading) return;
    setIsLoading(true);
    setApiError('');
    try {
      const result = await signIn('otp', {
        phone,
        loginEmail: '',
        code,
        role: 'customer',
        isRegister: 'true',
        redirect: false,
      });
      if (result?.error) {
        setApiError(
          result.code === 'locked'
            ? 'Too many wrong codes. Please request a new code.'
            : 'Invalid or expired OTP. Please try again.',
        );
        setOtp(['', '', '', '']);
        setTimeout(() => otpRefs[0].current?.focus(), 50);
      } else {
        setStep('success');
        setTimeout(() => goPostLogin(), 600);
      }
    } catch { setApiError('Something went wrong. Please try again.'); }
    finally { setIsLoading(false); }
  };

  const handleOtpInput = (i: number, value: string) => {
    if (value.length > 1) {
      const digits = value.replace(/\D/g, '').slice(0, 4);
      const next = ['', '', '', ''];
      for (let j = 0; j < digits.length; j++) next[j] = digits[j];
      setOtp(next);
      setApiError('');
      otpRefs[Math.min(digits.length, 3)]?.current?.focus();
      if (digits.length === 4) handleVerifyOtp(digits);
      return;
    }
    const digit = value.replace(/\D/g, '');
    const next = [...otp];
    next[i] = digit;
    setOtp(next);
    setApiError('');
    if (digit && i < 3) otpRefs[i + 1].current?.focus();
    if (digit && next.every(d => d)) handleVerifyOtp(next.join(''));
  };

  const registerOptionsQs = new URLSearchParams();
  if (redirectTo) registerOptionsQs.set('redirect', redirectTo);
  if (phone.length === 10) registerOptionsQs.set('phone', phone);
  if (prefilledEmail.includes('@')) registerOptionsQs.set('email', prefilledEmail);
  const registerOptionsHref = registerOptionsQs.size
    ? `/register?${registerOptionsQs.toString()}`
    : '/register';

  if (!role || (role !== 'customer' && role !== 'vendor' && role !== 'brand')) {
    return (
      <RegisterRolePicker
        redirectTo={redirectTo}
        phone={prefilledPhone.length === 10 ? prefilledPhone : null}
        email={prefilledEmail.includes('@') ? prefilledEmail : null}
      />
    );
  }

  if (role === 'vendor' || role === 'brand') {
    return (
      <div className="flex items-center justify-center px-4 py-12 min-h-[calc(100vh-180px)]">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    );
  }

  if (step === 'success') {
    return (
      <CenteredCard>
        <div className="p-8 text-center">
          <div className="w-20 h-20 bg-primary-light rounded-full flex items-center justify-center mx-auto mb-6">
            <Check size={42} className="text-primary" strokeWidth={2.5} />
          </div>
          <h1 className="text-[24px] font-[800] text-gray-800 mb-2">Welcome to Horeca1!</h1>
          <p className="text-[14px] text-gray-500 flex items-center justify-center gap-2">
            <Loader2 size={15} className="animate-spin" /> Signing you in…
          </p>
        </div>
      </CenteredCard>
    );
  }

  if (step === 'otp') {
    return (
      <CenteredCard>
        <div className="p-6 sm:p-8">
          <button onClick={() => { setStep('form'); setOtp(['', '', '', '']); setApiError(''); }}
            className="flex items-center gap-1.5 text-[12px] font-bold text-gray-400 hover:text-primary transition-colors mb-5 -ml-1">
            <ArrowLeft size={14} /> Back
          </button>
          <h1 className="text-[22px] font-[800] text-gray-800 mb-1 leading-tight">Enter verification code</h1>
          <p className="text-[13px] text-gray-400 mb-6">
            We sent a 4-digit code to{' '}
            <span className="font-bold text-gray-700">
              +91 {phone.slice(0, 5)} {phone.slice(5)}
            </span>
          </p>
          {apiError && <ErrorBanner>{apiError}</ErrorBanner>}
          <div className="flex gap-3 justify-center my-6">
            {otp.map((digit, i) => (
              <input key={i} ref={otpRefs[i]} type="text" inputMode="numeric" maxLength={4}
                value={digit} onChange={e => handleOtpInput(i, e.target.value)}
                onKeyDown={e => { if (e.key === 'Backspace' && !otp[i] && i > 0) otpRefs[i - 1].current?.focus(); }}
                disabled={isLoading}
                className={cn(
                  'w-[58px] h-[58px] text-center text-[22px] font-[800] border-2 rounded-2xl outline-none transition-all',
                  digit ? 'border-primary bg-primary-light/40 text-primary ring-2 ring-primary/10' : 'border-gray-200 bg-[#FAFAFA] focus:bg-white',
                  'focus:border-primary focus:ring-4 focus:ring-primary/10',
                  isLoading && 'opacity-60 cursor-not-allowed',
                )}
              />
            ))}
          </div>
          <button onClick={() => handleVerifyOtp(otp.join(''))} disabled={isLoading || otp.join('').length !== 4}
            className={cn(FORM.primaryBtn, 'w-full py-3.5')}>
            {isLoading && <Loader2 size={18} className="animate-spin" />}
            Verify and continue
          </button>
          <div className="text-center mt-5">
            {resendTimer > 0 ? (
              <p className="text-[13px] text-gray-400">Resend code in <span className="font-bold text-gray-600">{resendTimer}s</span></p>
            ) : (
              <button onClick={handleSendOtp} disabled={isLoading} className="text-[13px] text-primary font-bold hover:underline disabled:opacity-50">
                Resend Code
              </button>
            )}
          </div>
        </div>
      </CenteredCard>
    );
  }

  return (
    <CenteredCard>
      <div className="p-6 sm:p-8">
        <Link
          href={registerOptionsHref}
          className="inline-flex items-center gap-1.5 text-[12px] font-bold text-gray-400 hover:text-primary transition-colors mb-4"
        >
          <ArrowLeft size={14} /> All signup options
        </Link>
        <h1 className="text-[22px] font-[800] text-gray-800 mb-1 leading-tight">Create your account</h1>
        <p className="text-[13px] text-gray-500 mb-5">Enter your mobile number. We&apos;ll send a code to verify it.</p>
        {apiError && <ErrorBanner>{apiError}</ErrorBanner>}
        <form onSubmit={(e) => { e.preventDefault(); void handleSendOtp(); }} noValidate>
          <FormField label="Mobile number" required error={phoneError}>
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              autoFocus
              maxLength={10}
              value={phone}
              onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setPhoneError(''); setApiError(''); }}
              placeholder="10-digit mobile number"
              className={inputClass(!!phoneError)}
            />
          </FormField>
          <button type="submit" disabled={isLoading} className={cn(FORM.primaryBtn, 'w-full mt-5')}>
            {isLoading && <Loader2 size={18} className="animate-spin" />}
            Send OTP
          </button>
        </form>
        <p className="text-[13px] text-gray-500 text-center mt-5">
          Already have an account?{' '}
          <Link href={`/login${redirectTo ? `?redirect=${encodeURIComponent(redirectTo)}` : ''}`}
            className="text-primary font-[800] hover:underline">
            Login
          </Link>
        </p>
      </div>

      <ExistingPhoneModal
        isOpen={!!existingPhoneModal}
        phone={existingPhoneModal?.phone ?? ''}
        hcidDisplay={existingPhoneModal?.hcidDisplay}
        accountLabel={existingPhoneModal?.accountLabel ?? 'Customer'}
        intent="customer"
        redirectTo={existingPhoneRedirect(
          'customer',
          existingPhoneModal?.suggestedAction ?? 'login_to_link',
        )}
        suggestedAction={existingPhoneModal?.suggestedAction ?? 'login_to_link'}
        contactType="phone"
        onClose={() => setExistingPhoneModal(null)}
        onUseDifferentNumber={() => {
          setExistingPhoneModal(null);
          setPhone('');
          setApiError('');
        }}
      />
    </CenteredCard>
  );
}

function CenteredCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center px-4 py-12 min-h-[calc(100vh-180px)]">
      <div className="w-full max-w-[460px] bg-white rounded-[20px] shadow-[0_8px_30px_rgba(0,0,0,0.04)] border border-[#EEEEEE] overflow-hidden">
        {children}
      </div>
    </div>
  );
}

function ErrorBanner({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-4 text-[13px] text-red-600 font-medium">
      {children}
    </div>
  );
}
