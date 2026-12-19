import { Injectable } from '@nestjs/common';
import {
  TenantContextInvalidError,
  isWellFormedTrustedPublicClinicWebsiteContext,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type {
  TrustedPublicClinicWebsiteContext,
  TrustedTenantContext,
} from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import type {
  AppointmentListFilter,
  AppointmentListResult,
  AppointmentBusyInterval,
  AppointmentRecord,
} from './appointment.model';
import type {
  AppointmentReceptionStatus,
  ClinicOperationalResource,
  OperationalResourceListFilter,
  ReceptionQueueFilter,
} from './clinic-reception.model';
import { AppointmentReceptionStatus as ReceptionStatus } from './clinic-reception.model';
import type { AppointmentMutationPatch, AppointmentStorage } from './tenant-appointment.storage';
import type {
  AppointmentSchedulingLock,
  LockedAppointmentStorage,
} from './tenant-appointment.storage';
import { TenantStorageUnavailableError } from './tenant-storage.errors';
import { OperationalResourceNameConflictError } from './appointment.errors';

const ACTIVE_RECEPTION_STATUSES: readonly AppointmentReceptionStatus[] = [
  ReceptionStatus.WAITING,
  ReceptionStatus.CALLED,
  ReceptionStatus.IN_ROOM,
];

@Injectable()
export class InMemoryTenantAppointmentStorage implements AppointmentStorage {
  private readonly records = new Map<string, Map<string, AppointmentRecord>>();
  private readonly resources = new Map<string, Map<string, ClinicOperationalResource>>();
  private readonly lockQueues = new Map<string, Promise<void>>();

  async create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: AppointmentRecord,
  ): Promise<AppointmentRecord> {
    this.assertScope(context, route);
    const tenantRecords = this.tenantRecords(context.tenantId);
    if (tenantRecords.has(record.id)) throw new Error('Appointment identifier collision');
    tenantRecords.set(record.id, cloneRecord(record));
    return cloneRecord(record);
  }

  async list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: AppointmentListFilter,
  ): Promise<AppointmentListResult> {
    this.assertScope(context, route);
    if (filter.search && !isUuid(filter.search)) {
      throw new TenantStorageUnavailableError();
    }
    const filtered = [...this.tenantRecords(context.tenantId).values()]
      .filter((record) => matchesFilter(record, filter))
      .sort(
        (left, right) =>
          left.startsAt.getTime() - right.startsAt.getTime() || left.id.localeCompare(right.id),
      );
    const total = filtered.length;
    const items = filtered.slice(filter.offset, filter.offset + filter.limit).map(cloneRecord);
    return {
      items,
      limit: filter.limit,
      offset: filter.offset,
      total,
      hasNext: filter.offset + items.length < total,
    };
  }

  async listReceptionQueue(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: ReceptionQueueFilter,
  ): Promise<AppointmentListResult> {
    this.assertScope(context, route);
    const filtered = [...this.tenantRecords(context.tenantId).values()]
      .filter(
        (record) =>
          record.status === 'SCHEDULED' &&
          record.reception != null &&
          record.facilityId === filter.facilityId &&
          record.startsAt < filter.to &&
          record.endsAt > filter.from &&
          (!filter.branchId || record.branchId === filter.branchId) &&
          (filter.accessScope.unrestricted ||
            filter.accessScope.facilityIds.includes(record.facilityId) ||
            (record.branchId !== null && filter.accessScope.branchIds.includes(record.branchId))),
      )
      .sort(
        (left, right) =>
          left.reception!.checkedInAt.getTime() - right.reception!.checkedInAt.getTime() ||
          left.id.localeCompare(right.id),
      );
    const total = filtered.length;
    const items = filtered.slice(filter.offset, filter.offset + filter.limit).map(cloneRecord);
    return {
      items,
      limit: filter.limit,
      offset: filter.offset,
      total,
      hasNext: filter.offset + items.length < total,
    };
  }

  async listOperationalResources(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: OperationalResourceListFilter,
  ): Promise<ClinicOperationalResource[]> {
    this.assertScope(context, route);
    return [...this.tenantResources(context.tenantId).values()]
      .filter(
        (resource) =>
          resource.facilityId === filter.facilityId &&
          (!filter.branchId || resource.branchId === null || resource.branchId === filter.branchId) &&
          (filter.accessScope.unrestricted ||
            filter.accessScope.facilityIds.includes(resource.facilityId) ||
            (resource.branchId !== null && filter.accessScope.branchIds.includes(resource.branchId))),
      )
      .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
      .map(cloneResource);
  }

  async findOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicOperationalResource | null> {
    this.assertScope(context, route);
    const resource = this.tenantResources(context.tenantId).get(id);
    return resource ? cloneResource(resource) : null;
  }

  async createOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    resource: ClinicOperationalResource,
  ): Promise<ClinicOperationalResource> {
    this.assertScope(context, route);
    const resources = this.tenantResources(context.tenantId);
    if (resources.has(resource.id)) throw new OperationalResourceNameConflictError();
    const normalized = normalizeResourceName(resource.name);
    const duplicate = [...resources.values()].some(
      (item) =>
        item.facilityId === resource.facilityId &&
        item.branchId === resource.branchId &&
        normalizeResourceName(item.name) === normalized,
    );
    if (duplicate) throw new OperationalResourceNameConflictError();
    resources.set(resource.id, cloneResource(resource));
    return cloneResource(resource);
  }

  async updateOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    patch: Partial<
      Pick<ClinicOperationalResource, 'name' | 'status' | 'updatedAt' | 'updatedBy'>
    >,
  ): Promise<ClinicOperationalResource | null> {
    this.assertScope(context, route);
    const resources = this.tenantResources(context.tenantId);
    const current = resources.get(id);
    if (!current || current.version !== expectedVersion) return null;
    if (patch.name !== undefined) {
      const normalized = normalizeResourceName(patch.name);
      const duplicate = [...resources.values()].some(
        (item) =>
          item.id !== id &&
          item.facilityId === current.facilityId &&
          item.branchId === current.branchId &&
          normalizeResourceName(item.name) === normalized,
      );
      if (duplicate) throw new OperationalResourceNameConflictError();
    }
    const updated = cloneResource({
      ...current,
      ...patch,
      version: current.version + 1,
    });
    resources.set(id, updated);
    return cloneResource(updated);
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
    this.assertScope(context, route);
    return [...this.tenantRecords(context.tenantId).values()].some(
      (record) =>
        record.id !== input.excludeAppointmentId &&
        record.status === 'SCHEDULED' &&
        record.reception?.resourceId === input.resourceId &&
        ACTIVE_RECEPTION_STATUSES.includes(record.reception.status) &&
        (!input.startsAt || !input.endsAt ||
          (record.startsAt < input.endsAt && record.endsAt > input.startsAt)),
    );
  }

  async findById(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<AppointmentRecord | null> {
    this.assertScope(context, route);
    const record = this.tenantRecords(context.tenantId).get(id);
    return record ? cloneRecord(record) : null;
  }

  async hasProviderOverlap(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: { doctorId: string; startsAt: Date; endsAt: Date; excludeId?: string },
  ): Promise<boolean> {
    this.assertScope(context, route);
    return [...this.tenantRecords(context.tenantId).values()].some(
      (record) =>
        record.id !== input.excludeId &&
        record.doctorId === input.doctorId &&
        record.status === 'SCHEDULED' &&
        record.startsAt < input.endsAt &&
        record.endsAt > input.startsAt,
    );
  }

  async listPublicBusyIntervals(
    context: TrustedPublicClinicWebsiteContext,
    route: TenantStorageRoute,
    input: { doctorIds: readonly string[]; from: Date; to: Date },
  ): Promise<AppointmentBusyInterval[]> {
    if (!isWellFormedTrustedPublicClinicWebsiteContext(context) || !route?.placements.length) {
      throw new TenantContextInvalidError();
    }
    const doctors = new Set(input.doctorIds);
    return [...this.tenantRecords(context.tenantId).values()]
      .filter(
        (record) =>
          doctors.has(record.doctorId) &&
          record.status === 'SCHEDULED' &&
          record.startsAt < input.to &&
          record.endsAt > input.from,
      )
      .map(({ doctorId, startsAt, endsAt }) => ({ doctorId, startsAt, endsAt }));
  }

  async update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    patch: AppointmentMutationPatch,
  ): Promise<AppointmentRecord | null> {
    this.assertScope(context, route);
    const tenantRecords = this.tenantRecords(context.tenantId);
    const current = tenantRecords.get(id);
    if (!current || current.version !== expectedVersion) return null;
    const updated = cloneRecord({
      ...current,
      ...patch,
      version: current.version + 1,
    });
    tenantRecords.set(id, updated);
    return cloneRecord(updated);
  }

  async withSchedulingLocks<T>(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    locks: AppointmentSchedulingLock[],
    operation: (storage: LockedAppointmentStorage) => Promise<T>,
  ): Promise<T> {
    this.assertScope(context, route);
    const keys = normalizeLockKeys(context.tenantId, locks);
    const releases: Array<() => void> = [];
    try {
      for (const key of keys) releases.push(await this.acquireLock(key));
      return await operation({
        create: (record) => this.create(context, route, record),
        findById: (id) => this.findById(context, route, id),
        hasProviderOverlap: (input) => this.hasProviderOverlap(context, route, input),
        update: (id, version, patch) => this.update(context, route, id, version, patch),
      });
    } finally {
      for (const release of releases.reverse()) release();
    }
  }

  private tenantRecords(tenantId: string): Map<string, AppointmentRecord> {
    let records = this.records.get(tenantId);
    if (!records) {
      records = new Map<string, AppointmentRecord>();
      this.records.set(tenantId, records);
    }
    return records;
  }

  private tenantResources(tenantId: string): Map<string, ClinicOperationalResource> {
    let resources = this.resources.get(tenantId);
    if (!resources) {
      resources = new Map<string, ClinicOperationalResource>();
      this.resources.set(tenantId, resources);
    }
    return resources;
  }

  private assertScope(context: TrustedTenantContext, route: TenantStorageRoute): void {
    if (!isWellFormedTrustedTenantContext(context)) throw new TenantContextInvalidError();
    if (!route || route.placements.length === 0) throw new TenantContextInvalidError();
  }

  private async acquireLock(key: string): Promise<() => void> {
    const previous = this.lockQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.lockQueues.set(key, current);
    await previous;
    return () => {
      release();
      if (this.lockQueues.get(key) === current) this.lockQueues.delete(key);
    };
  }
}

