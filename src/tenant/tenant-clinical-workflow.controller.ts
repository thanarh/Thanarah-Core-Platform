import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CurrentTenantContext } from './tenant-current-context.decorator';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantAuthorizationGuard } from './tenant-authorization.guard';
import { TenantContextGuard } from './tenant-context.guard';
import { RequireTenantPermissions } from './tenant-require-permissions.decorator';
import {
  cancelClinicalWorkSchema,
  clinicalWorkIdSchema,
  createImagingOrderSchema,
  createInsuranceRequestSchema,
  createLabOrderSchema,
  createPrescriptionSchema,
  listClinicalWorkQuerySchema,
  listPatientClinicalOrdersQuerySchema,
  recordImagingReportSchema,
  recordLabResultSchema,
  reviewInsuranceRequestSchema,
} from './clinical-workflow.dto';
import type {
  CancelClinicalWorkInput,
  CreateImagingOrderInput,
  CreateInsuranceRequestInput,
  CreateLabOrderInput,
  CreatePrescriptionInput,
  ListClinicalWorkQuery,
  ListPatientClinicalOrdersQuery,
  RecordImagingReportInput,
  RecordLabResultInput,
  ReviewInsuranceRequestInput,
} from './clinical-workflow.dto';
import { ClinicalWorkflowService } from './clinical-workflow.service';

