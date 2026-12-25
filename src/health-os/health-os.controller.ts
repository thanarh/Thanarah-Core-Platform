import { TENANT_OWNER_PERMISSION_CODE } from '../tenant/tenant-authorization.constants';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { TenantContextGuard } from '../tenant/tenant-context.guard';
import { TenantAuthorizationGuard } from '../tenant/tenant-authorization.guard';
import { CurrentTenantContext } from '../tenant/tenant-current-context.decorator';
import { RequireTenantPermissions } from '../tenant/tenant-require-permissions.decorator';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { FastifyReply } from 'fastify';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import { patientIdSchema } from '../tenant/patient.dto';
import {
  analyzeLabValuesSchema,
  bindCustomDomainSchema,
  createAllergySchema,
  createInsuranceClaimSchema,
  createTriageSchema,
  createVitalsSchema,
  medicationSafetyCheckSchema,
  provisionStandaloneClinicSchema,
  updateBedStatusSchema,
  updateInsuranceClaimStatusSchema,
  upsertBedSchema,
  type AnalyzeLabValuesInput,
  type BindCustomDomainInput,
  type CreateAllergyInput,
  type CreateInsuranceClaimInput,
  type CreateTriageInput,
  type CreateVitalsInput,
  type MedicationSafetyCheckInput,
  type ProvisionStandaloneClinicInput,
  type UpdateBedStatusInput,
  type UpdateInsuranceClaimStatusInput,
  type UpsertBedInput,
} from './health-os.dto';
import {
  healthOsReportQuerySchema,
  healthOsSearchQuerySchema,
  type HealthOsReportQuery,
  type HealthOsSearchQuery,
} from './health-os-reporting.dto';
import { analyzeLabResultItems, HealthOsService } from './health-os.service';
import { ClinicLaunchService } from './clinic-launch.service';

