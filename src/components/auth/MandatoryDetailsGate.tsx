'use client';

/**
 * Permanent pop-up for a signed-in customer who is missing their name, business
 * name or delivery pincode. No close button: the three details are required.
 * A guest who never logs in is never shown it and can browse freely.
 *
 * After saving, a pincode no supplier serves gets a plain regret message and an
 * invitation to explore; ordering stays unavailable there through the existing
 * pincode service-area rules.
 */

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useStableSession } from '@/hooks/useStableSession';
import { FormLabel, inputClass, FORM } from '@/components/ui/form';
import { cn } from '@/lib/utils';
import { isAdminBuyerImpersonationActive } from '@/lib/clearImpersonation';
import { notifyAccountsRefresh } from '@/lib/addressUsability';

const EXCLUDED_PREFIXES = ['/login', '/register', '/admin', '/vendor', '/brand', '/d', '/r', '/pay', '/payout'];

type Phase = 'closed' | 'form' | 'unserved';

interface Gate {
  complete: boolean;
  fullName: string;
  businessName: string;
  pincode: string;
}

export function MandatoryDetailsGate() {
  const { session, isAuthenticated, update } = useStableSession();
  const pathname = usePathname() ?? '';
  const [phase, setPhase] = useState<Phase>('closed');
  const [businessName, setBusinessName] = useState('');
  const [fullName, setFullName] = useState('');
  const [pincode, setPincode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedPincode, setSavedPincode] = useState('');

  const u = (session?.user ?? {}) as Record<string, unknown>;
  const userId = (u.id as string | undefined) ?? '';
  const accountId = (u.activeBusinessAccountId as string | undefined) ?? '';
  const acctType = u.activeBusinessAccountType as
    | { isCustomer?: boolean; isVendor?: boolean; isBrand?: boolean }
    | undefined;
  const isCustomerContext = acctType
    ? acctType.isCustomer === true && acctType.isVendor !== true && acctType.isBrand !== true
    : u.role === 'customer';
  const onExcludedRoute = EXCLUDED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  const eligible =
    isAuthenticated && !!userId && u.role !== 'admin' && isCustomerContext && !onExcludedRoute;

  useEffect(() => {
    if (!eligible || isAdminBuyerImpersonationActive()) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/v1/me/mandatory-details', { credentials: 'include' });
        const json = (await res.json()) as { success?: boolean; data?: Gate };
        if (cancelled || !json.success || !json.data) return;
        if (json.data.complete) {
          setPhase((p) => (p === 'unserved' ? p : 'closed'));
          return;
        }
        setFullName(json.data.fullName);
        setBusinessName(json.data.businessName);
        setPincode(json.data.pincode);
        setPhase('form');
      } catch {
        /* a failed check never blocks the site */
      }
    })();
    return () => { cancelled = true; };
  }, [eligible, userId, accountId]);

  const submit = useCallback(async () => {
    const next: Record<string, string> = {};
    if (businessName.trim().length < 2) next.businessName = 'Enter your business or restaurant name';
    if (fullName.trim().length < 2) next.fullName = 'Enter your name';
    if (!/^\d{6}$/.test(pincode.trim())) next.pincode = 'Pincode must be 6 digits';
    setErrors(next);
    setApiError('');
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const res = await fetch('/api/v1/me/mandatory-details', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          businessName: businessName.trim(),
          pincode: pincode.trim(),
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        data?: { served: boolean };
        error?: { message?: string; field?: string } | string;
      };
      if (!json.success || !json.data) {
        const err = json.error;
        const msg = typeof err === 'string' ? err : err?.message;
        const field = typeof err === 'object' ? err?.field : undefined;
        if (field) setErrors({ [field]: msg ?? 'Check this field' });
        else setApiError(msg ?? 'Could not save. Try again.');
        return;
      }
      try { localStorage.setItem('user_pincode', pincode.trim()); } catch { /* private mode */ }
      notifyAccountsRefresh();
      await update({});
      if (json.data.served) {
        setPhase('closed');
      } else {
        setSavedPincode(pincode.trim());
        setPhase('unserved');
      }
    } catch {
      setApiError('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }, [businessName, fullName, pincode, update]);

  if (phase === 'closed') return null;

  return (
    <div
      className="fixed inset-0 z-[13000] flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mandatory-gate-title"
    >
      <div className="w-full max-w-[400px] rounded-[16px] bg-white p-6 shadow-xl">
        {phase === 'unserved' ? (
          <>
            <h2 id="mandatory-gate-title" className="text-[20px] font-[800] text-gray-900 leading-tight">
              Hey, we are so sorry
            </h2>
            <p className="mt-2 text-[14px] text-gray-600 leading-relaxed">
              We don&apos;t serve {savedPincode} yet. You&apos;re welcome to explore the website.
            </p>
            <button
              type="button"
              onClick={() => setPhase('closed')}
              className={cn(FORM.primaryBtn, 'mt-5 w-full')}
            >
              Explore the website
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => { e.preventDefault(); void submit(); }}
            noValidate
          >
            <h2 id="mandatory-gate-title" className="text-[20px] font-[800] text-gray-900 leading-tight">
              Tell us who you are
            </h2>
            <p className="mt-1 mb-4 text-[13px] text-gray-500 leading-snug">
              Your mobile is verified. Three details and you&apos;re in.
            </p>
            {apiError && (
              <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">{apiError}</p>
            )}
            <div className="space-y-3">
              <div>
                <FormLabel htmlFor="mg-business" required>Business or restaurant name</FormLabel>
                <input
                  id="mg-business"
                  autoFocus
                  value={businessName}
                  onChange={(e) => { setBusinessName(e.target.value); setErrors((p) => ({ ...p, businessName: '' })); }}
                  placeholder="Spice Route Kitchen"
                  className={inputClass(!!errors.businessName)}
                  maxLength={120}
                  autoComplete="organization"
                />
                {errors.businessName && <p className="mt-1 text-[12px] text-red-600">{errors.businessName}</p>}
              </div>
              <div>
                <FormLabel htmlFor="mg-name" required>Your name</FormLabel>
                <input
                  id="mg-name"
                  value={fullName}
                  onChange={(e) => { setFullName(e.target.value); setErrors((p) => ({ ...p, fullName: '' })); }}
                  placeholder="Anita Rao"
                  className={inputClass(!!errors.fullName)}
                  maxLength={80}
                  autoComplete="name"
                />
                {errors.fullName && <p className="mt-1 text-[12px] text-red-600">{errors.fullName}</p>}
              </div>
              <div>
                <FormLabel htmlFor="mg-pin" required>Delivery pincode</FormLabel>
                <input
                  id="mg-pin"
                  value={pincode}
                  onChange={(e) => { setPincode(e.target.value.replace(/\D/g, '').slice(0, 6)); setErrors((p) => ({ ...p, pincode: '' })); }}
                  placeholder="400001"
                  className={inputClass(!!errors.pincode)}
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="postal-code"
                />
                {errors.pincode
                  ? <p className="mt-1 text-[12px] text-red-600">{errors.pincode}</p>
                  : <p className="mt-1 text-[12px] text-gray-400">We use it to check which suppliers can serve you.</p>}
              </div>
            </div>
            <button type="submit" disabled={saving} className={cn(FORM.primaryBtn, 'mt-5 w-full')}>
              {saving && <Loader2 size={18} className="animate-spin" />}
              Continue
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
