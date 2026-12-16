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
  createAllergySchema,
  createVitalsSchema,
  medicationSafetyCheckSchema,
  upsertPharmacyItemSchema,
  type AdjustPharmacyStockInput,
  type AnalyzeLabValuesInput,
  type CreateAllergyInput,
  type CreateVitalsInput,
  type MedicationSafetyCheckInput,
  type UpsertPharmacyItemInput,
} from './health-os.dto';
import { analyzeLabResultItems, HealthOsService } from './health-os.service';

@ApiTags('Thanarah Health OS — EHR, Safety, Lab Intelligence & Pharmacy')
@ApiBearerAuth('access-token')
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/health-os`)
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
export class HealthOsController {
  constructor(private readonly healthOs: HealthOsService) {}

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
}
