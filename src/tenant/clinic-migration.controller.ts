import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantAuthorizationGuard } from './tenant-authorization.guard';
import { CurrentTenantContext } from './tenant-current-context.decorator';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantContextGuard } from './tenant-context.guard';
import { RequireTenantPermissions } from './tenant-require-permissions.decorator';
import {
  ClinicMigrationService,
  patientMigrationCommitSchema,
  patientMigrationPreviewSchema,
  websiteMigrationPreviewSchema,
  type PatientMigrationCommitInput,
  type PatientMigrationPreviewInput,
  type WebsiteMigrationPreviewInput,
} from './clinic-migration.service';

@ApiTags('Tenant Migration')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/migration`)
export class ClinicMigrationController {
  constructor(@Inject(ClinicMigrationService) private readonly migration: ClinicMigrationService) {}

  @Post('website-preview')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.websites.manage')
  previewWebsite(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(websiteMigrationPreviewSchema)) body: WebsiteMigrationPreviewInput,
  ): ReturnType<ClinicMigrationService['previewWebsiteImport']> {
    return this.migration.previewWebsiteImport(body, context.tenantId);
  }

  @Post('patients/preview')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  previewPatients(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(patientMigrationPreviewSchema)) body: PatientMigrationPreviewInput,
  ): ReturnType<ClinicMigrationService['previewPatientImport']> {
    return this.migration.previewPatientImport(context, body);
  }

  @Post('patients/commit')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  commitPatients(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(patientMigrationCommitSchema)) body: PatientMigrationCommitInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<ClinicMigrationService['commitPatientImport']> {
    return this.migration.commitPatientImport(context, body, actor, {
      ipAddress: request.ip || null,
      userAgent:
        typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null,
      requestId: typeof request.id === 'string' ? request.id : null,
    });
  }
}
