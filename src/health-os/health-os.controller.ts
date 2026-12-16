import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  adjustPharmacyStockSchema,
  analyzeLabValuesSchema,
  bindCustomDomainSchema,
  createAllergySchema,
  createInsuranceClaimSchema,
  createPurchaseOrderSchema,
  createTriageSchema,
  createVitalsSchema,
  medicationSafetyCheckSchema,
  provisionStandaloneClinicSchema,
  updateBedStatusSchema,
  updateInsuranceClaimStatusSchema,
  upsertBedSchema,
  upsertPharmacyItemSchema,
  type AdjustPharmacyStockInput,
  type AnalyzeLabValuesInput,
  type BindCustomDomainInput,
  type CreateAllergyInput,
  type CreateInsuranceClaimInput,
  type CreatePurchaseOrderInput,
  type CreateTriageInput,
  type CreateVitalsInput,
  type MedicationSafetyCheckInput,
  type ProvisionStandaloneClinicInput,
  type UpdateBedStatusInput,
  type UpdateInsuranceClaimStatusInput,
  type UpsertBedInput,
  type UpsertPharmacyItemInput,
} from './health-os.dto';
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
  ) {}

  @Get('patients/:patientId/timeline')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Get Patient 360 & Living Medical Timeline (EHR)' })
  getPatientTimeline(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId') patientId: string,
  ) {
    return this.healthOs.getPatientTimeline(context, patientId);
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

  @Get('pharmacy/inventory')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'List clinic pharmacy inventory with batch, expiry, and low-stock alerts' })
  listPharmacyInventory(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.healthOs.listPharmacyInventory(context);
  }

  @Post('pharmacy/inventory')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Add or update a clinic pharmacy stock batch' })
  upsertPharmacyItem(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(upsertPharmacyItemSchema)) body: UpsertPharmacyItemInput,
  ) {
    return this.healthOs.upsertPharmacyItem(context, body);
  }

  @Post('pharmacy/inventory/:itemId/adjust')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Adjust pharmacy stock quantity (dispense or restock)' })
  adjustPharmacyStock(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(adjustPharmacyStockSchema)) body: AdjustPharmacyStockInput,
  ) {
    return this.healthOs.adjustPharmacyStock(context, itemId, body);
  }

  @Post('patients/:patientId/copilot-summary')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Generate pre-visit AI Clinical Copilot summary for clinician review' })
  generateCopilotSummary(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId') patientId: string,
  ) {
    return this.healthOs.generateCopilotSummary(context, patientId);
  }

  // ==================== HMS: TRIAGE & BEDS ====================

  @Get('hms/triage')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'List Emergency Department CTAS triage queue' })
  listTriageQueue(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.healthOs.listTriageQueue(context);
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
  listInsuranceClaims(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.healthOs.listInsuranceClaims(context);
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

  @Get('rcm/purchase-orders')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'List pharmacy/clinic supplier purchase orders' })
  listPurchaseOrders(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.healthOs.listPurchaseOrders(context);
  }

  @Post('rcm/purchase-orders')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Create a supplier purchase order' })
  createPurchaseOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createPurchaseOrderSchema)) body: CreatePurchaseOrderInput,
  ) {
    return this.healthOs.createPurchaseOrder(context, body);
  }

  // ==================== INTEROPERABILITY & ANALYTICS ====================

  @Get('fhir/patients/:patientId')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Export standards-compliant HL7 FHIR R4 Bundle for a patient' })
  exportFhirPatientBundle(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId') patientId: string,
  ) {
    return this.healthOs.exportFhirPatientBundle(context, patientId);
  }

  @Get('analytics/overview')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Population Health & Executive Clinical Operations KPIs' })
  getAnalyticsOverview(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.healthOs.getAnalyticsOverview(context);
  }

  // ==================== STANDALONE CLINIC LAUNCH & CUSTOM DOMAIN ====================

  @Get('clinic-launch/status')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Get dedicated clinic URL, custom domain DNS status, and admin onboarding state' })
  getClinicLaunchStatus(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.clinicLaunch.getLaunchStatus(context);
  }

  @Post('clinic-launch/provision')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.patients.manage')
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
  @ApiOperation({ summary: 'Bind a clinic custom domain and generate DNS CNAME/TXT verification record' })
  bindCustomDomain(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(bindCustomDomainSchema)) body: BindCustomDomainInput,
  ) {
    return this.clinicLaunch.bindCustomDomain(context, body.customDomain);
  }

  @Post('clinic-launch/custom-domain/verify')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.patients.manage')
  @ApiOperation({ summary: 'Verify clinic domain ownership using the configured DNS TXT record' })
  verifyClinicCustomDomain(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.clinicLaunch.verifyCustomDomain(context);
  }
}
