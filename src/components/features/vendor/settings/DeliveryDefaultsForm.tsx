'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { DayChip } from './DeliveryPlanSection';
import { DELIVERY_DAY_FULL, DELIVERY_DAY_SHORT } from '@/lib/deliveryPlanMessage';
import { DAY_KEYS, type DeliveryDefaults } from '@/modules/delivery/deliveryDefaults';

export const FALLBACK_DEFAULTS: DeliveryDefaults = {
  days: { mon: true, tue: false, wed: true, thu: false, fri: true, sat: false, sun: false },
  cutoffTime: '16:00',
  sameDay: false,
  sameDayCutoffTime: null,
};

/** Loads and edits the supplier-wide delivery defaults shown above the pincode picker. */
export function DeliveryDefaultsForm({
  onLoaded,
  onSaved,
}: {
  onLoaded?: (d: DeliveryDefaults) => void;
  onSaved?: (d: DeliveryDefaults, appliedToAll: boolean) => void;
}) {
  const [value, setValue] = useState<DeliveryDefaults>(FALLBACK_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applyAll, setApplyAll] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/vendor/settings/delivery-defaults')
      .then((r) => r.json())
      .then((j: { success: boolean; data: DeliveryDefaults | null }) => {
        if (!alive) return;
        const d = j.success && j.data ? j.data : FALLBACK_DEFAULTS;
        setValue(d);
        onLoaded?.(d);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/v1/vendor/settings/delivery-defaults', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...value, applyToAllPincodes: applyAll }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error?.message || 'Could not save');
      toast.success(
        applyAll
          ? `Defaults saved and applied to ${j.data.updatedPincodes} pincode${j.data.updatedPincodes === 1 ? '' : 's'}`
          : 'Delivery defaults saved',
      );
      onSaved?.(value, applyAll);
      setApplyAll(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-6 flex justify-center">
        <Loader2 className="animate-spin text-[#AEAEAE]" size={18} />
      </div>
    );
  }

  return (
    <section className="rounded-[14px] border border-[#E9E3DD] bg-white p-4 space-y-4">
      <div>
        <h2 className="text-[15px] font-bold text-[#181725]">Your delivery defaults</h2>
        <p className="text-[12px] text-[#667085] mt-0.5">
          New pincodes start with these. You can change any single pincode later.
        </p>
      </div>

      <div>
        <p className="text-[12px] font-bold text-[#181725] mb-1.5">We deliver on</p>
        <div className="flex flex-wrap gap-1.5">
          {DAY_KEYS.map((k, i) => (
            <DayChip
              key={k}
              label={DELIVERY_DAY_SHORT[i]}
              fullLabel={DELIVERY_DAY_FULL[i]}
              selected={value.days[k]}
              onToggle={() => setValue((v) => ({ ...v, days: { ...v.days, [k]: !v.days[k] } }))}
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="dd-cutoff" className="block text-[12px] font-bold text-[#181725] mb-1.5">
            Order by (for the next delivery day)
          </label>
          <input
            id="dd-cutoff"
            type="time"
            value={value.cutoffTime}
            onChange={(e) => setValue((v) => ({ ...v, cutoffTime: e.target.value || '16:00' }))}
            className="w-full h-11 rounded-[10px] border border-[#EEEEEE] bg-[#F8F9FB] px-3 text-[14px] outline-none focus:border-[#6B1D2E]/40 focus:bg-white"
          />
        </div>
        <div>
          <label className="flex items-center gap-2 text-[12px] font-bold text-[#181725] mb-1.5">
            <input
              type="checkbox"
              checked={value.sameDay}
              onChange={(e) => setValue((v) => ({ ...v, sameDay: e.target.checked }))}
            />
            Offer same-day delivery
          </label>
          {value.sameDay ? (
            <input
              type="time"
              aria-label="Same-day order-by time"
              value={value.sameDayCutoffTime ?? value.cutoffTime}
              onChange={(e) => setValue((v) => ({ ...v, sameDayCutoffTime: e.target.value || null }))}
              className="w-full h-11 rounded-[10px] border border-[#EEEEEE] bg-[#F8F9FB] px-3 text-[14px] outline-none focus:border-[#6B1D2E]/40 focus:bg-white"
            />
          ) : (
            <p className="text-[11px] text-[#AEAEAE]">Orders go out on the next delivery day.</p>
          )}
        </div>
      </div>

      <label className="flex items-start gap-2 text-[12px] text-[#667085]">
        <input type="checkbox" className="mt-0.5" checked={applyAll} onChange={(e) => setApplyAll(e.target.checked)} />
        <span>
          Also overwrite the days and cut-off on all my existing pincodes (this replaces custom
          settings on every pincode).
        </span>
      </label>

      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="h-10 px-4 rounded-lg bg-primary text-white text-[13px] font-bold disabled:opacity-60"
      >
        {saving ? 'Saving…' : 'Save defaults'}
      </button>
    </section>
  );
}
