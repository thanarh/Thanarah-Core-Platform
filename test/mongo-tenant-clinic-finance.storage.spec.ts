import { TenantStorageProvider, TenantStorageTargetStatus } from '@prisma/client';
import { MongoClient, type Db } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { MongoTenantClinicFinanceStorage } from '../src/tenant/mongo-tenant-clinic-finance.storage';
import type {
  TrustedPatientPortalContext,
  TrustedTenantContext,
} from '../src/tenant/tenant-context.contract';
import type { TenantMongoClientManager } from '../src/tenant/tenant-mongo-client.manager';
import type { TenantStorageRoute } from '../src/tenant/tenant-storage.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from '../src/tenant/tenant-storage.errors';
import type {
  TenantStorageTargetRecord,
  TenantStorageTargetResolver,
} from '../src/tenant/tenant-storage.registry';

const tenantId = '11111111-1111-4111-8111-111111111111';
const otherTenantId = '55555555-5555-4555-8555-555555555555';
const targetId = '44444444-4444-4444-8444-444444444444';
const context = {
  tenantId,
  membershipId: '22222222-2222-4222-8222-222222222222',
  platformUserId: '33333333-3333-4333-8333-333333333333',
} as TrustedTenantContext;
const target: TenantStorageTargetRecord = {
  id: targetId,
  tenantId,
  provider: TenantStorageProvider.MONGODB,
  connectionReference: 'primary',
  databaseName: 'tenant_finance',
  status: TenantStorageTargetStatus.ACTIVE,
  isPrimary: true,
  createdAt: new Date('2026-11-09T00:00:00.000Z'),
  updatedAt: new Date('2026-11-09T00:00:00.000Z'),
};
const route: TenantStorageRoute = {
  placements: [
    { placementId: targetId as TenantStorageRoute['placements'][number]['placementId'] },
  ],
};

function setup(options: { hasSettingsIndex?: boolean; targetTenantId?: string } = {}) {
  let lastInvoiceFilter: Record<string, unknown> | undefined;
  let lastInvoicePipeline: unknown[] | undefined;
  const settings = {
    indexes: vi.fn().mockResolvedValue(
      options.hasSettingsIndex === false
        ? [{ name: '_id_', key: { _id: 1 } }]
        : [
            { name: '_id_', key: { _id: 1 } },
            {
              name: 'clinic_finance_settings_tenant_unique',
              key: { _tenantId: 1 },
              unique: true,
            },
          ],
    ),
    findOne: vi.fn().mockResolvedValue(null),
    updateOne: vi.fn().mockResolvedValue({ matchedCount: 1 }),
  };
  const cursor = {
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    toArray: vi.fn().mockResolvedValue([]),
  };
  const invoices = {
    aggregate: vi.fn((pipeline: unknown[]) => {
      lastInvoicePipeline = pipeline;
      return {
        next: vi.fn().mockResolvedValue({ items: [], totals: [] }),
      };
    }),
    find: vi.fn((filter: Record<string, unknown>) => {
      lastInvoiceFilter = filter;
      return cursor;
    }),
    countDocuments: vi.fn().mockResolvedValue(0),
  };
  const database = {
    collection: vi.fn((name: string) => (name === 'clinic_finance_settings' ? settings : invoices)),
  } as unknown as Db;
  const targetResolver: TenantStorageTargetResolver = {
    findActivePrimaryTarget: vi.fn(async (receivedContext, receivedPlacement) => {
      if (
        receivedContext.tenantId !== (options.targetTenantId ?? tenantId) ||
        receivedPlacement !== targetId
      ) {
        return null;
      }
      return { ...target, tenantId: options.targetTenantId ?? tenantId };
    }),
  };
  const clients = { getDatabase: vi.fn().mockResolvedValue(database) };
  const storage = new MongoTenantClinicFinanceStorage(
    targetResolver,
    clients as unknown as TenantMongoClientManager,
  );
  return {
    storage,
    targetResolver,
    clients,
    settings,
    invoices,
    getLastInvoiceFilter: () => lastInvoiceFilter,
    getLastInvoicePipeline: () => lastInvoicePipeline,
  };
}

