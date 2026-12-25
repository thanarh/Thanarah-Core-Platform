import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TenantAuthorizationGuard } from '../src/tenant/tenant-authorization.guard';
import { createTrustedPlatformSuperAdminTenantContext } from '../src/tenant/tenant-context.contract';

const tenantId = '11111111-1111-4111-8111-111111111111';
const patientId = '22222222-2222-4222-8222-222222222222';
const platformUserId = '33333333-3333-4333-8333-333333333333';

function requestFor(path: string, method: string, body?: unknown) {
  return {
    method,
    url: `/api/v1/tenants/${tenantId}${path}`,
    params: { tenantId, patientId },
    body,
    headers: { 'user-agent': 'tenant-authorization-test' },
    authenticatedPlatformUser: {
      userId: platformUserId,
      sessionId: '44444444-4444-4444-8444-444444444444',
    },
    trustedTenantContext: createTrustedPlatformSuperAdminTenantContext(tenantId, platformUserId),
    id: 'request-archive-test',
    ip: '127.0.0.1',
  };
}

function executionContext(request: ReturnType<typeof requestFor>) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as never;
}

describe('TenantAuthorizationGuard platform clinical audit', () => {
  it.each([
    ['/patients/:patientId/archive', 'ARCHIVE'],
    ['/patients/:patientId/restore', 'RESTORE'],
  ])('audits patient %s as %s with its supplied reason', async (path, action) => {
    const request = requestFor(path.replace(':patientId', patientId), 'POST', {
      reason: 'Support request reviewed',
    });
    const audit = { recordClinicSensitiveAction: vi.fn().mockResolvedValue(undefined) };
    const guard = new TenantAuthorizationGuard(
      { getAllAndOverride: () => ['tenant.patients.manage'] } as never,
      { authorize: vi.fn().mockResolvedValue(undefined) } as never,
      audit as never,
    );

    await expect(guard.canActivate(executionContext(request))).resolves.toBe(true);
    expect(audit.recordClinicSensitiveAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action,
        resourceType: 'PATIENT',
        resourceId: patientId,
        actorUserId: platformUserId,
        subjectTenantId: tenantId,
        reason: 'Support request reviewed',
      }),
    );
  });

  it('requires a reason for a support write and continues to deny hard deletes', async () => {
    const audit = { recordClinicSensitiveAction: vi.fn().mockResolvedValue(undefined) };
    const guard = new TenantAuthorizationGuard(
      { getAllAndOverride: () => ['tenant.patients.manage'] } as never,
      { authorize: vi.fn().mockResolvedValue(undefined) } as never,
      audit as never,
    );

    await expect(
      guard.canActivate(
        executionContext(requestFor(`/patients/${patientId}/archive`, 'POST', {})),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      guard.canActivate(executionContext(requestFor(`/patients/${patientId}`, 'DELETE'))),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(audit.recordClinicSensitiveAction).not.toHaveBeenCalled();
  });
});
