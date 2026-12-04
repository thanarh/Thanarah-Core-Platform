import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import type { ClinicalWorkOrder } from '../src/tenant/clinical-workflow.model';
import { MongoTenantClinicalWorkflowStorage } from '../src/tenant/mongo-tenant-clinical-workflow.storage';
import type { TenantMongoClientManager } from '../src/tenant/tenant-mongo-client.manager';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import type { TenantStorageTargetResolver } from '../src/tenant/tenant-storage.registry.contract';
import type { TenantStorageRoute } from '../src/tenant/tenant-storage.contract';

const tenantId = '11111111-1111-4111-8111-111111111111';
const targetId = '44444444-4444-4444-8444-444444444444';
const context = {
  tenantId,
  membershipId: '22222222-2222-4222-8222-222222222222',
  platformUserId: '33333333-3333-4333-8333-333333333333',
} as TrustedTenantContext;
const now = new Date('2026-12-04T12:00:00.000Z');

function createOrder(): ClinicalWorkOrder {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    kind: 'PRESCRIPTION',
    patientId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    patientNumber: 'SYNTHETIC-1',
    encounterId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    doctorId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    facilityId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    branchId: null,
    status: 'DRAFT',
    details: {
      medicationName: 'Synthetic medicine',
      strength: null,
      dose: 'one tablet',
      route: 'oral',
      frequency: 'daily',
      durationDays: 1,
      quantity: 1,
      refills: 0,
      instructions: null,
    },
    labResult: null,
    imagingReport: null,
    insuranceDecision: null,
    signedAt: null,
    signedBy: null,
    dispensedAt: null,
    dispensedBy: null,
    submittedAt: null,
    submittedBy: null,
    cancelledAt: null,
    cancelledBy: null,
    cancellationReason: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: context.platformUserId,
    updatedBy: context.platformUserId,
    history: [],
  };
}

describe('Mongo clinical-work route resolution', () => {
  it('uses the active target already verified by the tenant registry route', async () => {
    const order = createOrder();
    const target = {
      id: targetId,
      tenantId,
      provider: 'MONGODB' as const,
      connectionReference: 'primary',
      databaseName: 'thanarah_target_dev',
      status: 'ACTIVE' as const,
      isPrimary: true as const,
      createdAt: now,
      updatedAt: now,
    };
    const route: TenantStorageRoute = {
      placements: [{ placementId: targetId as TenantStorageRoute['placements'][number]['placementId'], resolvedTarget: target }],
    };
    const resolver: TenantStorageTargetResolver = {
      findActivePrimaryTarget: vi.fn().mockRejectedValue(
        new Error('Resolved routes must not make a duplicate registry read'),
      ),
    };
    const collection = {
      findOne: vi.fn().mockResolvedValue({
        _id: order.id,
        _tenantId: tenantId,
        ...order,
        id: undefined,
      }),
    };
    const database = { collection: vi.fn().mockReturnValue(collection) };
    const clients = { getDatabase: vi.fn().mockResolvedValue(database) };
    const storage = new MongoTenantClinicalWorkflowStorage(
      resolver,
      clients as unknown as TenantMongoClientManager,
    );

    await expect(storage.findById(context, route, order.id)).resolves.toMatchObject({
      id: order.id,
      patientNumber: order.patientNumber,
    });
    expect(resolver.findActivePrimaryTarget).not.toHaveBeenCalled();
    expect(collection.findOne).toHaveBeenCalledWith(
      { _tenantId: tenantId, _id: order.id },
    );
    expect(clients.getDatabase).toHaveBeenCalledWith(target);
  });

  it('rejects a resolved target for a different tenant before opening its database', async () => {
    const target = {
      id: targetId,
      tenantId: '55555555-5555-4555-8555-555555555555',
      provider: 'MONGODB' as const,
      connectionReference: 'primary',
      databaseName: 'thanarah_target_dev',
      status: 'ACTIVE' as const,
      isPrimary: true as const,
      createdAt: now,
      updatedAt: now,
    };
    const route: TenantStorageRoute = {
      placements: [{ placementId: targetId as TenantStorageRoute['placements'][number]['placementId'], resolvedTarget: target }],
    };
    const clients = { getDatabase: vi.fn() };
    const storage = new MongoTenantClinicalWorkflowStorage(
      { findActivePrimaryTarget: vi.fn() },
      clients as unknown as TenantMongoClientManager,
    );

    await expect(storage.findById(context, route, '99999999-9999-4999-8999-999999999999'))
      .rejects.toMatchObject({ status: 503 });
    expect(clients.getDatabase).not.toHaveBeenCalled();
  });
});
