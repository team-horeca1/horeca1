import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import RegisterPageInner from './RegisterPageInner';
import { authModalUrlForPage } from '@/lib/authModalLinks';

// Customer sign-up opens the pop-up on the home page. Supplier and brand
// sign-up (role=vendor|brand) keep this page, which forwards them.
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const target = authModalUrlForPage('/register', await searchParams);
  if (target) redirect(target);
  return (
    <Suspense fallback={null}>
      <RegisterPageInner />
    </Suspense>
  );
}
