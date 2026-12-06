import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const context: Record<string, unknown> = {};
runInNewContext(readFileSync('public/patients/history.js', 'utf8'), context);
const historyView = context.ThanarahPatientHistory as {
  render: (input: Record<string, unknown>, escapeHtml?: (value: unknown) => string) => string;
};

describe('patient clinical history profile view', () => {
  it('never renders clinical records without the complete history permission set', () => {
    const html = historyView.render({
      authorized: false,
      history: { items: [{ clinical: { assessment: 'Synthetic confidential note' } }] },
    });
    expect(html).toContain('لا تتوفر صلاحية قراءة السجل السريري');
    expect(html).not.toContain('Synthetic confidential note');
  });

  it('renders loading and error recovery states', () => {
    expect(historyView.render({ authorized: true, loading: true })).toContain('clinic-agenda-skeleton');
    expect(
      historyView.render({ authorized: true, error: 'Synthetic service error' }),
    ).toContain('data-action="retry-history"');
  });

  it('shows existing visit details safely and omits internal notes', () => {
    const html = historyView.render({
      authorized: true,
      formatDate: () => '2026-12-06 10:00',
      history: {
        total: 1,
        hasNext: false,
        items: [{
          status: 'COMPLETED',
          encounterAt: '2026-12-06T07:00:00.000Z',
          clinical: {
            reason: 'Follow-up',
            assessment: '<script>unsafe()</script>',
            internalNotes: 'Do not render this note',
          },
          diagnoses: [{ description: 'Synthetic diagnosis' }],
          serviceRecords: [{ serviceName: 'Synthetic service' }],
        }],
      },
    });
    expect(html).toContain('Follow-up');
    expect(html).toContain('&lt;script&gt;unsafe()&lt;/script&gt;');
    expect(html).toContain('Synthetic diagnosis');
    expect(html).toContain('Synthetic service');
    expect(html).not.toContain('Do not render this note');
    expect(html).toContain('أوقات الزيارات حسب توقيت الجهاز');
  });
});