describe('MongoTenantClinicFinanceStorage', () => {
  it('reads only through the active tenant placement and returns SAR as an unconfigured default', async () => {
    const state = setup();
    const settings = await state.storage.getSettings(context, route);

    expect(settings).toMatchObject({
      tenantId,
      version: 0,
      currencyCode: 'SAR',
      lineRounding: null,
      taxPolicies: [],
      numberingPolicy: null,
    });
    expect(state.targetResolver.findActivePrimaryTarget).toHaveBeenCalledWith(context, targetId);
    expect(state.clients.getDatabase).toHaveBeenCalledWith(target);
  });

  it('fails closed when tenant-scoped settings uniqueness is not provisioned', async () => {
    const state = setup({ hasSettingsIndex: false });

    await expect(state.storage.getSettings(context, route)).rejects.toBeInstanceOf(
      TenantStorageUnavailableError,
    );
    expect(state.settings.findOne).not.toHaveBeenCalled();
  });

  it('queries only issued invoices for the verified patient in the trusted tenant', async () => {
    const state = setup();
    const patientContext = {
      tenantId,
      platformUserId: context.platformUserId,
    } as TrustedPatientPortalContext;

    await expect(
      state.storage.listPatientInvoices(
        patientContext,
        route,
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ),
    ).resolves.toEqual([]);
    expect(state.getLastInvoiceFilter()).toEqual({
      _tenantId: tenantId,
      patientId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      status: 'ISSUED',
      totals: { $ne: null },
    });
  });

  it('preserves the sequential counter across setting changes and numbering modes', async () => {
    const state = setup();
    const current = {
      _id: tenantId,
      _tenantId: tenantId,
      version: 4,
      currencyCode: 'SAR',
      lineRounding: 'HALF_UP',
      customFields: [],
      taxPolicies: [],
      numberingPolicy: {
        mode: 'SEQUENTIAL',
        prefix: 'INV-',
        minimumDigits: 3,
        startingNumber: 1,
      },
      nextSequence: 27,
      updatedAt: new Date('2026-11-09T00:00:00.000Z'),
      updatedBy: context.platformUserId,
      revisions: [],
      pendingIssue: null,
    };
    state.settings.findOne
      .mockReset()
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({
        ...current,
        version: 5,
        numberingPolicy: {
          mode: 'MANUAL',
          prefix: 'M-',
          minimumDigits: 3,
        },
      });

    const updated = await state.storage.saveSettings(
      context,
      route,
      {
        expectedVersion: 4,
        currencyCode: 'SAR',
        lineRounding: 'HALF_UP',
        customFields: [],
        taxPolicies: [],
        numberingPolicy: {
          mode: 'MANUAL',
          prefix: 'M-',
          minimumDigits: 3,
        },
      },
      context.platformUserId,
      new Date('2026-11-09T00:01:00.000Z'),
    );

    expect(updated?.nextSequence).toBe(27);
    expect(state.settings.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ version: 4, _tenantId: tenantId }),
      expect.objectContaining({
        $set: expect.objectContaining({ nextSequence: 27 }),
      }),
    );
  });

  it('does not route a trusted tenant context into another tenant database', async () => {
    const state = setup();
    const otherContext = {
      ...context,
      tenantId: otherTenantId,
    } as TrustedTenantContext;

    await expect(
      state.storage.listInvoices(otherContext, route, {
        limit: 50,
        offset: 0,
      }),
    ).rejects.toBeInstanceOf(TenantStorageNotConfiguredError);
    expect(state.clients.getDatabase).not.toHaveBeenCalled();
  });

  it('includes the tenant partition in invoice search filters', async () => {
    const state = setup();

    await state.storage.listInvoices(context, route, {
      limit: 25,
      offset: 0,
      search: 'INV',
    });

    expect(state.getLastInvoiceFilter()).toMatchObject({
      _tenantId: tenantId,
      $or: [
        { recipientName: expect.any(RegExp) },
        { invoiceNumber: expect.any(RegExp) },
        { manualInvoiceNumber: expect.any(RegExp) },
      ],
    });
  });

  it('filters branch-scoped invoice lists by the linked encounter branch only', async () => {
    const state = setup();
    const branchId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    await state.storage.listInvoices(
      context,
      route,
      { limit: 25, offset: 0 },
      { facilityIds: [], branchIds: [branchId] },
    );

    const pipeline = state.getLastInvoicePipeline();
    expect(pipeline?.[0]).toEqual({ $match: { _tenantId: tenantId } });
    expect(pipeline?.[2]).toEqual({
      $match: {
        linkedEncounter: {
          $elemMatch: {
            _tenantId: tenantId,
            $or: [{ branchId: { $in: [branchId] } }],
          },
        },
      },
    });
  });

  it('intersects requested invoice report locations with the staff branch scope', async () => {
    const state = setup();
    const branchId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const facilityId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    await state.storage.listInvoices(
      context,
      route,
      {
        facilityId,
        branchId,
        status: 'ISSUED',
        issuedFrom: new Date('2026-12-19T21:00:00.000Z'),
        issuedTo: new Date('2026-12-20T21:00:00.000Z'),
        limit: 25,
        offset: 0,
      },
      { facilityIds: [], branchIds: [branchId] },
    );

    expect(state.getLastInvoicePipeline()?.[0]).toMatchObject({
      $match: {
        _tenantId: tenantId,
        status: 'ISSUED',
        issuedAt: {
          $gte: new Date('2026-12-19T21:00:00.000Z'),
          $lt: new Date('2026-12-20T21:00:00.000Z'),
        },
      },
    });
    expect(state.getLastInvoicePipeline()?.[2]).toEqual({
      $match: {
        linkedEncounter: {
          $elemMatch: {
            $and: [
              { _tenantId: tenantId },
              { $or: [{ branchId: { $in: [branchId] } }] },
              { facilityId },
              { branchId },
            ],
          },
        },
      },
    });
  });
});

