import { TenantStorageProvider, TenantStorageTargetStatus } from '@prisma/client';
import { MongoClient } from 'mongodb';
import type { MongoClientOptions } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import { MongoTenantPatientStorage } from '../src/tenant/mongo-tenant-patient.storage';
import { MongoTenantClinicalWorkflowStorage } from '../src/tenant/mongo-tenant-clinical-workflow.storage';
import type { ClinicalWorkOrder } from '../src/tenant/clinical-workflow.model';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import {
  OfficialTenantMongoClientFactory,
  TenantMongoClientManager,
} from '../src/tenant/tenant-mongo-client.manager';
import { TenantStorageUnavailableError } from '../src/tenant/tenant-storage.errors';
import type {
  TenantMongoClient,
  TenantMongoClientFactory,
} from '../src/tenant/tenant-mongo-client.manager';
import type { TenantStorageRoute } from '../src/tenant/tenant-storage.contract';
import type {
  TenantStorageTargetRecord,
  TenantStorageTargetResolver,
} from '../src/tenant/tenant-storage.registry';

const mongoUri = process.env.PHASE64_MONGO_URI;
const databaseName = `phase64_app_${process.pid}`;
const tenantId = '11111111-1111-4111-8111-111111111111';
const otherTenantId = '55555555-5555-4555-8555-555555555555';
const targetId = '44444444-4444-4444-8444-444444444444';
const otherTargetId = '66666666-6666-4666-8666-666666666666';
const target: TenantStorageTargetRecord = {
  id: targetId,
  tenantId,
  provider: TenantStorageProvider.MONGODB,
  connectionReference: 'primary',
  databaseName,
  status: TenantStorageTargetStatus.ACTIVE,
  isPrimary: true,
  createdAt: new Date('2026-10-31T00:00:00.000Z'),
  updatedAt: new Date('2026-10-31T00:00:00.000Z'),
};
const context = {
  tenantId,
  membershipId: '22222222-2222-4222-8222-222222222222',
  platformUserId: '33333333-3333-4333-8333-333333333333',
} as TrustedTenantContext;
const otherContext = {
  ...context,
  tenantId: otherTenantId,
  membershipId: '77777777-7777-4777-8777-777777777777',
} as TrustedTenantContext;
const otherTarget: TenantStorageTargetRecord = {
  ...target,
  id: otherTargetId,
  tenantId: otherTenantId,
};
const route: TenantStorageRoute = {
  placements: [
    { placementId: targetId as TenantStorageRoute['placements'][number]['placementId'] },
  ],
};

class CapturingMongoClientFactory
  extends OfficialTenantMongoClientFactory
  implements TenantMongoClientFactory
{
  client?: MongoClient;

  override create(uri: string, options: MongoClientOptions): TenantMongoClient {
    const client = super.create(uri, options) as MongoClient;
    this.client = client;
    return client;
  }
}

const integration = mongoUri ? describe : describe.skip;

