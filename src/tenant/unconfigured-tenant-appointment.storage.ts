import { Injectable } from '@nestjs/common';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import type { TrustedPublicClinicWebsiteContext } from './tenant-context.contract';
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
import type { AppointmentMutationPatch, AppointmentStorage } from './tenant-appointment.storage';
import type {
  AppointmentSchedulingLock,
  LockedAppointmentStorage,
} from './tenant-appointment.storage';
import { TenantStorageNotConfiguredError } from './tenant-storage.errors';

@Injectable()
export class UnconfiguredTenantAppointmentStorage implements AppointmentStorage {
  async create(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _record: AppointmentRecord,
  ): Promise<AppointmentRecord> {
    throw new TenantStorageNotConfiguredError();
  }

  async list(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _filter: AppointmentListFilter,
  ): Promise<AppointmentListResult> {
    throw new TenantStorageNotConfiguredError();
  }

  async listReceptionQueue(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _filter: ReceptionQueueFilter,
  ): Promise<AppointmentListResult> {
    throw new TenantStorageNotConfiguredError();
  }

  async listOperationalResources(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _filter: OperationalResourceListFilter,
  ): Promise<ClinicOperationalResource[]> {
    throw new TenantStorageNotConfiguredError();
  }

  async findOperationalResource(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _id: string,
  ): Promise<ClinicOperationalResource | null> {
    throw new TenantStorageNotConfiguredError();
  }

  async createOperationalResource(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _resource: ClinicOperationalResource,
  ): Promise<ClinicOperationalResource> {
    throw new TenantStorageNotConfiguredError();
  }

  async updateOperationalResource(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _id: string,
    _expectedVersion: number,
    _patch: Partial<
      Pick<ClinicOperationalResource, 'name' | 'status' | 'updatedAt' | 'updatedBy'>
    >,
  ): Promise<ClinicOperationalResource | null> {
    throw new TenantStorageNotConfiguredError();
  }

  async hasOperationalResourceOverlap(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _input: {
      resourceId: string;
      startsAt?: Date;
      endsAt?: Date;
      excludeAppointmentId?: string;
    },
  ): Promise<boolean> {
    throw new TenantStorageNotConfiguredError();
  }

  async findById(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _id: string,
  ): Promise<AppointmentRecord | null> {
    throw new TenantStorageNotConfiguredError();
  }

  async hasProviderOverlap(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _input: { doctorId: string; startsAt: Date; endsAt: Date; excludeId?: string },
  ): Promise<boolean> {
    throw new TenantStorageNotConfiguredError();
  }

  async listPublicBusyIntervals(
    _context: TrustedPublicClinicWebsiteContext,
    _route: TenantStorageRoute,
    _input: { doctorIds: readonly string[]; from: Date; to: Date },
  ): Promise<AppointmentBusyInterval[]> {
    throw new TenantStorageNotConfiguredError();
  }

  async update(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _id: string,
    _expectedVersion: number,
    _patch: AppointmentMutationPatch,
  ): Promise<AppointmentRecord | null> {
    throw new TenantStorageNotConfiguredError();
  }

  async withSchedulingLocks<T>(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    _locks: AppointmentSchedulingLock[],
    _operation: (storage: LockedAppointmentStorage) => Promise<T>,
  ): Promise<T> {
    throw new TenantStorageNotConfiguredError();
  }
}
