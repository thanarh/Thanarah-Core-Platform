import { Inject, Injectable } from '@nestjs/common';
import {
  DOCTOR_PERSISTENCE,
  SERVICE_CATALOG_PERSISTENCE,
  type DoctorPersistencePort,
  type ServiceCatalogPersistencePort,
} from '../persistence/platform-persistence.ports';
import {
  createTrustedPublicClinicWebsiteContext,
  type TrustedPublicClinicWebsiteContext,
} from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import {
  ClinicWebsiteBookingUnavailableError,
  ClinicWebsiteInputError,
} from './clinic-website.errors';
import {
  ClinicWebsiteStore,
  type ClinicWebsiteState,
  type PublishedClinicWebsite,
} from './clinic-website.store';
import {
  clinicWebsiteDraftSchema,
  type ClinicWebsiteDraft,
  type ClinicWebsiteVersion,
} from './clinic-website.model';
import { ClinicWebsiteBookingStore } from './clinic-website-booking.store';
import type {
  ClinicWebsiteAvailabilityQuery,
  ClinicWebsiteBookingRequestInput,
  ClinicWebsiteBookingRequestStatus,
} from './clinic-website.dto';
import type { ClinicWebsiteBookingRequest } from './clinic-website-booking.store';
import { ClinicWebsiteAvailabilityService } from './clinic-website-availability.service';

export interface PublicClinicWebsite {
  publishedVersion: {
    version: number;
    publishedAt: Date;
    draft: PublishedClinicWebsite['draft'];
  };
  catalog: ClinicWebsiteCatalog;
}

export interface ClinicWebsiteCatalog {
  doctors: Array<{
    id: string;
    displayName: string;
    title: string | null;
    bio: string | null;
    specialties: string[];
  }>;
  services: Array<{ id: string; name: string; description: string | null }>;
  facilities: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; name: string; facilityId: string }>;
}

@Injectable()
export class ClinicWebsiteService {
  constructor(
    private readonly store: ClinicWebsiteStore,
    @Inject(DOCTOR_PERSISTENCE) private readonly doctors: DoctorPersistencePort,
    @Inject(SERVICE_CATALOG_PERSISTENCE)
    private readonly services: ServiceCatalogPersistencePort,
    private readonly bookingRequests: ClinicWebsiteBookingStore,
    private readonly availability: ClinicWebsiteAvailabilityService,
  ) {}

  get(context: TrustedTenantContext, actorId: string): Promise<ClinicWebsiteState> {
    return this.store.get(context.tenantId, actorId);
  }

  saveDraft(
    context: TrustedTenantContext,
    actorId: string,
    expectedVersion: number,
    draft: unknown,
  ): Promise<ClinicWebsiteState> {
    const parsed = this.parseDraft(draft);
    if (parsed) {
      return this.availability
        .assertDraftLocations(context.tenantId, parsed)
        .then(() => this.store.saveDraft(context.tenantId, actorId, expectedVersion, parsed));
    }
    return this.store.saveDraft(context.tenantId, actorId, expectedVersion, draft);
  }

  publish(
    context: TrustedTenantContext,
    actorId: string,
    expectedVersion: number,
  ): Promise<ClinicWebsiteState> {
    return this.store.publish(context.tenantId, actorId, expectedVersion);
  }

  restore(
    context: TrustedTenantContext,
    actorId: string,
    version: number,
    expectedVersion: number,
  ): Promise<ClinicWebsiteState> {
    return this.store.restore(context.tenantId, actorId, version, expectedVersion);
  }

  listVersions(context: TrustedTenantContext): Promise<ClinicWebsiteVersion[]> {
    return this.store.listVersions(context.tenantId);
  }

  async editorCatalog(context: TrustedTenantContext): Promise<ClinicWebsiteCatalog> {
    const [catalog, locations] = await Promise.all([
      this.loadCatalog(context.tenantId),
      this.availability.editorLocations(context.tenantId),
    ]);
    return { ...catalog, ...locations };
  }

  async publicSite(slug: string): Promise<PublicClinicWebsite> {
    const site = await this.store.findPublishedBySlug(slug);
    return this.toPublicSite(site);
  }

