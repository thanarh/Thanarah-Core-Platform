import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const clinic = {
  id: 'clinic-01',
  legalName: 'عيادات النخيل',
  displayName: 'عيادات النخيل',
  slug: 'nakheel',
  status: 'ACTIVE',
};

function runPage(
  file: string,
  permissionCodes: string[],
  authenticated = true,
  requestDelayMs = 0,
) {
  const delayed = <T>(run: () => T) =>
    vi.fn(async () => {
      if (requestDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, requestDelayMs));
      }
      return run();
    });
  const app = {
    innerHTML: '',
    querySelector(selector: string) {
      if (selector === '.side-nav') {
        return {
          insertAdjacentHTML: (_position: string, html: string) => {
            app.innerHTML += html;
          },
        };
      }
      return null;
    },
    querySelectorAll: () => [],
  };
  const api = {
    restoreSession: vi.fn().mockResolvedValue(authenticated),
    getCurrentPlatformPermissions: delayed(() => ({ permissionCodes })),
    listPlatformTenants: delayed(() => ({ items: [clinic] })),
    listPlatformTenantMemberships: delayed(() => ({ items: [] })),
    getPlatformTenantStorage: delayed(() => ({ status: 'READY', canManage: false })),
    listPlatformSubscriptions: delayed(() => ({
      items: [
        {
          id: 'sub-01',
          tenantId: clinic.id,
          planId: 'plan-01',
          status: 'ACTIVE',
          effectiveStatus: 'ACTIVE',
          startsAt: '2025-01-01T00:00:00.000Z',
          endsAt: null,
        },
      ],
    })),
    listPlatformPlans: vi.fn().mockResolvedValue({
      items: [{ id: 'plan-01', name: 'خطة العيادة', key: 'CLINIC', status: 'ACTIVE' }],
    }),
    getPlatformCustomerCatalog: delayed(() => ({ version: 1, draft: null })),
    listPlatformFeatures: vi.fn().mockResolvedValue({ items: [] }),
    getPlatformSubscriptionPaymentSettings: vi.fn().mockResolvedValue(null),
    listPlatformSubscriptionTransfers: vi.fn().mockResolvedValue({ items: [] }),
    logout: vi.fn(),
  };
  const body = { classList: { add: vi.fn(), remove: vi.fn() } };
  const context = {
    document: {
      getElementById: () => app,
      addEventListener: () => {},
      body,
    },
    window: { ThanarahApi: api, addEventListener: () => {}, ThanarahLocale: null },
    HTMLFormElement: class {},
  };
  runInNewContext(readFileSync(file, 'utf8'), context);
  return { app, api, body };
}

