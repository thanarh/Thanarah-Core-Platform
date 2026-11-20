import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from '../auth/guards/platform-authorization.guard';
import { PlatformAuthorizationService } from '../auth/services/platform-authorization.service';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { tenantIdSchema } from './tenant.dto';
import {
  TenantStorageProvisioningService,
  type TenantStorageProvisioningResult,
} from './tenant-storage-provisioning.service';

@ApiTags('Platform tenant storage')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/platform/tenants/:tenantId/storage`)
export class TenantStorageAdminController {
  constructor(
    private readonly storage: TenantStorageProvisioningService,
    private readonly authorization: PlatformAuthorizationService,
  ) {}

  @Get()
  @RequirePermissions('platform.read')
  async status(
    @Param('tenantId', new ZodValidationPipe(tenantIdSchema)) tenantId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): Promise<TenantStorageProvisioningResult & { canManage: boolean }> {
    const result = await this.storage.status(tenantId);
    const canManage = await this.authorization.hasPermissions(actor.userId, ['platform.manage']);
    return { ...result, canManage };
  }

  @Post()
  @RequirePermissions('platform.manage')
  provision(
    @Param('tenantId', new ZodValidationPipe(tenantIdSchema)) tenantId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): Promise<TenantStorageProvisioningResult> {
    const requestId = request.headers[APP_CONSTANTS.headers.requestId];
    const userAgent = request.headers['user-agent'];
    return this.storage.provision(tenantId, actor, {
      requestId: typeof requestId === 'string' ? requestId : undefined,
      ipAddress: request.ip,
      userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    });
  }
}
