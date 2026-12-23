import { Inject, Injectable } from '@nestjs/common';
import type { Collection, Document, Filter, IndexDescription, IndexSpecification } from 'mongodb';
import { randomUUID } from 'node:crypto';
import type {
  AppointmentListFilter,
  AppointmentListResult,
  AppointmentBusyInterval,
  AppointmentRecord,
} from './appointment.model';
import type {
  ClinicOperationalResource,
  ClinicOperationalResourceStatus,
  ClinicOperationalResourceType,
  OperationalResourceListFilter,
  ReceptionQueueFilter,
} from './clinic-reception.model';
import { AppointmentReceptionStatus as ReceptionStatus } from './clinic-reception.model';
import type { AppointmentMutationPatch, AppointmentStorage } from './tenant-appointment.storage';
import type {
  AppointmentSchedulingLock,
  LockedAppointmentStorage,
} from './tenant-appointment.storage';
import {
  TenantContextInvalidError,
  isWellFormedTrustedPublicClinicWebsiteContext,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type {
  TrustedPublicClinicWebsiteContext,
  TrustedTenantContext,
  TrustedTenantStorageContext,
} from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
  toTenantStorageError,
} from './tenant-storage.errors';
import {
  AppointmentScheduleLockConflictError,
  OperationalResourceNameConflictError,
} from './appointment.errors';
import { TenantMongoClientManager } from './tenant-mongo-client.manager';
import { TENANT_STORAGE_TARGET_RESOLVER } from './tenant-storage.registry.contract';
import type {
  TenantStorageTargetRecord,
  TenantStorageTargetResolver,
} from './tenant-storage.registry.contract';

const APPOINTMENT_COLLECTION_NAME = 'appointments';
const PATIENT_COLLECTION_NAME = 'patients';
const SCHEDULE_LOCK_COLLECTION_NAME = 'appointment_schedule_locks';
const CLINIC_RESOURCE_COLLECTION_NAME = 'clinic_operational_resources';

const REQUIRED_APPOINTMENT_INDEXES: ReadonlyArray<{
  name: string;
  key: IndexSpecification;
}> = [
  {
    name: 'tenant_appointment_schedule_overlap_idx',
    key: { _tenantId: 1, doctorId: 1, status: 1, startsAt: 1, endsAt: 1 },
  },
  {
    name: 'tenant_appointment_starts_idx',
    key: { _tenantId: 1, startsAt: 1, _id: 1 },
  },
  {
    name: 'tenant_appointment_status_starts_idx',
    key: { _tenantId: 1, status: 1, startsAt: 1, _id: 1 },
  },
  {
    name: 'tenant_appointment_facility_starts_idx',
    key: { _tenantId: 1, facilityId: 1, startsAt: 1, _id: 1 },
  },
  {
    name: 'tenant_appointment_branch_starts_idx',
    key: { _tenantId: 1, branchId: 1, startsAt: 1, _id: 1 },
  },
  {
    name: 'tenant_appointment_patient_starts_idx',
    key: { _tenantId: 1, patientId: 1, startsAt: 1, _id: 1 },
  },
  {
    name: 'tenant_appointment_service_starts_idx',
    key: { _tenantId: 1, serviceId: 1, startsAt: 1, _id: 1 },
  },
];

const REQUIRED_SCHEDULE_LOCK_INDEX = {
  name: 'tenant_appointment_schedule_lock_unique',
  key: { _tenantId: 1, resourceType: 1, resourceId: 1 },
} satisfies { name: string; key: IndexSpecification };

const REQUIRED_RECEPTION_INDEXES: ReadonlyArray<{
  name: string;
  key: IndexSpecification;
}> = [
  {
    name: 'tenant_appointment_reception_queue_idx',
    key: { _tenantId: 1, facilityId: 1, branchId: 1, 'reception.checkedInAt': 1, _id: 1 },
  },
  {
    name: 'tenant_appointment_resource_overlap_idx',
    key: {
      _tenantId: 1,
      'reception.resourceId': 1,
      'reception.status': 1,
      startsAt: 1,
      endsAt: 1,
    },
  },
];

const REQUIRED_CLINIC_RESOURCE_INDEXES: ReadonlyArray<{
  name: string;
  key: IndexSpecification;
  unique: boolean;
}> = [
  {
    name: 'tenant_clinic_resource_location_status_idx',
    key: { _tenantId: 1, facilityId: 1, branchId: 1, status: 1, name: 1 },
    unique: false,
  },
  {
    name: 'tenant_clinic_resource_name_unique',
    key: { _tenantId: 1, facilityId: 1, branchId: 1, nameKey: 1 },
    unique: true,
  },
];

