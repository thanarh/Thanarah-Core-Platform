import { Inject, Injectable } from '@nestjs/common';
import type { Collection, Document, Filter, IndexSpecification } from 'mongodb';
import type { TrustedTenantContext } from './tenant-context.contract';
import {
  TenantContextInvalidError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
  toTenantStorageError,
} from './tenant-storage.errors';
import type {
  TenantStorageTargetRecord,
  TenantStorageTargetResolver,
} from './tenant-storage.registry.contract';
import { TENANT_STORAGE_TARGET_RESOLVER } from './tenant-storage.registry.contract';
import { TenantMongoClientManager } from './tenant-mongo-client.manager';
import type {
  TreatmentPlan,
  TreatmentPlanListFilter,
  TreatmentPlanListResult,
} from './treatment-plan.model';
import type { TreatmentPlanStorage } from './treatment-plan.storage';

const COLLECTION_NAME = 'clinic_treatment_plans';
const REQUIRED_INDEXES: ReadonlyArray<{
  name: string;
  key: IndexSpecification;
  unique?: boolean;
}> = [
  { name: 'tenant_treatment_plan_id_unique_idx', key: { _tenantId: 1, _id: 1 }, unique: true },
  {
    name: 'tenant_treatment_plan_patient_idx',
    key: { _tenantId: 1, patientId: 1, createdAt: -1, _id: -1 },
  },
  {
    name: 'tenant_treatment_plan_encounter_idx',
    key: { _tenantId: 1, encounterId: 1, createdAt: -1, _id: -1 },
  },
  {
    name: 'tenant_treatment_plan_status_idx',
    key: { _tenantId: 1, status: 1, updatedAt: -1, _id: -1 },
  },
  {
    name: 'tenant_treatment_plan_facility_idx',
    key: { _tenantId: 1, facilityId: 1, branchId: 1, createdAt: -1, _id: -1 },
  },
];

interface TreatmentPlanDocument extends Document, Omit<TreatmentPlan, 'id'> {
  _id: string;
  _tenantId: string;
}

@Injectable()
export class MongoTenantTreatmentPlanStorage implements TreatmentPlanStorage {
  constructor(
    @Inject(TENANT_STORAGE_TARGET_RESOLVER)
    private readonly targetResolver: TenantStorageTargetResolver,
    private readonly clients: TenantMongoClientManager,
  ) {}

  async create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    const document = toDocument(context.tenantId, record);
    try {
      await collection.insertOne(document);
      return fromDocument(document);
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: TreatmentPlanListFilter,
  ): Promise<TreatmentPlanListResult> {
    const collection = await this.getCollection(context, route);
    const query = buildFilter(context.tenantId, filter);
    try {
      const [documents, total] = await Promise.all([
        collection
          .find(query)
          .sort({ createdAt: -1, _id: -1 })
          .skip(filter.offset)
          .limit(filter.limit)
          .toArray(),
        collection.countDocuments(query),
      ]);
      const items = documents.map(fromDocument);
      return {
        items,
        total,
        limit: filter.limit,
        offset: filter.offset,
        hasNext: filter.offset + items.length < total,
      };
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async findById(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<TreatmentPlan | null> {
    const collection = await this.getCollection(context, route);
    try {
      const document = await collection.findOne({ _tenantId: context.tenantId, _id: id });
      return document ? fromDocument(document) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan | null> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    try {
      const replacement = toDocument(context.tenantId, record);
      const { _id: _ignoredId, _tenantId: _ignoredTenant, ...fields } = replacement;
      void [_ignoredId, _ignoredTenant];
      const result = await collection.findOneAndUpdate(
        { _tenantId: context.tenantId, _id: id, version: expectedVersion },
        { $set: fields },
        { returnDocument: 'after' },
      );
      return result ? fromDocument(result) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async ensureIndexesForTarget(target: TenantStorageTargetRecord): Promise<void> {
    try {
      const collection = (await this.clients.getDatabase(target)).collection<TreatmentPlanDocument>(
        COLLECTION_NAME,
      );
      for (const index of REQUIRED_INDEXES) {
        await collection.createIndex(index.key, {
          name: index.name,
          ...(index.unique ? { unique: true } : {}),
        });
      }
      await this.assertRequiredIndexes(collection);
    } catch (error) {
      throw toTenantStorageError(error, 'treatment_plan_indexes');
    }
  }

  private async assertRequiredIndexes(
    collection: Collection<TreatmentPlanDocument>,
  ): Promise<void> {
    try {
      const indexes = await collection.indexes();
      const valid = REQUIRED_INDEXES.every((required) =>
        indexes.some(
          (index) =>
            index.name === required.name &&
            JSON.stringify(index.key) === JSON.stringify(required.key) &&
            (!required.unique || index.unique === true),
        ),
      );
      if (!valid) throw new TenantStorageUnavailableError();
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  private async getCollection(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<Collection<TreatmentPlanDocument>> {
    const database = await this.getDatabase(context, route);
    return database.collection<TreatmentPlanDocument>(COLLECTION_NAME);
  }

  private async getDatabase(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<NonNullable<Awaited<ReturnType<TenantMongoClientManager['getDatabase']>>>> {
    if (!context || !isWellFormedTrustedTenantContext(context)) {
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
    const target =
      placement.resolvedTarget ??
      (await this.targetResolver.findActivePrimaryTarget(context, placement.placementId));
    if (!target) throw new TenantStorageNotConfiguredError();
    if (
      target.id.toLowerCase() !== placement.placementId.toLowerCase() ||
      target.tenantId.toLowerCase() !== context.tenantId.toLowerCase() ||
      target.status !== 'ACTIVE' ||
      !target.isPrimary
    ) {
      throw new TenantStorageUnavailableError();
    }
    return this.clients.getDatabase(target);
  }
}

function toDocument(tenantId: string, record: TreatmentPlan): TreatmentPlanDocument {
  const { id, ...rest } = structuredClone(record);
  return { _id: id, _tenantId: tenantId.toLowerCase(), ...rest } as TreatmentPlanDocument;
}

function fromDocument(document: TreatmentPlanDocument): TreatmentPlan {
  const { _id, _tenantId: _ignoredTenant, ...rest } = document;
  void _ignoredTenant;
  return { ...rest, id: _id } as TreatmentPlan;
}

function buildFilter(
  tenantId: string,
  filter: TreatmentPlanListFilter,
): Filter<TreatmentPlanDocument> {
  const query: Filter<TreatmentPlanDocument> = {
    _tenantId: tenantId.toLowerCase(),
    ...(filter.patientId ? { patientId: filter.patientId.toLowerCase() } : {}),
    ...(filter.encounterId ? { encounterId: filter.encounterId.toLowerCase() } : {}),
    ...(filter.status ? { status: filter.status } : {}),
  };
  if (!filter.accessScope.unrestricted) {
    query.$or = [
      ...(filter.accessScope.facilityIds.length
        ? [{ facilityId: { $in: filter.accessScope.facilityIds.map((id) => id.toLowerCase()) } }]
        : []),
      ...(filter.accessScope.branchIds.length
        ? [{ branchId: { $in: filter.accessScope.branchIds.map((id) => id.toLowerCase()) } }]
        : []),
    ];
  }
  return query;
}
