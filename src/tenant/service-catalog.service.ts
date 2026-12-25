import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PlatformAuditEventType, TenantCatalogStatus } from '../common/domain-enums';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import type { TrustedSecurityContext } from '../platform-security/platform-security.types';
import { TenantContextInvalidError, TenantContextRequiredError } from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import { hasValidTenantActorIdentity } from './tenant-context.contract';
import { tenantIdSchema } from './tenant.dto';
import {
  createServiceSchema,
  listServicesQuerySchema,
  MAX_SERVICE_LIST_OFFSET,
  serviceIdSchema,
  updateServiceSchema,
  type CreateServiceInput,
  type ListServicesQuery,
  type UpdateServiceInput,
} from './service-catalog.dto';
import {
  ServiceCodeConflictError,
  ServiceConflictError,
  ServiceIdInvalidError,
  ServiceInputValidationError,
  ServiceLifecycleConflictError,
  ServiceNameConflictError,
  ServiceNotFoundError,
} from './service-catalog.errors';
import { clinicServicePriceSchema, clinicServicePricesQuerySchema } from './clinic-finance.dto';
import type { ClinicServicePrice, ClinicServicePriceView } from './clinic-finance.model';
import { ClinicFinanceRepository } from './clinic-finance.repository';
import {
  ClinicFinanceInputError,
  ClinicServicePriceConflictError,
  ClinicServicePriceUnavailableError,
} from './clinic-finance.errors';
import { isSupportedCurrencyCode } from './clinic-finance.calculation';
import {
  SERVICE_CATALOG_PERSISTENCE,
  type ServiceCatalogMutationResult,
  type ServiceCatalogPersistencePort,
  type ServiceCatalogRecord,
} from '../persistence/platform-persistence.ports';

export type ServiceCatalogAuditContext = Pick<
  TrustedSecurityContext,
  'requestId' | 'ipAddress' | 'userAgent'
>;

@Injectable()
export class ServiceCatalogService {
  constructor(
    @Inject(SERVICE_CATALOG_PERSISTENCE)
    private readonly services: ServiceCatalogPersistencePort,
    private readonly audit: PlatformAuditService,
    @Optional()
    @Inject(ClinicFinanceRepository)
    private readonly finance?: ClinicFinanceRepository,
  ) {}

  async listPrices(
    context: TrustedTenantContext,
    query: { serviceId?: string; limit: number; offset: number },
  ): Promise<{
    items: ClinicServicePriceView[];
    total: number;
    limit: number;
    offset: number;
    hasNext: boolean;
  }> {
    this.tenantId(context);
    if (!this.finance) throw new ClinicFinanceInputError();
    const parsed = clinicServicePricesQuerySchema.safeParse(query);
    if (!parsed.success) throw new ServiceInputValidationError();
    const result = await this.finance.listServicePrices(context, parsed.data);
    return {
      ...result,
      items: result.items.map((price) => {
        const view = { ...price };
        delete (view as Partial<ClinicServicePrice>).tenantId;
        delete (view as Partial<ClinicServicePrice>).changedBy;
        return view;
      }),
      hasNext: parsed.data.offset + result.items.length < result.total,
    };
  }

  async listForFinance(context: TrustedTenantContext) {
    const services = await this.list(context, {
      status: TenantCatalogStatus.ACTIVE,
      limit: 100,
      offset: 0,
    });
    if (!this.finance) throw new ClinicFinanceInputError();
    const items = await Promise.all(
      services.items.map(async (service) => {
        const pricePage = await this.finance!.listServicePrices(context, {
          serviceId: service.id,
          limit: 1,
          offset: 0,
        });
        const latestPrice = pricePage.items[0];
        return {
          id: service.id,
          name: service.name,
          code: service.code,
          latestPrice: latestPrice
            ? {
                id: latestPrice.id,
                version: latestPrice.version,
                effectiveFrom: latestPrice.effectiveFrom,
                unitPriceMinor: latestPrice.unitPriceMinor,
                currencyCode: latestPrice.currencyCode,
              }
            : null,
        };
      }),
    );
    return { items, total: services.total, limit: services.limit, offset: services.offset };
  }