interface AppointmentMongoDocument extends Document, Omit<AppointmentRecord, 'id'> {
  _id: string;
  _tenantId: string;
}

interface ClinicOperationalResourceMongoDocument extends Document {
  _id: string;
  _tenantId: string;
  facilityId: string;
  branchId: string | null;
  name: string;
  nameKey: string;
  type: ClinicOperationalResourceType;
  status: ClinicOperationalResourceStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
}

interface ScheduleLockMongoDocument extends Document {
  _tenantId: string;
  resourceType: AppointmentSchedulingLock['resourceType'];
  resourceId: string;
  ownerToken: string;
  acquiredAt: Date;
}

@Injectable()
export class MongoTenantAppointmentStorage implements AppointmentStorage {
  constructor(
    @Inject(TENANT_STORAGE_TARGET_RESOLVER)
    private readonly targetResolver: TenantStorageTargetResolver,
    private readonly clients: TenantMongoClientManager,
  ) {}

  async create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: AppointmentRecord,
  ): Promise<AppointmentRecord> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    const document = toMongoDocument(context.tenantId, record);
    try {
      await collection.insertOne(document);
      return toAppointmentRecord(document);
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: AppointmentListFilter,
  ): Promise<AppointmentListResult> {
    const collection = await this.getCollection(context, route);
    const baseQuery = this.buildListFilter(context.tenantId, filter);
    try {
      if (filter.search && !isUuid(filter.search) && filter.searchPatientRecords) {
        const escapedSearch = new RegExp(escapeRegex(filter.search), 'i');
        const patientSearchPipeline: Document[] = [
          { $match: baseQuery },
          {
            $lookup: {
              from: PATIENT_COLLECTION_NAME,
              let: { patientId: '$patientId', tenantId: '$_tenantId' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$_id', '$$patientId'] },
                        { $eq: ['$_tenantId', '$$tenantId'] },
                      ],
                    },
                  },
                },
                {
                  $project: {
                    patientNumber: 1,
                    firstName: 1,
                    middleName: 1,
                    lastName: 1,
                    preferredName: 1,
                    phone: 1,
                    email: 1,
                    searchName: {
                      $trim: {
                        input: {
                          $concat: [
                            { $ifNull: ['$preferredName', '$firstName'] },
                            ' ',
                            { $ifNull: ['$middleName', ''] },
                            ' ',
                            { $ifNull: ['$lastName', ''] },
                          ],
                        },
                      },
                    },
                  },
                },
              ],
              as: '_patientSearch',
            },
          },
          {
            $match: {
              $or: [
                { '_patientSearch.patientNumber': escapedSearch },
                { '_patientSearch.firstName': escapedSearch },
                { '_patientSearch.middleName': escapedSearch },
                { '_patientSearch.lastName': escapedSearch },
                { '_patientSearch.preferredName': escapedSearch },
                { '_patientSearch.searchName': escapedSearch },
                { '_patientSearch.phone': escapedSearch },
                { '_patientSearch.email': escapedSearch },
              ],
            },
          },
          { $sort: { startsAt: 1, _id: 1 } },
          {
            $facet: {
              items: [
                { $skip: filter.offset },
                { $limit: filter.limit },
                { $unset: '_patientSearch' },
              ],
              count: [{ $count: 'value' }],
            },
          },
        ];
        const [result] = await collection
          .aggregate<{
            items: AppointmentMongoDocument[];
            count: Array<{ value: number }>;
          }>(patientSearchPipeline)
          .toArray();
        const items = (result?.items ?? []).map(toAppointmentRecord);
        const total = result?.count[0]?.value ?? 0;
        return {
          items,
          limit: filter.limit,
          offset: filter.offset,
          total,
          hasNext: filter.offset + items.length < total,
        };
      }
      if (filter.search && !isUuid(filter.search)) {
        return {
          items: [],
          limit: filter.limit,
          offset: filter.offset,
          total: 0,
          hasNext: false,
        };
      }

      const query = this.withAppointmentIdSearch(baseQuery, filter);
      const [documents, total] = await Promise.all([
        collection
          .find(query)
          .sort({ startsAt: 1, _id: 1 })
          .skip(filter.offset)
          .limit(filter.limit)
          .toArray(),
        collection.countDocuments(query),
      ]);
      const items = documents.map(toAppointmentRecord);
      return {
        items,
        limit: filter.limit,
        offset: filter.offset,
        total,
        hasNext: filter.offset + items.length < total,
      };
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async listReceptionQueue(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: ReceptionQueueFilter,
  ): Promise<AppointmentListResult> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    await this.assertRequiredReceptionIndexes(collection);
    const query = buildReceptionQueueFilter(context.tenantId, filter);
    try {
      const [documents, total] = await Promise.all([
        collection
          .find(query)
          .sort({ 'reception.checkedInAt': 1, _id: 1 })
          .skip(filter.offset)
          .limit(filter.limit)
          .toArray(),
        collection.countDocuments(query),
      ]);
      const items = documents.map(toAppointmentRecord);
      return {
        items,
        limit: filter.limit,
        offset: filter.offset,
        total,
        hasNext: filter.offset + items.length < total,
      };
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async listOperationalResources(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: OperationalResourceListFilter,
  ): Promise<ClinicOperationalResource[]> {
    const collection = await this.getResourceCollection(context, route);
    await this.assertRequiredResourceIndexes(collection);
    const query = buildOperationalResourceFilter(context.tenantId, filter);
    try {
      const documents = await collection.find(query).sort({ name: 1, _id: 1 }).limit(200).toArray();
      return documents.map(toOperationalResource);
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async findOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicOperationalResource | null> {
    const collection = await this.getResourceCollection(context, route);
    await this.assertRequiredResourceIndexes(collection);
    try {
      const document = await collection.findOne({ _tenantId: context.tenantId, _id: id });
      return document ? toOperationalResource(document) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async createOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    resource: ClinicOperationalResource,
  ): Promise<ClinicOperationalResource> {
    const collection = await this.getResourceCollection(context, route);
    await this.assertRequiredResourceIndexes(collection);
    const document = toOperationalResourceDocument(context.tenantId, resource);
    try {
      await collection.insertOne(document);
      return toOperationalResource(document);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new OperationalResourceNameConflictError();
      throw new TenantStorageUnavailableError();
    }
  }

  async updateOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    patch: Partial<Pick<ClinicOperationalResource, 'name' | 'status' | 'updatedAt' | 'updatedBy'>>,
  ): Promise<ClinicOperationalResource | null> {
    const collection = await this.getResourceCollection(context, route);
    await this.assertRequiredResourceIndexes(collection);
    const update = {
      ...patch,
      ...(patch.name === undefined ? {} : { nameKey: normalizeResourceName(patch.name) }),
    };
    try {
      const result = await collection.updateOne(
        { _tenantId: context.tenantId, _id: id, version: expectedVersion },
        { $set: { ...update, version: expectedVersion + 1 } },
      );
      if (result.matchedCount !== 1) return null;
      const document = await collection.findOne({ _tenantId: context.tenantId, _id: id });
      return document ? toOperationalResource(document) : null;
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new OperationalResourceNameConflictError();
      throw new TenantStorageUnavailableError();
    }
  }

  async hasOperationalResourceOverlap(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: {
      resourceId: string;
      startsAt?: Date;
      endsAt?: Date;
      excludeAppointmentId?: string;
    },
  ): Promise<boolean> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    await this.assertRequiredReceptionIndexes(collection);
    try {
      const existing = await collection.findOne(
        {
          _tenantId: context.tenantId,
          status: 'SCHEDULED',
          'reception.resourceId': input.resourceId,
          'reception.status': {
            $in: [ReceptionStatus.WAITING, ReceptionStatus.CALLED, ReceptionStatus.IN_ROOM],
          },
          ...(input.startsAt && input.endsAt
            ? { startsAt: { $lt: input.endsAt }, endsAt: { $gt: input.startsAt } }
            : {}),
          ...(input.excludeAppointmentId ? { _id: { $ne: input.excludeAppointmentId } } : {}),
        },
        { projection: { _id: 1 } },
      );
      return existing !== null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async findById(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<AppointmentRecord | null> {
    const collection = await this.getCollection(context, route);
    try {
      const document = await collection.findOne({ _tenantId: context.tenantId, _id: id });
      return document ? toAppointmentRecord(document) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async hasProviderOverlap(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: { doctorId: string; startsAt: Date; endsAt: Date; excludeId?: string },
  ): Promise<boolean> {
    const collection = await this.getCollection(context, route);
    try {
      const existing = await collection.findOne(
        {
          _tenantId: context.tenantId,
          doctorId: input.doctorId,
          status: 'SCHEDULED',
          startsAt: { $lt: input.endsAt },
          endsAt: { $gt: input.startsAt },
          ...(input.excludeId ? { _id: { $ne: input.excludeId } } : {}),
        },
        { projection: { _id: 1 } },
      );
      return existing !== null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async listPublicBusyIntervals(
    context: TrustedPublicClinicWebsiteContext,
    route: TenantStorageRoute,
    input: { doctorIds: readonly string[]; from: Date; to: Date },
  ): Promise<AppointmentBusyInterval[]> {
    if (!isWellFormedTrustedPublicClinicWebsiteContext(context)) {
      throw new TenantContextInvalidError();
    }
    const database = await this.getDatabase(context, route);
    const collection = database.collection<AppointmentMongoDocument>(APPOINTMENT_COLLECTION_NAME);
    await this.assertRequiredIndexes(collection);
    try {
      const rows = await collection
        .find(
          {
            _tenantId: context.tenantId,
            doctorId: { $in: [...input.doctorIds] },
            status: 'SCHEDULED',
            startsAt: { $lt: input.to },
            endsAt: { $gt: input.from },
          },
          { projection: { doctorId: 1, startsAt: 1, endsAt: 1 } },
        )
        .limit(5001)
        .toArray();
      if (rows.length > 5000) throw new TenantStorageUnavailableError();
      return rows.map((row) => ({
        doctorId: row.doctorId,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
      }));
    } catch (error) {
      if (error instanceof TenantStorageUnavailableError) throw error;
      throw new TenantStorageUnavailableError();
    }
  }

  async update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    patch: AppointmentMutationPatch,
  ): Promise<AppointmentRecord | null> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    try {
      const result = await collection.updateOne(
        {
          _tenantId: context.tenantId,
          _id: id,
          version: expectedVersion,
        },
        {
          $set: { ...patch, version: expectedVersion + 1 },
        },
      );
      if (result.matchedCount !== 1) return null;
      const document = await collection.findOne({ _tenantId: context.tenantId, _id: id });
      return document ? toAppointmentRecord(document) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async withSchedulingLocks<T>(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    locks: AppointmentSchedulingLock[],
    operation: (storage: LockedAppointmentStorage) => Promise<T>,
  ): Promise<T> {
    const database = await this.getDatabase(context, route);
    const appointments = database.collection<AppointmentMongoDocument>(APPOINTMENT_COLLECTION_NAME);
    const lockCollection = database.collection<ScheduleLockMongoDocument>(
      SCHEDULE_LOCK_COLLECTION_NAME,
    );
    await this.assertRequiredIndexes(appointments);
    await this.assertRequiredScheduleLockIndex(lockCollection);
    const lockKeys = normalizeLocks(locks);
    const acquired: Array<{
      resourceType: AppointmentSchedulingLock['resourceType'];
      resourceId: string;
      ownerToken: string;
    }> = [];
    try {
      for (const lock of lockKeys) {
        const ownerToken = randomUUID();
        // Track the owner before sending the write: a write-concern/network
        // error can arrive after MongoDB has persisted the lock.
        acquired.push({ ...lock, ownerToken });
        try {
          await lockCollection.insertOne({
            _tenantId: context.tenantId,
            resourceType: lock.resourceType,
            resourceId: lock.resourceId,
            ownerToken,
            acquiredAt: new Date(),
          });
        } catch (error) {
          if (isDuplicateKeyError(error)) {
            // This insert is known not to have acquired the lock; do not try
            // to release a token owned by another operation.
            acquired.pop();
            throw new AppointmentScheduleLockConflictError();
          }
          throw error;
        }
      }
    } catch (error) {
      const releaseFailed = await this.releaseScheduleLocks(
        context.tenantId,
        lockCollection,
        acquired,
      );
      if (releaseFailed) throw new TenantStorageUnavailableError();
      if (error instanceof AppointmentScheduleLockConflictError) throw error;
      throw new TenantStorageUnavailableError();
    }

    const lockedStorage: LockedAppointmentStorage = {
      create: async (record) => {
        try {
          const document = toMongoDocument(context.tenantId, record);
          await appointments.insertOne(document);
          return toAppointmentRecord(document);
        } catch {
          throw new TenantStorageUnavailableError();
        }
      },
      findById: async (id) => {
        try {
          const document = await appointments.findOne({ _tenantId: context.tenantId, _id: id });
          return document ? toAppointmentRecord(document) : null;
        } catch {
          throw new TenantStorageUnavailableError();
        }
      },
      hasProviderOverlap: async (input) => {
        try {
          const existing = await appointments.findOne(
            {
              _tenantId: context.tenantId,
              doctorId: input.doctorId,
              status: 'SCHEDULED',
              startsAt: { $lt: input.endsAt },
              endsAt: { $gt: input.startsAt },
              ...(input.excludeId ? { _id: { $ne: input.excludeId } } : {}),
            },
            { projection: { _id: 1 } },
          );
          return existing !== null;
        } catch {
          throw new TenantStorageUnavailableError();
        }
      },
      update: async (id, expectedVersion, patch) => {
        try {
          const result = await appointments.updateOne(
            {
              _tenantId: context.tenantId,
              _id: id,
              version: expectedVersion,
            },
            { $set: { ...patch, version: expectedVersion + 1 } },
          );
          if (result.matchedCount !== 1) return null;
          const document = await appointments.findOne({ _tenantId: context.tenantId, _id: id });
          return document ? toAppointmentRecord(document) : null;
        } catch {
          throw new TenantStorageUnavailableError();
        }
      },
    };

    let result!: T;
    let operationFailed = false;
    let operationError: unknown;
    try {
      result = await operation(lockedStorage);
    } catch (error) {
      operationFailed = true;
      operationError = error;
    }

    const releaseFailed = await this.releaseScheduleLocks(
      context.tenantId,
      lockCollection,
      acquired,
    );
    if (releaseFailed) throw new TenantStorageUnavailableError();
    if (operationFailed) throw operationError;
    return result;
  }

  async ensureIndexesForTarget(target: TenantStorageTargetRecord): Promise<void> {
    let failureStage = 'appointment_database_access';
    try {
      const database = await this.clients.getDatabase(target);
      const collection = database.collection<AppointmentMongoDocument>(APPOINTMENT_COLLECTION_NAME);
      failureStage = 'appointment_indexes_create';
      for (const index of REQUIRED_APPOINTMENT_INDEXES) {
        await collection.createIndex(index.key, { name: index.name });
      }
      failureStage = 'reception_indexes_create';
      for (const index of REQUIRED_RECEPTION_INDEXES) {
        await collection.createIndex(index.key, { name: index.name });
      }
      failureStage = 'appointment_indexes_verify';
      const indexes = await collection.indexes();
      if (!hasRequiredIndexes(indexes)) {
        throw new TenantStorageUnavailableError({
          stage: failureStage,
          errorType: 'AppointmentIndexesMissing',
        });
      }
      if (!hasRequiredReceptionIndexes(indexes)) {
        throw new TenantStorageUnavailableError({
          stage: 'reception_indexes_verify',
          errorType: 'ReceptionIndexesMissing',
        });
      }
      const lockCollection = database.collection<ScheduleLockMongoDocument>(
        SCHEDULE_LOCK_COLLECTION_NAME,
      );
      failureStage = 'schedule_lock_index_create';
      await lockCollection.createIndex(REQUIRED_SCHEDULE_LOCK_INDEX.key, {
        name: REQUIRED_SCHEDULE_LOCK_INDEX.name,
        unique: true,
      });
      if (!(await this.hasRequiredScheduleLockIndex(lockCollection))) {
        throw new TenantStorageUnavailableError({
          stage: 'schedule_lock_index_verify',
          errorType: 'ScheduleLockIndexMismatch',
        });
      }
      const resourceCollection = database.collection<ClinicOperationalResourceMongoDocument>(
        CLINIC_RESOURCE_COLLECTION_NAME,
      );
      failureStage = 'clinic_resource_indexes_create';
      for (const index of REQUIRED_CLINIC_RESOURCE_INDEXES) {
        await resourceCollection.createIndex(index.key, {
          name: index.name,
          unique: index.unique,
        });
      }
      failureStage = 'clinic_resource_indexes_verify';
      const resourceIndexes = await resourceCollection.indexes();
      if (!hasRequiredResourceIndexes(resourceIndexes)) {
        throw new TenantStorageUnavailableError({
          stage: failureStage,
          errorType: 'ClinicResourceIndexesMissing',
        });
      }
    } catch (error) {
      throw toTenantStorageError(error, failureStage);
    }
  }

  private async assertRequiredIndexes(
    collection: Collection<AppointmentMongoDocument>,
  ): Promise<void> {
    let indexes: IndexDescription[];
    try {
      indexes = await collection.indexes();
    } catch {
      throw new TenantStorageUnavailableError();
    }
    if (!hasRequiredIndexes(indexes)) throw new TenantStorageUnavailableError();
  }

  private async assertRequiredReceptionIndexes(
    collection: Collection<AppointmentMongoDocument>,
  ): Promise<void> {
    let indexes: IndexDescription[];
    try {
      indexes = await collection.indexes();
    } catch {
      throw new TenantStorageUnavailableError();
    }
    if (!hasRequiredReceptionIndexes(indexes)) throw new TenantStorageUnavailableError();
  }

  private async assertRequiredResourceIndexes(
    collection: Collection<ClinicOperationalResourceMongoDocument>,
  ): Promise<void> {
    let indexes: IndexDescription[];
    try {
      indexes = await collection.indexes();
    } catch {
      throw new TenantStorageUnavailableError();
    }
    if (!hasRequiredResourceIndexes(indexes)) throw new TenantStorageUnavailableError();
  }

  private async assertRequiredScheduleLockIndex(
    collection: Collection<ScheduleLockMongoDocument>,
  ): Promise<void> {
    if (!(await this.hasRequiredScheduleLockIndex(collection))) {
      throw new TenantStorageUnavailableError();
    }
  }

  private async hasRequiredScheduleLockIndex(
    collection: Collection<ScheduleLockMongoDocument>,
  ): Promise<boolean> {
    let indexes: IndexDescription[];
    try {
      indexes = await collection.indexes();
    } catch (error) {
      throw toTenantStorageError(error, 'schedule_lock_index_read');
    }
    return indexes.some(
      (existing) =>
        existing.name === REQUIRED_SCHEDULE_LOCK_INDEX.name &&
        existing.unique === true &&
        existing.partialFilterExpression === undefined &&
        sameIndexKey(existing.key, REQUIRED_SCHEDULE_LOCK_INDEX.key),
    );
  }

  private async releaseScheduleLocks(
    tenantId: string,
    collection: Collection<ScheduleLockMongoDocument>,
    locks: Array<{
      resourceType: AppointmentSchedulingLock['resourceType'];
      resourceId: string;
      ownerToken: string;
    }>,
  ): Promise<boolean> {
    let failed = false;
    for (const lock of [...locks].reverse()) {
      try {
        const result = await collection.deleteOne({
          _tenantId: tenantId,
          resourceType: lock.resourceType,
          resourceId: lock.resourceId,
          ownerToken: lock.ownerToken,
        });
        if (result.deletedCount !== 1) failed = true;
      } catch {
        failed = true;
      }
    }
    return failed;
  }

  private async getCollection(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<Collection<AppointmentMongoDocument>> {
    const database = await this.getDatabase(context, route);
    return database.collection<AppointmentMongoDocument>(APPOINTMENT_COLLECTION_NAME);
  }

  private async getResourceCollection(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<Collection<ClinicOperationalResourceMongoDocument>> {
    const database = await this.getDatabase(context, route);
    return database.collection<ClinicOperationalResourceMongoDocument>(
      CLINIC_RESOURCE_COLLECTION_NAME,
    );
  }

  private async getDatabase(
    context: TrustedTenantStorageContext,
    route: TenantStorageRoute,
  ): Promise<NonNullable<Awaited<ReturnType<TenantMongoClientManager['getDatabase']>>>> {
    if (
      !context ||
      (!isWellFormedTrustedTenantContext(context) &&
        !isWellFormedTrustedPublicClinicWebsiteContext(context))
    ) {
      throw new TenantContextInvalidError();
    }
    if (!route || !Array.isArray(route.placements) || route.placements.length === 0) {
      throw new TenantStorageNotConfiguredError();
    }
    if (route.placements.length !== 1) throw new TenantStorageUnavailableError();

    const placement = route.placements[0];
    if (!placement || typeof placement.placementId !== 'string') {
      throw new TenantStorageUnavailableError();
    }

    const target = await this.targetResolver.findActivePrimaryTarget(
      context,
      placement.placementId,
    );
    if (!target) throw new TenantStorageNotConfiguredError();
    if (
      target.tenantId.toLowerCase() !== context.tenantId.toLowerCase() ||
      target.status !== 'ACTIVE' ||
      !target.isPrimary
    ) {
      throw new TenantStorageUnavailableError();
    }

    return this.clients.getDatabase(target);
  }

  private buildListFilter(
    tenantId: string,
    filter: AppointmentListFilter,
  ): Filter<AppointmentMongoDocument> {
    const clauses: Filter<AppointmentMongoDocument>[] = [{ _tenantId: tenantId }];
    if (filter.status) clauses.push({ status: filter.status });
    if (filter.doctorId) clauses.push({ doctorId: filter.doctorId });
    if (filter.facilityId) clauses.push({ facilityId: filter.facilityId });
    if (filter.branchId) clauses.push({ branchId: filter.branchId });
    if (filter.patientId) clauses.push({ patientId: filter.patientId });
    if (filter.serviceId) clauses.push({ serviceId: filter.serviceId });
    if (filter.from || filter.to) {
      clauses.push({
        ...(filter.from ? { endsAt: { $gt: filter.from } } : {}),
        ...(filter.to ? { startsAt: { $lt: filter.to } } : {}),
      });
    }
    if (!filter.accessScope.unrestricted) {
      const allowedLocations: Filter<AppointmentMongoDocument>[] = [];
      if (filter.accessScope.facilityIds.length > 0) {
        allowedLocations.push({ facilityId: { $in: [...filter.accessScope.facilityIds] } });
      }
      if (filter.accessScope.branchIds.length > 0) {
        allowedLocations.push({ branchId: { $in: [...filter.accessScope.branchIds] } });
      }
      clauses.push(
        allowedLocations.length > 0 ? { $or: allowedLocations } : { _id: { $exists: false } },
      );
    }
    return clauses.length === 1 ? clauses[0] : { $and: clauses };
  }

  private withAppointmentIdSearch(
    baseQuery: Filter<AppointmentMongoDocument>,
    filter: AppointmentListFilter,
  ): Filter<AppointmentMongoDocument> {
    if (!filter.search || !isUuid(filter.search)) return baseQuery;
    const id = filter.search.toLowerCase();
    const searchableIds: Filter<AppointmentMongoDocument>[] = [
      { _id: id },
      { doctorId: id },
      { facilityId: id },
      { branchId: id },
      { serviceId: id },
      ...(filter.searchPatientRecords ? [{ patientId: id }] : []),
    ];
    return { $and: [baseQuery, { $or: searchableIds }] };
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function hasRequiredIndexes(indexes: IndexDescription[]): boolean {
  return REQUIRED_APPOINTMENT_INDEXES.every((required) =>
    indexes.some(
      (existing) =>
        existing.name === required.name &&
        existing.unique !== true &&
        existing.partialFilterExpression === undefined &&
        sameIndexKey(existing.key, required.key),
    ),
  );
}

function hasRequiredReceptionIndexes(indexes: IndexDescription[]): boolean {
  return REQUIRED_RECEPTION_INDEXES.every((required) =>
    indexes.some(
      (existing) =>
        existing.name === required.name &&
        existing.unique !== true &&
        existing.partialFilterExpression === undefined &&
        sameIndexKey(existing.key, required.key),
    ),
  );
}

function hasRequiredResourceIndexes(indexes: IndexDescription[]): boolean {
  return REQUIRED_CLINIC_RESOURCE_INDEXES.every((required) =>
    indexes.some(
      (existing) =>
        existing.name === required.name &&
        Boolean(existing.unique) === required.unique &&
        existing.partialFilterExpression === undefined &&
        sameIndexKey(existing.key, required.key),
    ),
  );
}

function buildReceptionQueueFilter(
  tenantId: string,
  filter: ReceptionQueueFilter,
): Filter<AppointmentMongoDocument> {
  const clauses: Filter<AppointmentMongoDocument>[] = [
    { _tenantId: tenantId },
    { facilityId: filter.facilityId },
    { status: 'SCHEDULED' },
    {
      'reception.status': {
        $in: Object.values(ReceptionStatus),
      },
    },
    { startsAt: { $lt: filter.to } },
    { endsAt: { $gt: filter.from } },
  ];
  if (filter.branchId) clauses.push({ branchId: filter.branchId });
  if (
    !filter.accessScope.unrestricted &&
    !filter.accessScope.facilityIds.includes(filter.facilityId)
  ) {
    const allowedBranches = filter.accessScope.branchIds;
    clauses.push(
      allowedBranches.length > 0
        ? { branchId: { $in: [...allowedBranches] } }
        : { _id: { $exists: false } },
    );
  }
  return { $and: clauses };
}

function buildOperationalResourceFilter(
  tenantId: string,
  filter: OperationalResourceListFilter,
): Filter<ClinicOperationalResourceMongoDocument> {
  const clauses: Filter<ClinicOperationalResourceMongoDocument>[] = [
    { _tenantId: tenantId },
    { facilityId: filter.facilityId },
  ];
  if (filter.branchId) {
    clauses.push({ $or: [{ branchId: null }, { branchId: filter.branchId }] });
  }
  if (
    !filter.accessScope.unrestricted &&
    !filter.accessScope.facilityIds.includes(filter.facilityId)
  ) {
    const allowedBranches = filter.accessScope.branchIds.filter(
      (branchId) => !filter.branchId || branchId === filter.branchId,
    );
    clauses.push(
      allowedBranches.length > 0
        ? { branchId: { $in: [...allowedBranches] } }
        : { _id: { $exists: false } },
    );
  }
  return { $and: clauses };
}

function sameIndexKey(left: IndexSpecification, right: IndexSpecification): boolean {
  const leftEntries = Object.entries(left);
  const rightEntries = Object.entries(right);
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(([key, value], index) => {
      const [rightKey, rightValue] = rightEntries[index];
      return key === rightKey && value === rightValue;
    })
  );
}

function normalizeLocks(locks: AppointmentSchedulingLock[]): AppointmentSchedulingLock[] {
  const unique = new Map<string, AppointmentSchedulingLock>();
  for (const lock of locks) {
    if (
      !lock ||
      !['DOCTOR', 'FACILITY', 'IDEMPOTENCY', 'OPERATIONAL_RESOURCE'].includes(lock.resourceType) ||
      typeof lock.resourceId !== 'string' ||
      lock.resourceId.length === 0
    ) {
      throw new TenantContextInvalidError();
    }
    unique.set(`${lock.resourceType}:${lock.resourceId}`, lock);
  }
  return [...unique.values()].sort(
    (left, right) =>
      left.resourceType.localeCompare(right.resourceType) ||
      left.resourceId.localeCompare(right.resourceId),
  );
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function toMongoDocument(tenantId: string, record: AppointmentRecord): AppointmentMongoDocument {
  return {
    _id: record.id,
    _tenantId: tenantId,
    patientId: record.patientId,
    doctorId: record.doctorId,
    facilityId: record.facilityId,
    branchId: record.branchId,
    serviceId: record.serviceId,
    startsAt: new Date(record.startsAt),
    endsAt: new Date(record.endsAt),
    status: record.status,
    reason: record.reason,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    cancelledAt: record.cancelledAt ? new Date(record.cancelledAt) : null,
    cancelledBy: record.cancelledBy,
    version: record.version,
    reception: record.reception
      ? {
          ...record.reception,
          checkedInAt: new Date(record.reception.checkedInAt),
          updatedAt: new Date(record.reception.updatedAt),
        }
      : null,
  };
}

function toAppointmentRecord(document: AppointmentMongoDocument): AppointmentRecord {
  return {
    id: document._id,
    patientId: document.patientId,
    doctorId: document.doctorId,
    facilityId: document.facilityId,
    branchId: document.branchId,
    serviceId: document.serviceId,
    startsAt: new Date(document.startsAt),
    endsAt: new Date(document.endsAt),
    status: document.status,
    reason: document.reason,
    createdAt: new Date(document.createdAt),
    updatedAt: new Date(document.updatedAt),
    createdBy: document.createdBy,
    updatedBy: document.updatedBy,
    cancelledAt: document.cancelledAt ? new Date(document.cancelledAt) : null,
    cancelledBy: document.cancelledBy,
    version: document.version,
    reception: document.reception
      ? {
          ...document.reception,
          checkedInAt: new Date(document.reception.checkedInAt),
          updatedAt: new Date(document.reception.updatedAt),
        }
      : null,
  };
}

function normalizeResourceName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
}

function toOperationalResourceDocument(
  tenantId: string,
  resource: ClinicOperationalResource,
): ClinicOperationalResourceMongoDocument {
  return {
    _id: resource.id,
    _tenantId: tenantId,
    facilityId: resource.facilityId,
    branchId: resource.branchId,
    name: resource.name,
    nameKey: normalizeResourceName(resource.name),
    type: resource.type,
    status: resource.status,
    version: resource.version,
    createdAt: new Date(resource.createdAt),
    updatedAt: new Date(resource.updatedAt),
    createdBy: resource.createdBy,
    updatedBy: resource.updatedBy,
  };
}

function toOperationalResource(
  document: ClinicOperationalResourceMongoDocument,
): ClinicOperationalResource {
  return {
    id: document._id,
    facilityId: document.facilityId,
    branchId: document.branchId,
    name: document.name,
    type: document.type,
    status: document.status,
    version: document.version,
    createdAt: new Date(document.createdAt),
    updatedAt: new Date(document.updatedAt),
    createdBy: document.createdBy,
    updatedBy: document.updatedBy,
  };
}
