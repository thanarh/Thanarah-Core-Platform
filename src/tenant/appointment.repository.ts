import { Inject, Injectable } from '@nestjs/common';
import type { TrustedTenantContext } from './tenant-context.contract';
import {
  isWellFormedTrustedPublicClinicWebsiteContext,
  type TrustedPublicClinicWebsiteContext,
} from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import {
  TenantContextInvalidError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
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
import { APPOINTMENT_STORAGE } from './tenant-appointment.storage';
import type {
  AppointmentSchedulingLock,
  LockedAppointmentStorage,
} from './tenant-appointment.storage';
import { TenantStorageResolverService } from './tenant-storage.resolver';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from './tenant-storage.errors';
import { AppointmentScheduleConflictError } from './appointment.errors';

const PUBLIC_AVAILABILITY_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

@Injectable()
export class TenantAppointmentRepository {
  constructor(
    @Inject(APPOINTMENT_STORAGE) private readonly storage: AppointmentStorage,
    private readonly resolver: TenantStorageResolverService,
  ) {}

  async create(
    context: TrustedTenantContext,
    record: AppointmentRecord,
  ): Promise<AppointmentRecord> {
    return this.withSchedulingLocks(
      context,
      [
        { resourceType: 'FACILITY', resourceId: record.facilityId },
        { resourceType: 'DOCTOR', resourceId: record.doctorId },
      ],
      async (storage) => {
        if (
          await storage.hasProviderOverlap({
            doctorId: record.doctorId,
            startsAt: record.startsAt,
            endsAt: record.endsAt,
          })
        ) {
          throw new AppointmentScheduleConflictError();
        }
        return storage.create(record);
      },
    );
  }

  async list(
    context: TrustedTenantContext,
    filter: AppointmentListFilter,
  ): Promise<AppointmentListResult> {
    return this.withRoute(context, (route) => this.storage.list(context, route, filter));
  }

  async listReceptionQueue(
    context: TrustedTenantContext,
    filter: ReceptionQueueFilter,
  ): Promise<AppointmentListResult> {
    return this.withRoute(context, (route) =>
      this.storage.listReceptionQueue(context, route, filter),
    );
  }

  async listOperationalResources(
    context: TrustedTenantContext,
    filter: OperationalResourceListFilter,
  ): Promise<ClinicOperationalResource[]> {
    return this.withRoute(context, (route) =>
      this.storage.listOperationalResources(context, route, filter),
    );
  }

  async findOperationalResource(
    context: TrustedTenantContext,
    id: string,
  ): Promise<ClinicOperationalResource | null> {
    return this.withRoute(context, (route) =>
      this.storage.findOperationalResource(context, route, id),
    );
  }

  async createOperationalResource(
    context: TrustedTenantContext,
    resource: ClinicOperationalResource,
  ): Promise<ClinicOperationalResource> {
    return this.withRoute(context, (route) =>
      this.storage.createOperationalResource(context, route, resource),
    );
  }

  async updateOperationalResource(
    context: TrustedTenantContext,
    id: string,
    expectedVersion: number,
    patch: Partial<
      Pick<ClinicOperationalResource, 'name' | 'status' | 'updatedAt' | 'updatedBy'>
    >,
  ): Promise<ClinicOperationalResource | null> {
    return this.withRoute(context, (route) =>
      this.storage.updateOperationalResource(context, route, id, expectedVersion, patch),
    );
  }

  async hasOperationalResourceOverlap(
    context: TrustedTenantContext,
    input: {
      resourceId: string;
      startsAt?: Date;
      endsAt?: Date;
      excludeAppointmentId?: string;
    },
  ): Promise<boolean> {
    return this.withRoute(context, (route) =>
      this.storage.hasOperationalResourceOverlap(context, route, input),
    );
  }

  async findById(context: TrustedTenantContext, id: string): Promise<AppointmentRecord | null> {
    return this.withRoute(context, (route) => this.storage.findById(context, route, id));
  }

  async hasProviderOverlap(
    context: TrustedTenantContext,
    input: { doctorId: string; startsAt: Date; endsAt: Date; excludeId?: string },
  ): Promise<boolean> {
    return this.withRoute(context, (route) =>
      this.storage.hasProviderOverlap(context, route, input),
    );
  }

  async listPublicBusyIntervals(
    context: TrustedPublicClinicWebsiteContext,
    input: { doctorIds: readonly string[]; from: Date; to: Date },
  ): Promise<AppointmentBusyInterval[]> {
    if (!isWellFormedTrustedPublicClinicWebsiteContext(context)) {
      throw new TenantContextInvalidError();
    }
    if (
      input.doctorIds.length === 0 ||
      input.doctorIds.length > 50 ||
      input.doctorIds.some((id) => !PUBLIC_AVAILABILITY_UUID_PATTERN.test(id)) ||
      !Number.isFinite(input.from.getTime()) ||
      !Number.isFinite(input.to.getTime()) ||
      input.from >= input.to
    ) {
      throw new TenantContextInvalidError();
    }
    // Public website scopes intentionally do not satisfy the authenticated
    // membership contract; they are accepted only by this read-only method.
    const route = await this.resolver.resolve(context);
    try {
      return await this.storage.listPublicBusyIntervals(context, route, input);
    } catch (error) {
      if (
        error instanceof TenantStorageUnavailableError ||
        error instanceof TenantStorageNotConfiguredError ||
        error instanceof TenantContextInvalidError
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }

  async update(
    context: TrustedTenantContext,
    id: string,
    expectedVersion: number,
    patch: AppointmentMutationPatch,
  ): Promise<AppointmentRecord | null> {
    const current = await this.findById(context, id);
    if (!current) return null;
    const locks = this.appointmentLocks(current, {
      doctorId: patch.doctorId,
      facilityId: patch.facilityId,
    });
    return this.withSchedulingLocks(context, locks, async (storage) => {
      const latest = await storage.findById(id);
      if (!latest || latest.version !== expectedVersion) return null;
      const nextDoctorId = patch.doctorId ?? latest.doctorId;
      const nextStartsAt = patch.startsAt ?? latest.startsAt;
      const nextEndsAt = patch.endsAt ?? latest.endsAt;
      if (
        patch.status !== 'CANCELLED' &&
        (patch.doctorId !== undefined ||
          patch.startsAt !== undefined ||
          patch.endsAt !== undefined ||
          patch.status === 'SCHEDULED') &&
        (await storage.hasProviderOverlap({
          doctorId: nextDoctorId,
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
          excludeId: id,
        }))
      ) {
        throw new AppointmentScheduleConflictError();
      }
      return storage.update(id, expectedVersion, patch);
    });
  }

  async withSchedulingLocks<T>(
    context: TrustedTenantContext,
    locks: AppointmentSchedulingLock[],
    operation: (storage: LockedAppointmentStorage) => Promise<T>,
  ): Promise<T> {
    if (!isWellFormedTrustedTenantContext(context)) throw new TenantContextInvalidError();
    const route = await this.resolver.resolve(context);
    return this.storage.withSchedulingLocks(context, route, locks, operation);
  }

  private async withRoute<T>(
    context: TrustedTenantContext,
    operation: (route: TenantStorageRoute) => Promise<T>,
  ): Promise<T> {
    if (!isWellFormedTrustedTenantContext(context)) throw new TenantContextInvalidError();
    const route = await this.resolver.resolve(context);
    try {
      return await operation(route);
    } catch (error) {
      if (
        error instanceof TenantStorageUnavailableError ||
        error instanceof TenantStorageNotConfiguredError ||
        error instanceof TenantContextInvalidError
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }

  private appointmentLocks(
    current: AppointmentRecord,
    next: { doctorId?: string; facilityId?: string },
  ): AppointmentSchedulingLock[] {
    return [
      { resourceType: 'DOCTOR', resourceId: current.doctorId },
      { resourceType: 'FACILITY', resourceId: current.facilityId },
      ...(next.doctorId && next.doctorId !== current.doctorId
        ? [{ resourceType: 'DOCTOR' as const, resourceId: next.doctorId }]
        : []),
      ...(next.facilityId && next.facilityId !== current.facilityId
        ? [{ resourceType: 'FACILITY' as const, resourceId: next.facilityId }]
        : []),
    ];
  }
}
