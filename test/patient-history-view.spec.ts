import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const context: Record<string, unknown> = {};
runInNewContext(readFileSync('public/patients/timeline.js', 'utf8'), context);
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
    const failedPage = historyView.render({
      authorized: true,
      error: 'Synthetic page error',
      timelineRetryPending: true,
      history: {
        hasNext: true,
        items: [{
          id: 'visit-1',
          encounterAt: '2026-12-06T07:00:00.000Z',
          status: 'COMPLETED',
          clinical: { reason: 'Synthetic prior page' },
        }],
      },
    });
    expect(failedPage).toContain('data-action="retry-patient-timeline"');
    expect(failedPage).not.toContain('data-action="retry-history"');
  });

  it('shows existing visit details safely and omits internal notes', () => {
    const html = historyView.render({
      authorized: true,
      formatDate: () => '2026-12-06 10:00',
      history: {
        total: 1,
        hasNext: true,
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
    expect(html).toContain('السجلات مرتبة من الأحدث إلى الأقدم');
    expect(html).toContain('data-action="more-patient-timeline"');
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

    expect(html).toContain('وصفة طبية');
    expect(html).toContain('طلب مختبر');
    expect(html).toContain('معتمدة');
    expect(html).toContain('اكتملت النتائج');
    expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
    expect(html).not.toContain('<script>unsafe</script>');
    expect(html).toContain('لا تتوفر صلاحية قراءة طلب تصوير.');
  });

  it('shows patient-order loading, empty, and retryable error states', () => {
    expect(historyView.render({ ordersAuthorized: true, ordersLoading: true })).toContain(
      'جارٍ تحميل السجل السريري',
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
    ).toContain('لا توجد سجلات سريرية ظاهرة ضمن الصلاحيات الحالية.');
    const html = historyView.render({
      ordersAuthorized: true,
      ordersError: 'Synthetic service error',
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-action="retry-clinical-orders"');
  });

  it('shows treatment plans only when plan permission is available', () => {
    const plan = {
      id: 'plan-1',
      status: 'ACTIVE',
      createdAt: '2026-12-19T08:00:00.000Z',
      title: '<script>unsafe plan</script>',
      phases: [
        {
          serviceName: 'Consultation',
          status: 'IN_PROGRESS',
          plannedFor: '2026-12-20',
          followUpAt: '2026-12-27',
        },
      ],
    };
    const hidden = historyView.render({
      plansAuthorized: false,
      treatmentPlans: { authorized: true, items: [plan] },
    });
    expect(hidden).not.toContain('unsafe plan');

    const visible = historyView.render({
      plansAuthorized: true,
      treatmentPlans: { authorized: true, items: [plan] },
    });
    expect(visible).toContain('خطة علاج ومتابعة');
    expect(visible).toContain('&lt;script&gt;unsafe plan&lt;/script&gt;');
    expect(visible).toContain('Consultation');
    expect(visible).toContain('2026-12-27');

    const failed = historyView.render({
      plansAuthorized: true,
      plansError: 'Synthetic plan service error',
    });
    expect(failed).toContain('Synthetic plan service error');
    expect(failed).toContain('data-action="retry-treatment-plans"');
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

  it('sorts visits and orders chronologically and paginates the merged timeline', () => {
    const html = historyView.render({
      authorized: true,
      history: {
        hasNext: true,
        items: [
          {
            id: 'visit-1',
            encounterAt: '2026-12-08T10:00:00.000Z',
            status: 'COMPLETED',
            clinical: { reason: 'Synthetic follow-up' },
          },
        ],
      },
      ordersAuthorized: true,
      orders: {
        prescriptions: {
          authorized: true,
          hasNext: true,
          items: [
            {
              id: 'prescription-1',
              createdAt: '2026-12-09T10:00:00.000Z',
              status: 'SIGNED',
              medication: { medicationName: 'Synthetic medicine' },
            },
          ],
        },
        laboratory: {
          authorized: true,
          hasNext: true,
          items: [
            {
              id: 'lab-1',
              createdAt: '2026-12-07T10:00:00.000Z',
              status: 'ORDERED',
              tests: [{ name: 'Synthetic CBC' }],
            },
          ],
        },
        imaging: { authorized: false, items: [] },
      },
      timelineLimit: 3,
      formatDate: (value: unknown) => String(value),
    });

    const prescriptionIndex = html.indexOf('Synthetic medicine');
    const visitIndex = html.indexOf('Synthetic follow-up');
    const labIndex = html.indexOf('Synthetic CBC');
    expect(prescriptionIndex).toBeGreaterThanOrEqual(0);
    expect(visitIndex).toBeGreaterThan(prescriptionIndex);
    expect(labIndex).toBeGreaterThan(visitIndex);
    expect(html).toContain('data-action="more-patient-timeline"');

    const firstPage = historyView.render({
      authorized: true,
      history: {
        hasNext: true,
        items: [
          {
            id: 'visit-1',
            encounterAt: '2026-12-08T10:00:00.000Z',
            status: 'COMPLETED',
            clinical: { reason: 'Synthetic follow-up' },
          },
        ],
      },
      ordersAuthorized: true,
      orders: {
        prescriptions: {
          authorized: true,
          hasNext: true,
          items: [
            {
              id: 'prescription-1',
              createdAt: '2026-12-09T10:00:00.000Z',
              status: 'SIGNED',
              medication: { medicationName: 'Synthetic medicine' },
            },
          ],
        },
        laboratory: {
          authorized: true,
          hasNext: true,
          items: [
            {
              id: 'lab-1',
              createdAt: '2026-12-07T10:00:00.000Z',
              status: 'ORDERED',
              tests: [{ name: 'Synthetic CBC' }],
            },
          ],
        },
        imaging: { authorized: false, items: [] },
      },
      timelineLimit: 2,
      formatDate: (value: unknown) => String(value),
    });
    expect(firstPage).toContain('Synthetic medicine');
    expect(firstPage).toContain('Synthetic follow-up');
    expect(firstPage).not.toContain('Synthetic CBC');
    expect(firstPage).toContain('data-action="more-patient-timeline"');
  });

  it('shows every record when all authorized streams are exhausted', () => {
    const html = historyView.render({
      authorized: true,
      history: {
        hasNext: false,
        items: [{
          id: 'visit-1',
          encounterAt: '2026-12-08T10:00:00.000Z',
          status: 'COMPLETED',
          clinical: { reason: 'Synthetic visit' },
        }],
      },
      ordersAuthorized: true,
      orders: {
        prescriptions: {
          authorized: true,
          hasNext: false,
          items: [{
            id: 'prescription-1',
            createdAt: '2026-12-09T10:00:00.000Z',
            status: 'SIGNED',
            medication: { medicationName: 'Synthetic prescription' },
          }],
        },
        laboratory: {
          authorized: true,
          hasNext: false,
          items: [{
            id: 'lab-1',
            createdAt: '2026-12-07T10:00:00.000Z',
            status: 'ORDERED',
            tests: [{ name: 'Synthetic lab' }],
          }],
        },
        imaging: { authorized: true, hasNext: false, items: [] },
      },
      timelineLimit: 1,
    });

    expect(html).toContain('Synthetic visit');
    expect(html).toContain('Synthetic prescription');
    expect(html).toContain('Synthetic lab');
    expect(html).not.toContain('data-action="more-patient-timeline"');
  });

  it('renders insurance request statuses and decisions safely behind permission', () => {
    const html = historyView.render({
      authorized: false,
      ordersAuthorized: true,
      orders: {
        prescriptions: { authorized: false, items: [] },
        laboratory: { authorized: false, items: [] },
        imaging: { authorized: false, items: [] },
        insurance: {
          authorized: true,
          hasNext: false,
          items: [
            {
              id: 'ins-1',
              encounterId: 'enc-1',
              createdAt: '2026-12-09T09:00:00.000Z',
              submittedAt: '2026-12-09T09:15:00.000Z',
              status: 'APPROVED',
              payerName: '<script>Payer</script>',
              serviceDescription: 'Synthetic outpatient visit',
              insuranceDecision: {
                decision: 'APPROVED',
                reason: 'Covered under plan',
                decidedAt: '2026-12-09T10:00:00.000Z',
              },
            },
          ],
        },
      },
      formatDate: () => '09 Dec 2026',
    });

    expect(html).toContain('طلب تأمين');
    expect(html).toContain('موافق عليه');
    expect(html).toContain('&lt;script&gt;Payer&lt;/script&gt;');
    expect(html).not.toContain('<script>Payer</script>');
    expect(html).toContain('Synthetic outpatient visit');
    expect(html).toContain('Covered under plan');

    const restricted = historyView.render({
      authorized: false,
      ordersAuthorized: true,
      orders: {
        prescriptions: { authorized: true, items: [] },
        laboratory: { authorized: true, items: [] },
        imaging: { authorized: true, items: [] },
        insurance: {
          authorized: false,
          items: [{ id: 'ins-hidden', status: 'DENIED', payerName: 'Hidden Payer' }],
        },
      },
    });
    expect(restricted).toContain('لا تتوفر صلاحية قراءة طلب تأمين.');
    expect(restricted).not.toContain('Hidden Payer');
  });
});
