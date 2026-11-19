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
  subscriptionError?: { message?: string } | null;
}) {
  const content = { innerHTML: '' };
  const document = {
    getElementById: (id: string) => (id === 'page-content' ? content : null),
  };
  const state = {
    workspace: { displayName: input.workspaceName || 'Synthetic clinic', slug: 'synthetic-clinic' },
    subscriptionPortal: input.subscription === undefined ? null : { subscription: input.subscription },
    subscriptionError: input.subscriptionError || null,
  };
  const permissions = new Set(input.permissionCodes);
  const run = runInNewContext(
    `(function (document, state, permission, PERMISSIONS, dateLocale, browserZone, escapeHtml, apiMessage) {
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
      appointmentsRead: 'tenant.appointments.read',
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
  );
  render();
  return content.innerHTML;
}

describe('clinic owner overview', () => {
  it('shows the actual clinic plan and only permission-backed module links', () => {
    const html = renderOverview({
      workspaceName: '<Clinic One>',
      permissionCodes: [
        'tenant.subscriptions.read',
        'tenant.appointments.read',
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
});
