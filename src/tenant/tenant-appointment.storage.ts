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
  ClinicOperationalResource,
  OperationalResourceListFilter,
  ReceptionQueueFilter,
} from './clinic-reception.model';

export interface AppointmentStorage {
  create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: AppointmentRecord,
  ): Promise<AppointmentRecord>;
  list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: AppointmentListFilter,
  ): Promise<AppointmentListResult>;
  listReceptionQueue(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: ReceptionQueueFilter,
  ): Promise<AppointmentListResult>;
  listOperationalResources(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: OperationalResourceListFilter,
  ): Promise<ClinicOperationalResource[]>;
  findOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicOperationalResource | null>;
  createOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    resource: ClinicOperationalResource,
  ): Promise<ClinicOperationalResource>;
  updateOperationalResource(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    patch: Partial<Pick<ClinicOperationalResource, 'name' | 'status' | 'updatedAt' | 'updatedBy'>>,
  ): Promise<ClinicOperationalResource | null>;
  hasOperationalResourceOverlap(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: {
      resourceId: string;
      startsAt?: Date;
      endsAt?: Date;
      excludeAppointmentId?: string;
    },
  ): Promise<boolean>;
  findById(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<AppointmentRecord | null>;
  hasProviderOverlap(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: {
      doctorId: string;
      startsAt: Date;
      endsAt: Date;
      excludeId?: string;
    },
  ): Promise<boolean>;
  listPublicBusyIntervals(
    context: TrustedPublicClinicWebsiteContext,
    route: TenantStorageRoute,
    input: { doctorIds: readonly string[]; from: Date; to: Date },
  ): Promise<AppointmentBusyInterval[]>;
  update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    patch: AppointmentMutationPatch,
  ): Promise<AppointmentRecord | null>;
  withSchedulingLocks<T>(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    locks: AppointmentSchedulingLock[],
    operation: (storage: LockedAppointmentStorage) => Promise<T>,
  ): Promise<T>;
}

export interface AppointmentSchedulingLock {
  resourceType: 'DOCTOR' | 'FACILITY' | 'IDEMPOTENCY' | 'OPERATIONAL_RESOURCE';
  resourceId: string;
}

export interface LockedAppointmentStorage {
  create(record: AppointmentRecord): Promise<AppointmentRecord>;
  findById(id: string): Promise<AppointmentRecord | null>;
  hasProviderOverlap(input: {
    doctorId: string;
    startsAt: Date;
    endsAt: Date;
    excludeId?: string;
  }): Promise<boolean>;
  update(
    id: string,
    expectedVersion: number,
    patch: AppointmentMutationPatch,
  ): Promise<AppointmentRecord | null>;
}

export type AppointmentMutationPatch = Partial<
  Pick<
    AppointmentRecord,
    | 'patientId'
    | 'doctorId'
    | 'facilityId'
    | 'branchId'
    | 'serviceId'
    | 'startsAt'
    | 'endsAt'
    | 'status'
    | 'reason'
    | 'updatedAt'
    | 'updatedBy'
    | 'cancelledAt'
    | 'cancelledBy'
    | 'reception'
  >
>;

export const APPOINTMENT_STORAGE = Symbol('APPOINTMENT_STORAGE');
export const APPOINTMENT_REPOSITORY = Symbol('APPOINTMENT_REPOSITORY');
