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
    expect(historyView.render({ authorized: true, loading: true })).toContain(
      'clinic-agenda-skeleton',
    );
    expect(historyView.render({ authorized: true, error: 'Synthetic service error' })).toContain(
      'data-action="retry-history"',
    );
  });

  it('shows existing visit details safely and omits internal notes', () => {
    const html = historyView.render({
      authorized: true,
      formatDate: () => '2026-12-06 10:00',
      history: {
        total: 1,
        hasNext: false,
        items: [
          {
            status: 'COMPLETED',
            encounterAt: '2026-12-06T07:00:00.000Z',
            clinical: {
              reason: 'Follow-up',
              assessment: '<script>unsafe()</script>',
              internalNotes: 'Do not render this note',
            },
            diagnoses: [{ description: 'Synthetic diagnosis' }],
            serviceRecords: [{ serviceName: 'Synthetic service' }],
          },
        ],
      },
    });
    expect(html).toContain('Follow-up');
    expect(html).toContain('&lt;script&gt;unsafe()&lt;/script&gt;');
    expect(html).toContain('Synthetic diagnosis');
    expect(html).toContain('Synthetic service');
    expect(html).not.toContain('Do not render this note');
    expect(html).toContain('أوقات الزيارات حسب توقيت الجهاز');
  });

  it('shows scoped prescription, lab, and imaging orders without unauthorized details', () => {
    const html = historyView.render({
      authorized: false,
      ordersAuthorized: true,
      orders: {
        prescriptions: {
          authorized: true,
          total: 1,
          items: [
            {
              encounterId: 'Synthetic visit',
              status: 'SIGNED',
              createdAt: '2026-12-06T07:00:00.000Z',
              medication: {
                medicationName: '<script>unsafe</script>',
                dose: 'One tablet',
              },
            },
          ],
        },
        laboratory: {
          authorized: true,
          total: 1,
          items: [{ status: 'RESULTED', tests: [{ name: 'CBC', specimen: 'Blood' }] }],
        },
        imaging: { authorized: false, items: [] },
      },
    });

    expect(html).toContain('الوصفات الطبية');
    expect(html).toContain('طلبات المختبر');
    expect(html).toContain('طلبات الأشعة');
    expect(html).toContain('معتمدة');
    expect(html).toContain('اكتملت النتائج');
    expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
    expect(html).not.toContain('<script>unsafe</script>');
    expect(html).toContain('لا تتوفر صلاحية قراءة هذا النوع من الطلبات.');
  });

  it('shows patient-order loading, empty, and retryable error states', () => {
    expect(historyView.render({ ordersAuthorized: true, ordersLoading: true })).toContain(
      'جارٍ تحميل الوصفات وطلبات الفحوصات',
    );
    expect(
      historyView.render({
        ordersAuthorized: true,
        orders: {
          prescriptions: { authorized: true, items: [] },
          laboratory: { authorized: true, items: [] },
          imaging: { authorized: true, items: [] },
        },
      }),
    ).toContain('لا توجد طلبات مختبر مسجلة ضمن النطاق المصرح به.');
    const html = historyView.render({
      ordersAuthorized: true,
      ordersError: 'Synthetic service error',
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-action="retry-clinical-orders"');
  });

  it('renders lab and imaging details only when each detail permission is granted', () => {
    const orders = {
      prescriptions: { authorized: false, items: [] },
      laboratory: {
        authorized: true,
        resultsAuthorized: true,
        items: [
          {
            status: 'RESULTED',
            tests: [{ name: 'Glucose' }],
            labResult: {
              recordedAt: '2026-12-08T10:00:00.000Z',
              results: [
                {
                  testName: 'Glucose',
                  value: '<script>95</script>',
                  unit: 'mg/dL',
                  referenceRange: '70-99',
                },
              ],
            },
          },
        ],
      },
      imaging: {
        authorized: true,
        reportsAuthorized: true,
        items: [
          {
            status: 'REPORTED',
            modality: 'XRAY',
            bodyRegion: 'Chest',
            imagingReport: {
              findings: '<script>Clear</script>',
              impression: 'Synthetic impression',
              reportedAt: '2026-12-08T11:00:00.000Z',
            },
          },
        ],
      },
    };
    const html = historyView.render({
      ordersAuthorized: true,
      orders,
      formatDate: () => '08 Dec 2026',
    });

    expect(html).toContain('&lt;script&gt;95&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;Clear&lt;/script&gt;');
    expect(html).toContain('Synthetic impression');
    expect(html).not.toContain('<script>95</script>');
    expect(html).not.toContain('<script>Clear</script>');

    const restricted = historyView.render({
      ordersAuthorized: true,
      orders: {
        ...orders,
        laboratory: {
          ...orders.laboratory,
          resultsAuthorized: false,
        },
        imaging: {
          ...orders.imaging,
          reportsAuthorized: false,
        },
      },
    });
    expect(restricted).toContain('لا تتوفر صلاحية قراءة نتائج المختبر لهذا الحساب.');
    expect(restricted).toContain('لا تتوفر صلاحية قراءة تقرير التصوير لهذا الحساب.');
    expect(restricted).not.toContain('95</script>');
    expect(restricted).not.toContain('Synthetic impression');
  });
});
