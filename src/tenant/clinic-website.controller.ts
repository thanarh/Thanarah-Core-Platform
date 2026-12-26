import { publicQuotaIp } from '../common/public-quota-ip';
import type { FastifyRequest } from 'fastify';
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ClinicWebsiteService } from './clinic-website.service';
import {
  clinicWebsiteAssistantInputSchema,
  clinicWebsiteSlugParamSchema,
  clinicWebsiteVersionBodySchema,
  clinicWebsiteVersionParamSchema,
  clinicWebsiteBookingRequestIdParamSchema,
  clinicWebsiteBookingRequestInputSchema,
  clinicWebsiteContactInputSchema,
  type ClinicWebsiteContactInput,
  clinicWebsiteBookingRequestStatusSchema,
  clinicWebsiteAvailabilityQuerySchema,
  saveClinicWebsiteDraftSchema,
  type ClinicWebsiteAssistantInput,
  type ClinicWebsiteBookingRequestInput,
  type ClinicWebsiteBookingRequestStatusInput,
  type ClinicWebsiteAvailabilityQuery,
  type ClinicWebsiteVersionInput,
  type SaveClinicWebsiteDraftInput,
} from './clinic-website.dto';
import { TenantAuthorizationGuard } from './tenant-authorization.guard';
import { CurrentTenantContext } from './tenant-current-context.decorator';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantContextGuard } from './tenant-context.guard';
import { RequireTenantPermissions } from './tenant-require-permissions.decorator';

@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/clinic-website`)
export class ClinicWebsiteController {
  constructor(@Inject(ClinicWebsiteService) private readonly websites: ClinicWebsiteService) {}

  @Get()
  @RequireTenantPermissions('tenant.websites.manage')
  get(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): ReturnType<ClinicWebsiteService['get']> {
    return this.websites.get(context, actor.userId);
  }

  @Get('catalog')
  @RequireTenantPermissions('tenant.websites.manage')
  catalog(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): ReturnType<ClinicWebsiteService['editorCatalog']> {
    return this.websites.editorCatalog(context);
  }

  @Post('draft')
  @RequireTenantPermissions('tenant.websites.manage')
  saveDraft(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(saveClinicWebsiteDraftSchema)) body: SaveClinicWebsiteDraftInput,
  ): ReturnType<ClinicWebsiteService['saveDraft']> {
    return this.websites.saveDraft(context, actor.userId, body.expectedVersion, body.draft);
  }

  @Post('publish')
  @RequireTenantPermissions('tenant.websites.manage')
  publish(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(clinicWebsiteVersionBodySchema)) body: ClinicWebsiteVersionInput,
  ): ReturnType<ClinicWebsiteService['publish']> {
    return this.websites.publish(context, actor.userId, body.expectedVersion);
  }

  @Get('versions')
  @RequireTenantPermissions('tenant.websites.manage')
  async versions(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): Promise<{ items: Awaited<ReturnType<ClinicWebsiteService['listVersions']>> }> {
    return { items: await this.websites.listVersions(context) };
  }

  @Post('versions/:version/restore')
  @RequireTenantPermissions('tenant.websites.manage')
  restore(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('version', new ZodValidationPipe(clinicWebsiteVersionParamSchema)) version: number,
    @Body(new ZodValidationPipe(clinicWebsiteVersionBodySchema)) body: ClinicWebsiteVersionInput,
  ): ReturnType<ClinicWebsiteService['restore']> {
    return this.websites.restore(context, actor.userId, version, body.expectedVersion);
  }

  @Get('booking-requests')
  @RequireTenantPermissions('tenant.websites.manage')
  async bookingRequests(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): Promise<{ items: Awaited<ReturnType<ClinicWebsiteService['listBookingRequests']>> }> {
    return { items: await this.websites.listBookingRequests(context) };
  }

  @Post('booking-requests/:requestId/status')
  @RequireTenantPermissions('tenant.websites.manage')
  updateBookingRequest(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('requestId', new ZodValidationPipe(clinicWebsiteBookingRequestIdParamSchema))
    requestId: string,
    @Body(new ZodValidationPipe(clinicWebsiteBookingRequestStatusSchema))
    body: ClinicWebsiteBookingRequestStatusInput,
  ): ReturnType<ClinicWebsiteService['updateBookingRequest']> {
    return this.websites.updateBookingRequest(context, requestId, body.status, actor.userId);
  }
}

@Controller(`${APP_CONSTANTS.apiVersion}/public/clinic-sites`)
export class PublicClinicWebsiteController {
  constructor(@Inject(ClinicWebsiteService) private readonly websites: ClinicWebsiteService) {}

  @Get('by-host')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  getByHost(
    @Headers('host') host: string | undefined,
  ): ReturnType<ClinicWebsiteService['publicSiteByHost']> {
    return this.websites.publicSiteByHost(host || '');
  }

  @Get(':slug')
  @Public()
  get(
    @Param('slug', new ZodValidationPipe(clinicWebsiteSlugParamSchema)) slug: string,
  ): ReturnType<ClinicWebsiteService['publicSite']> {
    return this.websites.publicSite(slug);
  }

  @Get(':slug/availability')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  availability(
    @Param('slug', new ZodValidationPipe(clinicWebsiteSlugParamSchema)) slug: string,
    @Query(new ZodValidationPipe(clinicWebsiteAvailabilityQuerySchema))
    query: ClinicWebsiteAvailabilityQuery,
  ): ReturnType<ClinicWebsiteService['publicAvailability']> {
    return this.websites.publicAvailability(slug, query);
  }

  @Post(':slug/contact')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  contact(
    @Param('slug', new ZodValidationPipe(clinicWebsiteSlugParamSchema)) slug: string,
    @Body(new ZodValidationPipe(clinicWebsiteContactInputSchema)) body: ClinicWebsiteContactInput,
  ): ReturnType<ClinicWebsiteService['createContactRequest']> {
    return this.websites.createContactRequest(slug, body as { fullName: string; phone: string; message: string });
  }

  @Post(':slug/booking-requests')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createBookingRequest(
    @Param('slug', new ZodValidationPipe(clinicWebsiteSlugParamSchema)) slug: string,
    @Body(new ZodValidationPipe(clinicWebsiteBookingRequestInputSchema))
    body: ClinicWebsiteBookingRequestInput,
  ): ReturnType<ClinicWebsiteService['createBookingRequest']> {
    return this.websites.createBookingRequest(slug, body);
  }

  @Post(':slug/assistant')
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  assistant(
    @Param('slug', new ZodValidationPipe(clinicWebsiteSlugParamSchema)) slug: string,
    @Body(new ZodValidationPipe(clinicWebsiteAssistantInputSchema))
    body: ClinicWebsiteAssistantInput,
    @Req() request: FastifyRequest,
    @Headers('x-request-proof') proof?: string,
  ): ReturnType<ClinicWebsiteService['publicAssistant']> {
    return this.websites.publicAssistant(slug, body, publicQuotaIp(request), proof);
  }
}
