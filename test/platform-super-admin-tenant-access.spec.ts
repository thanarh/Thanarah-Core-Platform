import type { ExecutionContext } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import { TenantContextGuard } from '../src/tenant/tenant-context.guard';
import { TrustedTenantContextFactoryService } from '../src/tenant/tenant-context.service';
import { TenantWorkspaceController } from '../src/tenant/tenant-workspace.controller';
import { TENANT_PERMISSION_CODES } from '../src/tenant/tenant-authorization.constants';

const tenantId = '11111111-1111-4111-8111-111111111111';
const userId = '33333333-3333-4333-8333-333333333333';
const actor: AuthenticatedPlatformUser = {
  userId,
  sessionId: '44444444-4444-4444-8444-444444444444',
  tokenVersion: 1,
  platformRoleIds: [],
};

function executionContext(request: object): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('platform SUPER_ADMIN tenant access', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a tenant scope only for the active SUPER_ADMIN role and active tenant', async () => {
    const memberships = { validateMembership: vi.fn() };
    const platformAuthorization = { getRoleCodes: vi.fn().mockResolvedValue(['SUPER_ADMIN']) };
    const tenants = {
      findById: vi.fn().mockResolvedValue({ id: tenantId, status: 'ACTIVE' }),
    };
    const factory = new TrustedTenantContextFactoryService();
    const guard = new TenantContextGuard(
      memberships as never,
      factory,
      platformAuthorization as never,
      tenants as never,
    );
    const request: Record<string, unknown> = {
      authenticatedPlatformUser: actor,
      params: { tenantId },
    };

    await expect(guard.canActivate(executionContext(request))).resolves.toBe(true);
    expect(memberships.validateMembership).not.toHaveBeenCalled();
    expect(request.trustedTenantContext).toMatchObject({
      tenantId,
      membershipId: null,
      platformUserId: userId,
      platformSuperAdminAccess: true,
    });
  });

  it('keeps normal users on the active-membership path', async () => {
    const memberships = {
      validateMembership: vi.fn().mockResolvedValue({
        tenantId,
        membershipId: '22222222-2222-4222-8222-222222222222',
        platformUserId: userId,
      }),
    };
    const platformAuthorization = { getRoleCodes: vi.fn().mockResolvedValue(['SUPPORT_ADMIN']) };
    const tenants = { findById: vi.fn() };
    const guard = new TenantContextGuard(
      memberships as never,
      new TrustedTenantContextFactoryService(),
      platformAuthorization as never,
      tenants as never,
    );

    await expect(
      guard.canActivate(
        executionContext({ authenticatedPlatformUser: actor, params: { tenantId } }),
      ),
    ).resolves.toBe(true);
    expect(memberships.validateMembership).toHaveBeenCalledOnce();
    expect(tenants.findById).not.toHaveBeenCalled();
  });

  it('lists every active tenant with server-owned permissions for SUPER_ADMIN', async () => {
    const memberships = { listActiveForPlatformUser: vi.fn() };
    const tenantAuthorization = { resolveActivePermissionCodes: vi.fn() };
    const platformAuthorization = { getRoleCodes: vi.fn().mockResolvedValue(['SUPER_ADMIN']) };
    const tenants = {
      list: vi.fn().mockResolvedValue({
        items: [{ id: tenantId, displayName: 'Synthetic Clinic', slug: 'synthetic-clinic' }],
        limit: 100,
        offset: 0,
      }),
    };
    const controller = new TenantWorkspaceController(
      memberships as never,
      tenantAuthorization as never,
      platformAuthorization as never,
      tenants as never,
    );

    const result = await controller.list(actor);

    expect(memberships.listActiveForPlatformUser).not.toHaveBeenCalled();
    expect(tenantAuthorization.resolveActivePermissionCodes).not.toHaveBeenCalled();
    expect(result.items).toEqual([
      {
        tenantId,
        displayName: 'Synthetic Clinic',
        slug: 'synthetic-clinic',
        membershipId: null,
        permissionCodes: [...TENANT_PERMISSION_CODES],
        platformAdminAccess: true,
      },
    ]);
  });
});
