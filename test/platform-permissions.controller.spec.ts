import { GUARDS_METADATA, PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import { PlatformPermissionsController } from '../src/auth/platform-permissions.controller';
import type { PlatformAuthorizationService } from '../src/auth/services/platform-authorization.service';

const actor: AuthenticatedPlatformUser = {
  userId: 'e7de4f98-25a3-4669-b4c4-8cf50e6f3f1c',
  sessionId: '5ad6827d-303b-44b3-abfe-0615877c1b4c',
  tokenVersion: 0,
  platformRoleIds: [],
};

describe('PlatformPermissionsController', () => {
  it('returns only the signed-in user’s server-resolved permissions', async () => {
    const authorization = {
      getAccessByUserId: vi.fn().mockResolvedValue({
        permissionCodes: ['platform.read', 'plans.read'],
        roleCodes: ['PLATFORM_ADMIN'],
      }),
    };
    const controller = new PlatformPermissionsController(
      authorization as unknown as PlatformAuthorizationService,
    );

    await expect(controller.currentUserPermissions(actor)).resolves.toEqual({
      userId: actor.userId,
      permissionCodes: ['platform.read', 'plans.read'],
      roleCodes: ['PLATFORM_ADMIN'],
    });
    expect(authorization.getAccessByUserId).toHaveBeenCalledWith(actor.userId);
  });

  it('protects the endpoint with authentication and does not accept client scope', () => {
    const handler = PlatformPermissionsController.prototype.currentUserPermissions;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('permissions');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, PlatformPermissionsController)).toContain(
      PlatformAuthGuard,
    );
  });
});
