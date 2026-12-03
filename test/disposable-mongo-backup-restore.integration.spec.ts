import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BSON, MongoClient, type Db, type Document } from 'mongodb';
import {
  createRecoveryArtifact,
  readVerifiedRecoveryArtifact,
  recordRecoveryVerification,
} from '../src/recovery/disposable-recovery-artifact';

interface SnapshotIndex {
  name: string;
  key: Document;
  options: Document;
}

interface SnapshotCollection {
  name: string;
  indexes: SnapshotIndex[];
  documents: Document[];
}

interface MongoSnapshot {
  formatVersion: 1;
  collections: SnapshotCollection[];
}

const enabled = process.env.DISPOSABLE_MONGO_RECOVERY_TEST === '1';
const run = randomUUID().replaceAll('-', '').slice(0, 12);
const platformDatabaseName = `thanarah_recovery_platform_${run}`;
const tenantDatabaseName = `thanarah_recovery_tenant_${run}`;
const tenantA = 'synthetic-tenant-a';
const tenantB = 'synthetic-tenant-b';

let sourceClient: MongoClient | undefined;
let targetClient: MongoClient | undefined;
let artifactRoot: string | undefined;

function getLoopbackUri(variable: string): { uri: string; port: string } {
  const uri = process.env[variable];
  if (!uri) throw new Error(`${variable} is required for disposable recovery acceptance`);

  const parsed = new URL(uri);
  if (
    parsed.protocol !== 'mongodb:' ||
    parsed.hostname !== '127.0.0.1' ||
    !parsed.port ||
    parsed.username ||
    parsed.password ||
    parsed.searchParams.get('directConnection') !== 'true' ||
    parsed.pathname !== '/'
  ) {
    throw new Error(`${variable} must be a credential-free direct loopback MongoDB URI`);
  }
  return { uri, port: parsed.port };
}

function normaliseIndex(index: Document): SnapshotIndex {
  const excluded = new Set(['name', 'key', 'ns', 'v', 'background']);
  const options = Object.fromEntries(
    Object.entries(index).filter(([key]) => !excluded.has(key)),
  ) as Document;
  return { name: String(index.name), key: index.key as Document, options };
}

async function captureDatabase(database: Db): Promise<MongoSnapshot> {
  const definitions = await database.listCollections({}, { nameOnly: false }).toArray();
  const collections: SnapshotCollection[] = [];

  for (const definition of definitions.filter((entry) => entry.type === 'collection')) {
    const collection = database.collection(definition.name);
    const documents = await collection.find({}).sort({ _id: 1 }).toArray();
    const indexes = (await collection.indexes())
      .map(normaliseIndex)
      .sort((left, right) => left.name.localeCompare(right.name));
    collections.push({ name: definition.name, indexes, documents });
  }

  collections.sort((left, right) => left.name.localeCompare(right.name));
  return { formatVersion: 1, collections };
}

function encodeSnapshot(snapshot: MongoSnapshot): Buffer {
  return Buffer.from(BSON.EJSON.stringify(snapshot, { relaxed: false }), 'utf8');
}

function snapshotHash(snapshot: MongoSnapshot): string {
  return createHash('sha256').update(encodeSnapshot(snapshot)).digest('hex');
}

async function restoreDatabase(database: Db, payload: Buffer): Promise<void> {
  const snapshot = BSON.EJSON.parse(payload.toString('utf8'), { relaxed: false }) as MongoSnapshot;
  if (Number(snapshot.formatVersion) !== 1 || !Array.isArray(snapshot.collections)) {
    throw new Error('Unsupported disposable MongoDB snapshot format');
  }

  for (const entry of snapshot.collections) {
    if (!entry.name || !Array.isArray(entry.documents) || !Array.isArray(entry.indexes)) {
      throw new Error('Incomplete disposable MongoDB collection snapshot');
    }
    await database.createCollection(entry.name);
    const collection = database.collection(entry.name);
    if (entry.documents.length > 0) await collection.insertMany(entry.documents);
    for (const index of entry.indexes.filter((candidate) => candidate.name !== '_id_')) {
      const options = { ...index.options, name: index.name } as NonNullable<
        Parameters<typeof collection.createIndex>[1]
      >;
      await collection.createIndex(index.key, options);
    }
  }
}

async function withDatabaseCleanup(
  client: MongoClient | undefined,
  databaseNames: string[],
): Promise<void> {
  if (!client) return;
  for (const name of databaseNames) {
    await client
      .db(name)
      .dropDatabase()
      .catch(() => undefined);
  }
  await client.close();
}

const recoverySuite = describe.skipIf(!enabled);

