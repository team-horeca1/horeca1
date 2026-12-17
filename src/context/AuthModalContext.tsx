'use client';

/**
 * Opens the sign-in / sign-up pop-up from anywhere.
 *  - useAuthModal().open(...) for code that wants to open it
 *  - clicks on plain links to /login or /register open it in place
 *  - /?auth=login|register in the address bar opens it (this is where the old
 *    /login and /register pages send plain customer visits)
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AuthModal } from '@/components/auth/AuthModal';
import { parseAuthHref, parseAuthSearch, type AuthModalRequest } from '@/lib/authModalLinks';

interface AuthModalApi {
  open: (req?: Partial<AuthModalRequest>) => void;
  close: () => void;
}

const Ctx = createContext<AuthModalApi>({ open: () => {}, close: () => {} });

export const useAuthModal = () => useContext(Ctx);

export function AuthModalProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<AuthModalRequest | null>(null);
  const pathname = usePathname();

  const open = useCallback((req?: Partial<AuthModalRequest>) => {
    setRequest({ mode: 'login', redirect: null, phone: null, role: null, ...req });
  }, []);
  const close = useCallback(() => setRequest(null), []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href) return;
      const req = parseAuthHref(href, window.location.origin);
      if (!req) return;
      // Cancel the page jump only. The link's own onClick (closing a menu or sheet) must still run.
      e.preventDefault();
      setRequest(req);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  useEffect(() => {
    const req = parseAuthSearch(window.location.search);
    if (!req) return;
    const url = new URL(window.location.href);
    ['auth', 'redirect', 'phone', 'email', 'role'].forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(null, '', url.pathname + (url.search || '') + url.hash);
    Promise.resolve().then(() => setRequest(req));
  }, [pathname]);

  const api = useMemo(() => ({ open, close }), [open, close]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <AuthModal request={request} onClose={close} />
    </Ctx.Provider>
  );
}
