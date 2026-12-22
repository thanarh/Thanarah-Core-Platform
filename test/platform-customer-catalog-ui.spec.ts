import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const record = {
  version: 0,
  liveVersion: 0,
  live: null,
  draft: {
    registrationOpen: true,
    ordersOpen: false,
    termsText: '',
    services: [],
    packages: [
      {
        code: 'Lite',
        description: '',
        features: [],
        planId: null,
        priceMinor: null,
        published: false,
      },
      {
        code: 'Pro',
        description: '',
        features: [],
        planId: null,
        priceMinor: null,
        published: false,
      },
      {
        code: 'Customize',
        description: '',
        features: [],
        planId: null,
        priceMinor: null,
        published: false,
      },
    ],
    documents: [],
    seller: null,
  },
};

async function renderWithPermissions(permissionCodes: string[]) {
  const listeners = new Map<string, (event: unknown) => unknown>();
  const classes = new Set<string>();
  const app = {
    innerHTML: '',
    querySelector: () => ({
      insertAdjacentHTML: (_position: string, html: string) => {
        app.innerHTML += html;
      },
    }),
  };
  const api = {
    restoreSession: vi.fn().mockResolvedValue(true),
    getCurrentPlatformPermissions: vi.fn().mockResolvedValue({ permissionCodes }),
    listPlatformTenants: vi.fn().mockResolvedValue({ items: [] }),
    getPlatformCustomerCatalog: vi.fn().mockResolvedValue(record),
    savePlatformCustomerCatalog: vi.fn().mockResolvedValue({ version: 1 }),
    logout: vi.fn(),
  };
  class FakeForm {
    dataset = { form: 'platform-catalog' };

    querySelector(selector: string) {
      if (selector === '[name="registrationOpen"]') return { checked: true };
      if (selector === '[name="ordersOpen"]') return { checked: true };
      if (selector === '[name="termsText"]') return { value: 'Approved commercial terms.' };
      return {
        querySelector: (field: string) => {
          const values: Record<string, { value: string; checked: boolean }> = {
            '[data-field="description"]': { value: 'Real package', checked: false },
            '[data-field="features"]': { value: 'Feature one\nFeature two', checked: false },
            '[data-field="priceMinor"]': { value: '19900', checked: false },
            '[data-field="published"]': { value: '', checked: true },
          };
          return values[field];
        },
      };
    }

    querySelectorAll() {
      return [];
    }
  }
  const context = {
    document: {
      getElementById: () => app,
      querySelector: () => null,
      addEventListener: (name: string, listener: (event: unknown) => unknown) => {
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
      addEventListener: () => {},
      location: { hash: permissionCodes.includes('platform.manage') ? '#/catalog' : '#/overview' },
    },
    HTMLFormElement: FakeForm,
    FormData: class {
      constructor(_form: unknown) {}
    },
  };
  runInNewContext(readFileSync('public/platform-setup/catalog.js', 'utf8'), context);
  runInNewContext(readFileSync('public/platform-setup/app.js', 'utf8'), context);
  await vi.waitFor(() => expect(api.getCurrentPlatformPermissions).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(app.innerHTML).toContain('id="platform-sidebar"'));
  if (permissionCodes.includes('platform.manage')) {
    await vi.waitFor(() => expect(api.getPlatformCustomerCatalog).toHaveBeenCalledOnce());
  }
  return {
    app,
    api,
    submitCatalog: async () => {
      const listener = listeners.get('submit');
      if (!listener) throw new Error('Catalog submit listener was not registered.');
      await listener({
        target: new FakeForm(),
        submitter: { dataset: { catalogAction: 'save' } },
        preventDefault: () => {},
      });
    },
  };
}

describe('Platform customer catalog navigation', () => {
  it('preserves other package families while removing Customize from a legacy draft', () => {
    const window = { ThanarahApi: {} };
    runInNewContext(readFileSync('public/platform-setup/catalog.js', 'utf8'), { window });
    const catalog = (
      window as unknown as {
        PlatformCustomerCatalog: {
          normalizePackages: (packages: Array<{ code: string }>) => Array<{
            code: string;
            priceMinor?: string | null;
          }>;
        };
      }
    ).PlatformCustomerCatalog;

    const existingPackages = [
      { code: 'Lite' },
      { code: 'Pro' },
      { code: 'Customize' },
      { code: 'BookingOnline' },
      { code: 'ClinicManagement' },
    ];
    const normalized = catalog.normalizePackages(existingPackages);

    expect(normalized.map((item) => item.code)).toEqual([
      'Lite',
      'Pro',
      'BookingOnline',
      'ClinicManagement',
      'Infinity',
    ]);
    expect(normalized.find((item) => item.code === 'Infinity')?.priceMinor).toBe('53850');
    expect(
      catalog
        .normalizePackages([
          { code: 'BookingOnline' },
          { code: 'ClinicManagement' },
          { code: 'SmartAgent' },
          { code: 'IntegratedSystem' },
          { code: 'CompleteSystem' },
        ])
        .map((item) => item.code),
    ).toEqual([
      'BookingOnline',
      'ClinicManagement',
      'SmartAgent',
      'IntegratedSystem',
      'CompleteSystem',
    ]);
  });

  it('shows the catalog controls only to platform managers', async () => {
    const manager = await renderWithPermissions(['platform.read', 'platform.manage']);
    expect(manager.api.getPlatformCustomerCatalog).toHaveBeenCalledOnce();
    expect(manager.app.innerHTML).toContain('استقبال الطلبات');
    expect(manager.app.innerHTML).toContain('استقبال طلبات العيادات');
    expect(manager.app.innerHTML).toContain('name="ordersOpen"');
    expect(manager.app.innerHTML).toContain('data-catalog-action="publish"');
    expect(manager.app.innerHTML).toContain('data-catalog-package="Infinity"');
    expect(manager.app.innerHTML).not.toContain('data-catalog-package="Customize"');

    const managerWithoutTenantRead = await renderWithPermissions(['platform.manage']);
    expect(managerWithoutTenantRead.api.listPlatformTenants).not.toHaveBeenCalled();
    expect(managerWithoutTenantRead.api.getPlatformCustomerCatalog).toHaveBeenCalledOnce();
    expect(managerWithoutTenantRead.app.innerHTML).toContain('استقبال طلبات العيادات');

    const reader = await renderWithPermissions(['platform.read']);
    expect(reader.api.getPlatformCustomerCatalog).not.toHaveBeenCalled();
    expect(reader.app.innerHTML).not.toContain('customer-catalog');
    expect(reader.app.innerHTML).not.toContain('href="#customer-catalog"');
  });

  it('preserves finance-owned seller and plan links while reading catalog changes', () => {
    const window = { ThanarahApi: {} };
    runInNewContext(readFileSync('public/platform-setup/catalog.js', 'utf8'), { window });
    const customerCatalog = (
      window as unknown as {
        PlatformCustomerCatalog: {
          readForm: (form: unknown, value: typeof record) => typeof record.draft;
        };
      }
    ).PlatformCustomerCatalog;
    const packageRow = {
      querySelector: (selector: string) => {
        const values: Record<string, { value: string; checked: boolean }> = {
          '[data-field="description"]': { value: 'Real package', checked: false },
          '[data-field="features"]': { value: 'Feature one\nFeature two', checked: false },
          '[data-field="priceMinor"]': { value: '19900', checked: false },
          '[data-field="published"]': { value: '', checked: true },
        };
        return values[selector];
      },
    };
    const form = {
      querySelector: (selector: string) => {
        const code = selector.match(/data-catalog-package="([^"]+)"/)?.[1];
        if (selector === '[name="registrationOpen"]') return { checked: true };
        if (selector === '[name="ordersOpen"]') return { checked: true };
        if (selector === '[name="termsText"]') return { value: 'Approved commercial terms.' };
        return {
          querySelector: (field: string) => {
            if (field === '[data-field="priceMinor"]') {
              return { value: code === 'Infinity' ? '53850' : '19900', checked: false };
            }
            return packageRow.querySelector(field);
          },
        };
      },
      querySelectorAll: () => [],
    };
    const current = {
      ...record,
      draft: {
        ...record.draft,
        packages: [
          {
            code: 'Lite',
            description: '',
            features: [],
            planId: 'plan-lite',
            priceMinor: null,
            published: false,
          },
          {
            code: 'Pro',
            description: '',
            features: [],
            planId: 'plan-pro',
            priceMinor: null,
            published: false,
          },
          {
            code: 'Customize',
            description: '',
            features: [],
            planId: null,
            priceMinor: null,
            published: false,
          },
        ],
        seller: {
          name: 'Seller',
          address: 'Finance-managed address',
          taxNumber: '123',
          prefix: 'THN',
        },
      },
    };
    const data = customerCatalog.readForm(form, current);

    expect(data.seller).toEqual(current.draft.seller);
    expect(data.packages.map((item: { code: string }) => item.code)).toEqual([
      'Lite',
      'Pro',
      'Infinity',
    ]);
    expect(data.packages.map((item: { planId: string | null }) => item.planId)).toEqual([
      'plan-lite',
      'plan-pro',
      null,
    ]);
    expect(data.packages[0].priceMinor).toBe('19900');
    expect(data.packages[2].priceMinor).toBe('53850');
    expect(data.ordersOpen).toBe(true);
  });

  it('submits the catalog draft through the platform API with an idempotent UUID', async () => {
    const manager = await renderWithPermissions(['platform.manage']);
    await manager.submitCatalog();

    expect(manager.api.savePlatformCustomerCatalog).toHaveBeenCalledOnce();
    const payload = manager.api.savePlatformCustomerCatalog.mock.calls[0][0];
    expect(payload.operationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(payload.data.ordersOpen).toBe(true);
  });
});
