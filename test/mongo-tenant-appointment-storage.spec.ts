import { describe, expect, it, vi } from 'vitest';
import { MongoTenantAppointmentStorage } from '../src/tenant/mongo-tenant-appointment.storage';
import type { TenantMongoClientManager } from '../src/tenant/tenant-mongo-client.manager';
import type { TenantStorageTargetResolver } from '../src/tenant/tenant-storage.registry.contract';
import type { TenantStorageTargetRecord } from '../src/tenant/tenant-storage.registry.contract';

describe('MongoTenantAppointmentStorage index diagnostics', () => {
  it('preserves safe MongoDB details when reading schedule-lock indexes fails', async () => {
    const createdIndexes: Array<Record<string, unknown>> = [];
    const appointmentCollection = {
      createIndex: vi.fn(async (key: unknown, options: { name?: string; unique?: boolean }) => {
        createdIndexes.push({
          key,
          name: options.name,
          ...(options.unique ? { unique: true } : {}),
        });
      }),
      indexes: vi.fn(async () => createdIndexes),
    };
    const scheduleLockCollection = {
      createIndex: vi.fn(async () => undefined),
      indexes: vi.fn(async () => {
        throw Object.assign(new Error('private MongoDB detail'), {
          name: 'MongoServerError',
          code: 13,
        });
      }),
    };
    const resourceCollection = {
      createIndex: vi.fn(async () => undefined),
      indexes: vi.fn(async () => []),
    };
    const database = {
      collection: vi.fn((name: string) => {
        if (name === 'appointments') return appointmentCollection;
        if (name === 'appointment_schedule_locks') return scheduleLockCollection;
        return resourceCollection;
      }),
    };
    const clients = {
      getDatabase: vi.fn(async () => database),
    } as unknown as TenantMongoClientManager;
    const storage = new MongoTenantAppointmentStorage({} as TenantStorageTargetResolver, clients);
    const target = {
      id: '22222222-2222-4222-8222-222222222222',
      tenantId: '11111111-1111-4111-8111-111111111111',
      provider: 'MONGODB',
      connectionReference: 'primary',
      databaseName: 'synthetic_clinic',
      status: 'INACTIVE',
      isPrimary: false,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    } as TenantStorageTargetRecord;

    const error = await storage.ensureIndexesForTarget(target).catch((value: unknown) => value);

    expect(error).toMatchObject({
      diagnostic: {
        stage: 'schedule_lock_index_read',
        errorType: 'MongoServerError',
        errorCode: 13,
      },
    });
    expect(JSON.stringify(error)).not.toContain('private MongoDB detail');
    expect(scheduleLockCollection.indexes).toHaveBeenCalledOnce();
  });

  it('accepts MongoDB index descriptions that omit unique for non-unique indexes', async () => {
    const createCollection = () => {
      const createdIndexes: Array<Record<string, unknown>> = [];
      return {
        createIndex: vi.fn(async (key: unknown, options: { name?: string; unique?: boolean }) => {
          createdIndexes.push({
            key,
            name: options.name,
            ...(options.unique ? { unique: true } : {}),
          });
        }),
        indexes: vi.fn(async () => createdIndexes),
      };
    };
    const appointmentCollection = createCollection();
    const scheduleLockCollection = createCollection();
    const resourceCollection = createCollection();
    const database = {
      collection: vi.fn((name: string) => {
        if (name === 'appointments') return appointmentCollection;
        if (name === 'appointment_schedule_locks') return scheduleLockCollection;
        return resourceCollection;
      }),
    };
    const clients = {
      getDatabase: vi.fn(async () => database),
    } as unknown as TenantMongoClientManager;
    const storage = new MongoTenantAppointmentStorage({} as TenantStorageTargetResolver, clients);
    const target = {
      id: '22222222-2222-4222-8222-222222222222',
      tenantId: '11111111-1111-4111-8111-111111111111',
      provider: 'MONGODB',
      connectionReference: 'primary',
      databaseName: 'synthetic_clinic',
      status: 'INACTIVE',
      isPrimary: false,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    } as TenantStorageTargetRecord;

    await expect(storage.ensureIndexesForTarget(target)).resolves.toBeUndefined();
    expect(resourceCollection.indexes).toHaveBeenCalledOnce();
    expect(
      resourceCollection.createIndex.mock.calls.some(
        ([, options]) => options.name === 'tenant_clinic_resource_location_status_idx',
      ),
    ).toBe(true);
  });
});