function normalizeLockKeys(tenantId: string, locks: AppointmentSchedulingLock[]): string[] {
  return [
    ...new Set(
      locks.map(({ resourceType, resourceId }) => {
        if (
          (resourceType !== 'DOCTOR' &&
            resourceType !== 'FACILITY' &&
            resourceType !== 'IDEMPOTENCY' &&
            resourceType !== 'OPERATIONAL_RESOURCE') ||
          typeof resourceId !== 'string' ||
          resourceId.length === 0
        ) {
          throw new TenantContextInvalidError();
        }
        return `${tenantId}:${resourceType}:${resourceId}`;
      }),
    ),
  ].sort();
}

function matchesFilter(record: AppointmentRecord, filter: AppointmentListFilter): boolean {
  if (filter.search && isUuid(filter.search)) {
    const search = filter.search.toLowerCase();
    if (
      record.id.toLowerCase() !== search &&
      record.doctorId.toLowerCase() !== search &&
      record.facilityId.toLowerCase() !== search &&
      record.branchId?.toLowerCase() !== search &&
      record.serviceId?.toLowerCase() !== search &&
      !(filter.searchPatientRecords && record.patientId.toLowerCase() === search)
    ) {
      return false;
    }
  }
  if (filter.status && record.status !== filter.status) return false;
  if (filter.doctorId && record.doctorId !== filter.doctorId) return false;
  if (filter.facilityId && record.facilityId !== filter.facilityId) return false;
  if (filter.branchId && record.branchId !== filter.branchId) return false;
  if (filter.patientId && record.patientId !== filter.patientId) return false;
  if (filter.serviceId && record.serviceId !== filter.serviceId) return false;
  if (filter.from && record.endsAt <= filter.from) return false;
  if (filter.to && record.startsAt >= filter.to) return false;
  if (
    !filter.accessScope.unrestricted &&
    !filter.accessScope.facilityIds.includes(record.facilityId) &&
    !(record.branchId && filter.accessScope.branchIds.includes(record.branchId))
  ) {
    return false;
  }
  return true;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function cloneRecord(record: AppointmentRecord): AppointmentRecord {
  return {
    ...record,
    startsAt: new Date(record.startsAt),
    endsAt: new Date(record.endsAt),
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
    cancelledAt: record.cancelledAt ? new Date(record.cancelledAt) : null,
    reception: record.reception
      ? {
          ...record.reception,
          checkedInAt: new Date(record.reception.checkedInAt),
          updatedAt: new Date(record.reception.updatedAt),
        }
      : null,
  };
}

function cloneResource(resource: ClinicOperationalResource): ClinicOperationalResource {
  return {
    ...resource,
    createdAt: new Date(resource.createdAt),
    updatedAt: new Date(resource.updatedAt),
  };
}

function normalizeResourceName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
}
