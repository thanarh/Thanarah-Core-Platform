import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const source = readFileSync('public/appointments/app.js', 'utf8');
const start = source.indexOf('  function renderOverview() {');
const end = source.indexOf('\n  function renderAppointments()', start);
const overviewSource = source.slice(start, end);

function renderOverview(input: {
  permissionCodes: string[];
  workspaceName?: string;
  subscription?: Record<string, unknown> | null;
  bankTransfer?: Record<string, unknown> | null;
  transfers?: Record<string, unknown>[];
  subscriptionError?: { message?: string } | null;
}) {
  const content = { innerHTML: '' };
  const document = {
    getElementById: (id: string) => (id === 'page-content' ? content : null),
  };
  const state = {
    workspace: { displayName: input.workspaceName || 'Synthetic clinic', slug: 'synthetic-clinic' },
    facilities: [],
    doctors: [],
    services: [],
    overviewFacilityId: '',
    overviewAgenda: {
      loading: false, error: null, items: [], total: 0, localDate: '', timeZone: '', facilityId: '',
    },
    subscriptionPortal:
      input.subscription === undefined &&
      input.bankTransfer === undefined &&
      input.transfers === undefined
        ? null
        : {
            subscription: input.subscription ?? null,
            bankTransfer: input.bankTransfer ?? null,
            transfers: input.transfers ?? [],
          },
    subscriptionError: input.subscriptionError || null,
    subscriptionTransferMessage: '',
    subscriptionTransferOperationId: '',
  };
  const permissions = new Set(input.permissionCodes);
  const run = runInNewContext(
    `(function (document, state, permission, PERMISSIONS, dateLocale, browserZone, escapeHtml, apiMessage, dashboard, formatNumber) {
      ${overviewSource}
      return renderOverview;
    })`,
  ) as (
    document: typeof document,
    state: typeof state,
    permission: (code: string) => boolean,
    permissions: Record<string, string>,
    dateLocale: () => string,
    browserZone: string,
    escapeHtml: (value: unknown) => string,
    apiMessage: (error: { message?: string }) => string,
  ) => () => void;
  const render = run(
    document,
    state,
    (code) => permissions.has(code),
    {
      subscriptionsRead: 'tenant.subscriptions.read',
      subscriptionPaymentsSubmit: 'tenant.subscriptions.payments.submit',
      appointmentsRead: 'tenant.appointments.read',
      patientsRead: 'tenant.patients.read',
      doctorsRead: 'tenant.doctors.read',
      servicesRead: 'tenant.services.read',
      departmentsRead: 'tenant.departments.read',
      specialtiesRead: 'tenant.specialties.read',
    },
    () => 'en',
    'UTC',
    (value) =>
      String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),
    (error) => error.message || 'Unavailable',
    { renderAgenda: () => '' },
    (value: number) => String(value),
  );
  render();
  return content.innerHTML;
}

