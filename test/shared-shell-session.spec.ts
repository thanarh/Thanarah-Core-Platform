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

describe('public shell session routing', () => {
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
      .mockResolvedValueOnce({
        items: [{ tenantId: 'tenant-1', permissionCodes: ['tenant.appointments.read'] }],
      });
    await expect(resolveSessionAudience(request)).resolves.toBe('tenant');
    expect(request).toHaveBeenNthCalledWith(3, '/session/tenants');
  });

  it('recognizes a customer after higher-privilege workspace probes deny access', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce({ status: 403 })
      .mockRejectedValueOnce({ status: 403 })
      .mockRejectedValueOnce({ status: 403 })
      .mockResolvedValueOnce({ account: { fullName: 'Synthetic customer' } });
    await expect(resolveSessionAudience(request)).resolves.toBe('customer');
    expect(request).toHaveBeenNthCalledWith(4, '/customer/me');
  });

  it('does not hide a server outage by falling through to a lower-privilege account', async () => {
    const request = vi.fn().mockRejectedValue({ status: 503 });
    await expect(resolveSessionAudience(request)).rejects.toMatchObject({ status: 503 });
    expect(request).toHaveBeenCalledOnce();
  });
});