recoverySuite('disposable MongoDB backup and restore acceptance', () => {
  beforeAll(async () => {
    const source = getLoopbackUri('DISPOSABLE_MONGO_RECOVERY_SOURCE_URI');
    const target = getLoopbackUri('DISPOSABLE_MONGO_RECOVERY_TARGET_URI');
    if (source.port === target.port) {
      throw new Error('Source and restore target must use separate local MongoDB processes');
    }

    sourceClient = new MongoClient(source.uri, { serverSelectionTimeoutMS: 5_000 });
    targetClient = new MongoClient(target.uri, { serverSelectionTimeoutMS: 5_000 });
    await Promise.all([sourceClient.connect(), targetClient.connect()]);
  }, 15_000);

  afterAll(async () => {
    await withDatabaseCleanup(sourceClient, [platformDatabaseName, tenantDatabaseName]);
    await withDatabaseCleanup(targetClient, [platformDatabaseName, tenantDatabaseName]);
    if (artifactRoot) await rm(artifactRoot, { recursive: true, force: true });
  });

  // prettier-ignore
  it(
    'restores separate platform and tenant databases with matching data, indexes, and tenant scope',
    async () => {
      if (!sourceClient || !targetClient) throw new Error('MongoDB test clients did not connect');

      const sourcePlatform = sourceClient.db(platformDatabaseName);
      const sourceTenant = sourceClient.db(tenantDatabaseName);
      const targetPlatform = targetClient.db(platformDatabaseName);
      const targetTenant = targetClient.db(tenantDatabaseName);

      await sourcePlatform.collection('tenant_registry').insertMany([
        { _id: 'registry-a', tenantId: tenantA, databaseName: tenantDatabaseName, state: 'ACTIVE' },
        { _id: 'registry-b', tenantId: tenantB, databaseName: tenantDatabaseName, state: 'ACTIVE' },
      ]);
      await sourcePlatform.collection('tenant_registry').createIndex(
        { tenantId: 1 },
        { name: 'tenant_registry_tenant_unique', unique: true },
      );
      await sourceTenant.collection('patients').insertMany([
        {
          _id: 'synthetic-patient-a',
          tenantId: tenantA,
          patientNumber: 'SYNTH-001',
          createdAt: new Date('2026-10-01T00:00:00.000Z'),
          synthetic: true,
        },
        {
          _id: 'synthetic-patient-b',
          tenantId: tenantB,
          patientNumber: 'SYNTH-001',
          createdAt: new Date('2026-10-02T00:00:00.000Z'),
          synthetic: true,
        },
      ]);
      await sourceTenant.collection('patients').createIndex(
        { tenantId: 1, patientNumber: 1 },
        { name: 'tenant_patient_number_unique', unique: true },
      );
      await sourceTenant.collection('patients').createIndex(
        { tenantId: 1, createdAt: -1 },
        { name: 'tenant_patient_recent' },
      );
      await sourceTenant.collection('appointments').insertMany([
        {
          _id: 'synthetic-appointment-a',
          tenantId: tenantA,
          patientId: 'synthetic-patient-a',
          status: 'REQUESTED',
          synthetic: true,
        },
        {
          _id: 'synthetic-appointment-b',
          tenantId: tenantB,
          patientId: 'synthetic-patient-b',
          status: 'REQUESTED',
          synthetic: true,
        },
      ]);
      await sourceTenant.collection('appointments').createIndex(
        { tenantId: 1, patientId: 1 },
        { name: 'tenant_appointment_patient' },
      );

      expect(await targetPlatform.listCollections().toArray()).toHaveLength(0);
      expect(await targetTenant.listCollections().toArray()).toHaveLength(0);

      const backupStartedAt = performance.now();
      const platformSnapshot = await captureDatabase(sourcePlatform);
      const tenantSnapshot = await captureDatabase(sourceTenant);
      const platformPayload = encodeSnapshot(platformSnapshot);
      const tenantPayload = encodeSnapshot(tenantSnapshot);
      const encryptionKey = randomBytes(32);
      const manifestSigningKey = randomBytes(32);
      artifactRoot = await mkdtemp(join(tmpdir(), 'thanarah-disposable-mongo-recovery-'));
      const capturedAt = new Date().toISOString();
      const created = await createRecoveryArtifact({
        rootDirectory: artifactRoot,
        encryptionKey,
        manifestSigningKey,
        operatorOwner: 'disposable-local-test',
        central: {
          source: {
            kind: 'central-mongodb',
            sourceIdentity: 'mongodb:synthetic-platform',
            capturedAt,
            databaseName: platformDatabaseName,
            result: 'captured',
          },
          payload: platformPayload,
        },
        tenants: [
          {
            source: {
              kind: 'tenant-mongodb',
              sourceIdentity: 'mongodb:synthetic-shared-clinic-store',
              capturedAt,
              tenantId: 'synthetic-shared-tenant-fixture',
              targetId: 'synthetic-local-target',
              connectionReference: 'disposable-loopback',
              databaseName: tenantDatabaseName,
              targetStatus: 'ACTIVE',
              isPrimary: true,
              result: 'captured',
            },
            payload: tenantPayload,
          },
        ],
      });
      const backupDurationMs = performance.now() - backupStartedAt;
      expect(created.manifest.state).toBe('complete');
      expect(created.manifest.verification).toBe('pending');

      const artifactPath = join(artifactRoot, `${created.backupId}.backup.enc`);
      const artifactBytes = await readFile(artifactPath);
      const corruptedBytes = Buffer.from(artifactBytes);
      corruptedBytes[corruptedBytes.length - 1] ^= 0xff;
      await writeFile(artifactPath, corruptedBytes);
      await expect(
        readVerifiedRecoveryArtifact(
          artifactRoot,
          created.backupId,
          encryptionKey,
          manifestSigningKey,
        ),
      ).rejects.toThrow('Recovery artifact integrity verification failed');
      await writeFile(artifactPath, artifactBytes);

      const restoreStartedAt = performance.now();
      const verified = await readVerifiedRecoveryArtifact(
        artifactRoot,
        created.backupId,
        encryptionKey,
        manifestSigningKey,
      );
      await restoreDatabase(targetPlatform, verified.payload.central);
      await restoreDatabase(targetTenant, verified.payload.tenants[0].payload);
      const restoredPlatformSnapshot = await captureDatabase(targetPlatform);
      const restoredTenantSnapshot = await captureDatabase(targetTenant);
      const restoreDurationMs = performance.now() - restoreStartedAt;

      expect(snapshotHash(restoredPlatformSnapshot)).toBe(snapshotHash(platformSnapshot));
      expect(snapshotHash(restoredTenantSnapshot)).toBe(snapshotHash(tenantSnapshot));

      const restoredPatients = targetTenant.collection('patients');
      await expect(restoredPatients.find({ tenantId: tenantA }).toArray()).resolves.toHaveLength(1);
      await expect(
        restoredPatients.find({ tenantId: tenantA, _id: 'synthetic-patient-b' }).toArray(),
      ).resolves.toHaveLength(0);
      await expect(
        restoredPatients.find({ tenantId: 'synthetic-tenant-not-present' }).toArray(),
      ).resolves.toHaveLength(0);

      const sourceAfterRestorePlatform = await captureDatabase(sourcePlatform);
      const sourceAfterRestoreTenant = await captureDatabase(sourceTenant);
      expect(snapshotHash(sourceAfterRestorePlatform)).toBe(snapshotHash(platformSnapshot));
      expect(snapshotHash(sourceAfterRestoreTenant)).toBe(snapshotHash(tenantSnapshot));

      const incomplete = await createRecoveryArtifact({
        rootDirectory: artifactRoot,
        encryptionKey,
        manifestSigningKey,
        operatorOwner: 'disposable-local-test',
        central: {
          source: {
            kind: 'central-mongodb',
            sourceIdentity: 'mongodb:synthetic-platform',
            capturedAt,
            databaseName: platformDatabaseName,
            result: 'captured',
          },
          payload: platformPayload,
        },
        tenants: [
          {
            source: {
              kind: 'tenant-mongodb',
              sourceIdentity: 'mongodb:synthetic-unavailable-target',
              capturedAt,
              targetId: 'synthetic-unavailable-target',
              databaseName: 'unavailable_synthetic_fixture',
              result: 'failed',
              failureCode: 'SOURCE_UNAVAILABLE',
            },
          },
        ],
      });
      expect(incomplete.manifest.state).toBe('partial');
      await expect(
        readVerifiedRecoveryArtifact(
          artifactRoot,
          incomplete.backupId,
          encryptionKey,
          manifestSigningKey,
        ),
      ).rejects.toThrow('Only complete recovery sets can be restored');

      const allIndexCount =
        [...platformSnapshot.collections, ...tenantSnapshot.collections].reduce(
          (count, collection) => count + collection.indexes.length,
          0,
        );
      const allDocumentCount =
        [...platformSnapshot.collections, ...tenantSnapshot.collections].reduce(
          (count, collection) => count + collection.documents.length,
          0,
        );
      const finalManifest = await recordRecoveryVerification(
        artifactRoot,
        created.backupId,
        manifestSigningKey,
        true,
        [
          `Restored ${allDocumentCount} synthetic documents across 2 databases`,
          `${allIndexCount} source index definitions matched the restore`,
          'Source database data and indexes remained unchanged after restore',
          'Tenant-filtered patient lookup returned only the matching synthetic record',
          `Measured locally: backup ${backupDurationMs.toFixed(2)} ms; restore ${restoreDurationMs.toFixed(2)} ms`,
        ],
      );
      expect(finalManifest.state).toBe('verified');
      expect(finalManifest.verification).toBe('passed');

      console.info(
        `DISPOSABLE_MONGO_RECOVERY_RESULT ${JSON.stringify({
          mongodbVersion: '7.0.17',
          topology: 'two loopback standalone processes',
          databasesRestored: 2,
          documentsRestored: allDocumentCount,
          indexDefinitionsCompared: allIndexCount,
          artifactBytes: created.manifest.artifact.bytes,
          backupDurationMs: Number(backupDurationMs.toFixed(2)),
          restoreDurationMs: Number(restoreDurationMs.toFixed(2)),
          damagedArtifactRejected: true,
          incompleteArtifactRejected: true,
          sourceUnchanged: true,
          tenantIsolationCompared: true,
        })}`,
      );
    },
    30_000,
  );
});