function activeMonthlyPeriod() {
  const now = new Date();
  const startsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const endsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

describe('clinic owner overview', () => {
  it('shows the actual clinic plan and only permission-backed module links', () => {
    const html = renderOverview({
      workspaceName: '<Clinic One>',
      permissionCodes: [
        'tenant.subscriptions.read',
        'tenant.appointments.read',
        'tenant.patients.read',
        'tenant.finance.read',
      ],
      subscription: {
        planName: 'Synthetic Standard',
        status: 'ACTIVE',
        endsAt: '2026-12-31T00:00:00.000Z',
      },
    });
    expect(html).toContain('Synthetic Standard');
    expect(html).toContain('نشطة');
    expect(html).toContain('&lt;Clinic One&gt;');
    expect(html).toContain('data-action="view-appointments"');
    expect(html).toContain('href="/patients/"');
    expect(html).toContain('href="/finance/"');
    expect(html).not.toContain('href="/team-setup/"');
  });

  it('does not reveal subscription data or module links without permissions', () => {
    const html = renderOverview({
      permissionCodes: [],
      subscription: { planName: 'Private Plan', status: 'ACTIVE' },
    });
    expect(html).not.toContain('Private Plan');
    expect(html).not.toContain('href="/finance/"');
    expect(html).not.toContain('href="/patients/"');
    expect(html).not.toContain('data-action="view-appointments"');
    expect(html).toContain('لا تتوفر لحسابك صلاحية عرض بيانات الباقة.');
  });

  it('shows an honest error when the subscription service is unavailable', () => {
    const html = renderOverview({
      permissionCodes: ['tenant.subscriptions.read'],
      subscriptionError: { message: 'Service unavailable' },
    });
    expect(html).toContain('تعذر تحميل الباقة');
    expect(html).toContain('Service unavailable');
  });

  it('shows bank details and receipt upload only for an active subscription and permitted owner', () => {
    const period = activeMonthlyPeriod();
    const html = renderOverview({
      permissionCodes: ['tenant.subscriptions.read', 'tenant.subscriptions.payments.submit'],
      subscription: {
        planName: 'Synthetic Pro',
        status: 'ACTIVE',
        ...period,
        monthlyAmountMinor: '19900',
        monthlyCurrencyCode: 'SAR',
      },
      bankTransfer: {
        enabled: true,
        bankName: 'Synthetic Bank',
        accountHolder: 'Synthetic Clinic',
        iban: 'SA0000000000000000000000',
        currencyCode: 'SAR',
      },
    });
    expect(html).toContain('Synthetic Pro');
    expect(html).toContain('Synthetic Bank');
    expect(html).toContain('SA0000000000000000000000');
    expect(html).toContain('199.00 SAR');
    expect(html).toContain('id="subscription-transfer-form"');
    expect(html).toContain('application/pdf,image/jpeg,image/png');
    expect(html).toContain('رفع الإيصال لا يعني اعتماد السداد.');
  });

  it('does not expose the upload action to read-only roles or duplicate a pending transfer', () => {
    const readOnlyHtml = renderOverview({
      permissionCodes: ['tenant.subscriptions.read'],
      subscription: {
        planName: 'Synthetic Pro',
        status: 'ACTIVE',
        startsAt: '2026-01-01T00:00:00.000Z',
      },
      bankTransfer: {
        enabled: true,
        bankName: 'Synthetic Bank',
        accountHolder: 'Synthetic Clinic',
        iban: 'SA0000000000000000000000',
        currencyCode: 'SAR',
      },
    });
    expect(readOnlyHtml).not.toContain('id="subscription-transfer-form"');

    const pendingHtml = renderOverview({
      permissionCodes: ['tenant.subscriptions.read', 'tenant.subscriptions.payments.submit'],
      subscription: {
        planName: 'Synthetic Pro',
        status: 'ACTIVE',
        startsAt: '2026-01-01T00:00:00.000Z',
      },
      bankTransfer: {
        enabled: true,
        bankName: 'Synthetic Bank',
        accountHolder: 'Synthetic Clinic',
        iban: 'SA0000000000000000000000',
        currencyCode: 'SAR',
      },
      transfers: [
        {
          id: 'transfer-id',
          status: 'PENDING_REVIEW',
          amountMinor: '19900',
          currencyCode: 'SAR',
          submittedAt: '2026-11-20T00:00:00.000Z',
          receiptFileName: 'receipt.pdf',
        },
      ],
    });
    expect(pendingHtml).toContain('بانتظار مراجعة الإيصال');
    expect(pendingHtml).toContain('receipt.pdf');
    expect(pendingHtml).toContain('المبلغ المسجل: 199.00 SAR');
    expect(pendingHtml).not.toContain('id="subscription-transfer-form"');
  });

  it('does not allow an amount-less subscription to submit a receipt', () => {
    const html = renderOverview({
      permissionCodes: ['tenant.subscriptions.read', 'tenant.subscriptions.payments.submit'],
      subscription: {
        planName: 'Synthetic Pro',
        status: 'ACTIVE',
        startsAt: '2026-01-01T00:00:00.000Z',
        endsAt: '2099-12-01T00:00:00.000Z',
      },
      bankTransfer: {
        enabled: true,
        bankName: 'Synthetic Bank',
        accountHolder: 'Synthetic Clinic',
        iban: 'SA0000000000000000000000',
        currencyCode: 'SAR',
      },
    });
    expect(html).not.toContain('id="subscription-transfer-form"');
    expect(html).toContain('لا يوجد مبلغ شهري موثوق');
  });
});
