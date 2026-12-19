'use client';

import React, { useState, useEffect } from 'react';
import { Search, MapPin, Navigation, Loader2, X } from 'lucide-react';
import { useStableSession } from '@/hooks/useStableSession';
import { cn } from '@/lib/utils';
import { useAddress } from '@/context/AddressContext';
import { useBusinessAccountSwitcher } from '@/hooks/useBusinessAccountSwitcher';
import { useAuthModal } from '@/context/AuthModalContext';
import { syncAddressToOutlet, prepareAccountForOutletSync } from '@/lib/syncAddressToOutlet';
import { toast } from 'sonner';

interface InitialPincodeOverlayProps {
    onComplete: (pincode?: string) => void;
    /** Controlled mode (header "Deliver to" chip): parent owns visibility and a close button shows. */
    open?: boolean;
    onClose?: () => void;
}

// Track if shown since last page reload
let hasBeenShownInSession = false;

export function InitialPincodeOverlay({ onComplete, open, onClose }: InitialPincodeOverlayProps) {
    const controlled = open !== undefined;
    const { session, isAuthenticated, isResolved } = useStableSession();
    const activeOutletId = session?.user?.activeOutletId ?? null;
    const [isVisible, setIsVisible] = useState(false);
    const [isMounted, setIsMounted] = useState(false);

    const { selectedAddress, setSelectedAddress, detectCurrentLocation, isDetectingLocation, geocodePincode } = useAddress();
    const { open: openAuth } = useAuthModal();
    const { currentAccount, accounts, switchAccount, switchOutlet, refresh: refreshAccounts } = useBusinessAccountSwitcher();
    // ─── Pincode State ────────────────────────────────────────────────────
    const [pincode, setPincode] = useState('');
    const [pincodeError, setPincodeError] = useState('');
    const [unservedPincode, setUnservedPincode] = useState('');
    const [checkingPincode, setCheckingPincode] = useState(false);

    useEffect(() => {
        setIsMounted(true);
    }, []);

    useEffect(() => {
        if (controlled) return;
        if (hasBeenShownInSession) return;

        if (!isResolved) return;

        // V2.2: logged-in users with an active outlet — pincode comes from the
        // outlet, not from this overlay. Skip showing the legacy chooser entirely.
        if (isAuthenticated && activeOutletId) {
            hasBeenShownInSession = true;
            return;
        }

        try {
            // Don't show if user already has an address selected or has previously interacted
            if (
                localStorage.getItem('pincode_interacted') === 'true' ||
                localStorage.getItem('horeca1_selected_address')
            ) return;
        } catch { /* ignore */ }

        setIsVisible(true);
        hasBeenShownInSession = true;
    }, [controlled, isResolved, isAuthenticated, activeOutletId]);

    // Fresh start each time the chip opens the pop-up.
    useEffect(() => {
        if (!controlled || !open) return;
        Promise.resolve().then(() => {
            setPincode('');
            setPincodeError('');
            setUnservedPincode('');
        });
    }, [controlled, open]);

    const visible = controlled ? open : isVisible;
    const closeSelf = () => {
        if (controlled) onClose?.();
        else setIsVisible(false);
    };

    if (!isMounted || !visible) return null;

    const syncOutletIfLoggedIn = async (addr: {
        fullAddress: string;
        businessName?: string;
        label?: string;
        flatInfo?: string;
        landmark?: string;
        city?: string;
        state?: string;
        pincode?: string;
        latitude: number;
        longitude: number;
        placeId?: string;
    }) => {
        if (!isAuthenticated) return;
        try {
            const accountId = await prepareAccountForOutletSync(
                accounts,
                currentAccount,
                switchAccount,
            );
            if (!accountId) return;
            await syncAddressToOutlet({
                accountId,
                addr,
                switchOutlet,
                refreshAccounts,
            });
        } catch (err) {
            console.error('Error syncing address to outlet:', err);
            toast.error(err instanceof Error ? err.message : 'Failed to sync delivery outlet');
        }
    };

    // ─── GPS flow ─────────────────────────────────────────────────────────

    const handleUseGPS = async () => {
        const detected = await detectCurrentLocation();
        if (detected) {
            if (detected.pincode) {
                try {
                    const res = await fetch(`/api/v1/vendors/serviceability?pincode=${detected.pincode}`);
                    const json = await res.json();
                    const data = json.data ?? json;
                    if (!(data.serviceable || data.vendor_count > 0)) {
                        setUnservedPincode(detected.pincode);
                        return;
                    }
                } catch { /* network hiccup: let the visitor through, as the pincode path does */ }
                localStorage.setItem('pincode_interacted', 'true');
                localStorage.setItem('user_pincode', detected.pincode);
            }
            await syncOutletIfLoggedIn(detected);
            closeSelf();
            onComplete(detected.pincode);
        }
    };

    // ─── Pincode flow ─────────────────────────────────────────────────────

    const handlePincodeSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (pincode.length !== 6) { setPincodeError('Enter a valid 6-digit pincode'); return; }
        setCheckingPincode(true);
        setPincodeError('');
        try {
            const res = await fetch(`/api/v1/vendors/serviceability?pincode=${pincode}`);
            const json = await res.json();
            // API wraps the result in a { success, data } envelope — unwrap it.
            const data = json.data ?? json;
            if (data.serviceable || data.vendor_count > 0) {
                localStorage.setItem('pincode_interacted', 'true');
                localStorage.setItem('user_pincode', pincode);
                // Resolve the pincode to a real location so the "Deliver to"
                // chip reflects the actual area, never a fabricated default.
                const geo = await geocodePincode(pincode);
                setSelectedAddress({
                    id: `pin_${Date.now()}`,
                    label: 'Other',
                    fullAddress: geo?.fullAddress || `Pincode ${pincode}`,
                    shortAddress: geo?.shortAddress || `Pincode ${pincode}`,
                    latitude: geo?.latitude ?? 0,
                    longitude: geo?.longitude ?? 0,
                    pincode,
                    city: geo?.city,
                    state: geo?.state,
                    placeId: geo?.placeId,
                });
                closeSelf();
                onComplete(pincode);
            } else {
                setUnservedPincode(pincode);
            }
        } catch {
            localStorage.setItem('pincode_interacted', 'true');
            localStorage.setItem('user_pincode', pincode);
            closeSelf();
            onComplete(pincode);
        } finally {
            setCheckingPincode(false);
        }
    };

    const handleExplore = () => {
        try { localStorage.setItem('pincode_interacted', 'true'); } catch { /* ignore */ }
        closeSelf();
        // Controlled (change-pincode) mode keeps whatever pincode the visitor already had.
        if (!controlled) onComplete();
    };

    const isBusy = isDetectingLocation;

    return (
        <div className="fixed inset-0 z-[20000] flex items-center justify-center px-4">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

            {/* Card */}
            <div className="relative w-full max-w-[460px] bg-white rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
                {controlled && (
                    <button
                        type="button"
                        onClick={closeSelf}
                        aria-label="Close"
                        className="absolute right-4 top-4 p-1.5 rounded-full hover:bg-gray-100 transition-colors"
                    >
                        <X size={20} className="text-gray-500" />
                    </button>
                )}
                <div className="p-6 md:p-8">

                    {/* Header */}
                    <div className="text-center mb-6">
                        <div className="w-12 h-12 bg-primary-light rounded-2xl flex items-center justify-center mx-auto mb-3">
                            <MapPin size={24} className="text-primary" />
                        </div>
                        <h2 className="text-[20px] font-bold text-[#181725] mb-1">Choose Delivery Location</h2>
                        <p className="text-[13px] text-gray-400">Enter your pincode or use your location</p>
                    </div>

                    {unservedPincode ? (
                        <div className="text-center">
                            <h3 className="text-[18px] font-extrabold text-gray-900 leading-tight">Hey, we are so sorry</h3>
                            <p className="mt-2 text-[14px] text-gray-600 leading-relaxed">
                                We don&apos;t serve {unservedPincode} yet. You&apos;re welcome to explore the website.
                            </p>
                            <button
                                type="button"
                                onClick={handleExplore}
                                className="mt-5 w-full bg-primary hover:bg-primary-dark text-white font-bold py-4 rounded-xl shadow-lg transition-all active:scale-[0.98]"
                            >
                                Explore the website
                            </button>
                            <button
                                type="button"
                                onClick={() => { setUnservedPincode(''); setPincode(''); }}
                                className="mt-3 w-full text-[13px] font-semibold text-gray-500 hover:text-gray-700 py-2"
                            >
                                Try a different pincode
                            </button>
                        </div>
                    ) : (
                    <>
                    {/* Pincode */}
                    <form onSubmit={handlePincodeSubmit} className="mb-4 space-y-3">
                            <div className={cn(
                                'flex items-center gap-3 px-4 py-3 border-[1.5px] rounded-xl bg-white transition-all',
                                pincodeError ? 'border-red-400 bg-red-50/30' : 'border-[#7A8450] focus-within:border-[#1F5F6B] focus-within:ring-2 focus-within:ring-[#1F5F6B]/20'
                            )}>
                                <Search size={18} className={cn('shrink-0', pincodeError ? 'text-red-400' : 'text-primary')} />
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={pincode}
                                    onChange={(e) => { setPincode(e.target.value.replace(/\D/g, '')); setPincodeError(''); }}
                                    placeholder="Enter 6-digit pincode"
                                    className="flex-1 bg-transparent text-[15px] font-medium outline-none placeholder:text-[#9AA3C2]"
                                    maxLength={6}
                                    autoFocus
                                />
                            </div>

                            {pincodeError && (
                                <p className="text-[12px] font-semibold text-red-500 text-center animate-in fade-in">
                                    {pincodeError}
                                </p>
                            )}

                            <button
                                type="submit"
                                disabled={checkingPincode}
                                className="w-full bg-primary hover:bg-primary-dark disabled:opacity-70 text-white font-bold py-4 rounded-xl shadow-lg transition-all active:scale-[0.98]"
                            >
                                {checkingPincode ? 'Checking...' : 'Confirm Pincode'}
                            </button>
                    </form>

                    {/* GPS option */}
                    <button
                        onClick={handleUseGPS}
                        disabled={isBusy}
                        className="w-full flex items-center gap-3 px-4 py-3 border-[1.5px] border-[#7A8450] rounded-xl hover:border-[#1F5F6B] hover:bg-primary-light/30 transition-all disabled:opacity-60 mb-4"
                    >
                        {isDetectingLocation
                            ? <Loader2 size={18} className="animate-spin text-primary shrink-0" />
                            : <Navigation size={18} className="text-primary shrink-0" />}
                        <span className="text-[13px] font-semibold text-gray-700">
                            {isDetectingLocation ? 'Detecting location...' : 'Use my current location (GPS)'}
                        </span>
                    </button>

                    {/* A guest who comes back to the chip with no location yet is ready to go deeper. */}
                    {controlled && !isAuthenticated && !selectedAddress && (
                        <div className="rounded-xl border border-[#E9E3DD] bg-primary-light/40 px-4 py-3 text-center">
                            <p className="text-[13px] text-gray-700">Log in or register for the full experience.</p>
                            <button
                                type="button"
                                onClick={() => { closeSelf(); openAuth({ mode: 'login' }); }}
                                className="mt-1 text-[13px] font-bold text-primary hover:text-primary-dark"
                            >
                                Log in / Register
                            </button>
                        </div>
                    )}
                    </>
                    )}
                </div>
            </div>
        </div>
    );
}