integration('Phase 64 actual Thanarah MongoDB application integration', () => {
  const factory = new CapturingMongoClientFactory();
  const resolver: TenantStorageTargetResolver = {
    findActivePrimaryTarget: async (receivedContext, placementId) =>
      receivedContext.tenantId === tenantId && placementId === targetId
        ? target
        : receivedContext.tenantId === otherTenantId && placementId === otherTargetId
          ? otherTarget
          : null,
  };
  const manager = new TenantMongoClientManager(
    { tenantStorageMongoUri: mongoUri ?? '' } as ConfigService,
    factory,
  );
  const patients = new MongoTenantPatientStorage(resolver, manager);

  beforeAll(async () => {
    if (
      !mongoUri ||
      mongoUri.includes('@') ||
      !mongoUri.startsWith('mongodb://') ||
      !mongoUri.includes('replicaSet=rs0') ||
      !mongoUri.includes('retryWrites=true') ||
      !(mongoUri.split('://')[1]?.split(/[/?]/u)[0] ?? '')
        .split(',')
        .every((seed) => /^127\.0\.0\.1:(45271|45272|45273)$/u.test(seed))
    ) {
      throw new Error('Phase 64 requires a credential-free loopback rs0 URI with retryWrites=true');
    }
    const database = await manager.getDatabase(target);
    await database.dropDatabase();
  }, 20_000);

  afterAll(async () => {
    try {
      if (factory.client) await factory.client.db(databaseName).dropDatabase();
    } finally {
      await manager.onApplicationShutdown();
    }
  }, 20_000);

  it('discovers the replica set through the application-managed client and reports readiness', async () => {
    expect(await manager.checkReadiness()).toBe(true);
    const admin = factory.client?.db('admin');
    if (!admin) throw new Error('Application MongoDB client was not initialized');
    const hello = await admin.command({ hello: 1 });
    const status = await admin.command({ replSetGetStatus: 1 });

    expect(hello.setName).toBe('rs0');
    expect(hello.isWritablePrimary).toBe(true);
    expect(status.members).toHaveLength(3);
    expect(
      status.members.filter((member: { stateStr: string }) => member.stateStr === 'PRIMARY'),
    ).toHaveLength(1);
    expect(
      status.members.filter((member: { stateStr: string }) => member.stateStr === 'SECONDARY'),
    ).toHaveLength(2);
    expect(factory.client).toBeInstanceOf(MongoClient);
  }, 20_000);

  it('commits and aborts application-driver transactions, then ends sessions', async () => {
    const client = factory.client;
    if (!client) throw new Error('Application MongoDB client was not initialized');
    const collection = client.db(databaseName).collection('phase64_transactions');
    const committedSession = client.startSession();
    try {
      await committedSession.withTransaction(async () => {
        await collection.insertOne({ _id: 'committed', value: 1 }, { session: committedSession });
      });
    } finally {
      await committedSession.endSession();
    }
    expect(await collection.findOne({ _id: 'committed' })).toMatchObject({ value: 1 });

    const abortedSession = client.startSession();
    try {
      await expect(
        abortedSession.withTransaction(async () => {
          await collection.insertOne({ _id: 'aborted', value: 2 }, { session: abortedSession });
          throw new Error('phase64 intentional abort');
        }),
      ).rejects.toThrow('phase64 intentional abort');
    } finally {
      await abortedSession.endSession();
    }
    expect(await collection.findOne({ _id: 'aborted' })).toBeNull();
    expect(committedSession.hasEnded).toBe(true);
    expect(abortedSession.hasEnded).toBe(true);
  }, 20_000);

  it('runs the real Patient storage adapter against the resolved tenant database', async () => {
    await patients.ensureIndexesForTarget(target);
    const result = await patients.create(context, route, {
      patientNumber: 'P64-0001',
      firstName: 'Synthetic',
      lastName: 'Patient',
    });

    expect(result.kind).toBe('changed');
    if (result.kind !== 'changed') throw new Error('Expected synthetic Patient creation');
    await expect(patients.findById(context, route, result.record.id)).resolves.toMatchObject({
      patientNumber: 'P64-0001',
      firstName: 'Synthetic',
      lastName: 'Patient',
    });
    await expect(
      patients.create(context, route, {
        patientNumber: 'P64-0001',
        firstName: 'Different',
        lastName: 'Synthetic',
      }),
    ).resolves.toEqual({ kind: 'patient-number-conflict' });
  }, 20_000);

  it('retries a retryable insert after an injected pre-execution connection loss', async () => {
    const client = factory.client;
    if (!client) throw new Error('Application MongoDB client was not initialized');
    const admin = client.db('admin');
    const collection = client.db(databaseName).collection('phase64_retryable_writes');
    await admin.command({
      configureFailPoint: 'failCommand',
      mode: { times: 1 },
      data: { failCommands: ['insert'], closeConnection: true },
    });
    try {
      await collection.insertOne({ _id: 'retry-once', value: 1 });
    } finally {
      await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
    }
    expect(await collection.countDocuments({ _id: 'retry-once' })).toBe(1);
    await collection.insertOne({ _id: 'failpoint-cleared', value: 1 });
    expect(await collection.countDocuments({ _id: 'failpoint-cleared' })).toBe(1);
  }, 30_000);

  it('retries a transaction after an injected transient error without duplicating its write', async () => {
    const client = factory.client;
    if (!client) throw new Error('Application MongoDB client was not initialized');
    const admin = client.db('admin');
    const collection = client.db(databaseName).collection('phase64_transaction_retry');
    const session = client.startSession();
    let callbackAttempts = 0;
    await admin.command({
      configureFailPoint: 'failCommand',
      mode: { times: 1 },
      data: {
        failCommands: ['insert'],
        errorCode: 112,
        errorLabels: ['TransientTransactionError'],
      },
    });
    try {
      await session.withTransaction(async () => {
        callbackAttempts += 1;
        await collection.insertOne(
          { _id: 'retry-transaction', callbackAttempt: callbackAttempts },
          { session },
        );
      });
    } finally {
      await session.endSession();
      await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
    }

    expect(callbackAttempts).toBeGreaterThan(1);
    expect(await collection.countDocuments({ _id: 'retry-transaction' })).toBe(1);
    await collection.insertOne({ _id: 'transaction-failpoint-cleared' });
    expect(await collection.countDocuments({ _id: 'transaction-failpoint-cleared' })).toBe(1);
  }, 30_000);

  it('reconnects through the application-managed seed list after a controlled stepdown', async () => {
    const client = factory.client;
    if (!client) throw new Error('Application MongoDB client was not initialized');
    try {
      await client.db('admin').command({ replSetStepDown: 5, force: true });
    } catch {
      // Stepdown commonly closes the command connection; the assertions below verify recovery.
    }

    const deadline = Date.now() + 20_000;
    let hello: Record<string, unknown> | undefined;
    while (Date.now() < deadline) {
      try {
        hello = await client.db('admin').command({ hello: 1 });
        if (hello.isWritablePrimary === true) break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    expect(hello?.setName).toBe('rs0');
    expect(hello?.isWritablePrimary).toBe(true);
    await client
      .db(databaseName)
      .collection('phase64_after_stepdown')
      .insertOne({ _id: 'recovered' });
    expect(
      await client
        .db(databaseName)
        .collection('phase64_after_stepdown')
        .countDocuments({ _id: 'recovered' }),
    ).toBe(1);
  }, 30_000);

  it('enforces duplicate identity indexes during concurrent patient writes', async () => {
    await patients.ensureIndexesForTarget(target);
    const collection = factory.client?.db(databaseName).collection('patients');
    if (!collection) throw new Error('Application MongoDB client was not initialized');
    const racePairs = [
      [
        {
          patientNumber: 'P64-DUP-PHONE-A',
          firstName: 'P64Phone',
          middleName: 'Same',
          lastName: 'Patient',
          phone: '+15550104001',
          email: 'p64-phone-a@example.test',
          dateOfBirth: new Date('1980-01-01T00:00:00.000Z'),
        },
        {
          patientNumber: 'P64-DUP-PHONE-B',
          firstName: 'p64phone',
          middleName: 'Same',
          lastName: 'Patient',
          phone: '+15550104001',
          email: 'p64-phone-b@example.test',
          dateOfBirth: new Date('1981-01-01T00:00:00.000Z'),
        },
      ],
      [
        {
          patientNumber: 'P64-DUP-EMAIL-A',
          firstName: 'P64Email',
          lastName: 'Patient',
          phone: '+15550104002',
          email: 'p64-email@example.test',
          dateOfBirth: new Date('1980-02-01T00:00:00.000Z'),
        },
        {
          patientNumber: 'P64-DUP-EMAIL-B',
          firstName: 'P64Email',
          lastName: 'Patient',
          phone: '+15550104003',
          email: 'p64-email@example.test',
          dateOfBirth: new Date('1981-02-01T00:00:00.000Z'),
        },
      ],
      [
        {
          patientNumber: 'P64-DUP-DOB-A',
          firstName: 'P64Birth',
          middleName: 'First',
          lastName: 'Patient',
          phone: '+15550104004',
          email: 'p64-dob-a@example.test',
          dateOfBirth: new Date('1982-03-04T00:00:00.000Z'),
        },
        {
          patientNumber: 'P64-DUP-DOB-B',
          firstName: 'p64birth',
          middleName: 'Different',
          lastName: 'Patient',
          phone: '+15550104005',
          email: 'p64-dob-b@example.test',
          dateOfBirth: new Date('1982-03-04T00:00:00.000Z'),
        },
      ],
    ];

    for (const pair of racePairs) {
      const results = await Promise.all(
        pair.map((input) => patients.create(context, route, input)),
      );
      expect(results.map((result) => result.kind).sort()).toEqual([
        'changed',
        'possible-duplicate',
      ]);
      expect(
        await collection.countDocuments({
          _tenantId: tenantId,
          patientNumber: { $in: pair.map((patient) => patient.patientNumber) },
        }),
      ).toBe(1);
    }

    const sourceInputs = [
      {
        patientNumber: 'P64-DUP-UPDATE-A',
        firstName: 'P64UpdateSourceA',
        lastName: 'Patient',
        phone: '+15550104011',
        email: 'p64-update-a@example.test',
      },
      {
        patientNumber: 'P64-DUP-UPDATE-B',
        firstName: 'P64UpdateSourceB',
        lastName: 'Patient',
        phone: '+15550104012',
        email: 'p64-update-b@example.test',
      },
    ];
    const sourceResults = await Promise.all(
      sourceInputs.map((input) => patients.create(context, route, input)),
    );
    expect(sourceResults.map((result) => result.kind)).toEqual(['changed', 'changed']);
    const sourceIds = sourceResults.map((result) => {
      if (result.kind !== 'changed') throw new Error('Expected patient creation');
      return result.record.id;
    });
    const updateResults = await Promise.all(
      sourceIds.map((id) =>
        patients.update(context, route, id, {
          firstName: 'P64ConcurrentUpdate',
          lastName: 'Patient',
          phone: '+15550104019',
        }),
      ),
    );
    expect(updateResults.map((result) => result.kind).sort()).toEqual([
      'changed',
      'possible-duplicate',
    ]);
    expect(
      await collection.countDocuments({
        _tenantId: tenantId,
        firstName: 'P64ConcurrentUpdate',
        lastName: 'Patient',
        phone: '+15550104019',
      }),
    ).toBe(1);
    const persistedSources = await collection
      .find({ _tenantId: tenantId, _id: { $in: sourceIds } })
      .toArray();
    expect(
      persistedSources.filter(
        (patient) =>
          patient.firstName === 'P64UpdateSourceA' || patient.firstName === 'P64UpdateSourceB',
      ),
    ).toHaveLength(1);
  }, 30_000);

  it('fails closed without writing when a required duplicate index is missing', async () => {
    await patients.ensureIndexesForTarget(target);
    const collection = factory.client?.db(databaseName).collection('patients');
    if (!collection) throw new Error('Application MongoDB client was not initialized');
    const indexName = 'tenant_patient_duplicate_phone_name_unique_idx';
    expect((await collection.indexes()).some((index) => index.name === indexName)).toBe(true);
    await collection.dropIndex(indexName);

    try {
      await expect(
        patients.create(context, route, {
          patientNumber: 'P64-NO-DUP-INDEX',
          firstName: 'P64IndexUnavailable',
          lastName: 'Patient',
          phone: '+15550104021',
        }),
      ).rejects.toBeInstanceOf(TenantStorageUnavailableError);
      await expect(
        patients.findByPatientNumber(context, route, 'P64-NO-DUP-INDEX'),
      ).resolves.toBeNull();
    } finally {
      await patients.ensureIndexesForTarget(target);
    }

    expect((await collection.indexes()).some((index) => index.name === indexName)).toBe(true);
  }, 20_000);

  it('keeps clinical work tenant-isolated and available after rebuilding the Mongo storage client', async () => {
    const firstFactory = new CapturingMongoClientFactory();
    const firstManager = new TenantMongoClientManager(
      { tenantStorageMongoUri: mongoUri ?? '' } as ConfigService,
      firstFactory,
    );
    const firstStorage = new MongoTenantClinicalWorkflowStorage(resolver, firstManager);
    const secondRoute: TenantStorageRoute = {
      placements: [
        { placementId: otherTargetId as TenantStorageRoute['placements'][number]['placementId'] },
      ],
    };
    const orderId = '88888888-8888-4888-8888-888888888888';
    const otherOrderId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const now = new Date('2026-11-25T09:00:00.000Z');
    const record: ClinicalWorkOrder = {
      id: orderId,
      kind: 'LAB',
      patientId: '99999999-9999-4999-8999-999999999999',
      patientNumber: 'P64-SYNTHETIC-CLINICAL',
      encounterId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      doctorId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      facilityId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      branchId: null,
      status: 'ORDERED',
      details: {
        tests: [{ name: 'Synthetic test', specimen: 'Synthetic sample' }],
        priority: 'ROUTINE',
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

    try {
      await firstStorage.ensureIndexesForTarget(target);
      await firstStorage.create(context, route, record);
      await firstStorage.create(otherContext, secondRoute, {
        ...record,
        id: otherOrderId,
        patientNumber: 'P64-OTHER-TENANT',
      });
      await firstStorage.update(
        context,
        route,
        orderId,
        1,
        'ORDERED',
        {
          status: 'RESULTED',
          labResult: {
            results: [
              {
                testName: 'Synthetic test',
                value: 'Synthetic result',
                unit: null,
                referenceRange: null,
              },
            ],
            recordedAt: now,
            recordedBy: context.platformUserId,
          },
          updatedAt: now,
          updatedBy: context.platformUserId,
        },
        {
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          action: 'RESULT_RECORDED',
          actorUserId: context.platformUserId,
          occurredAt: now,
          fromVersion: 1,
          toVersion: 2,
          changedFields: ['labResult', 'status'],
        },
      );
      await expect(
        firstStorage.list(context, route, {
          kind: 'LAB',
          accessScope: { unrestricted: true, facilityIds: [], branchIds: [] },
          limit: 25,
          offset: 0,
        }),
      ).resolves.toMatchObject({
        total: 1,
        items: [expect.objectContaining({ patientNumber: 'P64-SYNTHETIC-CLINICAL' })],
      });
      await expect(
        firstStorage.list(otherContext, secondRoute, {
          kind: 'LAB',
          accessScope: { unrestricted: true, facilityIds: [], branchIds: [] },
          limit: 25,
          offset: 0,
        }),
      ).resolves.toMatchObject({
        total: 1,
        items: [expect.objectContaining({ patientNumber: 'P64-OTHER-TENANT' })],
      });
    } finally {
      await firstManager.onApplicationShutdown();
    }

    const restartedManager = new TenantMongoClientManager(
      { tenantStorageMongoUri: mongoUri ?? '' } as ConfigService,
      new CapturingMongoClientFactory(),
    );
    try {
      const restartedStorage = new MongoTenantClinicalWorkflowStorage(resolver, restartedManager);
      await expect(restartedStorage.findById(context, route, orderId)).resolves.toMatchObject({
        id: orderId,
        patientNumber: 'P64-SYNTHETIC-CLINICAL',
        status: 'RESULTED',
        details: { tests: [{ name: 'Synthetic test' }] },
        labResult: {
          results: [{ testName: 'Synthetic test', value: 'Synthetic result' }],
        },
      });
      const resolvedRoute: TenantStorageRoute = {
        placements: [
          {
            placementId: targetId as TenantStorageRoute['placements'][number]['placementId'],
            resolvedTarget: {
              id: target.id,
              tenantId: target.tenantId,
              provider: 'MONGODB',
              connectionReference: target.connectionReference,
              databaseName: target.databaseName,
              status: 'ACTIVE',
              isPrimary: true,
              createdAt: target.createdAt,
              updatedAt: target.updatedAt,
            },
          },
        ],
      };
      const noLookupStorage = new MongoTenantClinicalWorkflowStorage(
        {
          findActivePrimaryTarget: async () => {
            throw new Error('Resolved route must not issue a second registry query');
          },
        },
        restartedManager,
      );
      await expect(noLookupStorage.findById(context, resolvedRoute, orderId)).resolves.toMatchObject({
        id: orderId,
        patientNumber: 'P64-SYNTHETIC-CLINICAL',
      });
      await expect(
        restartedStorage.findById(otherContext, secondRoute, orderId),
      ).resolves.toBeNull();
      await expect(
        restartedStorage.findById(otherContext, secondRoute, otherOrderId),
      ).resolves.toMatchObject({ patientNumber: 'P64-OTHER-TENANT' });
    } finally {
      await restartedManager.onApplicationShutdown();
    }
  }, 30_000);
});
