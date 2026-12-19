'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_META,
  renderTemplate,
  validateTemplate,
  type DeliveryMessageTemplates,
  type TemplateKey,
} from '@/lib/deliveryMessageTemplates';

const box =
  'w-full rounded-[10px] border border-[#E9E3DD] bg-white px-3 py-2 text-[13px] text-[#181725] focus:border-[#6B1D2E] focus:outline-none';

export default function DeliveryTemplatesCard() {
  const [saved, setSaved] = useState<DeliveryMessageTemplates | null>(null);
  const [draft, setDraft] = useState<DeliveryMessageTemplates | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/v1/admin/delivery-templates', { credentials: 'include' })
      .then((r) => r.json())
      .then((j) => {
        if (!live || !j?.data) return;
        setSaved(j.data as DeliveryMessageTemplates);
        setDraft(j.data as DeliveryMessageTemplates);
      })
      .catch(() => toast.error('Could not load delivery messages'));
    return () => { live = false; };
  }, []);

  if (!draft || !saved) return <p className="text-[13px] text-[#667085]">Loading messages…</p>;

  const errors = Object.fromEntries(
    TEMPLATE_META.map((m) => [m.key, validateTemplate(m.key, draft[m.key])]),
  ) as Record<TemplateKey, string | null>;
  const hasError = Object.values(errors).some(Boolean);
  const changed = TEMPLATE_META.some((m) => draft[m.key] !== saved[m.key]);

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/admin/delivery-templates', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const j = await res.json();
      if (!res.ok || !j?.success) throw new Error(j?.error?.message ?? 'Save failed');
      setSaved(j.data as DeliveryMessageTemplates);
      setDraft(j.data as DeliveryMessageTemplates);
      toast.success('Delivery messages saved. Customers see them now.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-[14px] border border-[#EEEEEE] bg-white">
      <div className="px-4 lg:px-8 py-4 border-b border-[#EEEEEE]">
        <p className="text-[14px] font-bold text-[#181725]">Delivery messages</p>
        <p className="text-[12px] text-[#667085] mt-0.5 leading-relaxed max-w-[42rem]">
          One standard wording for every supplier. Words in curly brackets, such as {'{cutoff}'}, are filled in
          for each pincode. Keep the bracketed words in place.
        </p>
      </div>
      <div className="px-4 lg:px-8 py-4 space-y-4">
        {TEMPLATE_META.map((m) => {
          const err = errors[m.key];
          return (
            <div key={m.key}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label htmlFor={`tpl-${m.key}`} className="text-[13px] font-bold text-[#181725]">{m.label}</label>
                <button
                  type="button"
                  onClick={() => setDraft({ ...draft, [m.key]: DEFAULT_TEMPLATES[m.key] })}
                  className="text-[11px] font-semibold text-[#6B1D2E] disabled:opacity-40"
                  disabled={draft[m.key] === DEFAULT_TEMPLATES[m.key]}
                >
                  Reset to standard
                </button>
              </div>
              <p className="text-[11px] text-[#98A2B3] mb-1">
                {m.where}
                {m.allowed.length > 0 && <> · fills in {m.allowed.map((a) => `{${a}}`).join(' ')}</>}
              </p>
              <textarea
                id={`tpl-${m.key}`}
                rows={2}
                maxLength={300}
                value={draft[m.key]}
                onChange={(e) => setDraft({ ...draft, [m.key]: e.target.value })}
                className={box}
                aria-invalid={!!err}
              />
              {err ? (
                <p className="text-[11px] text-[#B42318] mt-1">{err}</p>
              ) : (
                <p className="text-[11px] text-[#667085] mt-1">
                  Customer sees: <span className="text-[#181725]">{renderTemplate(draft[m.key], m.sample)}</span>
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="px-4 lg:px-8 py-4 border-t border-[#EEEEEE] flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setDraft(saved)}
          disabled={!changed || busy}
          className="h-9 px-4 rounded-[10px] border border-[#E9E3DD] text-[13px] font-semibold text-[#667085] disabled:opacity-40"
        >
          Discard changes
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!changed || hasError || busy}
          className="h-9 px-4 rounded-[10px] bg-[#6B1D2E] text-[13px] font-bold text-white disabled:opacity-40"
        >
          {busy ? 'Saving…' : 'Save messages'}
        </button>
      </div>
    </section>
  );
}
