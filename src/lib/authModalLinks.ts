/**
 * Rules for when a link or URL should open the sign-in / sign-up pop-up instead
 * of the old /login and /register pages.
 *
 * The pop-up handles the plain customer cases. Anything the old pages treat in a
 * special way (admin login, supplier or brand sign-up, invites, error codes and
 * any query parameter we do not know) is left to the old pages.
 */

export interface AuthModalRequest {
  mode: 'login' | 'register';
  redirect: string | null;
  phone: string | null;
  /** Set when the link already says which kind of account to create. */
  role: 'customer' | null;
}

const ALLOWED_PARAMS = new Set(['redirect', 'phone', 'email', 'role']);

export function safeRedirect(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  if (!v.startsWith('/') || v.startsWith('//')) return null;
  const path = v.split('?')[0].replace(/\/+$/, '');
  if (path === '/login' || path === '/register') return null;
  return v;
}

function cleanPhone(value: string | null): string | null {
  const d = (value ?? '').replace(/\D/g, '').slice(-10);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

function fromParams(mode: 'login' | 'register', params: URLSearchParams): AuthModalRequest | null {
  for (const key of params.keys()) if (!ALLOWED_PARAMS.has(key)) return null;
  const redirect = safeRedirect(params.get('redirect'));
  const roleParam = params.get('role');
  if (mode === 'login') {
    if (redirect && /^\/admin(\/|$|\?)/.test(redirect)) return null;
  } else if (roleParam && roleParam !== 'customer') {
    return null;
  }
  return {
    mode,
    redirect,
    phone: cleanPhone(params.get('phone')),
    role: mode === 'register' && roleParam === 'customer' ? 'customer' : null,
  };
}

/** For a clicked link: a request when the pop-up should handle it, otherwise null. */
export function parseAuthHref(href: string, origin: string): AuthModalRequest | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/login' && path !== '/register') return null;
  return fromParams(path === '/login' ? 'login' : 'register', url.searchParams);
}

/** For the address bar: /?auth=login|register plus the same parameters. */
export function parseAuthSearch(search: string): AuthModalRequest | null {
  const params = new URLSearchParams(search);
  const mode = params.get('auth');
  if (mode !== 'login' && mode !== 'register') return null;
  params.delete('auth');
  return fromParams(mode, params);
}

/** Where /login or /register should send a plain customer visit, or null to show the old page. */
export function authModalUrlForPage(
  pathname: '/login' | '/register',
  query: Record<string, string | string[] | undefined>,
): string | null {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first != null) params.set(k, first);
  }
  const req = fromParams(pathname === '/login' ? 'login' : 'register', params);
  if (!req) return null;
  const out = new URLSearchParams({ auth: req.mode });
  if (req.redirect) out.set('redirect', req.redirect);
  if (req.phone) out.set('phone', req.phone);
  if (req.role) out.set('role', req.role);
  return `/?${out.toString()}`;
}