  async createBookingRequest(
    slug: string,
    input: ClinicWebsiteBookingRequestInput,
  ): Promise<{ reference: string; receivedAt: Date }> {
    const site = await this.store.findPublishedBySlug(slug);
    const publicSite = await this.toPublicSite(site);
    const bookingSections = publicSite.publishedVersion.draft.pages
      .filter((page) => page.visible)
      .flatMap((page) => page.sections)
      .filter((section) => section.type === 'booking');
    if (!bookingSections.length) throw new ClinicWebsiteBookingUnavailableError();
    const bookingSection = bookingSections.find(
      (section) => !input.sectionId || section.id === input.sectionId,
    );
    if (!bookingSection) throw new ClinicWebsiteBookingUnavailableError();
    if (
      (input.doctorId && !bookingSection.sourceIds.includes(input.doctorId)) ||
      (input.serviceId && !bookingSection.sourceIds.includes(input.serviceId))
    ) {
      throw new ClinicWebsiteInputError();
    }
    const doctor = input.doctorId
      ? publicSite.catalog.doctors.find(
          (item) => item.id === input.doctorId,
        )
      : undefined;
    const service = input.serviceId
      ? publicSite.catalog.services.find(
          (item) => item.id === input.serviceId,
        )
      : undefined;
    if ((input.doctorId && !doctor) || (input.serviceId && !service)) {
      throw new ClinicWebsiteInputError();
    }
    const facilityId = bookingSection.content.facilityId;
    if (
      (input.requestedDate || input.requestedStartsAt || input.requestedEndsAt) &&
      (!facilityId || !doctor || !input.requestedDate || !input.requestedStartsAt || !input.requestedEndsAt)
    ) {
      throw new ClinicWebsiteInputError();
    }
    const configuredBranchId = bookingSection.content.branchId ?? null;
    if (configuredBranchId && input.branchId && input.branchId !== configuredBranchId) {
      throw new ClinicWebsiteBookingUnavailableError();
    }
    const branchId = configuredBranchId ?? input.branchId ?? null;
    const branch = branchId
      ? publicSite.catalog.branches.find(
          (item) => item.id === branchId && item.facilityId === facilityId,
        )
      : undefined;
    if (branchId && !branch) throw new ClinicWebsiteBookingUnavailableError();
    if (
      facilityId &&
      branchId === null &&
      publicSite.catalog.branches.some((item) => item.facilityId === facilityId)
    ) {
      throw new ClinicWebsiteInputError();
    }
    const requestedSlot =
      input.requestedDate && input.requestedStartsAt && input.requestedEndsAt && doctor
        ? await this.availability.assertSlotAvailable(
        this.publicContext(site.tenantId, slug),
        {
          facilityId: facilityId!,
          branchId,
          doctorId: doctor.id,
          serviceId: service?.id ?? null,
          date: input.requestedDate,
          startsAt: input.requestedStartsAt,
          endsAt: input.requestedEndsAt,
          allowedDoctorIds: new Set(publicSite.catalog.doctors.map(({ id }) => id)),
          allowedServiceIds: new Set(publicSite.catalog.services.map(({ id }) => id)),
        },
      )
        : null;
    return this.bookingRequests.create(site.tenantId, slug, {
      fullName: input.fullName,
      phone: input.phone,
      doctorId: doctor?.id ?? null,
      doctorName: doctor?.displayName ?? null,
      serviceId: service?.id ?? null,
      serviceName: service?.name ?? null,
      branchId: branch?.id ?? null,
      branchName: branch?.name ?? null,
      requestedDate: input.requestedDate ?? null,
      requestedStartsAt: input.requestedStartsAt ?? null,
      requestedEndsAt: input.requestedEndsAt ?? null,
      requestedTimeZone: requestedSlot?.timeZone ?? null,
      requestedLocalStart: requestedSlot?.localStart ?? null,
      requestedLocalEnd: requestedSlot?.localEnd ?? null,
    });
  }

