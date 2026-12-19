'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { ServiceArea } from './types';
import { DayChip } from './DeliveryPlanSection';
import { DELIVERY_DAY_FULL, DELIVERY_DAY_SHORT } from '@/lib/deliveryPlanMessage';
import { DAY_KEYS, FALLBACK_DEFAULTS, type DeliveryDefaults } from '@/modules/delivery/deliveryDefaults';

type Entry = { pincode: string; localities: string[] };
type ServeMode = 'deliver' | 'third_party' | 'both';

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const j = (await res.json()) as { success: boolean; data: T; error?: { message?: string } };
  if (!j.success) throw new Error(j.error?.message || 'Request failed');
  return j.data;
}

/**
 * State > city > tick-list of pincodes with locality names. Ticked pincodes are added in one
 * go with the plan chosen here (days, cut-off, mode, same-day), starting from the supplier defaults.
 */
export function PincodePicker({
  existing,
  outletId,
  onAdded,
}: {
  existing: ServiceArea[];
  outletId: string | null;
  onAdded: (areas: ServiceArea[], added: number, skipped: number) => void;
}) {
  const [states, setStates] = useState<string[]>([]);
  const [state, setState] = useState('');
  const [cities, setCities] = useState<Array<{ city: string; count: number }>>([]);
  const [city, setCity] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  /** Search results from the whole directory, used whenever 3 or more characters are typed. */
  const [hits, setHits] = useState<Array<Entry & { state: string; city: string }>>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [defaults, setDefaults] = useState<DeliveryDefaults>(FALLBACK_DEFAULTS);
  const [days, setDays] = useState(FALLBACK_DEFAULTS.days);
  const [cutoff, setCutoff] = useState(FALLBACK_DEFAULTS.cutoffTime);
  const [daysBefore, setDaysBefore] = useState(FALLBACK_DEFAULTS.cutoffDaysBefore);
  const [manual, setManual] = useState('');
  /** Pincodes typed by hand because the India Post directory does not list them. */
  const [extras, setExtras] = useState<string[]>([]);
  const [mode, setMode] = useState<ServeMode>('deliver');
  const [saving, setSaving] = useState(false);

  const have = useMemo(() => new Set(existing.map((a) => a.pincode)), [existing]);

  useEffect(() => {
    getJson<{ states: string[] }>('/api/v1/vendor/settings/pincode-directory')
      .then((d) => setStates(d.states))
      .catch(() => toast.error('Could not load the pincode directory'));
  }, []);

  useEffect(() => {
    fetch('/api/v1/vendor/settings/delivery-defaults')
      .then((r) => r.json())
      .then((j: { success: boolean; data: DeliveryDefaults | null }) => {
        if (!j.success || !j.data) return;
        setDefaults(j.data);
        setDays(j.data.days);
        setCutoff(j.data.cutoffTime);
        setDaysBefore(j.data.cutoffDaysBefore);
      })
      .catch(() => undefined);
  }, []);

  const pickState = async (s: string) => {
    setState(s);
    setCity('');
    setEntries([]);
    setTicked(new Set());
    if (!s) return setCities([]);
    setLoading(true);
    try {
      const d = await getJson<{ cities: Array<{ city: string; count: number }> }>(
        `/api/v1/vendor/settings/pincode-directory?state=${encodeURIComponent(s)}`,
      );
      setCities(d.cities);
    } finally {
      setLoading(false);
    }
  };

  const pickCity = async (c: string) => {
    setCity(c);
    setTicked(new Set());
    if (!c) return setEntries([]);
    setLoading(true);
    try {
      const d = await getJson<{ pincodes: Entry[] }>(
        `/api/v1/vendor/settings/pincode-directory?state=${encodeURIComponent(state)}&city=${encodeURIComponent(c)}`,
      );
      setEntries(d.pincodes);
    } finally {
      setLoading(false);
    }
  };

  const searching = query.trim().length >= 3;

  // Typing 3 or more characters searches every state and city, so a supplier need not pick them first.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) return;
    let live = true;
    const t = setTimeout(() => {
      getJson<{ results: Array<Entry & { state: string; city: string }> }>(
        `/api/v1/vendor/settings/pincode-directory?q=${encodeURIComponent(q)}`,
      )
        .then((d) => { if (live) setHits(d.results); })
        .catch(() => { if (live) setHits([]); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [query]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (searching) return hits;
    if (!q) return entries;
    return entries.filter((e) => e.pincode.startsWith(q) || e.localities.some((l) => l.toLowerCase().includes(q)));
  }, [entries, hits, query, searching]);

  const selectable = shown.filter((e) => !have.has(e.pincode));
  const toggle = (p: string) =>
    setTicked((prev) => {
      const n = new Set(prev);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  const allTicked = selectable.length > 0 && selectable.every((e) => ticked.has(e.pincode));
  const toggleAll = () => setTicked(allTicked ? new Set() : new Set(selectable.map((e) => e.pincode)));

  const noDays = DAY_KEYS.every((k) => !days[k]);
  const effectiveDays = mode === 'third_party' ? Object.fromEntries(DAY_KEYS.map((k) => [k, false])) as typeof days : days;

  const addManual = () => {
    const pin = manual.trim();
    if (!/^[1-9]\d{5}$/.test(pin)) {
      toast.error('A pincode has 6 digits');
      return;
    }
    if (have.has(pin)) {
      toast.error(`${pin} is already in your list. Edit its row instead.`);
      return;
    }
    if (!extras.includes(pin)) setExtras((x) => [...x, pin]);
    setManual('');
  };

  const total = ticked.size + extras.length;

  const add = async () => {
    if (total === 0) return;
    if (mode !== 'third_party' && noDays) {
      toast.error('Pick at least one delivery day, or choose "3rd-party only"');
      return;
    }
    setSaving(true);
    try {
      const picked = [
        ...[...entries.map((e) => ({ ...e, city })), ...hits]
          .filter((e, i, all) => ticked.has(e.pincode) && all.findIndex((x) => x.pincode === e.pincode) === i)
          .map((e) => ({ pincode: e.pincode, cityLabel: e.city || null, areaLabel: e.localities[0] ?? null })),
        ...extras.filter((p) => !ticked.has(p)).map((p) => ({ pincode: p, cityLabel: null, areaLabel: null })),
      ];
      const res = await fetch('/api/v1/vendor/settings/service-areas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(outletId ? { outletId } : {}),
          pincodes: picked,
          plan: {
            deliversMon: effectiveDays.mon,
            deliversTue: effectiveDays.tue,
            deliversWed: effectiveDays.wed,
            deliversThu: effectiveDays.thu,
            deliversFri: effectiveDays.fri,
            deliversSat: effectiveDays.sat,
            deliversSun: effectiveDays.sun,
            cutoffTime: cutoff,
            thirdPartyDeliveryAvailable: mode !== 'deliver',
            cutoffDaysBefore: daysBefore,
          },
        }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error?.message || 'Could not add pincodes');
      toast.success(`Added ${j.data.added} pincode${j.data.added === 1 ? '' : 's'}`);
      onAdded(j.data.areas as ServiceArea[], j.data.added, j.data.skipped);
      setTicked(new Set());
      setExtras([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add pincodes');
    } finally {
      setSaving(false);
    }
  };

  const select = 'h-10 rounded-lg border border-[#E9E3DD] bg-white px-3 text-[13px] outline-none focus:border-primary/40';

  return (
    <section className="rounded-[14px] border border-[#E9E3DD] bg-white p-4 space-y-4">
      <div>
        <h2 className="text-[15px] font-bold text-[#181725]">Add pincodes you serve</h2>
        <p className="text-[12px] text-[#667085] mt-0.5">
          Pick a state and city, tick the pincodes, choose how you serve them, then add.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <select aria-label="State" value={state} onChange={(e) => pickState(e.target.value)} className={select}>
          <option value="">Select state</option>
          {states.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select aria-label="City" value={city} onChange={(e) => pickCity(e.target.value)} disabled={!state} className={select}>
          <option value="">Select city</option>
          {cities.map((c) => (
            <option key={c.city} value={c.city}>{c.city} ({c.count})</option>
          ))}
        </select>
        <div className="relative flex-1 min-w-[10rem]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#AEAEAE]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pincode or locality"
            aria-label="Search pincode or locality"
            className={cn(select, 'w-full pl-8')}
          />
        </div>
      </div>

      {loading ? (
        <div className="py-4 flex justify-center"><Loader2 className="animate-spin text-[#AEAEAE]" size={18} /></div>
      ) : city || searching ? (
        <div className="rounded-lg border border-[#EEEEEE]">
          <label className="flex items-center gap-2 px-3 py-2 border-b border-[#EEEEEE] bg-[#FAF7F2] text-[12px] font-bold">
            <input type="checkbox" checked={allTicked} onChange={toggleAll} disabled={selectable.length === 0} />
            Select all ({selectable.length})
            <span className="ml-auto font-medium text-[#667085]">{ticked.size} ticked</span>
          </label>
          <ul className="max-h-72 overflow-y-auto divide-y divide-[#F5F5F5]">
            {shown.map((e) => {
              const already = have.has(e.pincode);
              return (
                <li key={e.pincode}>
                  <label className={cn('flex items-start gap-2 px-3 py-2 text-[13px]', already && 'opacity-50')}>
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      disabled={already}
                      checked={ticked.has(e.pincode)}
                      onChange={() => toggle(e.pincode)}
                    />
                    <span className="font-bold tabular-nums">{e.pincode}</span>
                    <span className="text-[#667085] truncate">{e.localities.join(', ')}</span>
                    {searching && 'state' in e && 'city' in e && (
                      <span className="shrink-0 text-[11px] text-[#98A2B3]">{String(e.city)}, {String(e.state)}</span>
                    )}
                    {already && <span className="ml-auto text-[11px] text-[#667085]">Added</span>}
                  </label>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-3 py-4 text-[12px] text-[#667085]">No pincodes match.</li>}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="text-[#667085]">Pincode not in the list?</span>
        <input
          value={manual}
          onChange={(e) => setManual(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => e.key === 'Enter' && addManual()}
          inputMode="numeric"
          placeholder="6-digit pincode"
          aria-label="Add a pincode by number"
          className={cn(select, 'w-36 tabular-nums')}
        />
        <button type="button" onClick={addManual} className="h-10 px-3 rounded-lg border border-[#E9E3DD] text-[13px] font-semibold text-[#181725]">
          Add to selection
        </button>
        {extras.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setExtras((x) => x.filter((v) => v !== p))}
            aria-label={`Remove ${p} from selection`}
            className="h-8 px-2 rounded-full bg-[#F8E8EC] text-[#6B1D2E] text-[12px] font-bold tabular-nums"
          >
            {p} ×
          </button>
        ))}
      </div>

      {total > 0 && (
        <div className="space-y-3 rounded-lg bg-[#FAF7F2] border border-[#E9E3DD] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-bold">How you serve these</span>
            <select aria-label="Service mode" value={mode} onChange={(e) => setMode(e.target.value as ServeMode)} className={select}>
              <option value="deliver">I deliver</option>
              <option value="third_party">3rd-party only, customer pays the rider</option>
              <option value="both">I deliver, and customers may use a 3rd-party rider</option>
            </select>
          </div>
          {mode !== 'third_party' && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {DAY_KEYS.map((k, i) => (
                  <DayChip
                    key={k}
                    size="sm"
                    label={DELIVERY_DAY_SHORT[i]}
                    fullLabel={DELIVERY_DAY_FULL[i]}
                    selected={days[k]}
                    onToggle={() => setDays((d) => ({ ...d, [k]: !d[k] }))}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[12px]">
                <label className="flex items-center gap-2">
                  Orders close at
                  <input type="time" value={cutoff} onChange={(e) => setCutoff(e.target.value || '16:00')} className={select} />
                </label>
                <select aria-label="Cut-off day" value={daysBefore} onChange={(e) => setDaysBefore(Number(e.target.value))} className={select}>
                  <option value={0}>on the delivery day</option>
                  <option value={1}>the day before</option>
                  <option value={2}>2 days before</option>
                </select>
              </div>
            </>
          )}
          <button
            type="button"
            onClick={add}
            disabled={saving}
            className="h-10 px-4 rounded-lg bg-primary text-white text-[13px] font-bold disabled:opacity-60"
          >
            {saving ? 'Adding…' : `Add ${total} pincode${total === 1 ? '' : 's'}`}
          </button>
        </div>
      )}
    </section>
  );
}
