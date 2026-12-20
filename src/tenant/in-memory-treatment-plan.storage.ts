import { Injectable } from '@nestjs/common';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import type {
  TreatmentPlan,
  TreatmentPlanListFilter,
  TreatmentPlanListResult,
} from './treatment-plan.model';
import type { TreatmentPlanStorage } from './treatment-plan.storage';
import { TreatmentPlanConflictError } from './treatment-plan.errors';

@Injectable()
export class InMemoryTreatmentPlanStorage implements TreatmentPlanStorage {
  private readonly records = new Map<string, { tenantId: string; record: TreatmentPlan }>();

  async create(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan> {
    const key = this.key(context.tenantId, record.id);
    if (this.records.has(key)) throw new TreatmentPlanConflictError();
    this.records.set(key, {
      tenantId: context.tenantId.toLowerCase(),
      record: structuredClone(record),
    });
    return structuredClone(record);
  }

  async list(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    filter: TreatmentPlanListFilter,
  ): Promise<TreatmentPlanListResult> {
    const all = [...this.records.values()]
      .filter(
        ({ tenantId, record }) =>
          tenantId === context.tenantId.toLowerCase() &&
          (!filter.patientId ||
            record.patientId.toLowerCase() === filter.patientId.toLowerCase()) &&
          (!filter.encounterId ||
            record.encounterId.toLowerCase() === filter.encounterId.toLowerCase()) &&
          (!filter.status || record.status === filter.status) &&
          this.inScope(record, filter),
      )
      .map(({ record }) => record)
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
    const items = all
      .slice(filter.offset, filter.offset + filter.limit)
      .map((item) => structuredClone(item));
    return {
      items,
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
  ): Promise<TreatmentPlan | null> {
    const record = this.records.get(this.key(context.tenantId, id))?.record;
    return record ? structuredClone(record) : null;
  }

  async update(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan | null> {
    const key = this.key(context.tenantId, id);
    const entry = this.records.get(key);
    if (!entry || entry.record.version !== expectedVersion) return null;
    this.records.set(key, { tenantId: entry.tenantId, record: structuredClone(record) });
    return structuredClone(record);
  }

  private key(tenantId: string, id: string): string {
    return `${tenantId.toLowerCase()}:${id.toLowerCase()}`;
  }

  private inScope(record: TreatmentPlan, filter: TreatmentPlanListFilter): boolean {
    const scope = filter.accessScope;
    return (
      scope.unrestricted ||
      scope.facilityIds.includes(record.facilityId) ||
      (record.branchId !== null && scope.branchIds.includes(record.branchId))
    );
  }
}
