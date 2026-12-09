import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync('public/assets/thanarah-shell.js', 'utf8');
const start = source.indexOf('  async function resolveSessionAudience(api) {');
const end = source.indexOf('\n  async function restorePublicSession()', start);
const resolverSource = source.slice(start, end);
const destinationStart = source.indexOf('  function workspaceDestination(audience) {');
const protectedStart = source.indexOf(
  '  function isProtectedWorkspaceAudience() {',
  destinationStart,
);
const controlsStart = source.indexOf('  function authControlsMarkup(ar) {', protectedStart);
const controlsEnd = source.indexOf('\n  function activeNav(item) {', controlsStart);
const workspaceControlsSource = source.slice(destinationStart, controlsEnd);
const headerStart = source.indexOf('  function header(ar) {');
const headerEnd = source.indexOf('\n  function footer(ar) {', headerStart);
const headerSource = source.slice(headerStart, headerEnd);
const languageStart = source.indexOf('  function languageControl(ar, extraClass) {');
const languageEnd = source.indexOf('\n  function header(ar) {', languageStart);
const languageAndCustomerSource = source.slice(languageStart, languageEnd);
const tenantLanguageStart = source.indexOf('  function ensureTenantLanguageControl() {');
const tenantLanguageEnd = source.indexOf('\n  function header(ar) {', tenantLanguageStart);
const tenantLanguageSource = source.slice(tenantLanguageStart, tenantLanguageEnd);

function resolveSessionAudience(request: ReturnType<typeof vi.fn>) {
  const run = runInNewContext(
    `(async function (api) { ${resolverSource}; return resolveSessionAudience(api); })`,
  ) as (api: { request: typeof request }) => Promise<string>;
  return run({ request });
}

function renderAuthenticatedControls(audience: string) {
  return runInNewContext(
    `(function () {
      var authenticatedAudience = ${JSON.stringify(audience)};
      var authStatus = 'authenticated';
      var isStaffRoute = false;
      var customerPage = false;
      ${workspaceControlsSource}
      return authControlsMarkup(true);
    })()`,
  ) as string;
}

function renderGuestControls(customerPage: boolean) {
  return runInNewContext(
    `(function () {
      var authenticatedAudience = '';
      var authStatus = 'guest';
      var isStaffRoute = false;
      ${workspaceControlsSource}
      return authControlsMarkup(true);
    })()`,
    { customerPage },
  ) as string;
}

function renderStaffShellHeader(platformSetupPage = false) {
  return runInNewContext(
    `(function () {
      var isStaffRoute = true;
      var customerPage = false;
      var platformSetupPage = ${JSON.stringify(platformSetupPage)};
      ${headerSource}
      return header(true);
    })()`,
    {
      navItems: () => [],
      activeNav: () => false,
      pageName: () => 'إدارة المنصة',
      languageControl: () => '<div class="language-control"></div>',
      authControlsMarkup: () => '<button data-thanarah-auth="login">دخول</button>',
    },
  ) as string;
}

function renderCustomerShellHeader() {
  return runInNewContext(
    `(function () {
      var isStaffRoute = false;
      var customerPage = true;
      var platformSetupPage = false;
      ${headerSource}
      return header(true);
    })()`,
    {
      navItems: () => [],
      activeNav: () => false,
      pageName: () => 'مساحة العميل',
      languageControl: () => '<div class="language-control"></div>',
      authControlsMarkup: () => '<button data-thanarah-auth="login">دخول</button>',
    },
  ) as string;
}

