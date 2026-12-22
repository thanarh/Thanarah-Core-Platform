import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { BASELINE_GRANTS } from '../src/platform-mongo/platform-mongo.initialize';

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
  roleCodes = ['OWNER'],
  memberships: Array<Record<string, unknown>> = [],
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
    getCurrentPlatformPermissions: delayed(() => ({
      userId: 'admin-user',
      permissionCodes,
      roleCodes,
    })),
    listPlatformTenants: delayed(() => ({ items: [clinic] })),
    listPlatformAdminUsers: delayed(() => ({ items: [], total: 0 })),
    listPlatformAdminRoles: delayed(() => [
      {
        id: 'role-platform-admin',
        code: 'PLATFORM_ADMIN',
        permissionCodes: ['platform_users.read'],
      },
    ]),
    listPlatformTenantMemberships: delayed(() => ({ items: memberships })),
    bootstrapPlatformTenantOwner: vi.fn().mockResolvedValue({
      ownerMembershipId: 'membership-id',
      roles: [],
    }),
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
  const classes = new Set<string>();
  const body = {
    classList: {
      add: vi.fn((name: string) => classes.add(name)),
      remove: vi.fn((name: string) => classes.delete(name)),
      contains: vi.fn((name: string) => classes.has(name)),
      toggle: vi.fn((name: string, enabled: boolean) => {
        if (enabled) classes.add(name);
        else classes.delete(name);
        return enabled;
      }),
    },
  };
  const location = { hash: '#/overview' };
  const listeners: Record<string, (event?: unknown) => void> = {};
  const documentListeners: Record<string, (event?: unknown) => unknown> = {};
  const context = {
    document: {
      getElementById: () => app,
      querySelector: () => null,
      addEventListener: (name: string, callback: (event?: unknown) => unknown) => {
        documentListeners[name] = callback;
      },
      body,
    },
    window: {
      ThanarahApi: api,
      addEventListener: (name: string, callback: (event?: unknown) => void) => {
        listeners[name] = callback;
      },
      ThanarahLocale: null,
      location,
      confirm: vi.fn(() => true),
    },
    HTMLFormElement: class {},
  };
  runInNewContext(readFileSync('public/platform-setup/permission-labels.js', 'utf8'), context);
  runInNewContext(readFileSync(file, 'utf8'), context);
  return {
    app,
    api,
    body,
    location,
    navigate(hash: string) {
      location.hash = hash;
      listeners.hashchange?.();
    },
    confirm: context.window.confirm,
    clickAction(action: string, dataset: Record<string, string> = {}) {
      return documentListeners.click?.({
        target: { closest: () => ({ dataset: { action, ...dataset } }) },
      });
    },
    pressEscape() {
      listeners.keydown?.({ key: 'Escape' });
    },
    isNavOpen() {
      return body.classList.contains('platform-nav-open');
    },
  };
}