@ApiTags('Thanarah Health OS — EHR, Safety, Lab Intelligence & Pharmacy')
@ApiBearerAuth('access-token')
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/health-os`)
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
export class HealthOsController {
  constructor(
    private readonly healthOs: HealthOsService,
    private readonly clinicLaunch: ClinicLaunchService,
    private readonly audit: PlatformAuditService,
  ) {}

  @Get('patients/:patientId/timeline')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Get Patient 360 & Living Medical Timeline (EHR)' })
  getPatientTimeline(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId', new ZodValidationPipe(patientIdSchema)) patientId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.healthOs.getPatientTimeline(context, patientId).then(async (result) => {
      await this.audit.recordClinicSensitiveAction({
        action: 'VIEW',
        resourceType: 'PATIENT',
        resourceId: patientId,
        actorUserId: actor.userId,
        subjectTenantId: context.tenantId,
        sessionId: actor.sessionId,
      });
      return result;
    });
  }

  @Post('allergies')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Record a documented patient allergy or intolerance' })
  addAllergy(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createAllergySchema)) body: CreateAllergyInput,
  ) {
    return this.healthOs.addAllergy(context, body);
  }

  @Post('vitals')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Record patient vital signs with automatic BMI and clinical flags' })
  recordVitals(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createVitalsSchema)) body: CreateVitalsInput,
  ) {
    return this.healthOs.recordVitals(context, body);
  }

  @Post('medication-safety/check')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({
    summary: 'Run Medication Safety Layer (drug allergy, duplicate therapy, and interaction check)',
  })
  checkMedicationSafety(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(medicationSafetyCheckSchema)) body: MedicationSafetyCheckInput,
  ) {
    return this.healthOs.checkMedicationSafety(context, body);
  }

  @Post('lab-intelligence/analyze')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Run Result Intelligence triage on lab result values' })
  analyzeLabValues(
    @Body(new ZodValidationPipe(analyzeLabValuesSchema)) body: AnalyzeLabValuesInput,
  ) {
    return analyzeLabResultItems(body.results);
  }

  @Post('patients/:patientId/copilot-summary')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Generate local structured pre-visit summary for clinician review' })
  generateCopilotSummary(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId', new ZodValidationPipe(patientIdSchema)) patientId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.healthOs.generateCopilotSummary(context, patientId).then(async (result) => {
      await this.audit.recordClinicSensitiveAction({
        action: 'VIEW',
        resourceType: 'PATIENT',
        resourceId: patientId,
        actorUserId: actor.userId,
        subjectTenantId: context.tenantId,
        sessionId: actor.sessionId,
      });
      return result;
    });
  }

  // ==================== HMS: TRIAGE & BEDS ====================

  @Get('hms/triage')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'List Emergency Department CTAS triage queue' })
  async listTriageQueue(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    const result = await this.healthOs.listTriageQueue(context);
    await this.audit.recordClinicSensitiveAction({
      action: 'SEARCH',
      resourceType: 'PATIENT',
      actorUserId: actor.userId,
      subjectTenantId: context.tenantId,
      sessionId: actor.sessionId,
      resultCount: result.length,
    });
    return result;
  }

  @Post('hms/triage')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Register a patient into Emergency CTAS triage queue' })
  createTriageCase(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createTriageSchema)) body: CreateTriageInput,
  ) {
    return this.healthOs.createTriageCase(context, body);
  }

  @Get('hms/beds')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'List hospital wards and bed occupancy' })
  listBeds(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.healthOs.listBeds(context);
  }

  @Post('hms/beds')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Create or update a ward bed' })
  upsertBed(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(upsertBedSchema)) body: UpsertBedInput,
  ) {
    return this.healthOs.upsertBed(context, body);
  }

  @Post('hms/beds/:bedId/status')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Admit, discharge, clean, or maintain a hospital bed' })
  updateBedStatus(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('bedId') bedId: string,
    @Body(new ZodValidationPipe(updateBedStatusSchema)) body: UpdateBedStatusInput,
  ) {
    return this.healthOs.updateBedStatus(context, bedId, body);
  }

  // ==================== RCM: CLAIMS & PROCUREMENT ====================

  @Get('rcm/claims')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'List medical insurance claims' })
  async listInsuranceClaims(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    const result = await this.healthOs.listInsuranceClaims(context);
    await this.audit.recordClinicSensitiveAction({
      action: 'SEARCH',
      resourceType: 'INSURANCE_CLAIM',
      actorUserId: actor.userId,
      subjectTenantId: context.tenantId,
      sessionId: actor.sessionId,
      resultCount: result.length,
    });
    return result;
  }

  @Post('rcm/claims')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Submit a new insurance claim' })
  createInsuranceClaim(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createInsuranceClaimSchema)) body: CreateInsuranceClaimInput,
  ) {
    return this.healthOs.createInsuranceClaim(context, body);
  }

  @Post('rcm/claims/:claimId/status')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Update claim status (APPROVED, DENIED, APPEALED)' })
  updateInsuranceClaimStatus(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('claimId') claimId: string,
    @Body(new ZodValidationPipe(updateInsuranceClaimStatusSchema)) body: UpdateInsuranceClaimStatusInput,
  ) {
    return this.healthOs.updateInsuranceClaimStatus(context, claimId, body);
  }

  // ==================== INTEROPERABILITY & ANALYTICS ====================

  @Get('fhir/patients/:patientId')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Export standards-compliant HL7 FHIR R4 Bundle for a patient' })
  exportFhirPatientBundle(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId', new ZodValidationPipe(patientIdSchema)) patientId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.healthOs.exportFhirPatientBundle(context, patientId).then(async (bundle) => {
      await this.audit.recordClinicSensitiveAction({
        action: 'EXPORT',
        resourceType: 'PATIENT',
        resourceId: patientId,
        actorUserId: actor.userId,
        subjectTenantId: context.tenantId,
        sessionId: actor.sessionId,
        resultCount: bundle.total,
      });
      return bundle;
    });
  }

  @Get('analytics/overview')
  @RequireTenantPermissions('tenant.reports.read')
  @ApiOperation({ summary: 'Read permission-filtered facility operations for a local date range' })
  getAnalyticsOverview(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(healthOsReportQuerySchema)) query: HealthOsReportQuery,
  ) {
    return this.healthOs.getAnalyticsOverview(context, query);
  }

  @Get('analytics/search')
  @RequireTenantPermissions('tenant.reports.read')
  @ApiOperation({ summary: 'Search only records allowed by the caller’s domain permissions' })
  searchClinicRecords(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(healthOsSearchQuerySchema)) query: HealthOsSearchQuery,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.healthOs.searchClinicRecords(context, query, actor);
  }

  @Get('analytics/export')
  @RequireTenantPermissions('tenant.reports.export')
  @ApiOperation({ summary: 'Export permission-filtered operational metrics as CSV' })
  async exportAnalyticsReport(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(healthOsReportQuerySchema)) query: HealthOsReportQuery,
    @Res() reply: FastifyReply,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    const csv = await this.healthOs.exportAnalyticsReport(context, query, actor);
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header(
        'content-disposition',
        `attachment; filename="clinic-report-${query.fromDate}-${query.toDate}.csv"`,
      )
      .header('cache-control', 'no-store')
      .send(csv);
  }

  @Post('analytics/print')
  @RequireTenantPermissions('tenant.reports.read')
  @ApiOperation({ summary: 'Record a print request for the authorized operational report' })
  async recordReportPrint(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(healthOsReportQuerySchema)) query: HealthOsReportQuery,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    await this.healthOs.getAnalyticsOverview(context, query);
    await this.audit.recordClinicSensitiveAction({
      action: 'PRINT',
      resourceType: 'REPORT',
      actorUserId: actor.userId,
      subjectTenantId: context.tenantId,
      sessionId: actor.sessionId,
      facilityId: query.facilityId,
      branchId: query.branchId ?? null,
      fromDate: query.fromDate,
      toDate: query.toDate,
    });
    return { recorded: true };
  }

  // ==================== STANDALONE CLINIC LAUNCH & CUSTOM DOMAIN ====================

  @Get('clinic-launch/status')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({
    summary: 'Get clinic hostname ownership, Render DNS verification, and admin onboarding state',
  })
  getClinicLaunchStatus(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.clinicLaunch.getLaunchStatus(context);
  }

  @Post('clinic-launch/provision')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions(TENANT_OWNER_PERMISSION_CODE)
  @ApiOperation({
    summary:
      'Generate dedicated clinic URL, bind phone/email login, and issue random temporary admin password (forced change on first login)',
  })
  provisionStandaloneClinic(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(provisionStandaloneClinicSchema)) body: ProvisionStandaloneClinicInput,
  ) {
    return this.clinicLaunch.provisionStandaloneClinic(context, body);
  }

  @Post('clinic-launch/custom-domain')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({
    summary: 'Save a clinic hostname and generate its TXT ownership challenge; DNS stays with its provider',
  })
  bindCustomDomain(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(bindCustomDomainSchema)) body: BindCustomDomainInput,
  ) {
    return this.clinicLaunch.bindCustomDomain(context, body.customDomain);
  }

  @Post('clinic-launch/custom-domain/verify')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({
    summary: 'Verify the TXT ownership record, then attach and verify the hostname in the configured Render service',
  })
  verifyClinicCustomDomain(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.clinicLaunch.verifyCustomDomain(context);
  }
}
