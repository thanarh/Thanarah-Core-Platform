import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type Workspace = {
  tenantId: string;
  displayName: string;
  permissionCodes: string[];
};

type Request = (path: string) => Promise<unknown>;

function customerHub(request: Request) {
  const target = {
    innerHTML: '',
    querySelector: vi.fn(() => null),
    querySelectorAll(selector: string) {
      if (selector !== '[data-systems-retry]') return [];
      const matches = [...this.innerHTML.matchAll(/data-systems-retry="([^"]+)"/g)];
      return matches.map((match) => ({
        dataset: { systemsRetry: match[1] },
        addEventListener: (_event: string, callback: () => void) => {
          (target as unknown as { retry?: () => void }).retry = callback;
        },
      }));
    },
    retry: undefined as (() => void) | undefined,
  };
  const window = {
    CompanyApi: { request },
    sessionStorage: {
      setItem: vi.fn(),
      removeItem: vi.fn(),
    },
    ClinicalWorkPermissions: {
      visibleTabs: (permissions: string[]) =>
        permissions.includes('tenant.prescriptions.read') ? ['prescriptions'] : [],
    },
  };
  const source = readFileSync(resolve(process.cwd(), 'public/customer/systems.js'), 'utf8');
  runInNewContext(source, { window });
  const systems = (
    window as unknown as {
      ThanarahCustomerSystems: {
        mount: (
          target: typeof target,
          preloadedWorkspaces?: Promise<unknown> | null,
        ) => Promise<void>;
      };
    }
  ).ThanarahCustomerSystems;
  return {
    target,
    mount: (preloadedWorkspaces?: Promise<unknown> | null) =>
      systems.mount(target, preloadedWorkspaces),
    sessionStorage: window.sessionStorage,
  };
}

function workspace(permissionCodes: string[]): Workspace {
  return {
    tenantId: 'clinic-42',
    displayName: 'عيادة النخيل',
    permissionCodes,
  };
}

const tenantResponse = (item: Workspace) => ({ items: [item] });

