'use client';

import Link from 'next/link';
import { X, Phone, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FORM } from '@/components/ui/form';

export type ExistingPhoneIntent = 'vendor' | 'brand' | 'customer';

interface ExistingPhoneModalProps {
  isOpen: boolean;
  phone: string;
  hcidDisplay?: string;
  accountLabel: string;
  intent: ExistingPhoneIntent;
  redirectTo: string;
  suggestedAction: 'login_to_link' | 'login_only';
  contactType?: 'phone' | 'email';
  onClose: () => void;
  onUseDifferentNumber: () => void;
}

function intentCopy(
  contactType: 'phone' | 'email',
): { title: string; body: string; cta: string; contactLabel: string; useDifferent: string } {
  const isEmail = contactType === 'email';
  return {
    title: 'You already have an account',
    body: isEmail
      ? 'This email is already registered with Horeca1. Log in with an OTP.'
      : 'This number is already registered with Horeca1. Log in with an OTP.',
    cta: 'Log in with OTP',
    contactLabel: isEmail ? 'Email' : 'Mobile',
    useDifferent: isEmail ? 'Use a different email' : 'Use a different number',
  };
}

export function ExistingPhoneModal({
  isOpen,
  phone,
  redirectTo,
  contactType = 'phone',
  onClose,
  onUseDifferentNumber,
}: ExistingPhoneModalProps) {
  if (!isOpen) return null;

  const digits = phone.replace(/\D/g, '').slice(-10);
  const loginQs = new URLSearchParams();
  if (contactType === 'email') loginQs.set('email', phone.trim().toLowerCase());
  else if (digits) loginQs.set('phone', digits);
  if (redirectTo) loginQs.set('redirect', redirectTo);
  const loginHref = `/login?${loginQs.toString()}`;

  const copy = intentCopy(contactType);

  return (
    <div className="fixed inset-0 z-[14000] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-[20px] w-full max-w-[480px] overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.08)] border border-gray-100 animate-in zoom-in-95 duration-150">
        <div className="p-6 border-b border-gray-100 flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0">
            <Phone size={22} className="text-amber-600" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-[17px] font-[800] text-[#181725] leading-snug">{copy.title}</h3>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">{copy.body}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
            <X size={16} className="text-gray-400 hover:text-gray-700" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-xl border border-[#EEEEEE] bg-[#FAFAFA] px-4 py-3 space-y-2">
            <div className="flex justify-between gap-3 text-[12px]">
              <span className="text-gray-400 font-bold uppercase tracking-wider">{copy.contactLabel}</span>
              <span className="font-bold text-gray-800 text-right break-all">
                {contactType === 'email'
                  ? phone
                  : `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`}
              </span>
            </div>
          </div>
        </div>

        <div className="p-5 border-t border-gray-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 bg-gray-50/50">
          <button
            type="button"
            onClick={onUseDifferentNumber}
            className="px-5 py-2.5 text-[13px] font-bold text-gray-500 hover:bg-gray-100/80 rounded-xl transition-all"
          >
            {copy.useDifferent}
          </button>
          <Link
            href={loginHref}
            className={cn(FORM.primaryBtn, 'px-6 py-2.5 text-[13px] justify-center shadow-primary/10')}
          >
            {copy.cta}
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}
