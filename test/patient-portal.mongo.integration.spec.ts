import { TenantStorageProvider, TenantStorageTargetStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { MongoClient, type Db } from 'mongodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PatientPortalClaim } from '../src/tenant/patient.model';
import { MongoTenantPatientStorage } from '../src/tenant/mongo-tenant-patient.storage';
import type {
  TrustedPatientPortalContext,
  TrustedTenantContext,
} from '../src/tenant/tenant-context.contract';
import type {
  TenantStoragePlacementId,
  TenantStorageRoute,
} from '../src/tenant/tenant-storage.contract';
import type { TenantStorageTargetRecord } from '../src/tenant/tenant-storage.registry';

const uri = process.env.CUSTOMER_TEST_MONGO_URI;
const enabled = Boolean(uri);
const tenantA = '11111111-1111-4111-8111-111111111111';
const tenantB = '22222222-2222-4222-8222-222222222222';
const userA = '33333333-3333-4333-8333-333333333333';
const patientA = '44444444-4444-4444-8444-444444444444';
const patientB = '55555555-5555-4555-8555-555555555555';
const operationA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const targetAId = '66666666-6666-4666-8666-666666666666';
const targetBId = '77777777-7777-4777-8777-777777777777';

const target = (id: string, tenantId: string, databaseName: string): TenantStorageTargetRecord =>
  ({
    id,
    tenantId,
    provider: TenantStorageProvider.MONGODB,
    connectionReference: 'primary',
    databaseName,
    status: TenantStorageTargetStatus.ACTIVE,
    isPrimary: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
  }) as TenantStorageTargetRecord;

const targetA = target(targetAId, tenantA, 'patient_portal_a');
const targetB = target(targetBId, tenantB, 'patient_portal_b');
const contextA = { tenantId: tenantA, platformUserId: userA } as TrustedPatientPortalContext;
const contextB = {
  tenantId: tenantB,
  platformUserId: '88888888-8888-4888-8888-888888888888',
} as TrustedPatientPortalContext;
const tenantContextA = {
  tenantId: tenantA,
  membershipId: '99999999-9999-4999-8999-999999999999',
  platformUserId: userA,
} as TrustedTenantContext;
const routeA: TenantStorageRoute = {
  placements: [{ placementId: targetAId as TenantStoragePlacementId }],
};
const routeB: TenantStorageRoute = {
  placements: [{ placementId: targetBId as TenantStoragePlacementId }],
};

const isoPhone = '+966501234567';
const now = new Date('2026-12-02T12:00:00.000Z');

const makePatient = (
  id: string,
  owningTenant: string,
  email: string,
  phone = isoPhone,
): Record<string, unknown> => ({
  _id: id,
  _tenantId: owningTenant,
  patientNumber: `SYNTHETIC-${id.slice(0, 8)}`,
  firstName: 'Synthetic',
  middleName: null,
  lastName: 'PortalPatient',
  preferredName: null,
  dateOfBirth: null,
  gender: null,
  phone,
  email,
  nationalId: null,
  address: null,
  status: 'ACTIVE',
  portalAccountUserId: null,
  portalLinkedAt: null,
  portalClaim: null,
  createdAt: now,
  updatedAt: now,
});

const makeClaim = (
  operationId: string,
  overrides: Partial<PatientPortalClaim> = {},
): PatientPortalClaim => ({
  operationId,
  accountUserId: userA,
  codeDigest: 'a'.repeat(64),
  createdAt: now,
  expiresAt: new Date(now.getTime() + 5 * 60_000),
  attempts: 0,
  consentAcceptedAt: now,
  ...overrides,
});

describe.skipIf(!enabled)('Mongo-backed patient portal identity storage', () => {
  let client: MongoClient;
  let db: Db;
  let storage: MongoTenantPatientStorage;

  beforeAll(async () => {
    if (!enabled || !uri) return;
    if (
      !uri ||
      !/^mongodb:\/\/127\.0\.0\.1:45271,127\.0\.0\.1:45272,127\.0\.0\.1:45273\/\?replicaSet=rs0&retryWrites=true$/u.test(
        uri,
      )
    ) {
      throw new Error('Only the disposable loopback MongoDB replica set is allowed');
    }
    client = new MongoClient(uri);
    await client.connect();
    db = client.db(`patient_portal_${randomUUID().replaceAll('-', '')}`);

    const targets = new Map([
      [tenantA, targetA],
      [tenantB, targetB],
    ]);
    const resolver = {
      findActivePrimaryTarget: async (context: { tenantId: string }) =>
        targets.get(context.tenantId) ?? null,
    };
    const clients = { getDatabase: async () => db };
    storage = new MongoTenantPatientStorage(resolver as never, clients as never);
    await storage.ensureIndexesForTarget(targetA);
    await storage.ensureIndexesForTarget(targetB);
  }, 30_000);

  beforeEach(async () => {
    await db.collection('patients').deleteMany({});
    await db
      .collection('patients')
      .insertMany([
        makePatient(patientA, tenantA, 'patient@example.test'),
        makePatient(patientB, tenantB, 'patient@example.test', '+966501234568'),
      ]);
  });

  afterAll(async () => {
    if (db) await db.dropDatabase();
    if (client) await client.close();
  });

  it('matches within one tenant, links only that record, and cannot replay the OTP claim', async () => {
    const candidates = await storage.findPortalCandidates(contextA, routeA, 'PATIENT@example.test');
    expect(candidates.map(({ id }) => id)).toEqual([patientA]);
    expect(await storage.findPortalCandidates(contextA, routeA, 'absent@example.test')).toEqual([]);

    const claim = makeClaim(operationA);
    await expect(
      storage.startPortalClaim(contextA, routeA, patientA, 'patient@example.test', claim),
    ).resolves.toEqual(claim);
    await expect(
      storage.verifyPortalClaim(contextA, routeA, patientA, operationA, claim.codeDigest, now),
    ).resolves.toBe('linked');
    await expect(storage.findPatientByPortalUser(contextA, routeA)).resolves.toMatchObject({
      id: patientA,
    });
    await expect(storage.findPatientByPortalUser(contextB, routeB)).resolves.toBeNull();
    await expect(
      storage.verifyPortalClaim(contextA, routeA, patientA, operationA, claim.codeDigest, now),
    ).resolves.toBe('already-linked');
  });

  it('expires old challenges and locks after five wrong code attempts', async () => {
    const expired = makeClaim(operationA, {
      expiresAt: new Date(now.getTime() - 1),
    });
    await db
      .collection('patients')
      .updateOne({ _id: patientA, _tenantId: tenantA }, { $set: { portalClaim: expired } });
    await expect(
      storage.verifyPortalClaim(contextA, routeA, patientA, operationA, 'b'.repeat(64), now),
    ).resolves.toBe('expired');
    await db
      .collection('patients')
      .updateOne({ _id: patientA, _tenantId: tenantA }, { $set: { portalClaim: null } });

    const claim = makeClaim(operationA);
    await storage.startPortalClaim(contextA, routeA, patientA, 'patient@example.test', claim);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(
        storage.verifyPortalClaim(contextA, routeA, patientA, operationA, 'b'.repeat(64), now),
      ).resolves.toBe(attempt === 5 ? 'locked' : 'invalid');
    }
    await expect(
      storage.verifyPortalClaim(contextA, routeA, patientA, operationA, 'b'.repeat(64), now),
    ).resolves.toBe('locked');
    const stored = await db.collection('patients').findOne({ _id: patientA, _tenantId: tenantA });
    expect(stored?.portalClaim.attempts).toBe(5);
    expect(stored?.portalAccountUserId).toBeNull();
  });

  it('clears both the linked account and pending claim when email or phone changes', async () => {
    const link = async () => {
      const claim = makeClaim(operationA);
      await storage.startPortalClaim(contextA, routeA, patientA, 'patient@example.test', claim);
      await storage.verifyPortalClaim(
        contextA,
        routeA,
        patientA,
        operationA,
        claim.codeDigest,
        now,
      );
      await expect(storage.findPatientByPortalUser(contextA, routeA)).resolves.toMatchObject({
        id: patientA,
      });
    };

    await link();
    await storage.update(tenantContextA, routeA, patientA, {
      email: 'updated@example.test',
    });
    await expect(storage.findPatientByPortalUser(contextA, routeA)).resolves.toBeNull();
    let document = await db.collection('patients').findOne({ _id: patientA, _tenantId: tenantA });
    expect(document).not.toHaveProperty('portalAccountUserId');
    expect(document).not.toHaveProperty('portalClaim');

    await storage.update(tenantContextA, routeA, patientA, {
      email: 'patient@example.test',
    });
    await link();
    await storage.update(tenantContextA, routeA, patientA, {
      phone: '+966501234569',
    });
    await expect(storage.findPatientByPortalUser(contextA, routeA)).resolves.toBeNull();
    document = await db.collection('patients').findOne({ _id: patientA, _tenantId: tenantA });
    expect(document).not.toHaveProperty('portalAccountUserId');
    expect(document).not.toHaveProperty('portalClaim');
  });
});
