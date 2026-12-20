import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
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
  ApiUnprocessableEntityResponse,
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
  cancelTreatmentPlanSchema,
  createTreatmentPlanSchema,
  listTreatmentPlansQuerySchema,
  treatmentPlanIdSchema,
  treatmentPlanPhaseIdSchema,
  transitionTreatmentPlanPhaseSchema,
  updateTreatmentPlanPhaseSchema,
} from './treatment-plan.dto';
import type {
  CancelTreatmentPlanInput,
  CreateTreatmentPlanInput,
  ListTreatmentPlansQuery,
  TransitionTreatmentPlanPhaseInput,
  UpdateTreatmentPlanPhaseInput,
} from './treatment-plan.dto';
import { TreatmentPlanService } from './treatment-plan.service';

@ApiTags('Smart Clinic Treatment Plans')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/clinical-work/treatment-plans`)
export class TenantTreatmentPlanController {
  constructor(
    @Inject(TreatmentPlanService)
    private readonly treatmentPlans: TreatmentPlanService,
  ) {}

  @Get()
  @RequireTenantPermissions('tenant.treatment-plans.read')
  @ApiOperation({ summary: 'List treatment plans within the authenticated staff scope' })
  @ApiOkResponse({ description: 'Scoped treatment plans and change history' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  list(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listTreatmentPlansQuerySchema)) query: ListTreatmentPlansQuery,
  ) {
    return this.treatmentPlans.list(context, query);
  }

  @Get('patients/:patientId')
  @RequireTenantPermissions('tenant.patients.read')
  @ApiOperation({ summary: 'Read patient treatment plans when the member has plan permission' })
  @ApiParam({ name: 'patientId', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ description: 'Patient-scoped plans, or an authorization-safe empty result' })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiUnauthorizedResponse()
  listForPatient(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('patientId', new ZodValidationPipe(treatmentPlanIdSchema)) patientId: string,
    @Query(new ZodValidationPipe(listTreatmentPlansQuerySchema)) query: ListTreatmentPlansQuery,
  ) {
    return this.treatmentPlans.listForPatient(context, patientId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions(
    'tenant.treatment-plans.create',
    'tenant.encounters.read',
    'tenant.services.read',
  )
  @ApiOperation({ summary: 'Create a multi-stage plan from an open clinical encounter' })
  @ApiCreatedResponse({ description: 'Treatment plan created' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse()
  @ApiUnauthorizedResponse()
  create(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createTreatmentPlanSchema)) body: CreateTreatmentPlanInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.treatmentPlans.create(context, body, actor);
  }

  @Put(':planId/phases/:phaseId')
  @RequireTenantPermissions('tenant.treatment-plans.manage')
  @ApiOperation({
    summary: 'Update a planned phase and link existing encounter or invoice records',
  })
  @ApiParam({ name: 'planId', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'phaseId', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ description: 'Treatment phase updated' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse()
  @ApiUnauthorizedResponse()
  updatePhase(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('planId', new ZodValidationPipe(treatmentPlanIdSchema)) planId: string,
    @Param('phaseId', new ZodValidationPipe(treatmentPlanPhaseIdSchema)) phaseId: string,
    @Body(new ZodValidationPipe(updateTreatmentPlanPhaseSchema))
    body: UpdateTreatmentPlanPhaseInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.treatmentPlans.updatePhase(context, planId, phaseId, body, actor);
  }

  @Post(':planId/phases/:phaseId/transition')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.treatment-plans.read')
  @ApiOperation({ summary: 'Approve, decline, start, complete, or cancel one phase' })
  @ApiParam({ name: 'planId', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'phaseId', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ description: 'Treatment phase transition recorded' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  transitionPhase(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('planId', new ZodValidationPipe(treatmentPlanIdSchema)) planId: string,
    @Param('phaseId', new ZodValidationPipe(treatmentPlanPhaseIdSchema)) phaseId: string,
    @Body(new ZodValidationPipe(transitionTreatmentPlanPhaseSchema))
    body: TransitionTreatmentPlanPhaseInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.treatmentPlans.transitionPhase(context, planId, phaseId, body, actor);
  }

  @Post(':planId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.treatment-plans.manage')
  @ApiOperation({ summary: 'Cancel a plan and its remaining phases with a reason' })
  @ApiParam({ name: 'planId', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ description: 'Treatment plan cancelled' })
  @ApiBadRequestResponse()
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiUnauthorizedResponse()
  cancel(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('planId', new ZodValidationPipe(treatmentPlanIdSchema)) planId: string,
    @Body(new ZodValidationPipe(cancelTreatmentPlanSchema)) body: CancelTreatmentPlanInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.treatmentPlans.cancel(context, planId, body, actor);
  }
}