  async publicAvailability(
    slug: string,
    query: ClinicWebsiteAvailabilityQuery,
  ): Promise<Awaited<ReturnType<ClinicWebsiteAvailabilityService['slots']>>> {
    const site = await this.store.findPublishedBySlug(slug);
    const publicSite = await this.toPublicSite(site);
    const section = publicSite.publishedVersion.draft.pages
      .flatMap((page) => page.sections)
      .find(
        (item) =>
          item.type === 'booking' &&
          (!query.sectionId || item.id === query.sectionId) &&
          (!query.doctorId || item.sourceIds.includes(query.doctorId)) &&
          (!query.serviceId || item.sourceIds.includes(query.serviceId)),
      );
    const facilityId = section?.content.facilityId;
    if (!section || !facilityId) throw new ClinicWebsiteBookingUnavailableError();
    const configuredBranchId = section.content.branchId ?? null;
    if (configuredBranchId && query.branchId && query.branchId !== configuredBranchId) {
      throw new ClinicWebsiteBookingUnavailableError();
    }
    const branchId = configuredBranchId ?? query.branchId ?? null;
    return this.availability.slots(this.publicContext(site.tenantId, slug), {
      facilityId,
      branchId,
      doctorId: query.doctorId,
      serviceId: query.serviceId ?? null,
      date: query.date,
      allowedDoctorIds: new Set(publicSite.catalog.doctors.map(({ id }) => id)),
      allowedServiceIds: new Set(publicSite.catalog.services.map(({ id }) => id)),
    });
  }

  listBookingRequests(context: TrustedTenantContext): Promise<ClinicWebsiteBookingRequest[]> {
    return this.bookingRequests.list(context.tenantId);
  }

  updateBookingRequest(
    context: TrustedTenantContext,
    requestId: string,
    status: ClinicWebsiteBookingRequestStatus,
    actorId: string,
  ): Promise<ClinicWebsiteBookingRequest> {
    return this.bookingRequests.changeStatus(context.tenantId, requestId, status, actorId);
  }

  private async toPublicSite(site: PublishedClinicWebsite): Promise<PublicClinicWebsite> {
    const draft = {
      ...site.draft,
      pages: site.draft.pages.filter((page) => page.visible),
    };
    const selectedIds = this.selectedCatalogIds(draft);
    const [catalog, locations] = await Promise.all([
      this.loadCatalog(site.tenantId, selectedIds),
      this.availability.publicLocations(site.tenantId, draft),
    ]);
    return {
      publishedVersion: {
        version: site.version,
        publishedAt: site.publishedAt,
        draft,
      },
      catalog: { ...catalog, ...locations },
    };
  }

  private async loadCatalog(
    tenantId: string,
    selected?: { doctors: Set<string>; services: Set<string> },
  ): Promise<Pick<ClinicWebsiteCatalog, 'doctors' | 'services'>> {
    const [doctors, services] = await Promise.all([
      this.doctors.listForTenant(tenantId, {
        status: 'ACTIVE',
        limit: 100,
        offset: 0,
      }),
      this.services.list(tenantId, {
        status: 'ACTIVE',
        limit: 100,
        offset: 0,
      }),
    ]);
    return {
      doctors: doctors
        .filter(
          (doctor) =>
            doctor.status === 'ACTIVE' &&
            doctor.staff.status === 'ACTIVE' &&
            Boolean(doctor.professionalDisplayName) &&
            (!selected || selected.doctors.has(doctor.id)),
        )
        .map((doctor) => ({
          id: doctor.id,
          displayName: doctor.professionalDisplayName!,
          title: doctor.professionalTitle,
          bio: doctor.bio,
          specialties: doctor.specialtyAssignments
            .filter((assignment) => assignment.specialty.status === 'ACTIVE')
            .map((assignment) => assignment.specialty.name),
        })),
      services: services.items
        .filter(
          (service) =>
            service.status === 'ACTIVE' && (!selected || selected.services.has(service.id)),
        )
        .map((service) => ({
          id: service.id,
          name: service.name,
          description: service.description,
        })),
    };
  }

  private selectedCatalogIds(draft: PublishedClinicWebsite['draft']): {
    doctors: Set<string>;
    services: Set<string>;
  } {
    const doctors = new Set<string>();
    const services = new Set<string>();
    for (const page of draft.pages) {
      if (!page.visible) continue;
      for (const section of page.sections) {
        if (!['doctorList', 'serviceList', 'booking'].includes(section.type)) continue;
        for (const id of section.sourceIds) {
          if (section.type === 'doctorList') doctors.add(id);
          else if (section.type === 'serviceList') services.add(id);
          else {
            doctors.add(id);
            services.add(id);
          }
        }
      }
    }
    return { doctors, services };
  }

  private publicContext(tenantId: string, slug: string): TrustedPublicClinicWebsiteContext {
    return createTrustedPublicClinicWebsiteContext(tenantId, slug);
  }

  private parseDraft(draft: unknown): ClinicWebsiteDraft | null {
    const parsed = clinicWebsiteDraftSchema.safeParse(draft);
    return parsed.success ? parsed.data : null;
  }
}
