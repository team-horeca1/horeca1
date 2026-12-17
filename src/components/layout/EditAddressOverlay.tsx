'use client';

import React, { useEffect, useState } from 'react';
import { X, MapPin, Loader2 } from 'lucide-react';
import { useAddress, Address } from '@/context/AddressContext';
import { AddressAutocomplete, type AddressPickPayload } from '@/components/ui/AddressAutocomplete';
import { toast } from 'sonner';

interface EditAddressOverlayProps {
    address: Address | null;
    onClose: () => void;
}

export function EditAddressOverlay({ address, onClose }: EditAddressOverlayProps) {
    const { updateAddress, geocodePincode } = useAddress();
    const [businessName, setBusinessName] = useState('');
    const [fullAddress, setFullAddress] = useState('');
    const [flatInfo, setFlatInfo] = useState('');
    const [landmark, setLandmark] = useState('');
    const [pincode, setPincode] = useState('');
    const [city, setCity] = useState('');
    const [state, setState] = useState('');
    const [latitude, setLatitude] = useState<number | null>(null);
    const [longitude, setLongitude] = useState<number | null>(null);
    const [placeId, setPlaceId] = useState<string | undefined>(undefined);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (!address) return;
        setBusinessName(address.businessName || '');
        setFullAddress(address.fullAddress || '');
        setFlatInfo(address.flatInfo || '');
        setLandmark(address.landmark || '');
        setPincode(address.pincode || '');
        setCity(address.city || '');
        setState(address.state || '');
        setLatitude(Number.isFinite(address.latitude) ? address.latitude : null);
        setLongitude(Number.isFinite(address.longitude) ? address.longitude : null);
        setPlaceId(address.placeId);
    }, [address]);

    // City and state follow the typed pincode. The map never sets them.
    useEffect(() => {
        if (!/^\d{6}$/.test(pincode)) return;
        let cancelled = false;
        void geocodePincode(pincode).then((geo) => {
            if (cancelled || !geo) return;
            setCity(geo.city ?? '');
            setState(geo.state ?? '');
        });
        return () => { cancelled = true; };
    }, [pincode, geocodePincode]);

    if (!address) return null;

    // Google only sets the delivery pin. It never writes a name, address, pincode, city or state.
    const handlePick = (place: AddressPickPayload) => {
        setLatitude(place.latitude);
        setLongitude(place.longitude);
        setPlaceId(place.placeId);
    };

    const hasPin = latitude !== null && longitude !== null && !(latitude === 0 && longitude === 0);
    const nameOk = businessName.trim().length >= 2;
    const pinOk = /^\d{6}$/.test(pincode);
    const canSave = nameOk && fullAddress.trim().length >= 5 && pinOk && !fullAddress.includes('Address pending');

    const handleSave = async () => {
        if (!canSave) {
            toast.error('Add the name, address and a 6-digit pincode');
            return;
        }
        setIsSaving(true);
        try {
            await updateAddress(address.id, {
                businessName: businessName.trim(),
                fullAddress: fullAddress.trim(),
                shortAddress: fullAddress.trim().split(',').slice(0, 2).join(', '),
                flatInfo: flatInfo.trim() || undefined,
                landmark: landmark.trim() || undefined,
                pincode: pincode.trim() || undefined,
                city: city.trim() || undefined,
                state: state.trim() || undefined,
                ...(latitude !== null && longitude !== null
                    ? { latitude, longitude }
                    : {}),
                ...(placeId ? { placeId } : {}),
            });
            toast.success('Address updated');
            onClose();
        } catch {
            toast.error('Could not update address');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <>
            <div
                className="fixed inset-0 z-[15000] bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
                onClick={onClose}
            />
            <div className="fixed inset-0 z-[15001] flex items-end md:items-center justify-center p-0 md:p-4 pointer-events-none">
                <div
                    className="w-full md:max-w-[460px] bg-white rounded-t-2xl md:rounded-2xl shadow-2xl overflow-hidden animate-in slide-in-from-bottom md:zoom-in-95 duration-300 pointer-events-auto"
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between px-5 py-4 border-b border-[#F0F0F0]">
                        <h3 className="font-extrabold text-[16px] text-gray-900">
                            Edit Delivery Address
                        </h3>
                        <button
                            onClick={onClose}
                            className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center transition-colors"
                        >
                            <X size={18} className="text-gray-600" />
                        </button>
                    </div>

                    <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
                        <div>
                            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                                Address / Restaurant name <span className="text-primary">*</span>
                            </label>
                            <input
                                type="text"
                                value={businessName}
                                onChange={(e) => setBusinessName(e.target.value)}
                                placeholder="e.g. Rocky Dhaba, Vashi"
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-[14px] outline-none focus:border-primary transition-colors"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">Shop no. / Floor / Building</label>
                            <input
                                type="text"
                                value={flatInfo}
                                onChange={(e) => setFlatInfo(e.target.value)}
                                placeholder="e.g. Ground Floor, Shop 4"
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-[13px] outline-none focus:border-primary transition-colors"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                                Address <span className="text-primary">*</span>
                            </label>
                            <textarea
                                value={fullAddress.includes('Address pending') ? '' : fullAddress}
                                onChange={(e) => setFullAddress(e.target.value)}
                                rows={2}
                                placeholder="Street, area, locality"
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-[13px] outline-none focus:border-primary transition-colors resize-none"
                            />
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                                Pincode <span className="text-primary">*</span>
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={pincode}
                                onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                placeholder="6-digit PIN"
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-[13px] outline-none focus:border-primary transition-colors tabular-nums"
                            />
                            {city && pinOk && (
                                <p className="mt-1 text-[11px] font-medium text-gray-500">{city}{state ? `, ${state}` : ''}</p>
                            )}
                        </div>

                        <div>
                            <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                                Landmark <span className="text-gray-400 normal-case font-normal">(optional)</span>
                            </label>
                            <input
                                type="text"
                                value={landmark}
                                onChange={(e) => setLandmark(e.target.value)}
                                placeholder="Near main gate / opposite bus stop"
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-[13px] outline-none focus:border-primary transition-colors"
                            />
                        </div>

                        <div className="rounded-xl border border-dashed border-gray-300 px-4 py-3 space-y-2">
                            <div className="flex items-start gap-3">
                                <MapPin size={17} className="text-primary shrink-0 mt-0.5" />
                                <div className="flex-1 min-w-0">
                                    <p className="text-[12px] font-bold text-gray-700">Pin location for delivery (optional)</p>
                                    <p className="text-[11px] text-gray-500 mt-0.5">
                                        {hasPin ? 'Pin set. The delivery rider will see it.' : 'No pin yet. Search to help the rider find you. It changes nothing above.'}
                                    </p>
                                </div>
                            </div>
                            <AddressAutocomplete
                                label="Search to drop the pin"
                                placeholder="Search area, street, or business name…"
                                initialValue=""
                                onPick={handlePick}
                            />
                        </div>
                    </div>

                    <div className="px-5 py-4 border-t border-gray-100 flex gap-2">
                        <button
                            onClick={onClose}
                            className="h-[44px] px-5 bg-white border border-gray-200 text-gray-700 rounded-xl text-[13px] font-bold hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleSave}
                            disabled={isSaving || !canSave}
                            className="flex-1 h-[44px] bg-primary hover:bg-primary-dark disabled:opacity-70 text-white rounded-xl text-[13px] font-bold transition-colors flex items-center justify-center gap-2"
                        >
                            {isSaving && <Loader2 size={15} className="animate-spin" />}
                            {isSaving ? 'Saving...' : 'Save Changes'}
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
}
