import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const tenant = {
  id: 'd21d5e87-23b9-4b78-9409-7a3f4fc22015',
  slug: 'synthetic-clinic',
  legalName: 'Synthetic Clinic',
  displayName: 'Synthetic Clinic',
  status: 'ACTIVE',
};

async function harness(storageResults: Array<{ status: string; canManage: boolean }>): Promise<{
  app: { innerHTML: string };
  api: {
    getPlatformTenantStorage: ReturnType<typeof vi.fn>;
    provisionPlatformTenantStorage: ReturnType<typeof vi.fn>;
  };
  clickProvision: () => Promise<void>;
}> {
  const app = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const listeners = new Map<string, (event: unknown) => Promise<void>>();
  const classes = new Set<string>();
  const api = {
    restoreSession: vi.fn().mockResolvedValue(true),
    getCurrentPlatformPermissions: vi.fn().mockResolvedValue({
      permissionCodes: ['platform.read', 'platform.manage', 'plans.read', 'subscriptions.read'],
    }),
    listPlatformTenants: vi.fn().mockResolvedValue({ items: [tenant] }),
    listPlatformTenantMemberships: vi.fn().mockResolvedValue({ items: [] }),
    getPlatformTenantStorage: vi.fn().mockImplementation(async () => storageResults.shift()),
    provisionPlatformTenantStorage: vi.fn().mockResolvedValue({ status: 'READY' }),
    logout: vi.fn(),
  };
  class Form {}
  runInNewContext(readFileSync('public/platform-setup/app.js', 'utf8'), {
    document: {
      getElementById: (): typeof app => app,
      querySelector: () => null,
      addEventListener: (name: string, listener: (event: unknown) => Promise<void>) => {
        listeners.set(name, listener);
      },
      body: {
        classList: {
          add: (name: string) => classes.add(name),
          remove: (name: string) => classes.delete(name),
          contains: (name: string) => classes.has(name),
          toggle: (name: string, enabled: boolean) => {
            if (enabled) classes.add(name);
            else classes.delete(name);
            return enabled;
          },
        },
      },
    },
    window: {
      ThanarahApi: api,
      confirm: () => true,
      addEventListener: () => {},
      location: { hash: `#/clinics/${tenant.id}` },
    },
    HTMLFormElement: Form,
  });
  await vi.waitFor(() => expect(api.getPlatformTenantStorage).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(app.innerHTML).toContain('تخزين بيانات العيادة'));
  return {
    app,
    api,
    clickProvision: () =>
      listeners.get('click')!({
        target: {
          closest: () => ({ dataset: { action: 'provision-storage', id: tenant.id } }),
        },
      }),
  };
}

describe('Platform clinic storage setup UI', () => {
  it('shows persistent storage state and provisions it through the platform API', async () => {
    const ui = await harness([
      { status: 'NOT_CONFIGURED', canManage: true },
      { status: 'READY', canManage: true },
    ]);

    expect(ui.app.innerHTML).toContain('غير مهيأ');
    expect(ui.app.innerHTML).toContain('لا يحذف هذا الإجراء بيانات');
    await ui.clickProvision();
    expect(ui.api.provisionPlatformTenantStorage).toHaveBeenCalledWith(tenant.id);
    expect(ui.app.innerHTML).toContain('تُحفظ بيانات العيادة في Mongo');
  });

  it('hides provisioning when the server denies manage access or needs a manual review', async () => {
    const denied = await harness([{ status: 'NOT_CONFIGURED', canManage: false }]);
    expect(denied.app.innerHTML).not.toContain('data-action="provision-storage"');

    const review = await harness([{ status: 'REVIEW_REQUIRED', canManage: true }]);
    expect(review.app.innerHTML).toContain('لم يتغير أي مخزن تلقائيًا');
    expect(review.app.innerHTML).not.toContain('data-action="provision-storage"');
  });
});
