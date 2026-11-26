import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from '../src/auth/auth.constants';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from '../src/auth/guards/platform-authorization.guard';
import { PlatformAdminController } from '../src/auth/platform-admin.controller';

describe('PlatformAdminController', () => {
  it('protects the user directory with authentication and its read permission', () => {
    const handler = PlatformAdminController.prototype.listUsers;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('users');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, handler)).toEqual(['platform_users.read']);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      PlatformAuthGuard,
      PlatformAuthorizationGuard,
    ]);
  });

  it('requires both account and role permissions before assigning roles', () => {
    const handler = PlatformAdminController.prototype.replaceRoles;
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, handler)).toEqual([
      'platform_users.assign_roles',
      'roles.assign',
    ]);
  });

  it('leaves only the one-time setup completion route public', () => {
    const handler = PlatformAdminController.prototype.acceptInvitation;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, PlatformAdminController.prototype.listUsers),
    ).toBeFalsy();
  });
});