@ApiTags('Smart Clinic Clinical Work')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/clinical-work`)
export class TenantClinicalWorkflowController {
  constructor(
    @Inject(ClinicalWorkflowService)
    private readonly clinicalWork: ClinicalWorkflowService,
  ) {}

  @Get('patients/:patientId/orders')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({
    summary: 'Read a patient clinical-order summary using each order type permission',
  })
  @ApiParam({ name: 'patientId', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({
    description: 'Authorized prescription, laboratory, imaging, and insurance summaries',
  })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  patientOrders(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId', new ZodValidationPipe(clinicalWorkIdSchema)) patientId: string,
    @Query(new ZodValidationPipe(listPatientClinicalOrdersQuerySchema))
    query: ListPatientClinicalOrdersQuery,
  ) {
    return this.clinicalWork.listPatientOrders(context, patientId, query);
  }

  @Get('prescriptions')
  @RequireTenantPermissions('tenant.prescriptions.read')
  @ApiOperation({ summary: 'List scoped prescriptions without dispensing history' })
  @ApiOkResponse({ description: 'Scoped prescription list' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  listPrescriptions(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicalWorkQuerySchema)) query: ListClinicalWorkQuery,
  ) {
    return this.clinicalWork.list(context, 'PRESCRIPTION', query);
  }

  @Post('prescriptions')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.prescriptions.create', 'tenant.encounters.read')
  @ApiOperation({ summary: 'Create a prescription draft for an open encounter' })
  @ApiCreatedResponse({ description: 'Prescription draft created' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  createPrescription(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createPrescriptionSchema)) body: CreatePrescriptionInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.createPrescription(context, body, actor);
  }

  @Post('prescriptions/:id/sign')
  @RequireTenantPermissions('tenant.prescriptions.sign')
  @ApiOperation({ summary: 'Sign a prescription draft as the responsible clinician' })
  @ApiOkResponse({ description: 'Prescription signed' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  signPrescription(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.signPrescription(context, id, actor);
  }

  @Post('prescriptions/:id/dispense')
  @RequireTenantPermissions('tenant.prescriptions.dispense')
  @ApiOperation({ summary: 'Record that a signed prescription was dispensed' })
  @ApiOkResponse({ description: 'Prescription dispensing recorded' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  dispensePrescription(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.dispensePrescription(context, id, actor);
  }

  @Post('prescriptions/:id/cancel')
  @RequireTenantPermissions('tenant.prescriptions.cancel')
  @ApiOperation({ summary: 'Cancel an unsigned prescription draft with a reason' })
  @ApiOkResponse({ description: 'Prescription draft cancelled' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  cancelPrescription(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @Body(new ZodValidationPipe(cancelClinicalWorkSchema)) body: CancelClinicalWorkInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.cancelPrescription(context, id, body, actor);
  }

  @Get('laboratory')
  @RequireTenantPermissions('tenant.labs.orders.read')
  @ApiOperation({ summary: 'List scoped laboratory orders without result values' })
  @ApiOkResponse({ description: 'Scoped laboratory order list' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  listLabOrders(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicalWorkQuerySchema)) query: ListClinicalWorkQuery,
  ) {
    return this.clinicalWork.list(context, 'LAB', query);
  }

  @Post('laboratory')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.labs.orders.create', 'tenant.encounters.read')
  @ApiOperation({ summary: 'Create a laboratory order for an open encounter' })
  @ApiCreatedResponse({ description: 'Laboratory order created' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  createLabOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createLabOrderSchema)) body: CreateLabOrderInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.createLabOrder(context, body, actor);
  }

  @Get('laboratory/:id/results')
  @RequireTenantPermissions('tenant.labs.results.read')
  @ApiOperation({ summary: 'Read recorded laboratory result values' })
  @ApiOkResponse({ description: 'Laboratory results or null while pending' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  labResult(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
  ) {
    return this.clinicalWork.labResult(context, id);
  }

  @Post('laboratory/:id/results')
  @RequireTenantPermissions('tenant.labs.results.write')
  @ApiOperation({ summary: 'Record laboratory values entered by the laboratory team' })
  @ApiOkResponse({ description: 'Laboratory results recorded' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  recordLabResult(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @Body(new ZodValidationPipe(recordLabResultSchema)) body: RecordLabResultInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.recordLabResult(context, id, body, actor);
  }

  @Get('imaging')
  @RequireTenantPermissions('tenant.imaging.orders.read')
  @ApiOperation({ summary: 'List scoped imaging orders without report content' })
  @ApiOkResponse({ description: 'Scoped imaging order list' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  listImagingOrders(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicalWorkQuerySchema)) query: ListClinicalWorkQuery,
  ) {
    return this.clinicalWork.list(context, 'IMAGING', query);
  }

  @Post('imaging')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.imaging.orders.create', 'tenant.encounters.read')
  @ApiOperation({ summary: 'Create an imaging order for an open encounter' })
  @ApiCreatedResponse({ description: 'Imaging order created' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  createImagingOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createImagingOrderSchema)) body: CreateImagingOrderInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.createImagingOrder(context, body, actor);
  }

  @Get('imaging/:id/report')
  @RequireTenantPermissions('tenant.imaging.reports.read')
  @ApiOperation({ summary: 'Read the imaging report for an order' })
  @ApiOkResponse({ description: 'Imaging report or null while pending' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  imagingReport(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
  ) {
    return this.clinicalWork.imagingReport(context, id);
  }

  @Post('imaging/:id/report')
  @RequireTenantPermissions('tenant.imaging.reports.write')
  @ApiOperation({ summary: 'Record an imaging report entered by the imaging team' })
  @ApiOkResponse({ description: 'Imaging report recorded' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  recordImagingReport(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @Body(new ZodValidationPipe(recordImagingReportSchema)) body: RecordImagingReportInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.recordImagingReport(context, id, body, actor);
  }

  @Get('insurance')
  @RequireTenantPermissions('tenant.insurance.read')
  @ApiOperation({ summary: 'List scoped insurance authorization requests' })
  @ApiOkResponse({ description: 'Scoped insurance request list' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  listInsuranceRequests(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicalWorkQuerySchema)) query: ListClinicalWorkQuery,
  ) {
    return this.clinicalWork.list(context, 'INSURANCE', query);
  }

  @Get('insurance/eligible-encounters')
  @RequireTenantPermissions('tenant.insurance.manage')
  @ApiOperation({ summary: 'List open encounters available for insurance request preparation' })
  @ApiOkResponse({ description: 'Minimal encounter references within assigned scope' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  listEligibleInsuranceEncounters(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicalWorkQuerySchema)) query: ListClinicalWorkQuery,
  ) {
    return this.clinicalWork.listEligibleInsuranceEncounters(context, query);
  }

  @Post('insurance')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.insurance.manage')
  @ApiOperation({ summary: 'Prepare an insurance authorization request' })
  @ApiCreatedResponse({ description: 'Insurance request prepared' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  createInsuranceRequest(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createInsuranceRequestSchema))
    body: CreateInsuranceRequestInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.createInsuranceRequest(context, body, actor);
  }

  @Post('insurance/:id/submit')
  @RequireTenantPermissions('tenant.insurance.submit')
  @ApiOperation({ summary: 'Submit an insurance request for review' })
  @ApiOkResponse({ description: 'Insurance request submitted' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  submitInsuranceRequest(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.submitInsuranceRequest(context, id, actor);
  }

  @Post('insurance/:id/review')
  @RequireTenantPermissions('tenant.insurance.review')
  @ApiOperation({ summary: 'Approve or reject a submitted insurance request with a reason' })
  @ApiOkResponse({ description: 'Insurance request reviewed' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  reviewInsuranceRequest(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @Body(new ZodValidationPipe(reviewInsuranceRequestSchema))
    body: ReviewInsuranceRequestInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.reviewInsuranceRequest(context, id, body, actor);
  }

  @Post('insurance/:id/cancel')
  @RequireTenantPermissions('tenant.insurance.manage')
  @ApiOperation({ summary: 'Cancel an unsubmitted insurance request with a reason' })
  @ApiOkResponse({ description: 'Insurance request cancelled' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  cancelInsuranceRequest(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('id', new ZodValidationPipe(clinicalWorkIdSchema)) id: string,
    @Body(new ZodValidationPipe(cancelClinicalWorkSchema)) body: CancelClinicalWorkInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.clinicalWork.cancelInsuranceRequest(context, id, body, actor);
  }
}
