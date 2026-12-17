'use client';

import dynamic from 'next/dynamic';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { CartProvider } from '@/context/CartContext';
import { AddressProvider } from '@/context/AddressContext';
import { GoogleMapsProvider } from '@/components/providers/GoogleMapsProvider';
import { VendorApplicationBanner } from '@/components/features/homepage/VendorApplicationBanner';
import { AdminImpersonationBanner } from '@/components/features/admin/AdminCustomerImpersonationBanner';
import { BrowseOnlyBanner } from '@/components/layout/BrowseOnlyBanner';
import { ShareProvider } from '@/components/features/share/ShareProvider';
import { AnnaCartBridge } from '@/components/features/AnnaCartBridge';
import { AuthModalProvider } from '@/context/AuthModalContext';
import type { InitialNav } from '@/lib/navChrome';

const MandatoryDetailsGate = dynamic(
  () => import('@/components/auth/MandatoryDetailsGate').then((m) => m.MandatoryDetailsGate),
  { ssr: false },
);
const OutletCompletionBanner = dynamic(
  () => import('@/components/auth/OutletCompletionBanner').then((m) => m.OutletCompletionBanner),
  { ssr: false },
);

/**
 * Marketplace chrome + cart/address/maps. Mounted only under `(storefront)`
 * so admin/vendor/brand portals do not pay this client graph.
 */
export function StorefrontShell({
  children,
  initialNav,
}: {
  children: React.ReactNode;
  initialNav: InitialNav;
}) {
  return (
    <GoogleMapsProvider>
      <AuthModalProvider>
      <AddressProvider>
        <CartProvider>
          <ShareProvider>
            <Navbar initialNav={initialNav} />
            <div className="px-[clamp(1rem,3vw,2rem)]">
              <AdminImpersonationBanner />
            </div>
            <OutletCompletionBanner />
            <VendorApplicationBanner />
            <BrowseOnlyBanner />
            <main className="w-full min-h-screen pb-20 lg:pb-0">{children}</main>
            <Footer />
            <MandatoryDetailsGate />
            <AnnaCartBridge />
          </ShareProvider>
        </CartProvider>
      </AddressProvider>
      </AuthModalProvider>
    </GoogleMapsProvider>
  );
}
