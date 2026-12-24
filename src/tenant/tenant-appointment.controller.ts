import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CurrentTenantContext } from './tenant-current-context.decorator';
import type { TrustedTenantContext } from './tenant-context.contract';
import { RequireTenantPermissions } from './tenant-require-permissions.decorator';
import { TenantContextGuard } from './tenant-context.guard';
import { TenantAuthorizationGuard } from './tenant-authorization.guard';
import {
  appointmentIdSchema,
  appointmentEffectiveTimeZonesQuerySchema,
  createAppointmentSchema,
  listAppointmentsQuerySchema,
  rescheduleAppointmentSchema,
  updateAppointmentSchema,
} from './appointment.dto';
import {
  createOperationalResourceSchema,
  listOperationalResourcesSchema,
  listReceptionQueueSchema,
  updateAppointmentReceptionSchema,
  updateOperationalResourceSchema,
} from './clinic-reception.dto';
import type {
  CreateAppointmentInput,
  AppointmentEffectiveTimeZonesQuery,
  ListAppointmentsQuery,
  RescheduleAppointmentInput,
  UpdateAppointmentInput,
} from './appointment.dto';
import type {
  CreateOperationalResourceInput,
  ListOperationalResourcesQuery,
  ListReceptionQueueQuery,
  UpdateAppointmentReceptionInput,
  UpdateOperationalResourceInput,
} from './clinic-reception.dto';
import { AppointmentService } from './appointment.service';
import { EncounterService } from './encounter.service';
import { AppointmentInputValidationError } from './appointment.errors';
import {
  AppointmentErrorResponseDto,
  AppointmentEffectiveTimeZonesResponseDto,
  AppointmentListResponseDto,
  AppointmentResponseDto,
  CreateAppointmentRequestDto,
  CreateOperationalResourceRequestDto,
  ClinicOperationalResourceListResponseDto,
  ClinicOperationalResourceResponseDto,
  RescheduleAppointmentRequestDto,
  UpdateAppointmentReceptionRequestDto,
  UpdateOperationalResourceRequestDto,
  UpdateAppointmentRequestDto,
} from './appointment.openapi';

