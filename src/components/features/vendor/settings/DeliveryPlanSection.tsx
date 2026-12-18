'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, Check, Eye, Pencil, Search, Settings2, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import type { ServiceArea } from './types';
import { movToStore } from '@/modules/delivery/movInput';
import type { DeliveryMessageTemplates } from '@/lib/deliveryMessageTemplates';
import {
  buildDeliveryPreview,
  DELIVERY_DAY_FULL,
  DELIVERY_DAY_KEYS,
  DELIVERY_DAY_SHORT,
  type DeliveryDayKey,
  type DeliveryPlanDays,
} from '@/lib/deliveryPlanMessage';

type PlanSubTab = 'plan' | 'preferences';

export interface DeliveryPlanSectionProps {
  areas: ServiceArea[];
  selfPickupOffered: boolean;
  setSelfPickupOffered: (v: boolean) => void;
  deliverThroughPublicHolidays: boolean;
  setDeliverThroughPublicHolidays: (v: boolean) => void;
  onPatchArea: (id: string, patch: Partial<ServiceArea>) => Promise<void>;
  onBulkPatch: (ids: string[], patch: Partial<ServiceArea>) => Promise<void>;
  onToggleArea: (area: ServiceArea) => void;
  onDeleteArea: (area: ServiceArea) => void;
  savingPlan: boolean;
  /** Supplier-wide minimum order value, shown as the default in each pincode's MOV box. */
  supplierMov: number;
  /** The "Add pincodes" picker, rendered above the table. */
  addSlot?: ReactNode;
}

const DAY_ORDER = DELIVERY_DAY_KEYS as readonly DeliveryDayKey[];
const BEFORE_LABEL = ['Same day', 'Day before', '2 days before'] as const;

function ToggleSwitch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 shrink-0">
      <span className={cn('text-[12px] font-bold', on ? 'text-[#6B1D2E]' : 'text-[#667085]')}>{on ? 'On' : 'Off'}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={onToggle}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center overflow-hidden rounded-full transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6B1D2E]/40 focus-visible:ring-offset-2',
          on ? 'bg-[#6B1D2E]' : 'bg-[#D1D5DB]',
        )}
      >
        <span className={cn('size-5 rounded-full bg-white shadow-sm transition-transform', on ? 'translate-x-5' : 'translate-x-0.5')} />
      </button>
    </span>
  );
}

