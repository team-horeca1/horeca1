'use client';

/**
 * OutletCompletionBanner
 *
 * Soft banner nudging logged-in customers whose active outlet still has
 * `requiresAddressUpdate: true` to complete their profile (address and the
 * rest). Dismissible; once dismissed it stays gone for that user. Checkout
 * still asks for a delivery address when one is missing.
 *
 * Renders nothing when:
 *   - the user is not authenticated
 *   - there is no active outlet
 *   - the active outlet already has a real address (requiresAddressUpdate === false)
 *
 * Mounted in `src/app/layout.tsx` between <Navbar /> and the main content,
 * above <VendorApplicationBanner />.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useBusinessAccountSwitcher } from '@/hooks/useBusinessAccountSwitcher';
import { usePathname } from 'next/navigation';

const dismissKey = (userId: string) => `h1_profile_banner_dismissed:${userId}`;

export function OutletCompletionBanner() {
  const { data: session, status } = useSession();
  const { currentOutlet, activeBusinessAccountId } = useBusinessAccountSwitcher();
  // B-2: hooks must run unconditionally on every render — call usePathname()
  // before any early return, not after.
  const pathname = usePathname();
  const userId = session?.user?.id ?? '';
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let gone = false;
    try { gone = localStorage.getItem(dismissKey(userId)) === '1'; } catch { /* private mode */ }
    Promise.resolve().then(() => setDismissed(gone));
  }, [userId]);

  if (status !== 'authenticated') return null;
  if (dismissed) return null;
  // Admin staff are intentionally outside the customer BusinessAccount system
  // (see multi-account-rbac-implementation-plan.md §2). Their account is an
  // auto-provisioned artifact whose primary outlet has no real address, which
  // would otherwise show this "add a delivery address" nag on every storefront
  // page. Operators don't need it — they add addresses via the location picker.
  if ((session?.user as { role?: string } | undefined)?.role === 'admin') return null;
  if (!currentOutlet) return null;
  if (!currentOutlet.requiresAddressUpdate) return null;
  if (
    pathname?.startsWith('/account') ||
    pathname?.startsWith('/admin') ||
    pathname?.startsWith('/vendor') ||
    pathname?.startsWith('/brand/portal') ||
    pathname?.startsWith('/d/') ||
    pathname?.startsWith('/r/') ||
    pathname?.startsWith('/payout/')
  ) {
    return null;
  }

  const editHref = activeBusinessAccountId
    ? '/profile?open=outlets'
    : '/profile';

  const dismiss = () => {
    try { localStorage.setItem(dismissKey(userId), '1'); } catch { /* private mode */ }
    setDismissed(true);
  };

  return (
    <div className="w-full bg-primary-light text-primary-pressed relative z-40">
      <div className="max-w-[var(--container-max)] mx-auto px-[var(--container-padding)] flex items-center justify-between gap-3 py-2.5">
        <Link
          href={editHref}
          className="inline-flex items-center gap-1.5 text-[clamp(12px,2vw,14px)] font-semibold underline underline-offset-2 min-w-0"
        >
          Complete your profile
          <ArrowRight size={14} aria-hidden />
        </Link>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="shrink-0 p-1.5 rounded-full hover:bg-white/60 transition-colors"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
