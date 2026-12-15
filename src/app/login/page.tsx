import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import LoginPageInner from './LoginPageInner';
import { authModalUrlForPage } from '@/lib/authModalLinks';

// Plain customer logins open the pop-up on the home page. Admin login
// (/login?staff=1 or a redirect into /admin) and anything unusual keep this page.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const target = authModalUrlForPage('/login', await searchParams);
  if (target) redirect(target);
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}
