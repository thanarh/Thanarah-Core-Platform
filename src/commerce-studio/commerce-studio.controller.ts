import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CurrentTenantContext } from '../tenant/tenant-current-context.decorator';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import { TenantAuthorizationGuard } from '../tenant/tenant-authorization.guard';
import { TenantContextGuard } from '../tenant/tenant-context.guard';
import { RequireTenantPermissions } from '../tenant/tenant-require-permissions.decorator';
import {
  createPublicStoreOrderSchema,
  createStudioProductSchema,
  createStudioProjectSchema,
  studioSlugParamSchema,
  updateStudioOrderStatusSchema,
  updateStudioProjectSchema,
  updateStudioProductSchema,
  studioProductImageSchema,
  studioRecordSchema,
  updateStudioRecordSchema,
  publicStudioRequestSchema,
  type CreatePublicStoreOrderInput,
  type CreateStudioProductInput,
  type CreateStudioProjectInput,
  type UpdateStudioOrderStatusInput,
  type UpdateStudioProjectInput,
  type UpdateStudioProductInput,
  type StudioRecordInput,
  type UpdateStudioRecordInput,
  type PublicStudioRequestInput,
} from './commerce-studio.dto';
import { CommerceStudioService } from './commerce-studio.service';

@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/studio`)
export class CommerceStudioController {
  constructor(
    @Inject(CommerceStudioService) private readonly studio: CommerceStudioService,
  ) {}

  @Get('projects')
  @RequireTenantPermissions('tenant.websites.manage')
  listProjects(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.studio.listProjects(context);
  }

  @Post('projects')
  @RequireTenantPermissions('tenant.websites.manage')
  createProject(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(createStudioProjectSchema)) body: CreateStudioProjectInput,
  ) {
    return this.studio.createProject(context, actor.userId, body);
  }

  @Patch('projects/:projectId')
  @RequireTenantPermissions('tenant.websites.manage')
  updateProject(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId') projectId: string,
    @Body(new ZodValidationPipe(updateStudioProjectSchema)) body: UpdateStudioProjectInput,
  ) {
    return this.studio.updateProject(context, projectId, body);
  }

  @Get('projects/:projectId/products')
  @RequireTenantPermissions('tenant.websites.manage')
  listProducts(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId') projectId: string,
  ) {
    return this.studio.listProducts(context, projectId);
  }

  @Post('projects/:projectId/products')
  @RequireTenantPermissions('tenant.websites.manage')
  createProduct(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId') projectId: string,
    @Body(new ZodValidationPipe(createStudioProductSchema)) body: CreateStudioProductInput,
  ) {
    return this.studio.createProduct(context, projectId, body);
  }

  @Delete('projects/:projectId/products/:productId')
  @RequireTenantPermissions('tenant.websites.manage')
  deleteProduct(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId') projectId: string,
    @Param('productId') productId: string,
  ) {
    return this.studio.deleteProduct(context, projectId, productId);
  }

  @Get('projects/:projectId/orders')
  @RequireTenantPermissions('tenant.websites.manage')
  listOrders(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId') projectId: string,
  ) {
    return this.studio.listOrders(context, projectId);
  }

  @Patch('projects/:projectId/orders/:orderId')
  @RequireTenantPermissions('tenant.websites.manage')
  updateOrderStatus(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId') projectId: string,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(updateStudioOrderStatusSchema))
    body: UpdateStudioOrderStatusInput,
  ) {
    return this.studio.updateOrderStatus(context, projectId, orderId, body);
  }

  @Patch('projects/:projectId/products/:productId')
  @RequireTenantPermissions('tenant.websites.manage')
  updateProduct(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId', new ZodValidationPipe(z.string().uuid())) projectId: string,
    @Param('productId', new ZodValidationPipe(z.string().uuid())) productId: string,
    @Body(new ZodValidationPipe(updateStudioProductSchema)) body: UpdateStudioProductInput,
  ) {
    return this.studio.updateProduct(context, projectId, productId, body);
  }

  @Put('projects/:projectId/products/:productId/image')
  @RequireTenantPermissions('tenant.websites.manage')
  setProductImage(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId', new ZodValidationPipe(z.string().uuid())) projectId: string,
    @Param('productId', new ZodValidationPipe(z.string().uuid())) productId: string,
    @Body(new ZodValidationPipe(studioProductImageSchema)) body: { data: string },
  ) {
    return this.studio.setProductImage(context, projectId, productId, body.data);
  }

  @Get('projects/:projectId/records')
  @RequireTenantPermissions('tenant.websites.manage')
  listRecords(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId', new ZodValidationPipe(z.string().uuid())) projectId: string,
  ) {
    return this.studio.listRecords(context, projectId);
  }

  @Post('projects/:projectId/records')
  @RequireTenantPermissions('tenant.websites.manage')
  createRecord(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId', new ZodValidationPipe(z.string().uuid())) projectId: string,
    @Body(new ZodValidationPipe(studioRecordSchema)) body: StudioRecordInput,
  ) {
    return this.studio.createRecord(context, projectId, body);
  }

  @Patch('projects/:projectId/records/:recordId')
  @RequireTenantPermissions('tenant.websites.manage')
  updateRecord(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId', new ZodValidationPipe(z.string().uuid())) projectId: string,
    @Param('recordId', new ZodValidationPipe(z.string().uuid())) recordId: string,
    @Body(new ZodValidationPipe(updateStudioRecordSchema)) body: UpdateStudioRecordInput,
  ) {
    return this.studio.updateRecord(context, projectId, recordId, body);
  }

  @Delete('projects/:projectId/records/:recordId')
  @RequireTenantPermissions('tenant.websites.manage')
  deleteRecord(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('projectId', new ZodValidationPipe(z.string().uuid())) projectId: string,
    @Param('recordId', new ZodValidationPipe(z.string().uuid())) recordId: string,
  ) {
    return this.studio.deleteRecord(context, projectId, recordId);
  }
}

@Controller(`${APP_CONSTANTS.apiVersion}/public/store`)
export class PublicCommerceStoreController {
  constructor(
    @Inject(CommerceStudioService) private readonly studio: CommerceStudioService,
  ) {}

  @Get('images/:imageId')
  @Public()
  async getImage(
    @Param('imageId', new ZodValidationPipe(z.string().uuid())) imageId: string,
    @Res() reply: FastifyReply,
  ) {
    const image = await this.studio.getPublicImage(imageId);
    // A new upload gets a new address, so the bytes behind one address never change.
    return reply
      .header('Content-Type', image.type)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .send(image.data);
  }

  @Get('by-clinic-site/:slug')
  @Public()
  getStoreForClinicSite(@Param('slug', new ZodValidationPipe(studioSlugParamSchema)) slug: string) {
    return this.studio.getPublicStoreForClinicSite(slug);
  }

  @Get(':slug')
  @Public()
  getStore(@Param('slug', new ZodValidationPipe(studioSlugParamSchema)) slug: string) {
    return this.studio.getPublicStore(slug);
  }

  @Post(':slug/orders')
  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  createOrder(
    @Param('slug', new ZodValidationPipe(studioSlugParamSchema)) slug: string,
    @Body(new ZodValidationPipe(createPublicStoreOrderSchema)) body: CreatePublicStoreOrderInput,
  ) {
    return this.studio.createPublicOrder(slug, body);
  }

  @Post(':slug/requests')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createRequest(
    @Param('slug', new ZodValidationPipe(studioSlugParamSchema)) slug: string,
    @Body(new ZodValidationPipe(publicStudioRequestSchema)) body: PublicStudioRequestInput,
  ) {
    return this.studio.createPublicRequest(slug, body);
  }
}