const isolatedUri =
  'mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true';
describe.runIf(process.env.CUSTOMER_TEST_MONGO_URI === isolatedUri)(
  'transactional invoice issuance',
  () => {
    it.each(['MANUAL', 'SEQUENTIAL'] as const)(
      'serializes %s issue and return and recovers stale reservations',
      async (mode) => {
        const client = new MongoClient(isolatedUri);
        const db = client.db(`finance_race_${randomUUID().replaceAll('-', '')}`);
        try {
          const { storage, clients } = setup();
          clients.getDatabase.mockResolvedValue(db);
          await storage.ensureIndexesForTarget(target);
          const actor = context.platformUserId;
          const numberingPolicy = { mode, prefix: 'INV-', minimumDigits: 3, startingNumber: 1 };
          const input = {
            currencyCode: 'SAR' as const,
            lineRounding: 'HALF_UP' as const,
            customFields: [],
            taxPolicies: [],
            numberingPolicy,
          };
          await storage.saveSettings(
            context,
            route,
            { ...input, expectedVersion: 0 },
            actor,
            new Date(),
          );
          const invoices = db.collection<{ _id: string } & Record<string, unknown>>(
            'clinic_invoices',
          );
          const settings = db.collection('clinic_finance_settings');
          const create = async () => {
            const id = randomUUID();
            await invoices.insertOne({
              _id: id,
              _tenantId: tenantId,
              version: 2,
              status: 'REVIEWED',
              history: [],
              reviewedPolicy: { settingsVersion: 1, numberingPolicy },
              manualInvoiceNumber: id,
            });
            return id;
          };
          const issue = (id: string) =>
            storage.issueInvoice(context, route, id, 2, actor, new Date());
          const id = await create();
          const [issued, returned] = await Promise.all([
            issue(id),
            storage.returnToDraft(context, route, id, 2, 'correction', actor, new Date()),
          ]);
          expect([issued, returned].filter(Boolean)).toHaveLength(1);
          expect((await settings.findOne({ _tenantId: tenantId }))?.pendingIssue).toBeNull();
          const pendingIssue = {
            invoiceId: id,
            invoiceNumber: 'stale',
            expectedVersion: 2,
            actorUserId: actor,
            at: new Date(),
          };
          await settings.updateOne({ _tenantId: tenantId }, { $set: { pendingIssue } });
          const next = await issue(await create());
          expect(next?.status).toBe('ISSUED');
          if (mode === 'SEQUENTIAL')
            expect(next?.invoiceNumber).toBe(issued ? 'INV-002' : 'INV-001');
          await settings.updateOne({ _tenantId: tenantId }, { $set: { pendingIssue } });
          expect(
            (
              await storage.saveSettings(
                context,
                route,
                { ...input, expectedVersion: 1 },
                actor,
                new Date(),
              )
            )?.version,
          ).toBe(2);
          expect((await settings.findOne({ _tenantId: tenantId }))?.pendingIssue).toBeNull();
        } finally {
          await db.dropDatabase();
          await client.close();
        }
      },
    );
  },
);
