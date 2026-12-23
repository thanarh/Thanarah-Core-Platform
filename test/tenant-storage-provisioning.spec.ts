import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { REQUIRED_PERMISSIONS_KEY } from '../src/auth/auth.constants';
import { TenantStorageAdminController } from '../src/tenant/tenant-storage-admin.controller';
import { TenantNotFoundError } from '../src/tenant/tenant.errors';
import { TenantStorageProvisioningService } from '../src/tenant/tenant-storage-provisioning.service';
import { PlatformMongoUnavailableError } from '../src/platform-mongo/platform-mongo.errors';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
  toTenantStorageError,
} from '../src/tenant/tenant-storage.errors';

const tenantId = 'd21d5e87-23b9-4b78-9409-7a3f4fc22015';
const actor = {
  userId: 'e7de4f98-25a3-4669-b4c4-8cf50e6f3f1c',
  sessionId: '5ad6827d-303b-44b3-abfe-0615877c1b4c',
  tokenVersion: 0,
  platformRoleIds: [],
};
const target = {
  id: '91925a62-9a46-4f09-bb7a-cf4ea28f4a94',
  tenantId,
  provider: 'MONGODB' as const,
  connectionReference: 'primary',
  databaseName: `thanarah_t_${tenantId.replaceAll('-', '')}`,
  status: 'INACTIVE' as const,
  isPrimary: false,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

type TestHarness = {
  service: TenantStorageProvisioningService;
  tenants: { findById: ReturnType<typeof vi.fn> };
  config: { tenantStorageProvider: string };
  registry: {
    listTargetsForTenant: ReturnType<typeof vi.fn>;
    registerTarget: ReturnType<typeof vi.fn>;
  };
  activation: {
    setTargetStatus: ReturnType<typeof vi.fn>;
    setPrimaryTarget: ReturnType<typeof vi.fn>;
  };
  audit: { recordAudit: ReturnType<typeof vi.fn> };
};

function harness(): TestHarness {
  const tenants = { findById: vi.fn().mockResolvedValue({ id: tenantId }) };
  const config = { tenantStorageProvider: 'mongodb' };
  const registry = {
    listTargetsForTenant: vi.fn().mockResolvedValue([]),
    registerTarget: vi.fn().mockResolvedValue(target),
  };
  const activation = {
    setTargetStatus: vi.fn().mockResolvedValue({ ...target, status: 'ACTIVE' }),
    setPrimaryTarget: vi.fn().mockResolvedValue({ ...target, status: 'ACTIVE', isPrimary: true }),
  };
  const audit = { recordAudit: vi.fn().mockResolvedValue(true) };
  const service = new TenantStorageProvisioningService(
    tenants as never,
    config as never,
    registry as never,
    activation as never,
    audit as never,
  );
  return { service, tenants, config, registry, activation, audit };
}

describe('TenantStorageProvisioningService', () => {
  it('preserves missing configuration as distinct from an unavailable storage service', () => {
    const notConfigured = new TenantStorageNotConfiguredError();
    expect(toTenantStorageError(notConfigured)).toBe(notConfigured);
    const mongoError = Object.assign(new Error('synthetic secret uri'), { code: 20 });
    const unavailable = toTenantStorageError(mongoError, 'patient_indexes');
    expect(unavailable).toBeInstanceOf(TenantStorageUnavailableError);
    expect(unavailable).toMatchObject({
      diagnostic: { stage: 'patient_indexes', errorType: 'Error', errorCode: 20 },
    });
    expect(JSON.stringify(unavailable)).not.toContain('synthetic secret uri');

    const platformFailure = new PlatformMongoUnavailableError({
      stage: 'platform_transaction',
      errorType: 'MongoServerError',
      errorCode: 20,
    });
    expect(toTenantStorageError(platformFailure, 'storage_target_lookup')).toMatchObject({
      diagnostic: {
        stage: 'platform_transaction',
        errorType: 'MongoServerError',
        errorCode: 20,
      },
    });
  });

  it('identifies when the target could not be activated', async () => {
    const test = harness();
    test.activation.setTargetStatus.mockResolvedValueOnce(null);

    await expect(test.service.provision(tenantId, actor)).rejects.toMatchObject({
      diagnostic: { stage: 'storage_target_activation', errorType: 'TargetNotActivated' },
    });
  });

  it('reports an unconfigured clinic without creating storage', async () => {
    const test = harness();

    await expect(test.service.status(tenantId)).resolves.toEqual({ status: 'NOT_CONFIGURED' });
    expect(test.registry.registerTarget).not.toHaveBeenCalled();
    expect(test.activation.setPrimaryTarget).not.toHaveBeenCalled();
  });

  it('provisions and activates a separate persistent Mongo database', async () => {
    const test = harness();

    await expect(test.service.provision(tenantId, actor)).resolves.toEqual({ status: 'READY' });
    expect(test.registry.registerTarget).toHaveBeenCalledWith(
      tenantId,
      `thanarah_t_${tenantId.replaceAll('-', '')}`,
    );
    expect(test.activation.setTargetStatus).toHaveBeenCalledWith(tenantId, target.id, 'ACTIVE');
    expect(test.activation.setPrimaryTarget).toHaveBeenCalledWith(tenantId, target.id);
    expect(test.audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'TENANT_STORAGE_CONFIGURED',
        actorUserId: actor.userId,
        sessionId: actor.sessionId,
        subjectTenantId: tenantId,
      }),
    );
    expect(JSON.stringify(test.audit.recordAudit.mock.calls)).not.toContain('databaseName');
  });

  it('reuses a single registered target instead of creating a second database', async () => {
    const test = harness();
    test.registry.listTargetsForTenant.mockResolvedValueOnce([target]);

    await expect(test.service.provision(tenantId, actor)).resolves.toEqual({ status: 'READY' });
    expect(test.registry.registerTarget).not.toHaveBeenCalled();
    expect(test.activation.setTargetStatus).toHaveBeenCalledOnce();
    expect(test.activation.setPrimaryTarget).toHaveBeenCalledWith(tenantId, target.id);
  });

  it('does not change routing when multiple targets need manual review', async () => {
    const test = harness();
    test.registry.listTargetsForTenant.mockResolvedValue([target, { ...target, id: actor.userId }]);

    await expect(test.service.status(tenantId)).resolves.toEqual({
      status: 'REVIEW_REQUIRED',
    });
    await expect(test.service.provision(tenantId, actor)).rejects.toBeInstanceOf(ConflictException);
    expect(test.activation.setTargetStatus).not.toHaveBeenCalled();
    expect(test.activation.setPrimaryTarget).not.toHaveBeenCalled();
  });

  it('refuses storage setup unless persistent MongoDB is configured', async () => {
    const test = harness();
    test.config.tenantStorageProvider = 'memory';

    await expect(test.service.status(tenantId)).rejects.toBeInstanceOf(
      TenantStorageNotConfiguredError,
    );
    await expect(test.service.provision(tenantId, actor)).rejects.toBeInstanceOf(
      TenantStorageNotConfiguredError,
    );
    expect(test.registry.listTargetsForTenant).not.toHaveBeenCalled();
  });

  it('does not create storage for an unknown tenant', async () => {
    const test = harness();
    test.tenants.findById.mockResolvedValue(null);

    await expect(test.service.provision(tenantId, actor)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    expect(test.registry.registerTarget).not.toHaveBeenCalled();
  });
});

describe('TenantStorageAdminController permissions', () => {
  it('requires platform read access for viewing and platform manage for provisioning', () => {
    expect(
      Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, TenantStorageAdminController.prototype.status),
    ).toEqual(['platform.read']);
    expect(
      Reflect.getMetadata(
        REQUIRED_PERMISSIONS_KEY,
        TenantStorageAdminController.prototype.provision,
      ),
    ).toEqual(['platform.manage']);
  });
});
