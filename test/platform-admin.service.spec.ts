import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PlatformAdminPersistencePort } from '../src/persistence/platform-persistence.ports';
import { PlatformAdminService } from '../src/auth/services/platform-admin.service';

const actorId = 'e7de4f98-25a3-4669-b4c4-8cf50e6f3f1c';
const targetId = '5ad6827d-303b-44b3-abfe-0615877c1b4c';
const context = { actorUserId: actorId, sessionId: '48a97b95-9b1f-460c-99f0-91b88aa54bd8' };

function setup(overrides: Record<string, unknown> = {}) {
  const repository = {
    listUsers: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    listRoles: vi.fn().mockResolvedValue([
      {
        id: 'a96a6b7c-6c55-40ed-9fd4-24a51e2fdd62',
        code: 'PLATFORM_ADMIN',
        permissionCodes: ['platform_users.read', 'platform_users.create'],
      },
      {
        id: 'f9436255-bd6b-45d2-b303-8ae43bd25cb9',
        code: 'SUPER_ADMIN',
        permissionCodes: ['platform_users.read', 'platform_users.create', 'roles.assign'],
      },
    ]),
    getUserRoleCodes: vi.fn().mockResolvedValue(['PLATFORM_ADMIN']),
    createInvitation: vi.fn().mockResolvedValue('updated'),
    acceptInvitation: vi.fn().mockResolvedValue({ kind: 'accepted', userId: targetId }),
    replaceUserRoles: vi.fn().mockResolvedValue('updated'),
    changeUserStatus: vi.fn().mockResolvedValue('updated'),
    ...overrides,
  };
  const authorization = {
    getPermissionCodes: vi
      .fn()
      .mockResolvedValue([
        'platform_users.read',
        'platform_users.create',
        'platform_users.assign_roles',
        'roles.assign',
      ]),
  };
  const passwordHasher = { hash: vi.fn().mockResolvedValue('argon-hash') };
  const passwordPolicy = { validate: vi.fn() };
  const tokens = {
    generateOneTimeToken: vi.fn().mockReturnValue('one-time-secret-token-value-1234567890'),
    generateRefreshToken: vi.fn().mockReturnValue('discarded-random-secret'),
  };
  const tokenHasher = { hash: vi.fn((value: string) => `sha256:${value}`) };
  const rolePolicy = { canAssignRole: vi.fn().mockResolvedValue(true) };
  const sessions = { revokeAllForUser: vi.fn().mockResolvedValue(1) };
  const audit = { recordAudit: vi.fn().mockResolvedValue(true) };
  const service = new PlatformAdminService(
    repository as unknown as PlatformAdminPersistencePort,
    passwordHasher as never,
    passwordPolicy as never,
    tokens as never,
    tokenHasher as never,
    rolePolicy as never,
    authorization as never,
    sessions as never,
    audit as never,
  );
  return {
    service,
    repository,
    authorization,
    passwordHasher,
    passwordPolicy,
    tokens,
    tokenHasher,
    rolePolicy,
    sessions,
    audit,
  };
}

describe('PlatformAdminService', () => {
  it('creates an inactive invitation and returns the one-time token only once', async () => {
    const test = setup();
    const result = await test.service.inviteUser(
      { email: '  ADMIN@EXAMPLE.COM ', fullName: ' New Admin ', roleCodes: ['PLATFORM_ADMIN'] },
      context,
    );

    expect(result).toMatchObject({
      email: 'admin@example.com',
      fullName: 'New Admin',
      setupToken: 'one-time-secret-token-value-1234567890',
      roleCodes: ['PLATFORM_ADMIN'],
    });
    expect(test.repository.createInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'admin@example.com',
        fullName: 'New Admin',
        roleCodes: ['PLATFORM_ADMIN'],
        tokenHash: 'sha256:one-time-secret-token-value-1234567890',
      }),
    );
    expect(test.audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'PLATFORM_USER_INVITED',
        subjectUserId: result.userId,
      }),
    );
    expect(JSON.stringify(test.audit.recordAudit.mock.calls)).not.toContain(result.setupToken);
  });

  it('rejects assigning a role that grants permissions the actor does not have', async () => {
    const test = setup();
    test.authorization.getPermissionCodes.mockResolvedValue(['platform_users.read']);
    test.repository.getUserRoleCodes.mockResolvedValue([]);

    await expect(
      test.service.replaceUserRoles(targetId, ['SUPER_ADMIN'], context),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(test.repository.replaceUserRoles).not.toHaveBeenCalled();
  });

  it('does not allow self-role changes even when the role policy would allow them', async () => {
    const test = setup();

    await expect(
      test.service.replaceUserRoles(actorId, ['PLATFORM_ADMIN'], context),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(test.repository.replaceUserRoles).not.toHaveBeenCalled();
  });

  it('revokes all sessions and records an audit event after disabling an account', async () => {
    const test = setup();

    await expect(test.service.changeUserStatus(targetId, 'SUSPENDED', context)).resolves.toEqual({
      updated: true,
    });
    expect(test.sessions.revokeAllForUser).toHaveBeenCalledWith(
      targetId,
      actorId,
      'PLATFORM_ADMIN_STATUS_CHANGE',
    );
    expect(test.audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'PLATFORM_USER_STATUS_CHANGED',
        subjectUserId: targetId,
        metadata: { status: 'SUSPENDED' },
      }),
    );
  });

  it('validates and consumes an invitation token without logging the password or token', async () => {
    const test = setup();

    await expect(
      test.service.acceptInvitation('one-time-secret-token-value-1234567890', 'StrongPass!2345'),
    ).resolves.toEqual({ accepted: true });
    expect(test.repository.acceptInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenHash: 'sha256:one-time-secret-token-value-1234567890',
        passwordHash: 'argon-hash',
      }),
    );
    expect(test.audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'PLATFORM_USER_ACTIVATED',
        subjectUserId: targetId,
      }),
    );
    expect(JSON.stringify(test.audit.recordAudit.mock.calls)).not.toContain('StrongPass!2345');
  });
});
