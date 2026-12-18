/**
 * Standard customer-facing delivery wording. One set for the whole platform, edited by
 * admins under Admin > Settings > Delivery. Pure functions only, so the browser, the
 * delivery-plan API and the admin screen all render with the same code.
 */

export const TEMPLATE_KEYS = [
  'scheduleTitle',
  'cutoffSameDay',
  'cutoffDayBefore',
  'cutoffDaysBefore',
  'riderAddon',
  'riderOnly',
  'noDays',
  'checkoutSupplier',
  'checkoutRider',
] as const;

export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
export type DeliveryMessageTemplates = Record<TemplateKey, string>;

export const DEFAULT_TEMPLATES: DeliveryMessageTemplates = {
  scheduleTitle: 'Next delivery: {days}',
  cutoffSameDay: 'Order by {cutoff} on the delivery day',
  cutoffDayBefore: 'Order by {cutoff} the day before',
  cutoffDaysBefore: 'Order by {cutoff}, {n} days before',
  riderAddon: 'or book your own rider (Porter, Rapido) and pay them directly',
  riderOnly:
    "3rd-party delivery available in your pincode. Order now and we'll dispatch via Porter, Rapido, or a partner of your choice.",
  noDays: 'No delivery days set for this pincode yet.',
  checkoutSupplier:
    'Supplier delivery. Earliest delivery is {date}. Order within {timeLeft} to get this date.',
  checkoutRider:
    "Need it faster? Book a ride on Porter, Rapido, or any delivery app you prefer. We'll notify you once your order is packed. You pay the delivery partner directly.",
};

export type TemplateMeta = {
  key: TemplateKey;
  label: string;
  where: string;
  /** Placeholders this template must contain. */
  required: string[];
  /** Placeholders this template may contain. */
  allowed: string[];
  sample: Record<string, string>;
};

export const TEMPLATE_META: TemplateMeta[] = [
  { key: 'scheduleTitle', label: 'Delivery days headline', where: 'Supplier preview and pincode rows', required: ['days'], allowed: ['days'], sample: { days: 'Mon, Wed, Fri' } },
  { key: 'cutoffSameDay', label: 'Cut-off: same day', where: 'When orders close on the delivery day itself', required: ['cutoff'], allowed: ['cutoff'], sample: { cutoff: '9:00 AM' } },
  { key: 'cutoffDayBefore', label: 'Cut-off: day before', where: 'When orders close the day before', required: ['cutoff'], allowed: ['cutoff'], sample: { cutoff: '11:59 PM' } },
  { key: 'cutoffDaysBefore', label: 'Cut-off: 2 or more days before', where: 'When orders close 2 days or more before', required: ['cutoff', 'n'], allowed: ['cutoff', 'n'], sample: { cutoff: '6:00 PM', n: '2' } },
  { key: 'riderAddon', label: 'Rider add-on line', where: 'Added after the cut-off line when the rider option is on', required: [], allowed: [], sample: {} },
  { key: 'riderOnly', label: 'Rider only', where: 'Pincodes that have no supplier delivery days', required: [], allowed: [], sample: {} },
  { key: 'noDays', label: 'No delivery days', where: 'Pincode row with no days selected', required: [], allowed: [], sample: {} },
  { key: 'checkoutSupplier', label: 'Checkout: supplier delivery', where: 'Delivery choice at checkout', required: ['date', 'timeLeft'], allowed: ['date', 'timeLeft'], sample: { date: 'Mon, 22 Dec 2026', timeLeft: '5h 20m' } },
  { key: 'checkoutRider', label: 'Checkout: rider option', where: 'Delivery choice at checkout', required: [], allowed: [], sample: {} },
];

const PLACEHOLDER = /\{([a-zA-Z]+)\}/g;

export function renderTemplate(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(PLACEHOLDER, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

/** Returns an error message, or null when the text is acceptable. */
export function validateTemplate(key: TemplateKey, text: string): string | null {
  const meta = TEMPLATE_META.find((m) => m.key === key);
  if (!meta) return 'Unknown template';
  const t = text.trim();
  if (t.length === 0) return 'This message cannot be empty';
  if (t.length > 300) return 'Keep it under 300 characters';
  const used = [...t.matchAll(PLACEHOLDER)].map((m) => m[1]);
  const unknown = used.filter((u) => !meta.allowed.includes(u));
  if (unknown.length > 0) return `Unknown placeholder {${unknown[0]}}`;
  const missing = meta.required.filter((r) => !used.includes(r));
  if (missing.length > 0) return `Must include {${missing[0]}}`;
  return null;
}

/** Merge saved JSON over the defaults. Bad or missing entries fall back to the default. */
export function parseTemplates(raw: unknown): DeliveryMessageTemplates {
  const out: DeliveryMessageTemplates = { ...DEFAULT_TEMPLATES };
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, unknown>;
  for (const key of TEMPLATE_KEYS) {
    const v = rec[key];
    if (typeof v === 'string' && validateTemplate(key, v) === null) out[key] = v.trim();
  }
  return out;
}
