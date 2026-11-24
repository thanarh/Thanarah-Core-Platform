import { Inject, Injectable } from '@nestjs/common';
import {
  BRANCH_PERSISTENCE,
  DOCTOR_PERSISTENCE,
  FACILITY_PERSISTENCE,
  FACILITY_SCHEDULING_POLICY_PERSISTENCE,
  SERVICE_CATALOG_PERSISTENCE,
  TENANT_STAFF_SCOPE_PERSISTENCE,
  type BranchPersistencePort,
  type DoctorPersistencePort,
  type FacilityPersistencePort,
  type FacilitySchedulingPolicyPersistencePort,
  type ServiceCatalogPersistencePort,
  type TenantStaffScopePersistencePort,
} from '../persistence/platform-persistence.ports';
import { APPOINTMENT_REPOSITORY } from './tenant-appointment.storage';
import type { TenantAppointmentRepository } from './appointment.repository';
import type { TrustedPublicClinicWebsiteContext } from './tenant-context.contract';
import type { ClinicWebsiteDraft } from './clinic-website.model';
import {
  ClinicWebsiteAvailabilityUnavailableError,
  ClinicWebsiteBookingUnavailableError,
  ClinicWebsiteInputError,
  ClinicWebsiteRequestedSlotUnavailableError,
} from './clinic-website.errors';
import {
  schedulingPolicyRulesSchema,
  isValidIanaTimeZone,
  type SchedulingPolicyRules,
} from './appointment-scheduling-policy.dto';
import { buildPublicClinicWebsiteSlots, publicSlotRequestMatches } from './clinic-website-availability';
import { localDateRangeToUtc } from './appointment-timezone';

export interface ClinicWebsiteLocation {
  id: string;
  name: string;
  facilityId: string;
}

export interface ClinicWebsiteLocationCatalog {
  facilities: Array<{ id: string; name: string }>;
  branches: ClinicWebsiteLocation[];
}

@Injectable()
export class ClinicWebsiteAvailabilityService {
  constructor(
    @Inject(FACILITY_PERSISTENCE) private readonly facilities: FacilityPersistencePort,
    @Inject(BRANCH_PERSISTENCE) private readonly branches: BranchPersistencePort,
    @Inject(DOCTOR_PERSISTENCE) private readonly doctors: DoctorPersistencePort,
    @Inject(SERVICE_CATALOG_PERSISTENCE) private readonly services: ServiceCatalogPersistencePort,
    @Inject(FACILITY_SCHEDULING_POLICY_PERSISTENCE)
    private readonly policies: FacilitySchedulingPolicyPersistencePort,
    @Inject(TENANT_STAFF_SCOPE_PERSISTENCE)
    private readonly staffScopes: TenantStaffScopePersistencePort,
    @Inject(APPOINTMENT_REPOSITORY)
    private readonly appointments: TenantAppointmentRepository,
  ) {}

  async editorLocations(tenantId: string): Promise<ClinicWebsiteLocationCatalog> {
    const facilities = await this.facilities.listForTenant(tenantId, {
      status: 'ACTIVE',
      limit: 100,
      offset: 0,
    });
    const branchGroups = await Promise.all(
      facilities.map((facility) =>
        this.branches.listForFacility(tenantId, facility.id, {
          status: 'ACTIVE',
          limit: 100,
          offset: 0,
        }),
      ),
    );
    return {
      facilities: facilities.map(({ id, name }) => ({ id, name })),
      branches: branchGroups.flatMap((items) =>
        items.map((branch) => ({
          id: branch.id,
          name: branch.name,
          facilityId: branch.facilityId,
        })),
      ),
    };
  }

