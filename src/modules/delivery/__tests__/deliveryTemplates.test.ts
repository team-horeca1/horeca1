import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEMPLATES,
  parseTemplates,
  renderTemplate,
  validateTemplate,
} from '@/lib/deliveryMessageTemplates';
import { buildDeliveryPreview } from '@/lib/deliveryPlanMessage';

const days = {
  deliversMon: true, deliversTue: false, deliversWed: true, deliversThu: false,
  deliversFri: true, deliversSat: false, deliversSun: false,
};

describe('delivery message templates', () => {
  it('fills placeholders and leaves unknown ones visible', () => {
    expect(renderTemplate('By {cutoff} ({x})', { cutoff: '9:00 AM' })).toBe('By 9:00 AM ({x})');
  });

  it('defaults reproduce the previous customer wording', () => {
    const p = buildDeliveryPreview({ thirdPartyDeliveryAvailable: false, days, cutoffTime: '09:00', cutoffDaysBefore: 0 });
    expect(p.title).toBe('Next delivery: Mon, Wed, Fri');
    expect(p.subtitle).toBe('Order by 9:00 AM on the delivery day');
  });

  it('uses edited wording', () => {
    const p = buildDeliveryPreview({
      thirdPartyDeliveryAvailable: false,
      days,
      cutoffTime: '23:59',
      cutoffDaysBefore: 1,
      templates: { ...DEFAULT_TEMPLATES, cutoffDayBefore: 'Place it before {cutoff} the evening before' },
    });
    expect(p.subtitle).toBe('Place it before 11:59 PM the evening before');
  });

  it('rejects missing, unknown and oversized text', () => {
    expect(validateTemplate('cutoffSameDay', 'Order early')).toMatch(/\{cutoff\}/);
    expect(validateTemplate('cutoffSameDay', 'By {cutoff} {nope}')).toMatch(/Unknown/);
    expect(validateTemplate('noDays', 'x'.repeat(301))).toMatch(/300/);
    expect(validateTemplate('noDays', '  ')).toMatch(/empty/);
  });

  it('falls back per key when saved data is bad', () => {
    const t = parseTemplates({ cutoffSameDay: 'broken', noDays: 'No days yet.' });
    expect(t.cutoffSameDay).toBe(DEFAULT_TEMPLATES.cutoffSameDay);
    expect(t.noDays).toBe('No days yet.');
    expect(parseTemplates(null)).toEqual(DEFAULT_TEMPLATES);
  });
});