export function DayChip({
  label,
  fullLabel,
  selected,
  onToggle,
  size = 'md',
}: {
  label: string;
  fullLabel: string;
  selected: boolean;
  onToggle: () => void;
  size?: 'sm' | 'md';
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${fullLabel} delivery`}
      onClick={onToggle}
      className={cn(
        'inline-flex items-center justify-center rounded-[8px] border font-bold transition-colors',
        size === 'sm' ? 'h-7 min-w-[34px] px-1.5 text-[11px]' : 'h-10 min-w-[44px] px-3 text-[13px]',
        selected
          ? 'bg-[#6B1D2E] text-white border-[#6B1D2E]'
          : 'bg-white text-[#98A2B3] border-[#E9E3DD] hover:border-[#6B1D2E]/35',
      )}
    >
      {label}
    </button>
  );
}

function daysOf(a: ServiceArea): DeliveryPlanDays {
  return {
    deliversMon: !!a.deliversMon,
    deliversTue: !!a.deliversTue,
    deliversWed: !!a.deliversWed,
    deliversThu: !!a.deliversThu,
    deliversFri: !!a.deliversFri,
    deliversSat: !!a.deliversSat,
    deliversSun: !!a.deliversSun,
  };
}

function previewOf(a: ServiceArea, templates?: DeliveryMessageTemplates) {
  return buildDeliveryPreview({
    templates,
    thirdPartyDeliveryAvailable: !!a.thirdPartyDeliveryAvailable,
    days: daysOf(a),
    cutoffTime: a.cutoffTime || '09:00',
    cutoffDaysBefore: a.cutoffDaysBefore ?? 0,
  });
}

/** One narrow line: how many of your pincodes get delivery on each weekday. */
function WeekLine({ areas }: { areas: ServiceArea[] }) {
  const live = areas.filter((a) => a.isActive !== false);
  return (
    <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap rounded-[12px] border border-[#EEEEEE] bg-white px-3 py-2 text-[12px]" aria-label="Delivery days across your pincodes">
      <CalendarDays size={14} className="shrink-0 text-[#6B1D2E]" aria-hidden />
      {DAY_ORDER.map((key, i) => {
        const n = live.filter((a) => a[key]).length;
        const none = live.length > 0 && n === 0;
        return (
          <span key={key} className={cn('inline-flex items-center gap-1', none ? 'text-[#B42318]' : 'text-[#181725]')}>
            <span className="font-bold">{DELIVERY_DAY_SHORT[i]}</span>
            <span className={cn(none ? 'font-bold' : 'text-[#667085]')}>
              {live.length === 0 ? '-' : n === live.length ? 'all' : n === 0 ? 'none' : `${n}/${live.length}`}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="w-full max-w-md rounded-[16px] bg-white p-5 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[15px] font-bold text-[#181725]">{title}</h3>
          <button type="button" aria-label="Close" onClick={onClose} className="size-8 inline-flex items-center justify-center rounded-lg hover:bg-[#F5F5F5]">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputCls = 'h-9 rounded-lg border border-[#E9E3DD] bg-white px-2 text-[13px] outline-none focus:border-[#6B1D2E]/40';

function CutoffCell({ area, onSave }: { area: ServiceArea; onSave: (patch: Partial<ServiceArea>) => void }) {
  const current = area.cutoffTime || '09:00';
  const [draft, setDraft] = useState(current);
  const commit = () => {
    if (/^\d{2}:\d{2}$/.test(draft) && draft !== current) onSave({ cutoffTime: draft });
    else setDraft(current);
  };
  return (
    <div className="flex flex-col gap-1">
      <input
        type="time"
        aria-label={`Order by time for ${area.pincode}`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className={cn(inputCls, 'w-[7.5rem]')}
      />
      <select
        aria-label={`Cut-off day for ${area.pincode}`}
        value={area.cutoffDaysBefore ?? 0}
        onChange={(e) => onSave({ cutoffDaysBefore: Number(e.target.value) })}
        className={cn(inputCls, 'w-[7.5rem] text-[12px]')}
      >
        {BEFORE_LABEL.map((l, n) => (
          <option key={l} value={n}>{l}</option>
        ))}
      </select>
    </div>
  );
}

function MovCell({ area, supplierMov, onSave }: { area: ServiceArea; supplierMov: number; onSave: (patch: Partial<ServiceArea>) => void }) {
  const current = area.minOrderValue === null || area.minOrderValue === undefined ? '' : String(Number(area.minOrderValue));
  const [draft, setDraft] = useState(current);
  const commit = () => {
    // Unchanged, unless the row holds an explicit amount equal to the default (it should become blank).
    if (draft.trim() === current && (current === '' || Number(current) !== supplierMov)) return;
    const v = movToStore(draft, supplierMov);
    if (v === undefined) {
      toast.error('Enter a minimum order amount of 0 or more');
      setDraft(current);
      return;
    }
    // Same as the default is stored blank, so the row keeps following the default.
    onSave({ minOrderValue: v });
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={`Minimum order value for ${area.pincode}`}
      placeholder={`${supplierMov} (supplier)`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={cn(inputCls, 'w-[7rem] tabular-nums', current === '' && 'text-[#98A2B3]')}
    />
  );
}

export function DeliveryPlanSection({
  areas,
  selfPickupOffered,
  setSelfPickupOffered,
  deliverThroughPublicHolidays,
  setDeliverThroughPublicHolidays,
  onPatchArea,
  onBulkPatch,
  onToggleArea,
  onDeleteArea,
  savingPlan,
  supplierMov,
  addSlot,
}: DeliveryPlanSectionProps) {
  const confirm = useConfirm();
  const [subTab, setSubTab] = useState<PlanSubTab>('plan');
  const [city, setCity] = useState('__all__');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<ServiceArea | null>(null);
  const [editing, setEditing] = useState<ServiceArea | null>(null);
  const [bulk, setBulk] = useState<{ days: DeliveryPlanDays | null; cutoffTime: string; before: number | null; rider: 'keep' | 'on' | 'off'; mov: string; movReset: boolean }>({
    days: null, cutoffTime: '', before: null, rider: 'keep', mov: '', movReset: false,
  });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [templates, setTemplates] = useState<DeliveryMessageTemplates | undefined>(undefined);

  // Standard wording is set by Horeca1 admins. Defaults apply until it loads.
  useEffect(() => {
    let live = true;
    fetch('/api/v1/vendor/settings/delivery-templates', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live && j?.data) setTemplates(j.data as DeliveryMessageTemplates); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  const dupCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of areas) m.set(a.pincode, (m.get(a.pincode) ?? 0) + 1);
    return m;
  }, [areas]);

  const cities = useMemo(() => [...new Set(areas.map((a) => a.cityLabel).filter((c): c is string => !!c))].sort(), [areas]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return areas
      .filter((a) => city === '__all__' || a.cityLabel === city)
      .filter((a) => !q || a.pincode.startsWith(q) || (a.areaLabel ?? '').toLowerCase().includes(q))
      .sort((a, b) => a.pincode.localeCompare(b.pincode));
  }, [areas, city, query]);

  /** Autosave one field, with an Undo in the confirmation. */
  const save = async (area: ServiceArea, patch: Partial<ServiceArea>) => {
    const before: Record<string, unknown> = {};
    for (const k of Object.keys(patch)) before[k] = (area as unknown as Record<string, unknown>)[k];
    try {
      await onPatchArea(area.id, patch);
      toast.success(`Saved ${area.pincode}`, {
        action: { label: 'Undo', onClick: () => void onPatchArea(area.id, before as Partial<ServiceArea>).catch(() => undefined) },
      });
    } catch {
      /* page handler already showed the error */
    }
  };

  const toggleDay = (area: ServiceArea, key: DeliveryDayKey) => save(area, { [key]: !area[key] } as Partial<ServiceArea>);

  const allShownTicked = shown.length > 0 && shown.every((a) => selected.has(a.id));
  const toggleSel = (id: string) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const applyBulk = async () => {
    const patch: Partial<ServiceArea> = {};
    if (bulk.days) Object.assign(patch, bulk.days);
    if (/^\d{2}:\d{2}$/.test(bulk.cutoffTime)) patch.cutoffTime = bulk.cutoffTime;
    if (bulk.before !== null) patch.cutoffDaysBefore = bulk.before;
    if (bulk.rider !== 'keep') patch.thirdPartyDeliveryAvailable = bulk.rider === 'on';
    if (bulk.movReset) patch.minOrderValue = null;
    else if (bulk.mov.trim() !== '' && movToStore(bulk.mov, supplierMov) !== undefined) patch.minOrderValue = movToStore(bulk.mov, supplierMov);
    if (Object.keys(patch).length === 0) {
      toast.error('Choose at least one change to apply');
      return;
    }
    const ids = [...selected];
    const ok = await confirm({
      title: `Change ${ids.length} pincode${ids.length === 1 ? '' : 's'}?`,
      message: 'The fields you set here replace the current values on every selected pincode. Other fields stay as they are.',
      confirmText: 'Apply',
    });
    if (!ok) return;
    try {
      await onBulkPatch(ids, patch);
      setBulk({ days: null, cutoffTime: '', before: null, rider: 'keep', mov: '', movReset: false });
      setBulkOpen(false);
      setSelected(new Set());
    } catch {
      /* page handler showed the error */
    }
  };

  const tabs = [
    { id: 'plan' as const, label: 'Delivery Plan', icon: CalendarDays },
    { id: 'preferences' as const, label: 'Delivery Preferences', icon: Settings2 },
  ];

  return (
    <div className="space-y-4">
      <div className="inline-flex p-1 rounded-[12px] bg-[#F5F5F5] border border-[#EEEEEE] gap-1" role="tablist" aria-label="Delivery sections">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            onClick={() => setSubTab(tab.id)}
            className={cn(
              'inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-[12px] font-bold transition-colors',
              subTab === tab.id ? 'bg-white text-[#6B1D2E] shadow-sm border border-[#E9E3DD]' : 'text-[#667085] hover:text-[#181725]',
            )}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'preferences' ? (
        <div className="space-y-3">
          <p className="text-[12px] text-[#667085] text-pretty">These settings apply to your whole supplier account, not individual pincodes.</p>
          <div className="rounded-[14px] border border-[#EEEEEE] bg-white shadow-sm divide-y divide-[#F5F5F5]">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-[#181725]">Self pickup</p>
                <p className="text-[12px] text-[#667085] mt-0.5 text-pretty">Customers can collect from your dispatch point.</p>
              </div>
              <ToggleSwitch on={selfPickupOffered} onToggle={() => setSelfPickupOffered(!selfPickupOffered)} label="Self pickup" />
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0">
                <p className="text-[14px] font-bold text-[#181725]">Deliver on public holidays</p>
                <p className="text-[12px] text-[#667085] mt-0.5 text-pretty">If off, checkout skips platform holidays.</p>
              </div>
              <ToggleSwitch on={deliverThroughPublicHolidays} onToggle={() => setDeliverThroughPublicHolidays(!deliverThroughPublicHolidays)} label="Deliver on public holidays" />
            </div>
          </div>
          <p className="text-[11px] text-[#AEAEAE]">Preference changes save with the Save bar at the bottom of this page.</p>
        </div>
      ) : (
        <>
          <WeekLine areas={areas} />
          {addSlot}

          <section className="rounded-[14px] border border-[#E9E3DD] bg-white p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold text-[#181725] mr-auto">
                Your pincodes <span className="text-[12px] font-medium text-[#AEAEAE] tabular-nums">({areas.length})</span>
              </h2>
              <select aria-label="Filter by city" value={city} onChange={(e) => setCity(e.target.value)} className={inputCls}>
                <option value="__all__">All cities</option>
                {cities.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#AEAEAE]" aria-hidden />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pincode or area" aria-label="Search pincodes" className={cn(inputCls, 'pl-8 w-44')} />
              </div>
            </div>

            {selected.size > 0 && (
              <div className="rounded-[10px] bg-[#FAF7F2] border border-[#E9E3DD] px-3 py-2 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-bold">{selected.size} selected</span>
                  <button type="button" onClick={() => setBulkOpen((v) => !v)} className="h-8 px-3 rounded-lg bg-white border border-[#E9E3DD] text-[12px] font-bold">
                    {bulkOpen ? 'Hide changes' : 'Change selected'}
                  </button>
                  <button type="button" onClick={() => setSelected(new Set())} className="h-8 px-3 text-[12px] text-[#667085]">Clear</button>
                </div>
                {bulkOpen && (
                  <div className="space-y-3">
                    <div>
                      <p className="text-[12px] font-bold mb-1">Delivery days {bulk.days ? '' : <span className="font-normal text-[#667085]">(tap to set, left alone until you do)</span>}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {DAY_ORDER.map((key, i) => (
                          <DayChip
                            key={key}
                            size="sm"
                            label={DELIVERY_DAY_SHORT[i]}
                            fullLabel={DELIVERY_DAY_FULL[i]}
                            selected={!!bulk.days?.[key]}
                            onToggle={() =>
                              setBulk((b) => {
                                const base: DeliveryPlanDays = b.days ?? { deliversMon: false, deliversTue: false, deliversWed: false, deliversThu: false, deliversFri: false, deliversSat: false, deliversSun: false };
                                return { ...b, days: { ...base, [key]: !base[key] } };
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[12px]">
                      <label className="flex items-center gap-2">Order by
                        <input type="time" value={bulk.cutoffTime} onChange={(e) => setBulk((b) => ({ ...b, cutoffTime: e.target.value }))} className={inputCls} />
                      </label>
                      <select aria-label="Cut-off day" value={bulk.before ?? ''} onChange={(e) => setBulk((b) => ({ ...b, before: e.target.value === '' ? null : Number(e.target.value) }))} className={inputCls}>
                        <option value="">Cut-off day: leave</option>
                        {BEFORE_LABEL.map((l, n) => (<option key={l} value={n}>{l}</option>))}
                      </select>
                      <select aria-label="Rider option" value={bulk.rider} onChange={(e) => setBulk((b) => ({ ...b, rider: e.target.value as 'keep' | 'on' | 'off' }))} className={inputCls}>
                        <option value="keep">Rider option: leave</option>
                        <option value="on">Rider option: on</option>
                        <option value="off">Rider option: off</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[12px]">
                      <label className="flex items-center gap-2">Min order ₹
                        <input type="text" inputMode="numeric" pattern="[0-9]*" value={bulk.mov} disabled={bulk.movReset} onChange={(e) => setBulk((b) => ({ ...b, mov: e.target.value }))} placeholder="leave" className={cn(inputCls, 'w-24')} />
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={bulk.movReset} onChange={(e) => setBulk((b) => ({ ...b, movReset: e.target.checked }))} />
                        Use supplier min order ({supplierMov})
                      </label>
                    </div>
                    <button type="button" onClick={applyBulk} disabled={savingPlan} className="h-9 px-4 rounded-lg bg-primary text-white text-[13px] font-bold disabled:opacity-60">
                      Apply to {selected.size}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[52rem] text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-[#667085]">
                    <th className="w-8 py-2">
                      <input type="checkbox" aria-label="Select all shown" checked={allShownTicked} onChange={() => setSelected(allShownTicked ? new Set() : new Set(shown.map((a) => a.id)))} />
                    </th>
                    <th className="py-2 pr-3">Pincode</th>
                    <th className="py-2 pr-3">Delivery days</th>
                    <th className="py-2 pr-3">Order by</th>
                    <th className="py-2 pr-3">Min order (₹)</th>
                    <th className="py-2 pr-3">Rider</th>
                    <th className="py-2 text-right">Message</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => {
                    const preview = previewOf(a, templates);
                    return (
                      <tr key={a.id} className={cn('border-t border-[#F1F1F1] align-top', a.isActive === false && 'opacity-50')}>
                        <td className="py-2.5"><input type="checkbox" aria-label={`Select ${a.pincode}`} checked={selected.has(a.id)} onChange={() => toggleSel(a.id)} /></td>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold tabular-nums">{a.pincode}</p>
                          <p className="text-[11px] text-[#667085]">{[a.cityLabel, a.areaLabel].filter(Boolean).join(' · ')}</p>
                          {a.isActive === false && <p className="text-[11px] font-bold text-[#B42318]">Paused</p>}
                          {(dupCount.get(a.pincode) ?? 0) > 1 && (
                            <p className="text-[11px] font-bold text-[#B54708]" title="This pincode is listed more than once. Customers get the first row, so remove the extra one.">Duplicate pincode</p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex gap-1">
                            {DAY_ORDER.map((key, i) => (
                              <DayChip key={key} size="sm" label={DELIVERY_DAY_SHORT[i].slice(0, 2)} fullLabel={DELIVERY_DAY_FULL[i]} selected={!!a[key]} onToggle={() => toggleDay(a, key)} />
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3"><CutoffCell key={`${a.id}-${a.cutoffTime}`} area={a} onSave={(p) => save(a, p)} /></td>
                        <td className="py-2.5 pr-3"><MovCell key={`${a.id}-${a.minOrderValue ?? ''}`} area={a} supplierMov={supplierMov} onSave={(p) => save(a, p)} /></td>
                        <td className="py-2.5 pr-3">
                          <button
                            type="button"
                            aria-pressed={!!a.thirdPartyDeliveryAvailable}
                            aria-label={`Rider option for ${a.pincode}`}
                            onClick={() => save(a, { thirdPartyDeliveryAvailable: !a.thirdPartyDeliveryAvailable })}
                            className={cn('h-7 px-2 rounded-[8px] border text-[11px] font-bold', a.thirdPartyDeliveryAvailable ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]' : 'bg-white border-[#E9E3DD] text-[#98A2B3]')}
                          >
                            {a.thirdPartyDeliveryAvailable ? <span className="inline-flex items-center gap-1"><Check size={11} aria-hidden />On</span> : 'Off'}
                          </button>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <button type="button" aria-label={`Preview message for ${a.pincode}`} onClick={() => setViewing(a)} className="size-8 inline-flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] text-[#667085]"><Eye size={15} /></button>
                          <button type="button" aria-label={`More settings for ${a.pincode}`} onClick={() => setEditing(a)} className="size-8 inline-flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] text-[#667085]"><Pencil size={15} /></button>
                          <span className="sr-only">{preview.title}</span>
                        </td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr><td colSpan={7} className="py-6 text-center text-[12px] text-[#667085]">{areas.length === 0 ? 'No pincodes yet. Use Add pincodes above.' : 'No pincodes match.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[11px] text-[#667085]">Blank Min order boxes follow the Default MOV below. Type an amount only where a pincode needs a different one.</p>
          </section>
        </>
      )}

      {viewing && (
        <Modal title={`Customer message, ${viewing.pincode}`} onClose={() => setViewing(null)}>
          {(() => {
            const p = previewOf(viewing, templates);
            return (
              <div className="rounded-[10px] border border-[#E9E3DD] bg-[#FAF7F2] px-3 py-3 space-y-1">
                <p className="text-[13px] font-bold text-[#181725]">{p.title}</p>
                {p.subtitle && <p className="text-[12px] text-[#667085]">{p.subtitle}</p>}
              </div>
            );
          })()}
          <p className="text-[11px] text-[#667085]">This is what customers in this pincode see, built from the days, order-by time and rider option in the row.</p>
        </Modal>
      )}

      {editing && (
        <Modal title={`${editing.pincode} settings`} onClose={() => setEditing(null)}>
          <div className="space-y-3 text-[13px]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold">Rider option</p>
                <p className="text-[12px] text-[#667085]">Customers can book their own rider and pay them directly.</p>
              </div>
              <ToggleSwitch on={!!editing.thirdPartyDeliveryAvailable} onToggle={() => { void save(editing, { thirdPartyDeliveryAvailable: !editing.thirdPartyDeliveryAvailable }); setEditing(null); }} label="Rider option" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold">Pause this pincode</p>
                <p className="text-[12px] text-[#667085]">Keeps the settings, hides the pincode from customers.</p>
              </div>
              <ToggleSwitch on={editing.isActive === false} onToggle={() => { onToggleArea(editing); setEditing(null); }} label="Pause pincode" />
            </div>
            <button type="button" onClick={() => { const a = editing; setEditing(null); onDeleteArea(a); }} className="h-9 px-3 rounded-lg border border-[#FECACA] text-[#B42318] text-[12px] font-bold">
              Remove pincode
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