  async publicLocations(
    tenantId: string,
    draft: ClinicWebsiteDraft,
  ): Promise<ClinicWebsiteLocationCatalog> {
    const configured = draft.pages
      .filter((page) => page.visible)
      .flatMap((page) => page.sections)
      .filter((section) => section.type === 'booking')
      .map((section) => ({
        facilityId: section.content.facilityId,
        branchId: section.content.branchId,
      }))
      .filter((item) => typeof item.facilityId === 'string');
    const facilityIds = [...new Set(configured.map((item) => item.facilityId!))];
    const facilityRows = await Promise.all(
      facilityIds.map((id) => this.facilities.findById(tenantId, id)),
    );
    const activeFacilities = facilityRows.filter(
      (facility): facility is NonNullable<typeof facility> => Boolean(facility && facility.status === 'ACTIVE'),
    );
    const activeFacilityIds = new Set(activeFacilities.map(({ id }) => id));
    const requestedBranchIds = new Set(
      configured.flatMap((item) => (item.branchId ? [item.branchId] : [])),
    );
    const allBranchFacilityIds = new Set(
      configured.flatMap((item) => (!item.branchId ? [item.facilityId!] : [])),
    );
    const branchGroups = await Promise.all(
      [...activeFacilityIds].map((facilityId) =>
        this.branches.listForFacility(tenantId, facilityId, {
          status: 'ACTIVE',
          limit: 100,
          offset: 0,
        }),
      ),
    );
    const branches = branchGroups
      .flat()
      .filter(
        (branch) =>
          allBranchFacilityIds.has(branch.facilityId) || requestedBranchIds.has(branch.id),
      );
    return {
      facilities: activeFacilities.map(({ id, name }) => ({ id, name })),
      branches: branches.map(({ id, name, facilityId }) => ({ id, name, facilityId })),
    };
  }

  async assertDraftLocations(tenantId: string, draft: ClinicWebsiteDraft): Promise<void> {
    for (const page of draft.pages) {
      for (const section of page.sections) {
        if (section.type !== 'booking') continue;
        const { facilityId, branchId } = section.content;
        if (branchId && !facilityId) throw new ClinicWebsiteInputError();
        if (!facilityId) continue;
        const facility = await this.facilities.findById(tenantId, facilityId);
        if (!facility || facility.status !== 'ACTIVE') throw new ClinicWebsiteInputError();
        if (branchId) {
          const branch = await this.branches.findByIdWithinFacility(
            tenantId,
            facilityId,
            branchId,
          );
          if (!branch || branch.status !== 'ACTIVE') throw new ClinicWebsiteInputError();
        }
      }
    }
  }

  async slots(
    context: TrustedPublicClinicWebsiteContext,
    input: {
      facilityId: string;
      branchId: string | null;
      doctorId: string;
      serviceId: string | null;
      date: string;
      allowedDoctorIds: ReadonlySet<string>;
      allowedServiceIds: ReadonlySet<string>;
    },
  ): Promise<{
    date: string;
    timeZone: string;
    slots: Array<{ startsAt: string; endsAt: string; localStart: string; localEnd: string }>;
  }> {
    const facility = await this.facilities.findById(context.tenantId, input.facilityId);
    if (!facility || facility.status !== 'ACTIVE') throw new ClinicWebsiteBookingUnavailableError();
    if (!input.allowedDoctorIds.has(input.doctorId)) throw new ClinicWebsiteBookingUnavailableError();
    if (input.serviceId && !input.allowedServiceIds.has(input.serviceId)) {
      throw new ClinicWebsiteBookingUnavailableError();
    }
    if (input.branchId) {
      const branch = await this.branches.findByIdWithinFacility(
        context.tenantId,
        input.facilityId,
        input.branchId,
      );
      if (!branch || branch.status !== 'ACTIVE') throw new ClinicWebsiteBookingUnavailableError();
    } else {
      const branchList = await this.branches.listForFacility(context.tenantId, input.facilityId, {
        status: 'ACTIVE',
        limit: 2,
        offset: 0,
      });
      if (branchList.length > 0) throw new ClinicWebsiteBookingUnavailableError();
    }

    const doctor = await this.doctors.findByIdForTenant(context.tenantId, input.doctorId);
    if (
      !doctor ||
      doctor.status !== 'ACTIVE' ||
      doctor.staff.status !== 'ACTIVE' ||
      !doctor.professionalDisplayName
    ) {
      throw new ClinicWebsiteBookingUnavailableError();
    }
    if (input.serviceId) {
      const service = await this.services.findById(context.tenantId, input.serviceId);
      if (
        !service ||
        service.status !== 'ACTIVE' ||
        !(await this.doctors.hasServiceAssignment(
          context.tenantId,
          input.doctorId,
          input.serviceId,
          input.facilityId,
          input.branchId,
        ))
      ) {
        throw new ClinicWebsiteBookingUnavailableError();
      }
    }

    const [facilityAssignments, branchAssignments] = await Promise.all([
      this.staffScopes.listFacilitiesForStaff(context.tenantId, doctor.staffId),
      this.staffScopes.listBranchesForStaff(context.tenantId, doctor.staffId),
    ]);
    const assignedToFacility =
      facilityAssignments?.some(
        (assignment) =>
          assignment.facilityId === input.facilityId && assignment.facility.status === 'ACTIVE',
      ) ?? false;
    const assignedToBranch =
      input.branchId !== null &&
      (branchAssignments?.some(
        (assignment) =>
          assignment.branchId === input.branchId &&
          assignment.facilityId === input.facilityId &&
          assignment.branch.status === 'ACTIVE' &&
          assignment.facility.status === 'ACTIVE',
      ) ??
        false);
    if (!assignedToFacility && !assignedToBranch) throw new ClinicWebsiteBookingUnavailableError();

    const record = await this.policies.findActiveByFacility(context.tenantId, input.facilityId);
    if (!record || !isValidIanaTimeZone(record.timeZone)) {
      throw new ClinicWebsiteAvailabilityUnavailableError();
    }
    const parsedRules = schedulingPolicyRulesSchema.safeParse(record.rules);
    if (!parsedRules.success) throw new ClinicWebsiteAvailabilityUnavailableError();
    assertDateWithinBookingHorizon(input.date, record.timeZone, parsedRules.data);
    const range = localDateRangeToUtc(input.date, input.date, record.timeZone);
    if (!range.from || !range.to) throw new ClinicWebsiteAvailabilityUnavailableError();
    const busyIntervals = await this.appointments.listPublicBusyIntervals(context, {
      doctorIds: [input.doctorId],
      from: range.from,
      to: range.to,
    });
    const slots = buildPublicClinicWebsiteSlots({
      date: input.date,
      doctorId: input.doctorId,
      serviceId: input.serviceId,
      policy: { timeZone: record.timeZone, rules: parsedRules.data },
      busyIntervals,
    });
    return {
      date: input.date,
      timeZone: record.timeZone,
      slots: slots.map((slot) => ({
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        localStart: slot.localStart,
        localEnd: slot.localEnd,
      })),
    };
  }