describe('platform admin navigation and overview', () => {
  it('renders the overview first and defers clinic details and catalog requests', async () => {
    const start = performance.now();
    const page = runPage(
      'public/platform-setup/app.js',
      ['platform.read', 'subscriptions.read', 'platform.manage'],
      true,
      35,
    );
    const { app, api } = page;
    await vi.waitFor(() => expect(app.innerHTML).toContain('href="/platform-saas/"'), {
      interval: 1,
      timeout: 1000,
    });
    const afterMs = performance.now() - start;
    expect(api.listPlatformTenantMemberships).not.toHaveBeenCalled();
    expect(api.getPlatformTenantStorage).not.toHaveBeenCalled();
    expect(api.getPlatformCustomerCatalog).not.toHaveBeenCalled();
    expect(app.innerHTML).toContain('id="platform-sidebar"');
    expect(app.innerHTML).toContain('href="#/permissions"');
    expect(app.innerHTML).toContain('href="/platform-saas/"');
    // Navigation toggle now belongs to the single shared header, not a second page header.
    const shellSource = readFileSync('public/assets/thanarah-shell.js', 'utf8');
    expect(shellSource).toContain('aria-controls="platform-sidebar"');
    expect(shellSource).toContain('class="platform-menu-glyph"');
    expect(app.innerHTML).not.toContain('class="platform-topbar"');
    expect(readFileSync('public/platform-setup/navigation.css', 'utf8')).toContain(
      '.mobile-nav-toggle {\n  display: inline-flex;',
    );
    await page.clickAction('toggle-nav');
    expect(page.isNavOpen()).toBe(true);
    page.pressEscape();
    expect(page.isNavOpen()).toBe(false);
    expect(readFileSync('public/platform-setup/app.js', 'utf8')).toContain(
      'data-action="catalog-load"',
    );
    console.info(
      `[platform-workspace-load] permission-filtered overview rendered in ${Math.round(afterMs)}ms; clinic details and catalog remain deferred`,
    );
  });

  it('shows the permission-filtered overview while clinic and subscription counts load', async () => {
    const page = runPage(
      'public/platform-setup/app.js',
      ['platform.read', 'subscriptions.read'],
      true,
      100,
    );
    const { app, api } = page;

    await vi.waitFor(() => expect(app.innerHTML).toContain('جارٍ تحميل العيادات…'), {
      interval: 1,
      timeout: 1500,
    });
    expect(app.innerHTML).toContain('href="#/clinics"');
    expect(app.innerHTML).toContain('href="#/subscriptions"');
    expect(api.listPlatformTenants).toHaveBeenCalledTimes(1);
    expect(api.listPlatformSubscriptions).toHaveBeenCalledTimes(1);
    expect(app.innerHTML).not.toContain('عيادات النخيل');

    await vi.waitFor(() => {
      expect(app.innerHTML).not.toContain('جارٍ تحميل العيادات…');
      expect(app.innerHTML).not.toContain('جارٍ تحميل الاشتراكات…');
    });
  });

  it('keeps platform sign-in to one form without triggering the shared login modal', async () => {
    const { app, api, body } = runPage('public/platform-setup/app.js', [], false);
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
    expect(api.listPlatformTenants).not.toHaveBeenCalled();
    expect(api.listPlatformSubscriptions).not.toHaveBeenCalled();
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

  it('shows the correct page links and subscription summary without exposing plan UUIDs', async () => {
    const { app, api } = runPage('public/platform-setup/app.js', [
      'platform.read',
      'subscriptions.read',
    ]);
    await vi.waitFor(() => expect(app.innerHTML).toContain('href="/platform-saas/"'));
    expect(api.listPlatformSubscriptions).toHaveBeenCalledOnce();
    expect(app.innerHTML).toContain('href="#/clinics"');
    expect(app.innerHTML).toContain('href="#/subscriptions"');
    expect(app.innerHTML).toContain('href="/platform-saas/"');
    expect(app.innerHTML).toContain('الخطط والفوترة');
    expect(app.innerHTML).toContain('الاشتراكات الفعالة');
    expect(app.innerHTML).not.toContain('plan-01');
    expect(app.innerHTML).toContain('href="#/permissions"');
  });

  it('hides the active-subscriptions navigation link without subscriptions.read', async () => {
    const { app, api } = runPage('public/platform-setup/app.js', ['platform.read']);
    await vi.waitFor(() => expect(app.innerHTML).toContain('العيادات والعملاء'));
    expect(api.listPlatformSubscriptions).not.toHaveBeenCalled();
    expect(app.innerHTML).not.toContain('الاشتراكات النشطة');
    expect(app.innerHTML).not.toContain('href="#/subscriptions"');
    expect(app.innerHTML).not.toContain('href="/platform-saas/"');
  });

  it('links customer inbox access only when the server grants a customer permission', async () => {
    const allowed = runPage('public/platform-setup/app.js', [
      'platform.read',
      'customers.review',
    ]);
    await vi.waitFor(() => expect(allowed.app.innerHTML).toContain('href="/customer-admin/"'));
    expect(allowed.app.innerHTML).toContain('صندوق العملاء');
    expect(allowed.app.innerHTML).toContain('المسودات ولا تتاح البيانات إلا للحسابات المخوّلة');

    const denied = runPage('public/platform-setup/app.js', ['platform.read', 'platform.manage']);
    await vi.waitFor(() => expect(denied.app.innerHTML).toContain('العيادات والعملاء'));
    expect(denied.app.innerHTML).not.toContain('href="/customer-admin/"');
  });

  it('offers initial-owner setup only for another active member and uses the protected bootstrap route', async () => {
    const page = runPage(
      'public/platform-setup/app.js',
      ['platform.read', 'platform.manage'],
      true,
      0,
      ['OWNER'],
      [
        { id: 'active-membership', platformUserId: 'clinic-user', status: 'ACTIVE' },
        { id: 'invited-membership', platformUserId: 'pending-user', status: 'INVITED' },
      ],
    );

    page.navigate('#/clinics/clinic-01');
    await vi.waitFor(() =>
      expect(page.app.innerHTML).toContain('data-action="bootstrap-tenant-owner"'),
    );
    expect(page.app.innerHTML).toContain('data-membership-id="active-membership"');
    expect(page.app.innerHTML).not.toContain('data-membership-id="invited-membership"');
    expect(page.app.innerHTML).toContain(
      'يمكن لمسؤول المنصة تعيين المالك الأول لعضوية نشطة فقط إذا لم يكن للعيادة مالك حالي',
    );

    await page.clickAction('bootstrap-tenant-owner', {
      membershipId: 'active-membership',
      userId: 'clinic-user',
    });
    await vi.waitFor(() =>
      expect(page.api.bootstrapPlatformTenantOwner).toHaveBeenCalledWith(
        'clinic-01',
        'clinic-user',
      ),
    );
    expect(page.confirm).toHaveBeenCalledWith(
      'سيُعيَّن هذا الحساب مالكًا أولًا وتُجهّز الأدوار الافتراضية للعيادة. يرفض النظام الإجراء إذا كان هناك مالك حالي. متابعة؟',
    );
    expect(page.app.innerHTML).toContain('تم إنشاء الأدوار الافتراضية وتعيين مالك العيادة الأول.');
  });

  it('matches clinic and subscription access to the seeded permissions for every platform role', async () => {
    for (const [roleCode, seededPermissions] of Object.entries(BASELINE_GRANTS)) {
      const permissionCodes = [...seededPermissions];
      const canReadClinics = permissionCodes.includes('platform.read');
      const canReadSubscriptions = permissionCodes.includes('subscriptions.read');
      const page = runPage('public/platform-setup/app.js', permissionCodes, true, 0, [roleCode]);

      await vi.waitFor(() => expect(page.api.getCurrentPlatformPermissions).toHaveBeenCalledOnce());
      await vi.waitFor(() => {
        if (canReadClinics) {
          expect(page.app.innerHTML).toContain('href="#/clinics"');
        } else {
          expect(page.app.innerHTML).not.toContain('href="#/clinics"');
        }
        if (canReadSubscriptions) {
          expect(page.app.innerHTML).toContain('href="#/subscriptions"');
        } else {
          expect(page.app.innerHTML).not.toContain('href="#/subscriptions"');
        }
      });

      expect(page.api.listPlatformTenants).toHaveBeenCalledTimes(canReadClinics ? 1 : 0);
      expect(page.api.listPlatformSubscriptions).toHaveBeenCalledTimes(
        canReadSubscriptions ? 1 : 0,
      );
      expect(page.app.innerHTML).not.toContain('Synthetic Patient');
    }
  });

  it('shows the effective permission list on its own read-only page', async () => {
    const page = runPage('public/platform-setup/app.js', [
      'platform.read',
      'platform.manage',
      'subscriptions.read',
    ]);
    await vi.waitFor(() => expect(page.app.innerHTML).toContain('href="/platform-saas/"'));

    page.navigate('#/permissions');

    await vi.waitFor(() => expect(page.app.innerHTML).toContain('الصلاحيات الحالية'));
    expect(page.app.innerHTML).toContain('platform.read');
    expect(page.app.innerHTML).toContain('platform.manage');
    expect(page.app.innerHTML).toContain('platform_users.read');
    expect(page.app.innerHTML).toContain('ممنوحة');
    expect(page.app.innerHTML).toContain('غير ممنوحة');
    expect(page.app.innerHTML).not.toContain(
      'إدارة حسابات وأدوار مسؤولي المنصة ليست متاحة من هذه اللوحة حاليًا.',
    );
  });

  it('shows account and role pages only for server-granted permissions', async () => {
    const page = runPage('public/platform-setup/app.js', [
      'platform_users.read',
      'platform_users.create',
      'platform_users.assign_roles',
      'roles.read',
      'roles.assign',
    ]);
    await vi.waitFor(() => expect(page.app.innerHTML).toContain('حسابات المسؤولين'));
    page.navigate('#/platform-users');
    await vi.waitFor(() => expect(page.app.innerHTML).toContain('حسابات مسؤولي المنصة'));
    expect(page.api.listPlatformAdminUsers).toHaveBeenCalledOnce();
    expect(page.api.listPlatformAdminRoles).toHaveBeenCalledOnce();
    expect(page.app.innerHTML).toContain('دعوة مسؤول جديد');
    expect(page.app.innerHTML).toContain('لا تعرض هذه الصفحة بيانات المرضى أو طلبات العيادات');

    page.navigate('#/platform-roles');
    await vi.waitFor(() => expect(page.app.innerHTML).toContain('أدوار المنصة'));
    expect(page.app.innerHTML).toContain('مسؤول المنصة');
    expect(page.app.innerHTML).toContain('الأدوار الحالية وصلاحياتها الفعلية من الخادم');
  });

  it('does not show account management links when the server denies access', async () => {
    const page = runPage('public/platform-setup/app.js', ['platform.read']);
    await vi.waitFor(() => expect(page.app.innerHTML).toContain('العيادات والعملاء'));
    expect(page.app.innerHTML).not.toContain('href="#/platform-users"');
    expect(page.app.innerHTML).not.toContain('href="#/platform-roles"');
    page.navigate('#/platform-users');
    await vi.waitFor(() => expect(page.app.innerHTML).toContain('لا تملك صلاحية فتح هذه الصفحة.'));
    expect(page.api.listPlatformAdminUsers).not.toHaveBeenCalled();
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
