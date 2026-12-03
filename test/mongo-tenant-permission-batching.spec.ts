import { randomUUID } from 'node:crypto';
import type { ClientSession, Db } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import { MongoTenantAuthorizationContext } from '../src/platform-mongo/mongo-tenant-authorization.context';
import { documentTimestamps } from '../src/platform-mongo/platform-mongo.models';
import {
  PlatformDocumentValidationError,
  PlatformMongoUnavailableError,
} from '../src/platform-mongo/platform-mongo.errors';

function fixture(count = 97) {
  const session = { id: randomUUID() } as unknown as ClientSession;
  const role = {
    _id: randomUUID(),
    ...documentTimestamps(),
    schemaVersion: 1 as const,
    tenantId: randomUUID(),
    code: 'OWNER',
    name: 'Synthetic owner',
    description: null,
    isSystemRole: true,
  };
  const permissions = Array.from({ length: count }, (_, index) => ({
    _id: randomUUID(),
    ...documentTimestamps(),
    schemaVersion: 1 as const,
    code: `synthetic.permission.${index.toString().padStart(3, '0')}`,
    description: 'Synthetic permission',
  }));
  const joins = permissions.map(permission => ({
    _id: randomUUID(),
    tenantRoleId: role._id,
    tenantPermissionId: permission._id,
    assignedAt: new Date(),
  }));
  const findPermissions = vi.fn(() => ({ toArray: async () => permissions }));
  const findJoins = vi.fn(() => ({ toArray: async () => joins }));
  const db = {
    collection: vi.fn((name: string) => {
      if (name === 'tenant_role_permissions') return { find: findJoins };
      if (name === 'tenant_permissions') return { find: findPermissions };
      throw new Error('Unexpected collection');
    }),
  } as unknown as Db;
  return {
    context: new MongoTenantAuthorizationContext(db, session),
    session, role, permissions, joins, findPermissions, findJoins,
  };
}

describe('Mongo tenant permission catalog batching', () => {
  it('loads all owner permissions in one query in the original transaction session', async () => {
    const f = fixture();
    const result = await f.context.roleRecord(f.role);
    expect(result.permissions.map(({ permission }) => permission.code)).toEqual(
      f.permissions.map(permission => permission.code),
    );
    expect(f.findPermissions).toHaveBeenCalledExactlyOnceWith(
      { _id: { $in: f.permissions.map(permission => permission._id) } },
      { session: f.session },
    );
    expect(f.findJoins).toHaveBeenCalledWith(
      { tenantRoleId: f.role._id },
      { session: f.session },
    );
  });

  it('does not query the catalog for a role without grants', async () => {
    const f = fixture(0);
    expect((await f.context.roleRecord(f.role)).permissions).toEqual([]);
    expect(f.findPermissions).not.toHaveBeenCalled();
  });

  it('fails closed when a permission reference is missing', async () => {
    const f = fixture(2);
    f.permissions.pop();
    await expect(f.context.roleRecord(f.role)).rejects.toBeInstanceOf(PlatformMongoUnavailableError);
  });

  it('rejects malformed catalog documents rather than silently losing grants', async () => {
    const f = fixture(1);
    Object.assign(f.permissions[0], { schemaVersion: 99 });
    await expect(f.context.roleRecord(f.role)).rejects.toBeInstanceOf(PlatformDocumentValidationError);
  });

  it('rejects malformed assignments before reading any catalog documents', async () => {
    const f = fixture(1);
    f.joins[0].tenantPermissionId = 'invalid-identifier';
    await expect(f.context.roleRecord(f.role)).rejects.toBeInstanceOf(PlatformDocumentValidationError);
    expect(f.findPermissions).not.toHaveBeenCalled();
  });
});
