import { Inject, Injectable } from '@nestjs/common';
import type { Collection, Document, Filter, IndexSpecification, UpdateFilter } from 'mongodb';
import type {
  ClinicalWorkHistoryEvent,
  ClinicalWorkListFilter,
  ClinicalWorkListResult,
  ClinicalWorkOrder,
} from './clinical-workflow.model';
import {
  TenantContextInvalidError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
  toTenantStorageError,
} from './tenant-storage.errors';
import type { ClinicalWorkMutationPatch, ClinicalWorkStorage } from './clinical-workflow.storage';
import { TenantMongoClientManager } from './tenant-mongo-client.manager';
import { TENANT_STORAGE_TARGET_RESOLVER } from './tenant-storage.registry.contract';
import type {
  TenantStorageTargetRecord,
  TenantStorageTargetResolver,
} from './tenant-storage.registry.contract';

const COLLECTION_NAME = 'clinical_work_orders';
const REQUIRED_INDEXES: ReadonlyArray<{ name: string; key: IndexSpecification; unique?: boolean }> =
  [
    { name: 'tenant_clinical_work_id_unique_idx', key: { _tenantId: 1, _id: 1 }, unique: true },
    {
      name: 'tenant_clinical_work_kind_status_idx',
      key: { _tenantId: 1, kind: 1, status: 1, updatedAt: -1, _id: -1 },
    },
    {
      name: 'tenant_clinical_work_encounter_idx',
      key: { _tenantId: 1, encounterId: 1, kind: 1, createdAt: -1, _id: -1 },
    },
    {
      name: 'tenant_clinical_work_patient_idx',
      key: { _tenantId: 1, patientId: 1, kind: 1, createdAt: -1, _id: -1 },
    },
    {
      name: 'tenant_clinical_work_facility_idx',
      key: { _tenantId: 1, facilityId: 1, createdAt: -1, _id: -1 },
    },
    {
      name: 'tenant_clinical_work_branch_idx',
      key: { _tenantId: 1, branchId: 1, createdAt: -1, _id: -1 },
    },
  ];

interface ClinicalWorkMongoDocument extends Document, Omit<ClinicalWorkOrder, 'id'> {
  _id: string;
  _tenantId: string;
}

@Injectable()
export class MongoTenantClinicalWorkflowStorage implements ClinicalWorkStorage {
  constructor(
    @Inject(TENANT_STORAGE_TARGET_RESOLVER)
    private readonly targetResolver: TenantStorageTargetResolver,
    private readonly clients: TenantMongoClientManager,
  ) {}