describe('customer systems hub', () => {
  it('uses nested subscription metadata and renders only permitted destinations without mutations', async () => {
    const calls: string[] = [];
    const request = vi.fn(async (path: string) => {
      calls.push(path);
      if (path === '/session/tenants') {
        return tenantResponse(
          workspace([
            'tenant.patients.read',
            'tenant.websites.manage',
            'tenant.subscriptions.read',
            'tenant.prescriptions.read',
            'tenant.members.read',
          ]),
        );
      }
      if (path.endsWith('/clinic-website')) {
        return {
          currentVersion: 8,
          status: 'DRAFT',
          publishedVersion: 6,
          draft: { slug: 'nakheel-clinic' },
        };
      }
      if (path.endsWith('/subscription-portal')) {
        return {
          subscription: {
            planName: 'عيادة مستقلة',
            status: 'PENDING',
            effectiveStatus: 'ACTIVE',
          },
          bankTransfer: null,
          transfers: [],
          planName: 'قيمة عليا يجب تجاهلها',
          status: 'ACTIVE',
        };
      }
      throw new Error(`Unexpected endpoint ${path}`);
    });
    const hub = customerHub(request);

    await hub.mount();

    expect(hub.target.innerHTML).toContain('عيادة مستقلة');
    expect(hub.target.innerHTML).toContain('نشط');
    expect(hub.target.innerHTML).not.toContain('قيمة عليا يجب تجاهلها');
    expect(hub.target.innerHTML).toContain('nakheel-clinic');
    expect(hub.target.innerHTML).toContain('مسودة');
    expect(hub.target.innerHTML).toContain('/patients/');
    expect(hub.target.innerHTML).toContain('/website-builder/');
    expect(hub.target.innerHTML).toContain('/clinical-work/');
    expect(hub.target.innerHTML).toContain('/team-setup/');
    expect(hub.target.innerHTML.indexOf('id="customer-modules-title"')).toBeLessThan(
      hub.target.innerHTML.indexOf('data-systems-foldout="website"'),
    );
    expect(hub.target.innerHTML).not.toMatch(/<details[^>]*\bopen(?:\s|>)/);
    expect(hub.target.innerHTML).not.toContain('/appointments/');
    expect(hub.target.innerHTML).not.toContain('/finance/');
    expect(hub.target.innerHTML).not.toContain('/communications/');
    expect(hub.target.innerHTML).not.toContain('/ai-admin/');
    expect(calls).toEqual([
      '/session/tenants',
      '/tenants/clinic-42/clinic-website',
      '/tenants/clinic-42/subscription-portal',
    ]);
    expect(hub.sessionStorage.setItem).toHaveBeenCalledWith('thanarah.last-workspace', 'clinic-42');
    expect(calls.some((path) => /\/(publish|draft)(?:\/|$)/.test(path))).toBe(false);
  });

  it('uses a server-resolved workspace response already loading with customer data', async () => {
    const calls: string[] = [];
    const response = tenantResponse(workspace(['tenant.patients.read', 'tenant.websites.manage']));
    const hub = customerHub(async (path) => {
      calls.push(path);
      if (path.endsWith('/clinic-website'))
        return { status: 'DRAFT', draft: { slug: 'nakheel-clinic' } };
      throw new Error(`Unexpected endpoint ${path}`);
    });

    await hub.mount(Promise.resolve({ response }));

    expect(calls).toEqual(['/tenants/clinic-42/clinic-website']);
    expect(hub.target.innerHTML).toContain('/patients/');
    expect(hub.target.innerHTML).toContain('nakheel-clinic');
  });

  it('does not fetch subscription metadata for finance-only permission', async () => {
    const calls: string[] = [];
    const hub = customerHub(async (path) => {
      calls.push(path);
      if (path === '/session/tenants') return tenantResponse(workspace(['tenant.finance.read']));
      throw new Error(`Unexpected endpoint ${path}`);
    });

    await hub.mount();

    expect(hub.target.innerHTML).toContain('/finance/');
    expect(hub.target.innerHTML).not.toContain('بيانات الاشتراك');
    expect(calls).toEqual(['/session/tenants']);
  });

  it('shows metadata errors with a retry action and does not call mutation endpoints', async () => {
    let websiteAttempts = 0;
    const calls: string[] = [];
    const hub = customerHub(async (path) => {
      calls.push(path);
      if (path === '/session/tenants') {
        return tenantResponse(workspace(['tenant.websites.manage', 'tenant.subscriptions.read']));
      }
      if (path.endsWith('/clinic-website')) {
        websiteAttempts += 1;
        if (websiteAttempts === 1) throw new Error('temporary failure');
        return {
          currentVersion: 2,
          status: 'PUBLISHED',
          publishedVersion: 2,
          draft: { slug: 'clinic-public' },
        };
      }
      if (path.endsWith('/subscription-portal')) throw new Error('temporary failure');
      throw new Error(`Unexpected endpoint ${path}`);
    });

    await hub.mount();
    expect(hub.target.innerHTML).toContain('تعذّر تحميل تفاصيل موقع العيادة');
    expect(hub.target.innerHTML).toContain('تعذّر تحميل بيانات الاشتراك');
    expect(hub.target.innerHTML).toContain('data-systems-retry="website"');
    expect(hub.target.retry).toBeTypeOf('function');

    hub.target.retry?.();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));

    expect(websiteAttempts).toBe(2);
    expect(hub.target.innerHTML).toContain('clinic-public');
    expect(hub.target.innerHTML).toContain('منشور');
    expect(calls.some((path) => /\/(publish|draft)(?:\/|$)/.test(path))).toBe(false);
  });

  it('renders the no-workspaces state without requesting tenant metadata', async () => {
    const request = vi.fn(async (path: string) => {
      if (path === '/session/tenants') return { items: [] };
      throw new Error(`Unexpected endpoint ${path}`);
    });
    const hub = customerHub(request);

    await hub.mount();

    expect(hub.target.innerHTML).toContain('لا توجد مساحة عيادة مرتبطة');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('/session/tenants');
  });
});