describe('platform admin navigation and overview', () => {
  it('renders the clinic directory before details and defers the catalog request', async () => {
    const start = performance.now();
    const { app, api } = runPage(
      'public/platform-setup/app.js',
      ['platform.read', 'subscriptions.read', 'platform.manage'],
      true,
      35,
    );
    await vi.waitFor(() => expect(app.innerHTML).toContain('عيادات النخيل'), {
      interval: 1,
      timeout: 1000,
    });
    const afterMs = performance.now() - start;
    expect(api.listPlatformTenantMemberships).toHaveBeenCalledOnce();
    expect(api.getPlatformTenantStorage).toHaveBeenCalledOnce();
    expect(api.getPlatformCustomerCatalog).not.toHaveBeenCalled();
    expect(app.innerHTML).toContain('جارٍ تحميل العضويات');
    expect(app.innerHTML).toContain('جارٍ الفحص');
    expect(readFileSync('public/platform-setup/app.js', 'utf8')).toContain(
      'data-action="catalog-load"',
    );

    const baselineStart = performance.now();
    await Promise.all([
      new Promise((resolve) => setTimeout(resolve, 35)),
    ]); // Permission check
    await Promise.all([
      new Promise((resolve) => setTimeout(resolve, 35)),
      new Promise((resolve) => setTimeout(resolve, 35)),
    ]); // Clinic and subscription lists
    await Promise.all([
      new Promise((resolve) => setTimeout(resolve, 35)),
      new Promise((resolve) => setTimeout(resolve, 35)),
    ]); // Membership and storage
    const beforeMs = performance.now() - baselineStart;
    expect(beforeMs).toBeGreaterThan(afterMs);
    console.info(
      `[platform-workspace-load] directory rendered in ${Math.round(afterMs)}ms vs ${Math.round(beforeMs)}ms for the previous blocking flow`,
    );
  });

  it('keeps platform sign-in to one form without triggering the shared login modal', async () => {
    const { app, body } = runPage('public/platform-setup/app.js', [], false);
    await vi.waitFor(() => expect(app.innerHTML).toContain('data-form="platform-login"'));

    const pageSource = readFileSync('public/platform-setup/app.js', 'utf8');
    const authSource = readFileSync('public/assets/thanarah-auth.js', 'utf8');
    const styles = readFileSync('public/platform-setup/styles.css', 'utf8');
    const legacySelector = authSource.match(/const legacySelector = '([^']+)'/)?.[1] || '';

    expect(app.innerHTML).toContain('autocomplete="current-password"');
    expect(legacySelector).not.toContain('platform-login');
    expect(pageSource).toContain("form.dataset.form === 'platform-login'");
    expect(pageSource).toContain('value="${esc(email)}"');
    expect(pageSource).toContain('data-action="toggle-password"');
    expect(pageSource).toContain("return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';");
    expect(pageSource).toContain('renderSignIn(signInMessage(error), email)');
    expect(body.classList.add).toHaveBeenCalledWith('platform-signin-active');
    expect(styles).toContain(
      '.platform-setup-refined.platform-signin-active .thanarah-shell-auth-actions',
    );
  });

  it('maps platform permission codes to readable Arabic labels', () => {
    const window: { PlatformPermissionLabels?: Record<string, string> } = {};
    runInNewContext(readFileSync('public/platform-setup/permission-labels.js', 'utf8'), {
      window,
    });

    expect(window.PlatformPermissionLabels?.['subscriptions.read']).toBe('عرض الاشتراكات الفعلية');
    expect(window.PlatformPermissionLabels?.['platform.manage']).toBe('إدارة العيادات والتهيئة');
  });

  it('shows clinics, active effective subscription, and actual permissions without exposing plan UUIDs', async () => {
    const { app, api } = runPage('public/platform-setup/app.js', [
      'platform.read',
      'subscriptions.read',
    ]);
    await vi.waitFor(() => expect(app.innerHTML).toContain('العيادات والعملاء'));
    expect(api.listPlatformSubscriptions).toHaveBeenCalledOnce();
    expect(app.innerHTML).toContain('href="/platform-saas/#subscriptions">الاشتراكات النشطة');
    expect(app.innerHTML).toContain('عيادات النخيل');
    expect(app.innerHTML).toContain('نشط فعليًا');
    expect(app.innerHTML).not.toContain('plan-01');
    expect(app.innerHTML).toContain('subscriptions.read');
  });

  it('hides the active-subscriptions navigation link without subscriptions.read', async () => {
    const { app, api } = runPage('public/platform-setup/app.js', ['platform.read']);
    await vi.waitFor(() => expect(app.innerHTML).toContain('العيادات والعملاء'));
    expect(api.listPlatformSubscriptions).not.toHaveBeenCalled();
    expect(app.innerHTML).not.toContain('الاشتراكات النشطة');
  });

  it('shows the reciprocal clinic link only when platform.read is returned', async () => {
    const allowed = runPage('public/platform-saas/app.js', [
      'platform.read',
      'plans.read',
      'subscriptions.read',
    ]);
    await vi.waitFor(() => expect(allowed.app.innerHTML).toContain('العيادات والعملاء'));
    expect(allowed.app.innerHTML).toContain('href="/platform-setup/">العيادات والعملاء');
    expect(allowed.app.innerHTML).toContain('اشتراكات فعالة الآن');
    expect(allowed.app.innerHTML).toContain('خطة العيادة');
    expect(allowed.app.innerHTML).toContain('plans.read');

    const denied = runPage('public/platform-saas/app.js', ['plans.read', 'subscriptions.read']);
    await vi.waitFor(() => expect(denied.app.innerHTML).toContain('الخطط والاشتراكات'));
    expect(denied.app.innerHTML).not.toContain('href="/platform-setup/"');
  });
});