  async setPrice(
    context: TrustedTenantContext,
    serviceId: string,
    input: unknown,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicServicePriceView> {
    this.tenantId(context);
    this.assertActor(context, actor);
    if (!this.finance) throw new ClinicFinanceInputError();
    const service = await this.findById(context, serviceId);
    if (service.status !== TenantCatalogStatus.ACTIVE) throw new ServiceLifecycleConflictError();
    const parsed = clinicServicePriceSchema.safeParse(input);
    if (!parsed.success) throw new ServiceInputValidationError();
    const settings = await this.finance.getSettings(context);
    if (!isSupportedCurrencyCode(settings.currencyCode)) throw new ClinicFinanceInputError();
    const now = new Date();
    const price: ClinicServicePrice = {
      id: randomUUID(),
      tenantId: context.tenantId,
      serviceId: service.id,
      version: parsed.data.expectedVersion + 1,
      effectiveFrom: parsed.data.effectiveFrom,
      unitPriceMinor: parsed.data.unitPriceMinor,
      currencyCode: settings.currencyCode,
      changedAt: now,
      changedBy: actor.userId,
    };
    const saved = await this.finance.appendServicePrice(
      context,
      price,
      parsed.data.expectedVersion,
    );
    if (!saved) throw new ClinicServicePriceConflictError();
    const view = { ...saved };
    delete (view as Partial<ClinicServicePrice>).tenantId;
    delete (view as Partial<ClinicServicePrice>).changedBy;
    return view;
  }

  async priceForDate(
    context: TrustedTenantContext,
    serviceId: string,
    effectiveOn: string,
    currencyCode: string,
  ): Promise<ClinicServicePrice> {
    this.tenantId(context);
    if (!this.finance) throw new ClinicServicePriceUnavailableError();
    const service = await this.findById(context, serviceId);
    if (service.status !== TenantCatalogStatus.ACTIVE) {
      throw new ClinicServicePriceUnavailableError();
    }
    let offset = 0;
    let selected: ClinicServicePrice | null = null;
    while (offset < 10_000) {
      const page = await this.finance.listServicePrices(context, {
        serviceId: service.id,
        limit: 100,
        offset,
      });
      for (const price of page.items) {
        if (
          price.effectiveFrom <= effectiveOn &&
          price.currencyCode === currencyCode &&
          (!selected ||
            price.effectiveFrom > selected.effectiveFrom ||
            (price.effectiveFrom === selected.effectiveFrom && price.version > selected.version))
        ) {
          selected = price;
        }
      }
      offset += page.items.length;
      if (page.items.length === 0 || offset >= page.total) break;
    }
    if (selected) return selected;
    throw new ClinicServicePriceUnavailableError();
  }

  async create(
    context: TrustedTenantContext,
    input: CreateServiceInput,
    actor: AuthenticatedPlatformUser,
    requestContext: ServiceCatalogAuditContext = {},
  ): Promise<ServiceCatalogRecord> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const parsed = createServiceSchema.safeParse(input);
    if (!parsed.success) throw new ServiceInputValidationError();

    const record = this.changedRecord(await this.services.create(tenantId, parsed.data));
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.SERVICE_CREATED,
      actorUserId: actor.userId,
      sessionId: actor.sessionId,
      subjectTenantId: tenantId,
      ...requestContext,
      metadata: {
        targetType: 'SERVICE',
        targetId: record.id,
        action: 'created',
        status: record.status,
      },
    });
    return record;
  }

  async list(
    context: TrustedTenantContext,
    query: ListServicesQuery,
  ): Promise<{
    items: ServiceCatalogRecord[];
    limit: number;
    offset: number;
    total: number;
    hasNext: boolean;
  }> {
    const tenantId = this.tenantId(context);
    const parsed = listServicesQuerySchema.safeParse(query);
    if (!parsed.success) throw new ServiceInputValidationError();
    const { limit, offset } = parsed.data;
    const { items, total } = await this.services.list(tenantId, parsed.data);
    const nextOffset = offset + limit;
    const hasNext = nextOffset <= MAX_SERVICE_LIST_OFFSET && nextOffset < total;
    return { items, limit, offset, total, hasNext };
  }

  async findById(context: TrustedTenantContext, id: string): Promise<ServiceCatalogRecord> {
    const tenantId = this.tenantId(context);
    const serviceId = this.serviceId(id);
    const record = await this.services.findById(tenantId, serviceId);
    if (!record) throw new ServiceNotFoundError();
    return record;
  }

  async update(
    context: TrustedTenantContext,
    id: string,
    input: UpdateServiceInput,
    actor: AuthenticatedPlatformUser,
    requestContext: ServiceCatalogAuditContext = {},
  ): Promise<ServiceCatalogRecord> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const serviceId = this.serviceId(id);
    const parsed = updateServiceSchema.safeParse(input);
    if (!parsed.success) throw new ServiceInputValidationError();

    const record = this.changedRecord(await this.services.update(tenantId, serviceId, parsed.data));
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.SERVICE_UPDATED,
      actorUserId: actor.userId,
      sessionId: actor.sessionId,
      subjectTenantId: tenantId,
      ...requestContext,
      metadata: {
        targetType: 'SERVICE',
        targetId: record.id,
        action: 'updated',
        changedFields: [
          ...(parsed.data.name !== undefined ? ['name'] : []),
          ...(parsed.data.code !== undefined ? ['code'] : []),
          ...(parsed.data.description !== undefined ? ['description'] : []),
          ...(parsed.data.websitePrice !== undefined ? ['websitePrice'] : []),
        ].join(','),
      },
    });
    return record;
  }

  activate(
    context: TrustedTenantContext,
    id: string,
    actor: AuthenticatedPlatformUser,
    requestContext: ServiceCatalogAuditContext = {},
  ): Promise<ServiceCatalogRecord> {
    return this.transition(context, id, TenantCatalogStatus.ACTIVE, actor, requestContext);
  }

  suspend(
    context: TrustedTenantContext,
    id: string,
    actor: AuthenticatedPlatformUser,
    requestContext: ServiceCatalogAuditContext = {},
  ): Promise<ServiceCatalogRecord> {
    return this.transition(context, id, TenantCatalogStatus.SUSPENDED, actor, requestContext);
  }

  deactivate(
    context: TrustedTenantContext,
    id: string,
    actor: AuthenticatedPlatformUser,
    requestContext: ServiceCatalogAuditContext = {},
  ): Promise<ServiceCatalogRecord> {
    return this.transition(context, id, TenantCatalogStatus.DEACTIVATED, actor, requestContext);
  }

  private async transition(
    context: TrustedTenantContext,
    id: string,
    nextStatus: TenantCatalogStatus,
    actor: AuthenticatedPlatformUser,
    requestContext: ServiceCatalogAuditContext,
  ): Promise<ServiceCatalogRecord> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const serviceId = this.serviceId(id);
    const current = await this.services.findById(tenantId, serviceId);
    if (!current) throw new ServiceNotFoundError();
    if (current.status === nextStatus) return current;
    if (!this.canTransition(current.status, nextStatus)) {
      throw new ServiceLifecycleConflictError();
    }

    const changedAt = new Date();
    const result = await this.services.changeStatusIfCurrent(
      tenantId,
      serviceId,
      current.status,
      nextStatus,
      changedAt,
    );
    if (result.kind === 'tenant-inactive') throw new TenantContextInvalidError();
    if (result.kind === 'not-found') throw new ServiceNotFoundError();
    if (result.kind === 'name-conflict') throw new ServiceNameConflictError();
    if (result.kind === 'code-conflict') throw new ServiceCodeConflictError();
    if (result.kind === 'conflict') throw new ServiceConflictError();
    if (result.kind === 'not-changed') {
      const latest = await this.services.findById(tenantId, serviceId);
      if (!latest) throw new ServiceNotFoundError();
      if (latest.status === nextStatus) return latest;
      throw new ServiceLifecycleConflictError();
    }
    const record = result.record;
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.SERVICE_STATUS_CHANGED,
      actorUserId: actor.userId,
      sessionId: actor.sessionId,
      subjectTenantId: tenantId,
      ...requestContext,
      metadata: {
        targetType: 'SERVICE',
        targetId: record.id,
        action:
          nextStatus === TenantCatalogStatus.ACTIVE
            ? 'activated'
            : nextStatus === TenantCatalogStatus.SUSPENDED
              ? 'suspended'
              : 'deactivated',
        fromStatus: current.status,
        toStatus: record.status,
      },
    });
    return record;
  }

  private changedRecord(result: ServiceCatalogMutationResult): ServiceCatalogRecord {
    if (result.kind === 'changed') return result.record;
    if (result.kind === 'tenant-inactive') throw new TenantContextInvalidError();
    if (result.kind === 'not-found') throw new ServiceNotFoundError();
    if (result.kind === 'name-conflict') throw new ServiceNameConflictError();
    if (result.kind === 'code-conflict') throw new ServiceCodeConflictError();
    throw new ServiceConflictError();
  }

  private tenantId(context: TrustedTenantContext): string {
    if (!context) throw new TenantContextRequiredError();
    const tenantId = tenantIdSchema.safeParse(context.tenantId);
    if (
      !tenantId.success ||
      !hasValidTenantActorIdentity(context) ||
      !z.string().uuid().safeParse(context.platformUserId).success
    ) {
      throw new TenantContextInvalidError();
    }
    return tenantId.data;
  }

  private serviceId(id: string): string {
    const parsed = serviceIdSchema.safeParse(id);
    if (!parsed.success) throw new ServiceIdInvalidError();
    return parsed.data;
  }

  private assertActor(context: TrustedTenantContext, actor: AuthenticatedPlatformUser): void {
    if (
      !actor ||
      typeof actor.userId !== 'string' ||
      actor.userId.toLowerCase() !== context.platformUserId.toLowerCase()
    ) {
      throw new TenantContextInvalidError();
    }
  }

  private canTransition(current: TenantCatalogStatus, next: TenantCatalogStatus): boolean {
    if (current === TenantCatalogStatus.ACTIVE) {
      return next === TenantCatalogStatus.SUSPENDED || next === TenantCatalogStatus.DEACTIVATED;
    }
    if (current === TenantCatalogStatus.SUSPENDED) {
      return next === TenantCatalogStatus.ACTIVE || next === TenantCatalogStatus.DEACTIVATED;
    }
    return false;
  }
}