@ApiTags('Tenant Appointments')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId`)
export class TenantAppointmentController {
  constructor(
    @Inject(AppointmentService) private readonly appointments: AppointmentService,
    @Inject(EncounterService) private readonly encounters: EncounterService,
    @Inject(PlatformAuditService) private readonly audit: PlatformAuditService,
  ) {}

  @Get('appointments/reception/queue')
  @RequireTenantPermissions('tenant.appointments.read')
  @ApiOperation({
    summary: 'List checked-in appointments in the authorized clinic queue',
    description:
      'Requires a facility and facility-local date range. Results are limited by the authenticated staff location scope.',
  })
  @ApiQuery({ name: 'facilityId', required: true, type: String, format: 'uuid' })
  @ApiQuery({ name: 'branchId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'fromDate', required: true, type: String, format: 'date' })
  @ApiQuery({ name: 'toDate', required: false, type: String, format: 'date' })
  @ApiQuery({ name: 'limit', required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({ name: 'offset', required: false, type: Number, minimum: 0, maximum: 100_000 })
  @ApiOkResponse({ type: AppointmentListResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiForbiddenResponse({ type: AppointmentErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: AppointmentErrorResponseDto })
  async listReceptionQueue(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listReceptionQueueSchema)) query: ListReceptionQueueQuery,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    const result = await this.appointments.listReceptionQueue(context, query);
    await this.audit.recordClinicSensitiveAction({
      action: 'SEARCH',
      resourceType: 'APPOINTMENT',
      actorUserId: actor.userId,
      subjectTenantId: context.tenantId,
      sessionId: actor.sessionId,
      facilityId: query.facilityId,
      branchId: query.branchId ?? null,
      fromDate: query.fromDate,
      toDate: query.toDate,
      resultCount: result.items.length,
    });
    return result;
  }

  @Post('appointments/:appointmentId/check-in')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.appointments.update')
  @ApiOperation({ summary: 'Check in a scheduled appointment to the clinic queue' })
  @ApiParam({ name: 'appointmentId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  checkIn(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('appointmentId', new ZodValidationPipe(appointmentIdSchema)) appointmentId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<AppointmentService['checkIn']> {
    return this.appointments.checkIn(context, appointmentId, actor, this.requestContext(request));
  }

  @Patch('appointments/:appointmentId/reception')
  @RequireTenantPermissions('tenant.appointments.update')
  @ApiOperation({
    summary: 'Update the clinic queue or assign a room, chair, or equipment',
    description:
      'Setting reception status to IN_ROOM also creates or reuses one empty draft encounter for the appointment. The draft contains no clinical content; repeating the request is safe.',
  })
  @ApiParam({ name: 'appointmentId', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateAppointmentReceptionRequestDto })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  async updateReception(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('appointmentId', new ZodValidationPipe(appointmentIdSchema)) appointmentId: string,
    @Body(new ZodValidationPipe(updateAppointmentReceptionSchema))
    body: UpdateAppointmentReceptionInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): Promise<Awaited<ReturnType<AppointmentService['updateReception']>>> {
    const updated = await this.appointments.updateReception(
      context,
      appointmentId,
      body,
      actor,
      this.requestContext(request),
    );
    if (body.status === 'IN_ROOM') {
      await this.encounters.createFromReception(
        context,
        { appointmentId },
        actor,
        this.requestContext(request),
      );
    }
    return updated;
  }

  @Get('operational-resources')
  @RequireTenantPermissions('tenant.appointments.read')
  @ApiOperation({ summary: 'List rooms, chairs, and equipment in staff location scope' })
  @ApiQuery({ name: 'facilityId', required: true, type: String, format: 'uuid' })
  @ApiQuery({ name: 'branchId', required: false, type: String, format: 'uuid' })
  @ApiOkResponse({ type: ClinicOperationalResourceListResponseDto })
  listOperationalResources(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listOperationalResourcesSchema))
    query: ListOperationalResourcesQuery,
  ): ReturnType<AppointmentService['listOperationalResources']> {
    return this.appointments.listOperationalResources(context, query);
  }

  @Post('operational-resources')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.appointments.policy.manage')
  @ApiOperation({ summary: 'Create a clinic room, chair, or equipment resource' })
  @ApiBody({ type: CreateOperationalResourceRequestDto })
  @ApiCreatedResponse({ type: ClinicOperationalResourceResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiForbiddenResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: AppointmentErrorResponseDto })
  createOperationalResource(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createOperationalResourceSchema))
    body: CreateOperationalResourceInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<AppointmentService['createOperationalResource']> {
    return this.appointments.createOperationalResource(
      context,
      body,
      actor,
      this.requestContext(request),
    );
  }

  @Patch('operational-resources/:resourceId')
  @RequireTenantPermissions('tenant.appointments.policy.manage')
  @ApiOperation({ summary: 'Rename or deactivate a clinic operational resource' })
  @ApiParam({ name: 'resourceId', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateOperationalResourceRequestDto })
  @ApiOkResponse({ type: ClinicOperationalResourceResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  updateOperationalResource(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('resourceId', new ZodValidationPipe(appointmentIdSchema)) resourceId: string,
    @Body(new ZodValidationPipe(updateOperationalResourceSchema))
    body: UpdateOperationalResourceInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<AppointmentService['updateOperationalResource']> {
    return this.appointments.updateOperationalResource(
      context,
      resourceId,
      body,
      actor,
      this.requestContext(request),
    );
  }

  @Post('appointments')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.appointments.create')
  @ApiOperation({
    summary: 'Create a scheduled appointment',
    description:
      'Validates tenant-owned references, active provider and location assignments, and serializes booking changes for the provider and facility. Send Idempotency-Key to make retries safe.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional opaque key (1–128 visible ASCII characters) for safe create retries.',
  })
  @ApiBody({ type: CreateAppointmentRequestDto })
  @ApiCreatedResponse({ type: AppointmentResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiForbiddenResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: AppointmentErrorResponseDto })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  create(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createAppointmentSchema)) body: CreateAppointmentInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
    @Headers('idempotency-key') idempotencyKey: string | string[] | undefined,
  ): ReturnType<AppointmentService['create']> {
    if (Array.isArray(idempotencyKey)) throw new AppointmentInputValidationError();
    return this.appointments.create(
      context,
      body,
      actor,
      this.requestContext(request),
      idempotencyKey,
    );
  }

  @Get('appointments')
  @RequireTenantPermissions('tenant.appointments.read')
  @ApiOperation({
    summary: 'List appointments in the trusted tenant and staff location scope',
    description:
      'Search and filters apply across all accessible tenant results before pagination. Non-UUID patient search and patientId filtering require tenant.patients.read; appointment results never include patient demographics. Date-only filters use the active timezone policy for the required facility and include the whole local calendar day.',
  })
  @ApiQuery({ name: 'from', required: false, type: String, format: 'date-time' })
  @ApiQuery({ name: 'to', required: false, type: String, format: 'date-time' })
  @ApiQuery({ name: 'fromDate', required: false, type: String, format: 'date' })
  @ApiQuery({ name: 'toDate', required: false, type: String, format: 'date' })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    maxLength: 128,
    description:
      'UUIDs search appointment/reference IDs; text searches patient-directory fields and requires tenant.patients.read.',
  })
  @ApiQuery({ name: 'doctorId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'facilityId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'branchId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'patientId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'serviceId', required: false, type: String, format: 'uuid' })
  @ApiQuery({ name: 'status', required: false, enum: ['SCHEDULED', 'CANCELLED'] })
  @ApiQuery({ name: 'limit', required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({ name: 'offset', required: false, type: Number, minimum: 0, maximum: 100_000 })
  @ApiOkResponse({ type: AppointmentListResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiForbiddenResponse({ type: AppointmentErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: AppointmentErrorResponseDto })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  async list(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listAppointmentsQuerySchema)) query: ListAppointmentsQuery,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    const result = await this.appointments.list(context, query);
    await this.audit.recordClinicSensitiveAction({
      action: 'SEARCH',
      resourceType: 'APPOINTMENT',
      actorUserId: actor.userId,
      subjectTenantId: context.tenantId,
      sessionId: actor.sessionId,
      facilityId: query.facilityId,
      branchId: query.branchId ?? null,
      fromDate: query.fromDate,
      toDate: query.toDate,
      resultCount: result.items.length,
    });
    return result;
  }

  @Get('appointments/effective-time-zones')
  @RequireTenantPermissions('tenant.appointments.read')
  @ApiOperation({
    summary: 'Read effective facility time zones for appointment display and date filtering',
    description:
      'Returns only each requested facility ID and its active policy timezone; policy rules and revisions are not exposed.',
  })
  @ApiQuery({
    name: 'facilityIds',
    required: true,
    type: String,
    description: 'Comma-separated facility UUIDs; maximum 20.',
  })
  @ApiOkResponse({ type: AppointmentEffectiveTimeZonesResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiForbiddenResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  effectiveTimeZones(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(appointmentEffectiveTimeZonesQuerySchema))
    query: AppointmentEffectiveTimeZonesQuery,
  ): ReturnType<AppointmentService['effectiveTimeZones']> {
    return this.appointments.effectiveTimeZones(context, query.facilityIds);
  }

  @Get('appointments/:appointmentId')
  @RequireTenantPermissions('tenant.appointments.read')
  @ApiOperation({ summary: 'Retrieve an appointment without exposing patient demographics' })
  @ApiParam({ name: 'appointmentId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  async findById(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('appointmentId', new ZodValidationPipe(appointmentIdSchema)) appointmentId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    const appointment = await this.appointments.findById(context, appointmentId);
    await this.audit.recordClinicSensitiveAction({
      action: 'VIEW',
      resourceType: 'APPOINTMENT',
      resourceId: appointmentId,
      actorUserId: actor.userId,
      subjectTenantId: context.tenantId,
      sessionId: actor.sessionId,
    });
    return appointment;
  }

  @Patch('appointments/:appointmentId')
  @RequireTenantPermissions('tenant.appointments.update')
  @ApiOperation({ summary: 'Update non-scheduling appointment fields' })
  @ApiParam({ name: 'appointmentId', type: String, format: 'uuid' })
  @ApiBody({ type: UpdateAppointmentRequestDto })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: AppointmentErrorResponseDto })
  update(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('appointmentId', new ZodValidationPipe(appointmentIdSchema)) appointmentId: string,
    @Body(new ZodValidationPipe(updateAppointmentSchema)) body: UpdateAppointmentInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<AppointmentService['update']> {
    return this.appointments.update(
      context,
      appointmentId,
      body,
      actor,
      this.requestContext(request),
    );
  }

  @Post('appointments/:appointmentId/reschedule')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.appointments.reschedule')
  @ApiOperation({
    summary: 'Reschedule or relocate an appointment',
    description:
      'Validates the updated provider, facility, optional branch, and interval while holding the relevant provider and facility scheduling locks.',
  })
  @ApiParam({ name: 'appointmentId', type: String, format: 'uuid' })
  @ApiBody({ type: RescheduleAppointmentRequestDto })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiBadRequestResponse({ type: AppointmentErrorResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  @ApiForbiddenResponse({ type: AppointmentErrorResponseDto })
  @ApiUnprocessableEntityResponse({ type: AppointmentErrorResponseDto })
  reschedule(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('appointmentId', new ZodValidationPipe(appointmentIdSchema)) appointmentId: string,
    @Body(new ZodValidationPipe(rescheduleAppointmentSchema))
    body: RescheduleAppointmentInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<AppointmentService['reschedule']> {
    return this.appointments.reschedule(
      context,
      appointmentId,
      body,
      actor,
      this.requestContext(request),
    );
  }

  @Post('appointments/:appointmentId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.appointments.cancel')
  @ApiOperation({ summary: 'Cancel a scheduled appointment; cancellation cannot be reversed' })
  @ApiParam({ name: 'appointmentId', type: String, format: 'uuid' })
  @ApiOkResponse({ type: AppointmentResponseDto })
  @ApiNotFoundResponse({ type: AppointmentErrorResponseDto })
  @ApiConflictResponse({ type: AppointmentErrorResponseDto })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  cancel(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('appointmentId', new ZodValidationPipe(appointmentIdSchema)) appointmentId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<AppointmentService['cancel']> {
    return this.appointments.cancel(context, appointmentId, actor, this.requestContext(request));
  }

  private requestContext(request: FastifyRequest): {
    requestId?: string;
    ipAddress?: string;
    userAgent?: string;
  } {
    const requestId = request.id;
    const ipAddress = request.ip;
    const userAgent = request.headers['user-agent'];
    return {
      ...(typeof requestId === 'string' && requestId.length > 0 ? { requestId } : {}),
      ...(typeof ipAddress === 'string' && ipAddress.length > 0 ? { ipAddress } : {}),
      ...(typeof userAgent === 'string' && userAgent.length > 0 ? { userAgent } : {}),
    };
  }
}
