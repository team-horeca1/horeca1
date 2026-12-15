import { describe, it, expect } from 'vitest';
import { authModalUrlForPage, parseAuthHref, parseAuthSearch, safeRedirect } from '../authModalLinks';

const O = 'https://horeca1.com';

describe('parseAuthHref', () => {
  it('opens the pop-up for plain /login and /register', () => {
    expect(parseAuthHref('/login', O)?.mode).toBe('login');
    expect(parseAuthHref('/register', O)?.mode).toBe('register');
    expect(parseAuthHref('/login?redirect=%2Fcheckout', O)?.redirect).toBe('/checkout');
  });
  it('leaves admin login to the old page', () => {
    expect(parseAuthHref('/login?redirect=%2Fadmin', O)).toBeNull();
    expect(parseAuthHref('/login?redirect=%2Fadmin%2Forders', O)).toBeNull();
    expect(parseAuthHref('/login?staff=1', O)).toBeNull();
  });
  it('sends vendor and brand sign-up to their own pages', () => {
    expect(parseAuthHref('/register?role=vendor', O)).toBeNull();
    expect(parseAuthHref('/register?role=brand', O)).toBeNull();
    expect(parseAuthHref('/register?role=customer', O)?.role).toBe('customer');
  });
  it('ignores unknown parameters, other paths and other sites', () => {
    expect(parseAuthHref('/login?invite=abc', O)).toBeNull();
    expect(parseAuthHref('/cart', O)).toBeNull();
    expect(parseAuthHref('https://evil.example/login', O)).toBeNull();
  });
  it('keeps vendor portal redirects in the pop-up', () => {
    expect(parseAuthHref('/login?redirect=%2Fvendor%2Forders', O)?.redirect).toBe('/vendor/orders');
  });
});

describe('safeRedirect', () => {
  it('only allows same-site paths', () => {
    expect(safeRedirect('//evil.example')).toBeNull();
    expect(safeRedirect('https://evil.example')).toBeNull();
    expect(safeRedirect('/login')).toBeNull();
    expect(safeRedirect('/cart')).toBe('/cart');
  });
});

describe('parseAuthSearch and authModalUrlForPage', () => {
  it('round-trips a plain login', () => {
    expect(authModalUrlForPage('/login', { redirect: '/cart' })).toBe('/?auth=login&redirect=%2Fcart');
    expect(parseAuthSearch('?auth=login&redirect=%2Fcart')).toMatchObject({ mode: 'login', redirect: '/cart' });
  });
  it('declines when the old page must handle it', () => {
    expect(authModalUrlForPage('/login', { staff: '1' })).toBeNull();
    expect(authModalUrlForPage('/login', { redirect: '/admin' })).toBeNull();
    expect(authModalUrlForPage('/register', { role: 'vendor' })).toBeNull();
  });
  it('drops a bad phone number', () => {
    expect(authModalUrlForPage('/register', { phone: '12345' })).toBe('/?auth=register');
    expect(authModalUrlForPage('/register', { phone: '9892392597' })).toBe('/?auth=register&phone=9892392597');
  });
});