describe('public shell session routing', () => {
  it('keeps the platform navigation toggle in the shared header instead of adding another header', () => {
    const header = renderStaffShellHeader(true);
    expect(header).toContain('aria-controls="platform-sidebar"');
    expect(header).toContain('thanarah-platform-nav-toggle');
    expect(header).toContain('thanarah-shell-brand');
    expect(header.match(/<header /gu)).toHaveLength(1);
  });
  it('uses platform access resolved by the server', async () => {
    const request = vi.fn().mockResolvedValue({ permissionCodes: ['subscriptions.read'] });
    await expect(resolveSessionAudience(request)).resolves.toBe('platform');
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith('/auth/permissions');
  });

  it('replaces public sign-in and registration buttons with the platform dashboard link', () => {
    const controls = renderAuthenticatedControls('platform');
    expect(controls).toContain('href="/platform-setup/"');
    expect(controls).toContain('لوحة المنصة');
    expect(controls).not.toContain('إنشاء حساب');
    expect(controls).not.toContain('data-thanarah-auth');
  });

  it('avoids duplicating customer login actions above the inline customer form', () => {
    expect(renderGuestControls(true)).toBe('');
    expect(renderGuestControls(false)).toContain('data-thanarah-auth="login"');
  });

  it('keeps internal workspaces to a compact language bar without a duplicate brand or footer', () => {
    const header = renderStaffShellHeader();
    expect(header).toContain('thanarah-shell-header-workspace');
    expect(header).toContain('language-control');
    expect(header).not.toContain('thanarah-shell-brand');
    expect(header).not.toContain('thanarah-shell-auth-actions');
    expect(header).not.toContain('data-thanarah-auth');
    expect(source).toContain('if (!customerPage && !isStaffRoute)');
  });

  it('keeps customer authentication to one brand with a language-only utility bar', () => {
    const header = renderCustomerShellHeader();
    expect(header).toContain('thanarah-customer-language-utility');
    expect(header).toContain('language-control');
    expect(header).not.toContain('thanarah-shell-brand');
    expect(header).not.toContain('thanarah-shell-auth-actions');
    expect(header).not.toContain('data-thanarah-auth');
  });

  it('places the customer language selector inside the existing owner bar', () => {
    const control = { classList: { add: vi.fn() } };
    const controlHost = {
      set innerHTML(_markup: string) {
        Object.assign(this, { firstElementChild: control });
      },
      firstElementChild: null as typeof control | null,
    };
    const actions = {
      firstChild: {},
      querySelector: () => null,
      insertBefore: vi.fn(),
    };
    const authHead = {
      querySelector: () => null,
      insertBefore: vi.fn(),
    };
    const document = {
      querySelector: (selector: string) =>
        selector === '#app .appbar-inner > div:last-child'
          ? actions
          : selector === '.thanarah-auth .ta-head'
            ? authHead
            : null,
      createElement: () => controlHost,
    };
    const inject = runInNewContext(
      `(function () {
        var customerPage = true;
        var language = 'ar';
        ${languageAndCustomerSource}
        return ensureCustomerLanguageControl;
      })()`,
      { document },
    ) as () => void;

    inject();
    expect(control.classList.add).toHaveBeenCalledWith('thanarah-customer-language');
    expect(actions.insertBefore).toHaveBeenCalledWith(control, actions.firstChild);
  });

  it('keeps the language selector available in the shared customer sign-in dialog', () => {
    const control = { classList: { add: vi.fn() } };
    const controlHost = {
      set innerHTML(_markup: string) {
        Object.assign(this, { firstElementChild: control });
      },
      firstElementChild: null as typeof control | null,
    };
    const authHead = {
      querySelector: () => null,
      insertBefore: vi.fn(),
      querySelectorAll: () => [],
    };
    const actions = {
      firstChild: {},
      querySelector: () => null,
      insertBefore: vi.fn(),
    };
    const authDialog = {
      open: true,
      dataset: {},
      querySelector: () => authHead,
      addEventListener: vi.fn(),
    };
    const document = {
      querySelector: (selector: string) =>
        selector === '#app .appbar-inner > div:last-child'
          ? actions
          : selector === '.thanarah-auth'
            ? authDialog
            : selector === '.thanarah-auth .ta-head'
              ? authHead
              : null,
      createElement: () => controlHost,
    };
    const inject = runInNewContext(
      `(function () {
        var customerPage = true;
        var language = 'ar';
        ${languageAndCustomerSource}
        return ensureCustomerLanguageControl;
      })()`,
      { document },
    ) as () => void;

    inject();
    expect(authHead.insertBefore).toHaveBeenCalledWith(control, null);
    expect(actions.insertBefore).not.toHaveBeenCalled();
    expect(authDialog.addEventListener).toHaveBeenCalledWith('close', expect.any(Function));
  });

  it('moves the tenant language selector into the page toolbar and retires the extra header', () => {
    const control = {
      parentElement: null as unknown,
      querySelector: () => null,
    };
    const target = {
      firstChild: {},
      insertBefore: vi.fn(),
    };
    const body = { classList: { add: vi.fn() } };
    const document = {
      body,
      querySelector: (selector: string) => {
        if (selector === '#app .main-area > .topbar .top-actions') return target;
        if (selector.includes('thanarah-shell-skip')) return null;
        if (selector.includes('.thanarah-shell-header-workspace')) return control;
        return null;
      },
      createElement: vi.fn(),
    };
    const move = runInNewContext(
      `(function () {
        var isTenantWorkspaceRoute = true;
        var language = 'ar';
        function languageControl() { return ''; }
        ${tenantLanguageSource}
        return ensureTenantLanguageControl;
      })()`,
      { document },
    ) as () => void;

    move();

    expect(target.insertBefore).toHaveBeenCalledWith(control, target.firstChild);
    expect(body.classList.add).toHaveBeenCalledWith('thanarah-workspace-language-inline');
  });

  it('routes internal staff only after the platform permission check denies access', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce({ status: 403 })
      .mockResolvedValueOnce({ permissions: ['dashboard.director'] });
    await expect(resolveSessionAudience(request)).resolves.toBe('staff');
    expect(request).toHaveBeenNthCalledWith(1, '/auth/permissions');
    expect(request).toHaveBeenNthCalledWith(2, '/internal/session');
  });

  it('routes a clinic member only when the server returns an active workspace', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce({ status: 403 })
      .mockRejectedValueOnce({ status: 403 })
      .mockRejectedValueOnce({ status: 404 })
      .mockResolvedValueOnce({
        items: [{ tenantId: 'tenant-1', permissionCodes: ['tenant.appointments.read'] }],
      });
    await expect(resolveSessionAudience(request)).resolves.toBe('tenant');
    expect(request).toHaveBeenNthCalledWith(3, '/customer/me');
    expect(request).toHaveBeenNthCalledWith(4, '/session/tenants');
  });

  it('recognizes the customer hub before the clinic member destination', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce({ status: 403 })
      .mockRejectedValueOnce({ status: 403 })
      .mockResolvedValueOnce({ account: { fullName: 'Synthetic customer' } });
    await expect(resolveSessionAudience(request)).resolves.toBe('customer');
    expect(request).toHaveBeenNthCalledWith(3, '/customer/me');
    expect(request).not.toHaveBeenCalledWith('/session/tenants');
  });

  it('does not hide a server outage by falling through to a lower-privilege account', async () => {
    const request = vi.fn().mockRejectedValue({ status: 503 });
    await expect(resolveSessionAudience(request)).rejects.toMatchObject({ status: 503 });
    expect(request).toHaveBeenCalledOnce();
  });
});
