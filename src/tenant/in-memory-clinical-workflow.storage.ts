import { Injectable } from '@nestjs/common';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import type {
  ClinicalWorkHistoryEvent,
  ClinicalWorkListFilter,
  ClinicalWorkListResult,
  ClinicalWorkOrder,
  ClinicalWorkStatus,
} from './clinical-workflow.model';
import type { ClinicalWorkMutationPatch, ClinicalWorkStorage } from './clinical-workflow.storage';
import { ClinicalWorkStateConflictError } from './clinical-workflow.errors';

@Injectable()
export class InMemoryClinicalWorkStorage implements ClinicalWorkStorage {
  private readonly records = new Map<string, { tenantId: string; record: ClinicalWorkOrder }>();

  async create(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    record: ClinicalWorkOrder,
  ): Promise<ClinicalWorkOrder> {
    const key = this.key(context.tenantId, record.id);
    if (this.records.has(key)) throw new ClinicalWorkStateConflictError();
    this.records.set(key, {
      tenantId: context.tenantId.toLowerCase(),
      record: structuredClone(record),
    });
    return structuredClone(record);
  }

  async list(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    filter: ClinicalWorkListFilter,
  ): Promise<ClinicalWorkListResult> {
    const all = [...this.records.values()]
      .filter(
        ({ tenantId, record }) =>
          tenantId === context.tenantId.toLowerCase() &&
          (!filter.kind || record.kind === filter.kind) &&
          (!filter.patientId ||
            record.patientId.toLowerCase() === filter.patientId.toLowerCase()) &&
          (!filter.encounterId || record.encounterId === filter.encounterId) &&
          (!filter.status || record.status === filter.status) &&
          this.inScope(record, filter.accessScope),
      )
      .map(({ record }) => record)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
    const items = all.slice(filter.offset, filter.offset + filter.limit);
    return {
      items: items.map((record) => structuredClone(record)),
      total: all.length,
      limit: filter.limit,
      offset: filter.offset,
      hasNext: filter.offset + items.length < all.length,
    };
  }

  async findById(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicalWorkOrder | null> {
    const entry = this.records.get(this.key(context.tenantId, id));
    return entry ? structuredClone(entry.record) : null;
  }

  async update(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    expectedStatus: ClinicalWorkStatus,
    patch: ClinicalWorkMutationPatch,
    event: ClinicalWorkHistoryEvent,
  ): Promise<ClinicalWorkOrder | null> {
    const key = this.key(context.tenantId, id);
    const entry = this.records.get(key);
    const current = entry?.record;
    if (!current || current.version !== expectedVersion || current.status !== expectedStatus) {
      return null;
    }
    const updated = {
      ...current,
      ...structuredClone(patch),
      version: expectedVersion + 1,
      history: [...current.history, structuredClone(event)],
    };
    this.records.set(key, { tenantId: entry!.tenantId, record: updated });
    return structuredClone(updated);
  }

  private key(tenantId: string, id: string): string {
    return `${tenantId.toLowerCase()}:${id.toLowerCase()}`;
  }

  private inScope(
    record: ClinicalWorkOrder,
    scope: ClinicalWorkListFilter['accessScope'],
  ): boolean {
    return (
      scope.unrestricted ||
      scope.facilityIds.includes(record.facilityId) ||
      (record.branchId !== null && scope.branchIds.includes(record.branchId))
    );
  }
}
