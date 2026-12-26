import { digest, validProof } from '../common/public-resource-limits';
import { reserveAssistant } from './website-assistant-budget';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { domainToASCII } from 'node:url';
import { clinicSubdomainFromHost } from './clinic-subdomain';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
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
  ClinicWebsiteNotPublishedError,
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
  ClinicWebsiteAssistantInput,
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
  services: Array<{
    id: string;
    name: string;
    description: string | null;
    websitePrice: {
      amountMinor: number;
      currencyCode: 'SAR';
      includesTax: boolean;
    } | null;
  }>;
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
    @Optional()
    @Inject(PlatformMongoClientManager)
    private readonly mongo?: PlatformMongoClientManager,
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

  async publicSiteByHost(hostHeader: string): Promise<PublicClinicWebsite & { slug: string }> {
    const rawHost = hostHeader.trim().toLowerCase().replace(/\.$/u, '');
    const hostname = rawHost.startsWith('[') ? '' : rawHost.replace(/:\d+$/u, '');
    const host = domainToASCII(hostname);
    if (
      !host ||
      host.length > 253 ||
      !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(host)
    ) {
      throw new ClinicWebsiteNotPublishedError();
    }
    const clinicSubdomain = clinicSubdomainFromHost(host);
    const belongsToPlatformDomain = host === 'thanarah.com' || host.endsWith('.thanarah.com');
    if (belongsToPlatformDomain && !clinicSubdomain) {
      throw new ClinicWebsiteNotPublishedError();
    }
    const site = clinicSubdomain
      ? await this.store.findPublishedByTenantSlug(clinicSubdomain).catch((error: unknown) => {
          // A verified custom domain may itself be a thanarah.com subdomain that is not a slug.
          if (!(error instanceof ClinicWebsiteNotPublishedError)) throw error;
          return this.store.findPublishedByCustomDomain(host);
        })
      : await this.store.findPublishedByCustomDomain(host);
    return { ...(await this.toPublicSite(site)), slug: site.draft.slug };
  }

  /** A question from the site's contact form; it shares the clinic's request inbox. */
  async createContactRequest(
    slug: string,
    input: { fullName: string; phone: string; message: string },
  ): Promise<{ reference: string; receivedAt: Date }> {
    const site = await this.store.findPublishedBySlug(slug);
    return this.bookingRequests.create(site.tenantId, slug, {
      fullName: input.fullName,
      phone: input.phone,
      message: input.message,
      doctorId: null,
      doctorName: null,
      serviceId: null,
      serviceName: null,
      branchId: null,
      branchName: null,
      requestedDate: null,
      requestedStartsAt: null,
      requestedEndsAt: null,
      requestedTimeZone: null,
      requestedLocalStart: null,
      requestedLocalEnd: null,
    });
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
      ? publicSite.catalog.doctors.find((item) => item.id === input.doctorId)
      : undefined;
    const service = input.serviceId
      ? publicSite.catalog.services.find((item) => item.id === input.serviceId)
      : undefined;
    if ((input.doctorId && !doctor) || (input.serviceId && !service)) {
      throw new ClinicWebsiteInputError();
    }
    const facilityId = bookingSection.content.facilityId;
    if (
      (input.requestedDate || input.requestedStartsAt || input.requestedEndsAt) &&
      (!facilityId ||
        !doctor ||
        !input.requestedDate ||
        !input.requestedStartsAt ||
        !input.requestedEndsAt)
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
        ? await this.availability.assertSlotAvailable(this.publicContext(site.tenantId, slug), {
            facilityId: facilityId!,
            branchId,
            doctorId: doctor.id,
            serviceId: service?.id ?? null,
            date: input.requestedDate,
            startsAt: input.requestedStartsAt,
            endsAt: input.requestedEndsAt,
            allowedDoctorIds: new Set(publicSite.catalog.doctors.map(({ id }) => id)),
            allowedServiceIds: new Set(publicSite.catalog.services.map(({ id }) => id)),
          })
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

  async whatsAppCatalog(tenantId: string) {
    const catalog = await this.loadCatalog(tenantId);
    return {
      doctorNames: catalog.doctors.slice(0, 15).map((d) => d.displayName),
      serviceNames: catalog.services.slice(0, 15).map((s) => s.name),
    };
  }

  // Intake only. A staff user must book via the normal atomic appointment command.
  async requestWhatsAppSlot(
    tenantId: string,
    input: {
      date: string;
      time: string;
      phone: string;
      fullName: string;
      doctorName?: string;
      serviceName?: string;
    },
  ) {
    const catalog = await this.loadCatalog(tenantId);
    const normalize = (name: string) =>
      name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
    const requestedDoctor = normalize(input.doctorName || '');
    const doctors = catalog.doctors.filter(
      (d) =>
        !requestedDoctor ||
        [d.displayName, `${d.title || ''} ${d.displayName}`].some(
          (name) => normalize(name) === requestedDoctor,
        ),
    );
    if (doctors.length !== 1) return { needsDoctor: true as const };
    const requestedService = input.serviceName?.trim();
    const services = catalog.services.filter(
      (s) => requestedService && normalize(s.name) === normalize(requestedService),
    );
    const doctor = doctors[0],
      service = services.length === 1 ? services[0] : undefined;
    const { facilities, branches } = await this.availability.editorLocations(tenantId);
    if (facilities.length !== 1 || branches.length > 1) return null;
    const branch = branches[0];
    const availability = await this.availability.slots(this.publicContext(tenantId, 'whatsapp'), {
      facilityId: facilities[0].id,
      branchId: branch?.id ?? null,
      doctorId: doctor.id,
      serviceId: service?.id ?? null,
      date: input.date,
      allowedDoctorIds: new Set([doctor.id]),
      allowedServiceIds: new Set(service ? [service.id] : []),
    });
    const slot = availability.slots.find(
      (x) => x.localStart === input.time && Date.parse(x.startsAt) > Date.now(),
    );
    if (!slot) return null;
    return this.bookingRequests.create(tenantId, 'whatsapp', {
      source: 'WHATSAPP_AI',
      fullName: input.fullName,
      phone: input.phone,
      doctorId: doctor.id,
      doctorName: doctor.displayName,
      serviceId: service?.id ?? null,
      serviceName: service?.name ?? (requestedService || null),
      branchId: branch?.id ?? null,
      branchName: branch?.name ?? null,
      requestedDate: input.date,
      requestedStartsAt: new Date(slot.startsAt),
      requestedEndsAt: new Date(slot.endsAt),
      requestedTimeZone: availability.timeZone,
      requestedLocalStart: slot.localStart,
      requestedLocalEnd: slot.localEnd,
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
          websitePrice: service.websitePrice ?? null,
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

  private readonly publicReplies = new Map<string, { reply: string; expires: number }>();

  async publicAssistant(
    slug: string,
    input: ClinicWebsiteAssistantInput,
    ip?: string | null,
    proof?: string,
  ): Promise<{
    clinicName: string;
    reply: string;
    sources: Array<{ title: string; kind: string }>;
    suggestedAction: 'BOOK_APPOINTMENT' | 'VIEW_SERVICES' | null;
    estimatedCostSar: number;
  }> {
    const site = await this.store.findPublishedBySlug(slug);
    const publicSite = await this.toPublicSite(site);
    const question = input.question.trim();
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(question) || /\b\d{9,}\b/.test(question)) {
      throw new ClinicWebsiteInputError();
    }

    const clinicName = publicSite.publishedVersion.draft.brand?.name || 'العيادة';
    const qLower = question.toLowerCase();
    const sources: Array<{ title: string; kind: string }> = [];
    const parts: string[] = [];
    let suggestedAction: 'BOOK_APPOINTMENT' | 'VIEW_SERVICES' | null = null;

    if (/(حجز|موعد|مواعيد|احجز|book|appointment)/i.test(qLower)) {
      suggestedAction = 'BOOK_APPOINTMENT';
      parts.push(
        `يمكنك حجز موعدك مباشرة من قسم الحجز في موقع ${clinicName} باختيار الخدمة والطبيب واليوم المناسب، وسيتواصل معك فريق الاستقبال لتأكيد الموعد.`,
      );
      sources.push({ title: 'نظام حجز المواعيد المباشر', kind: 'BOOKING' });
    }

    if (/(خدم|سعر|أسعار|باقة|كشف|علاج|service|price)/i.test(qLower)) {
      suggestedAction = suggestedAction ?? 'VIEW_SERVICES';
      if (publicSite.catalog.services.length) {
        const list = publicSite.catalog.services
          .slice(0, 6)
          .map((s) => `• ${s.name}${s.description ? ` — ${s.description}` : ''}`)
          .join('\n');
        parts.push(`الخدمات المتوفرة حالياً في ${clinicName}:\n${list}`);
        sources.push({ title: 'دليل خدمات العيادة', kind: 'SERVICES' });
      }
    }

    if (/(طبيب|أطباء|دكتور|فروع|فرع|موقع|عنوان|doctor|branch|location)/i.test(qLower)) {
      if (publicSite.catalog.doctors.length) {
        const docs = publicSite.catalog.doctors
          .slice(0, 5)
          .map((d) => `• ${d.displayName}${d.title ? ` (${d.title})` : ''}`)
          .join('\n');
        parts.push(`الأطباء المتاحون:\n${docs}`);
        sources.push({ title: 'فريق الأطباء', kind: 'DOCTORS' });
      }
      if (publicSite.catalog.branches.length) {
        const brs = publicSite.catalog.branches.map((b) => `• ${b.name}`).join('\n');
        parts.push(`الفروع:\n${brs}`);
        sources.push({ title: 'فروع العيادة', kind: 'BRANCHES' });
      }
    }

    if (this.mongo) {
      try {
        const db = await this.mongo.getDatabase();
        const terms = question
          .split(/\s+/)
          .map((t) => t.replace(/[^\p{L}\p{N}]+/gu, '').trim())
          .filter((t) => t.length >= 2)
          .slice(0, 6);
        const docs = await db
          .collection<{ title?: string; content?: string; audience?: string }>(
            'tenant_ai_knowledge',
          )
          .find({
            tenantId: site.tenantId,
            status: 'ACTIVE',
            audience: { $in: ['PATIENT', 'SHARED'] },
          })
          .limit(20)
          .toArray();
        const scored = docs
          .map((doc) => {
            const hay = `${doc.title || ''} ${doc.content || ''}`.toLowerCase();
            const hits = terms.filter((t) => hay.includes(t.toLowerCase())).length;
            return { doc, hits };
          })
          .filter((x) => x.hits > 0)
          .sort((a, b) => b.hits - a.hits)
          .slice(0, 2);
        for (const item of scored) {
          parts.push(
            `${item.doc.title || 'معلومة العيادة'}: ${String(item.doc.content || '').slice(0, 320)}`,
          );
          sources.push({ title: item.doc.title || 'قاعدة معرفة العيادة', kind: 'KNOWLEDGE' });
        }
      } catch {
        // Keep catalog-grounded response available even if knowledge collection is empty.
      }
    }

    const openAiKey = (process.env.OPENAI_API_KEY || '').trim();
    const openAiModel = (process.env.OPENAI_MODEL || 'gpt-6.1-sol').trim();
    if (
      openAiKey &&
      this.mongo &&
      ip !== undefined &&
      proof &&
      validProof(`assistant:${slug}:${question}`, proof) &&
      process.env.NODE_ENV !== 'test' &&
      process.env.VITEST !== 'true'
    ) {
      try {
        const servicesText = publicSite.catalog.services.map((s) => s.name).join('، ');
        const doctorsText = publicSite.catalog.doctors.map((d) => d.displayName).join('، ');
        const messages = [
          {
            role: 'system',
            content: `أنت المساعد الذكي لموقع «${clinicName}». أجب باختصار ولطف باللهجة السعودية (أو الإنجليزية إذا سأل الزائر بالإنجليزية). الخدمات: ${servicesText || 'خدمات العيادة'}. الأطباء: ${doctorsText || 'فريق العيادة'}. المعلومات المطابقة: ${parts.join(' | ')}. لا تقدم تشخيصًا طبيًا، وشجع الزائر على حجز موعد عند رغبته.`,
          },
          { role: 'user', content: question },
        ];
        // Cache only fixed, non-personal FAQs with identical published context.
        const cacheKey = /^(services|doctors|booking|الخدمات|الأطباء|الحجز)$/iu.test(question)
          ? digest(JSON.stringify([site.tenantId, slug, openAiModel, messages]))
          : null;
        const cached = cacheKey && this.publicReplies.get(cacheKey);
        if (cached && cached.expires > Date.now())
          return { clinicName, reply: cached.reply, sources, suggestedAction, estimatedCostSar: 0 };
        const db = await this.mongo.getDatabase();
        if (
          !(await reserveAssistant(
            db,
            ip,
            site.tenantId,
            slug,
            question,
            proof,
            Buffer.byteLength(JSON.stringify(messages)),
          ))
        ) {
          throw new Error('Use local response');
        }
        const aiRes = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${openAiKey}`,
          },
          body: JSON.stringify({
            model: openAiModel,
            messages,
            max_completion_tokens: 280,
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (aiRes.ok) {
          const data = (await aiRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const aiText = data.choices?.[0]?.message?.content?.trim();
          if (aiText && aiText.length <= 2400) {
            if (cacheKey) {
              if (this.publicReplies.size >= 128)
                this.publicReplies.delete(this.publicReplies.keys().next().value!);
              this.publicReplies.set(cacheKey, { reply: aiText, expires: Date.now() + 300_000 });
            }
            return {
              clinicName,
              reply: aiText,
              sources,
              suggestedAction,
              estimatedCostSar: 0,
            };
          }
        }
      } catch {
        // Gracefully fall back to local grounded response below.
      }
    }

    if (!parts.length) {
      const svcPreview = publicSite.catalog.services
        .slice(0, 4)
        .map((s) => s.name)
        .join('، ');
      parts.push(
        `أهلاً بك في ${clinicName}. ${svcPreview ? `نقدّم خدمات مثل: ${svcPreview}. ` : ''}يمكنك سؤالي عن الخدمات، الأطباء، الفروع، أوقات الدوام، أو حجز موعدك مباشرة من الموقع.`,
      );
      suggestedAction = 'BOOK_APPOINTMENT';
    }

    return {
      clinicName,
      reply: parts.join('\n\n'),
      sources,
      suggestedAction,
      estimatedCostSar: 0,
    };
  }

  private publicContext(tenantId: string, slug: string): TrustedPublicClinicWebsiteContext {
    return createTrustedPublicClinicWebsiteContext(tenantId, slug);
  }

  private parseDraft(draft: unknown): ClinicWebsiteDraft | null {
    const parsed = clinicWebsiteDraftSchema.safeParse(draft);
    return parsed.success ? parsed.data : null;
  }
}