  async assertSlotAvailable(
    context: TrustedPublicClinicWebsiteContext,
    input: {
      facilityId: string;
      branchId: string | null;
      doctorId: string;
      serviceId: string | null;
      date: string;
      startsAt: Date;
      endsAt: Date;
      allowedDoctorIds: ReadonlySet<string>;
      allowedServiceIds: ReadonlySet<string>;
    },
  ): Promise<{ timeZone: string; localStart: string; localEnd: string }> {
    const result = await this.slots(context, input);
    const slot = result.slots.find(
      (item) =>
        new Date(item.startsAt).getTime() === input.startsAt.getTime() &&
        new Date(item.endsAt).getTime() === input.endsAt.getTime(),
    );
    if (
      !slot ||
      !publicSlotRequestMatches(
        result.slots.map((item) => ({
          startsAt: new Date(item.startsAt),
          endsAt: new Date(item.endsAt),
          localStart: item.localStart,
          localEnd: item.localEnd,
        })),
        input.startsAt,
        input.endsAt,
      )
    ) {
      throw new ClinicWebsiteRequestedSlotUnavailableError();
    }
    return { timeZone: result.timeZone, localStart: slot.localStart, localEnd: slot.localEnd };
  }
}

function assertDateWithinBookingHorizon(
  date: string,
  timeZone: string,
  rules: SchedulingPolicyRules,
): void {
  const parts = new Map(
    new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    }).formatToParts(new Date()).map(({ type, value }) => [type, value]),
  );
  const today = `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  const currentDay = dayOrdinal(today);
  const requestedDay = dayOrdinal(date);
  const maximumDays = Math.min(rules.bookingHorizonDays ?? 90, 90);
  if (
    !Number.isFinite(currentDay) ||
    !Number.isFinite(requestedDay) ||
    requestedDay < currentDay ||
    requestedDay - currentDay > maximumDays
  ) {
    throw new ClinicWebsiteInputError();
  }
}

function dayOrdinal(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return Number.NaN;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return Number.NaN;
  }
  return Math.floor(date.getTime() / 86_400_000);
}