  async create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: ClinicalWorkOrder,
  ): Promise<ClinicalWorkOrder> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    const document = toMongoDocument(context.tenantId, record);
    try {
      await collection.insertOne(document);
      return toClinicalWorkOrder(document);
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: ClinicalWorkListFilter,
  ): Promise<ClinicalWorkListResult> {
    const collection = await this.getCollection(context, route);
    // Activated targets verify indexes during provisioning. Keep reads tenant-scoped
    // without a catalog round trip on every page load.
    const query = buildClinicalWorkFilter(context.tenantId, filter);
    try {
      const [documents, total] = await Promise.all([
        collection
          .find(query, { projection: { _tenantId: 0, history: 0 } })
          .sort({ createdAt: -1, _id: -1 })
          .skip(filter.offset)
          .limit(filter.limit)
          .toArray(),
        collection.countDocuments(query),
      ]);
      const items = documents.map((document) =>
        toClinicalWorkOrder({ ...document, history: [] } as ClinicalWorkMongoDocument),
      );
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
  ): Promise<ClinicalWorkOrder | null> {
    const collection = await this.getCollection(context, route);
    try {
      const document = await collection.findOne({ _tenantId: context.tenantId, _id: id });
      return document ? toClinicalWorkOrder(document) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    expectedStatus: ClinicalWorkOrder['status'],
    patch: ClinicalWorkMutationPatch,
    event: ClinicalWorkHistoryEvent,
  ): Promise<ClinicalWorkOrder | null> {
    const collection = await this.getCollection(context, route);
    await this.assertRequiredIndexes(collection);
    try {
      const updated = await collection.findOneAndUpdate(
        {
          _tenantId: context.tenantId,
          _id: id,
          version: expectedVersion,
          status: expectedStatus,
        },
        {
          $set: { ...patch, version: expectedVersion + 1 },
          $push: { history: { $each: [event] } },
        } as unknown as UpdateFilter<ClinicalWorkMongoDocument>,
        { returnDocument: 'after' },
      );
      return updated ? toClinicalWorkOrder(updated) : null;
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  async ensureIndexesForTarget(target: TenantStorageTargetRecord): Promise<void> {
    try {
      const database = await this.clients.getDatabase(target);
      const collection = database.collection<ClinicalWorkMongoDocument>(COLLECTION_NAME);
      for (const index of REQUIRED_INDEXES) {
        await collection.createIndex(index.key, {
          name: index.name,
          ...(index.unique ? { unique: true } : {}),
        });
      }
      await this.assertRequiredIndexes(collection);
    } catch (error) {
      throw toTenantStorageError(error, 'clinical_workflow_indexes');
    }
  }

  private async assertRequiredIndexes(
    collection: Collection<ClinicalWorkMongoDocument>,
  ): Promise<void> {
    try {
      const indexes = await collection.indexes();
      const satisfied = REQUIRED_INDEXES.every((required) =>
        indexes.some(
          (index) =>
            index.name === required.name &&
            JSON.stringify(index.key) === JSON.stringify(required.key) &&
            (!required.unique || index.unique === true),
        ),
      );
      if (!satisfied) throw new TenantStorageUnavailableError();
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }

  private async getCollection(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<Collection<ClinicalWorkMongoDocument>> {
    const database = await this.getDatabase(context, route);
    return database.collection<ClinicalWorkMongoDocument>(COLLECTION_NAME);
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

export function buildClinicalWorkFilter(
  tenantId: string,
  filter: ClinicalWorkListFilter,
): Filter<ClinicalWorkMongoDocument> {
  const clauses: Filter<ClinicalWorkMongoDocument>[] = [{ _tenantId: tenantId.toLowerCase() }];
  if (filter.kind) clauses.push({ kind: filter.kind });
  if (filter.patientId) clauses.push({ patientId: filter.patientId });
  if (filter.encounterId) clauses.push({ encounterId: filter.encounterId });
  if (filter.status) clauses.push({ status: filter.status });
  if (!filter.accessScope.unrestricted) {
    const scopeFilters: Filter<ClinicalWorkMongoDocument>[] = [];
    if (filter.accessScope.facilityIds.length) {
      scopeFilters.push({ facilityId: { $in: filter.accessScope.facilityIds } });
    }
    if (filter.accessScope.branchIds.length) {
      scopeFilters.push({ branchId: { $in: filter.accessScope.branchIds } });
    }
    clauses.push(scopeFilters.length ? { $or: scopeFilters } : { _id: { $exists: false } });
  }
  return clauses.length === 1 ? clauses[0]! : { $and: clauses };
}

function toMongoDocument(tenantId: string, record: ClinicalWorkOrder): ClinicalWorkMongoDocument {
  return {
    _id: record.id,
    _tenantId: tenantId.toLowerCase(),
    kind: record.kind,
    patientId: record.patientId,
    patientNumber: record.patientNumber,
    encounterId: record.encounterId,
    doctorId: record.doctorId,
    facilityId: record.facilityId,
    branchId: record.branchId,
    status: record.status,
    details: structuredClone(record.details),
    labResult: record.labResult ? structuredClone(record.labResult) : null,
    imagingReport: record.imagingReport ? structuredClone(record.imagingReport) : null,
    insuranceDecision: record.insuranceDecision ? structuredClone(record.insuranceDecision) : null,
    signedAt: record.signedAt,
    signedBy: record.signedBy,
    dispensedAt: record.dispensedAt,
    dispensedBy: record.dispensedBy,
    submittedAt: record.submittedAt,
    submittedBy: record.submittedBy,
    cancelledAt: record.cancelledAt,
    cancelledBy: record.cancelledBy,
    cancellationReason: record.cancellationReason,
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    history: structuredClone(record.history),
  };
}

function toClinicalWorkOrder(document: ClinicalWorkMongoDocument): ClinicalWorkOrder {
  return {
    id: document._id,
    kind: document.kind,
    patientId: document.patientId,
    patientNumber: document.patientNumber,
    encounterId: document.encounterId,
    doctorId: document.doctorId,
    facilityId: document.facilityId,
    branchId: document.branchId,
    status: document.status,
    details: structuredClone(document.details),
    labResult: document.labResult
      ? {
          ...structuredClone(document.labResult),
          recordedAt: new Date(document.labResult.recordedAt),
        }
      : null,
    imagingReport: document.imagingReport
      ? {
          ...structuredClone(document.imagingReport),
          reportedAt: new Date(document.imagingReport.reportedAt),
        }
      : null,
    insuranceDecision: document.insuranceDecision
      ? {
          ...structuredClone(document.insuranceDecision),
          decidedAt: new Date(document.insuranceDecision.decidedAt),
        }
      : null,
    signedAt: document.signedAt ? new Date(document.signedAt) : null,
    signedBy: document.signedBy,
    dispensedAt: document.dispensedAt ? new Date(document.dispensedAt) : null,
    dispensedBy: document.dispensedBy,
    submittedAt: document.submittedAt ? new Date(document.submittedAt) : null,
    submittedBy: document.submittedBy,
    cancelledAt: document.cancelledAt ? new Date(document.cancelledAt) : null,
    cancelledBy: document.cancelledBy,
    cancellationReason: document.cancellationReason,
    version: document.version,
    createdAt: new Date(document.createdAt),
    updatedAt: new Date(document.updatedAt),
    createdBy: document.createdBy,
    updatedBy: document.updatedBy,
    history: (document.history ?? []).map((event) => ({
      ...event,
      occurredAt: new Date(event.occurredAt),
      changedFields: [...event.changedFields],
    })),
  };
}
