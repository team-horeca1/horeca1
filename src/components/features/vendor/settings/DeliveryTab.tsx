'use client';

import { cn } from '@/lib/utils';
import type { ServiceArea } from './types';
import { VendorSettingsSaveBar } from './VendorSettingsSaveBar';
import { DeliveryPlanSection } from './DeliveryPlanSection';
import { PincodePicker } from './PincodePicker';

export interface DeliveryTabProps {
  multiWarehouseEnabled: boolean;
  configOutlets: Array<{ id: string; name: string }>;
  configOutletId: string | null;
  setConfigOutletId: (id: string) => void;
  scopedServiceAreas: ServiceArea[];
  newPincode: string;
  setNewPincode: (v: string) => void;
  addingArea: boolean;
  onAddArea: () => void;
  onToggleArea: (area: ServiceArea) => void;
  onDeleteArea: (area: ServiceArea) => void;
  minOrderValue: string;
  setMinOrderValue: (v: string) => void;
  deliveryFeeVal: string;
  setDeliveryFeeVal: (v: string) => void;
  freeDeliveryAbove: string;
  setFreeDeliveryAbove: (v: string) => void;
  selfPickupOffered: boolean;
  setSelfPickupOffered: (v: boolean) => void;
  deliverThroughPublicHolidays: boolean;
  setDeliverThroughPublicHolidays: (v: boolean) => void;
  onPatchDeliveryPlanArea: (id: string, patch: Partial<ServiceArea>) => Promise<void>;
  onBulkApplyDeliveryDays: (ids: string[], patch: Partial<ServiceArea>) => Promise<void>;
  savingPlan: boolean;
  /** Called after the picker adds pincodes or defaults overwrite existing rows. */
  onAreasChanged: (areas: ServiceArea[]) => void;
  /** Saves the supplier default MOV straight away (no Save bar). */
  onSaveDefaultMov: (value: number) => Promise<void>;
  saving: boolean;
  saved: boolean;
  onSave: () => void;
}

export function DeliveryTab(props: DeliveryTabProps) {
  const {
    multiWarehouseEnabled, configOutlets, configOutletId, setConfigOutletId,
    scopedServiceAreas,
    onToggleArea, onDeleteArea,
    minOrderValue, setMinOrderValue,
    deliveryFeeVal, setDeliveryFeeVal, freeDeliveryAbove, setFreeDeliveryAbove,
    selfPickupOffered, setSelfPickupOffered,
    deliverThroughPublicHolidays, setDeliverThroughPublicHolidays,
    onPatchDeliveryPlanArea, onBulkApplyDeliveryDays, savingPlan,
    onAreasChanged,
    onSaveDefaultMov,
    saving, saved, onSave,
  } = props;

  const outletPicker = multiWarehouseEnabled && configOutlets.length > 0 && (
    <div className="flex flex-wrap gap-2 mb-4">
      {configOutlets.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => setConfigOutletId(o.id)}
          className={cn(
            'px-3 py-1.5 rounded-lg text-[12px] font-bold border',
            configOutletId === o.id ? 'bg-primary text-white border-primary' : 'bg-white text-[#7C7C7C] border-[#EEEEEE]',
          )}
        >
          {o.name}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      {outletPicker}
      <DeliveryPlanSection
        areas={scopedServiceAreas}
        selfPickupOffered={selfPickupOffered}
        setSelfPickupOffered={setSelfPickupOffered}
        deliverThroughPublicHolidays={deliverThroughPublicHolidays}
        setDeliverThroughPublicHolidays={setDeliverThroughPublicHolidays}
        onPatchArea={onPatchDeliveryPlanArea}
        onBulkPatch={onBulkApplyDeliveryDays}
        onToggleArea={onToggleArea}
        onDeleteArea={onDeleteArea}
        savingPlan={savingPlan}
        supplierMov={Number(minOrderValue) || 0}
        addSlot={
          <PincodePicker
            existing={scopedServiceAreas}
            outletId={multiWarehouseEnabled ? configOutletId : null}
            onAdded={(areas) => onAreasChanged(areas)}
          />
        }
      />

      <section className="border-t border-[#F5F5F5] pt-6">
        <h2 className="text-[16px] font-bold text-[#181725] mb-4">Ordering defaults</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="default-mov" className="block text-[13px] font-bold text-[#181725] mb-1.5">Default MOV (₹)</label>
            <input
              id="default-mov"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={minOrderValue}
              onChange={(e) => setMinOrderValue(e.target.value.replace(/[^0-9]/g, ''))}
              onBlur={() => { void onSaveDefaultMov(Number(minOrderValue) || 0); }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="w-full h-[44px] border border-[#EEEEEE] rounded-[10px] px-4 text-[14px] outline-none focus:border-primary/40"
            />
            <p className="mt-1 text-[11px] text-[#667085]">
              Minimum order value for every pincode whose Min order box above is blank. A pincode with its own amount uses that instead. Saves automatically.
            </p>
          </div>
          <div>
            <label className="block text-[13px] font-bold text-[#181725] mb-1.5">Delivery fee (₹)</label>
            <input type="number" min={0} step={0.01} value={deliveryFeeVal} onChange={(e) => setDeliveryFeeVal(e.target.value)} className="w-full h-[44px] border border-[#EEEEEE] rounded-[10px] px-4 text-[14px] outline-none focus:border-primary/40" />
          </div>
          <div>
            <label className="block text-[13px] font-bold text-[#181725] mb-1.5">Free delivery above (₹)</label>
            <input type="number" min={0} step={0.01} value={freeDeliveryAbove} onChange={(e) => setFreeDeliveryAbove(e.target.value)} className="w-full h-[44px] border border-[#EEEEEE] rounded-[10px] px-4 text-[14px] outline-none focus:border-primary/40" />
          </div>
        </div>
      </section>

      <VendorSettingsSaveBar saving={saving} saved={saved} onSave={onSave} />
    </div>
  );
}
