import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { readReceiptMultipartForm } from '../common/receipt-upload';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CurrentTenantContext } from './tenant-current-context.decorator';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantAuthorizationGuard } from './tenant-authorization.guard';
import { TenantContextGuard } from './tenant-context.guard';
import { RequireTenantPermissions } from './tenant-require-permissions.decorator';
import {
  clinicInvoiceIdSchema,
  createClinicInvoiceSchema,
  createClinicExpenseSchema,
  updateClinicExpenseSchema,
  reviewClinicExpenseSchema,
  clinicExpenseIdSchema,
  listClinicExpensesQuerySchema,
  recordClinicInvoicePaymentSchema,
  clinicServicePriceSchema,
  clinicServicePricesQuerySchema,
  listClinicInvoicesQuerySchema,
  returnClinicInvoiceToDraftSchema,
  updateClinicFinanceSettingsSchema,
  updateClinicPaymentSettingsSchema,
  updateClinicInvoiceSchema,
  listClinicInvoiceEncountersQuerySchema,
  clinicInvoiceTransitionSchema,
  clinicInvoiceTransferIdSchema,
  clinicInvoiceTransferStatusSchema,
  reviewClinicInvoiceTransferSchema,
} from './clinic-finance.dto';
import type {
  CreateClinicInvoiceInput,
  ListClinicInvoiceEncountersQuery,
  ListClinicInvoicesQuery,
  UpdateClinicFinanceSettingsInput,
  UpdateClinicInvoiceInput,
  CreateClinicExpenseInput,
  UpdateClinicExpenseInput,
  ReviewClinicExpenseInput,
  ListClinicExpensesQuery,
  ClinicServicePricesQuery,
  ClinicServicePriceInput,
  RecordClinicInvoicePaymentInput,
} from './clinic-finance.dto';
import { ClinicFinanceService } from './clinic-finance.service';
import { ClinicFinanceInputError } from './clinic-finance.errors';
import { ServiceCatalogService } from './service-catalog.service';

@ApiTags('Tenant Clinic Finance')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/finance`)
export class TenantClinicFinanceController {
  constructor(
    private readonly finance: ClinicFinanceService,
    private readonly services: ServiceCatalogService,
  ) {}

  @Get('service-catalog')
  @RequireTenantPermissions('tenant.finance.read')
  @ApiOperation({ summary: 'List active services and their latest clinic price records' })
  @ApiOkResponse({ description: 'Billing-safe service details and price snapshots returned' })
  listFinanceServices(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.services.listForFinance(context);
  }

  @Get('service-prices')
  @RequireTenantPermissions('tenant.finance.read')
  @ApiOperation({ summary: 'List clinic-approved service price history' })
  @ApiOkResponse({ description: 'Tenant-scoped price records returned without actor identifiers' })
  listServicePrices(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(clinicServicePricesQuerySchema))
    query: ClinicServicePricesQuery,
  ) {
    return this.services.listPrices(context, query);
  }

  @Put('service-prices/:serviceId')
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.settings.manage')
  @ApiOperation({ summary: 'Append a dated service price revision' })
  @ApiParam({ name: 'serviceId', format: 'uuid' })
  @ApiOkResponse({ description: 'Price appended; prior history remains unchanged' })
  @ApiBadRequestResponse({ description: 'Price input is invalid or no service is active' })
  @ApiConflictResponse({ description: 'Expected price version is stale' })
  setServicePrice(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('serviceId', new ZodValidationPipe(clinicInvoiceIdSchema)) serviceId: string,
    @Body(new ZodValidationPipe(clinicServicePriceSchema)) body: ClinicServicePriceInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.services.setPrice(context, serviceId, body, actor);
  }

  @Get('expenses')
  @RequireTenantPermissions('tenant.finance.read')
  @ApiOperation({ summary: 'List clinic expenses and review state' })
  listExpenses(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicExpensesQuerySchema)) query: ListClinicExpensesQuery,
  ) {
    return this.finance.listExpenses(context, query);
  }

  @Post('expenses')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.manage')
  @ApiOperation({ summary: 'Submit a clinic expense for review' })
  @ApiCreatedResponse({ description: 'Expense recorded and submitted for review' })
  createExpense(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createClinicExpenseSchema)) body: CreateClinicExpenseInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.createExpense(context, body, actor);
  }

  @Patch('expenses/:expenseId')
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.manage')
  @ApiOperation({ summary: 'Correct a rejected expense and resubmit it' })
  updateExpense(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('expenseId', new ZodValidationPipe(clinicExpenseIdSchema)) expenseId: string,
    @Body(new ZodValidationPipe(updateClinicExpenseSchema)) body: UpdateClinicExpenseInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.updateExpense(context, expenseId, body, actor);
  }

  @Post('expenses/:expenseId/review')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.review')
  @ApiOperation({ summary: 'Approve or reject a clinic expense with a reason' })
  reviewExpense(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('expenseId', new ZodValidationPipe(clinicExpenseIdSchema)) expenseId: string,
    @Body(new ZodValidationPipe(reviewClinicExpenseSchema)) body: ReviewClinicExpenseInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.reviewExpense(context, expenseId, body, actor);
  }

  @Get('settings')
  @RequireTenantPermissions('tenant.finance.read')
  @ApiOperation({ summary: 'Read clinic invoice settings for the trusted tenant' })
  @ApiOkResponse({ description: 'Current settings and revision history returned' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Tenant finance read permission is required' })
  getSettings(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.finance.getSettings(context);
  }

  @Get('payment-settings')
  @RequireTenantPermissions('tenant.finance.payments.read')
  @ApiOperation({ summary: 'Read tenant bank-transfer instructions and revision' })
  @ApiOkResponse({ description: 'Tenant transfer settings returned without invoice settings' })
  getPaymentSettings(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.finance.getPaymentSettings(context);
  }

  @Put('payment-settings')
  @RequireTenantPermissions('tenant.finance.payments.settings.manage')
  @ApiOperation({ summary: 'Configure tenant bank-transfer instructions' })
  @ApiOkResponse({ description: 'Transfer settings updated with optimistic version control' })
  @ApiBadRequestResponse({ description: 'Transfer settings are invalid' })
  @ApiConflictResponse({ description: 'Settings version changed or audit capacity is reached' })
  updatePaymentSettings(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(updateClinicPaymentSettingsSchema))
    body: Parameters<ClinicFinanceService['updatePaymentSettings']>[1],
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.updatePaymentSettings(context, body, actor);
  }

  @Put('settings')
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.settings.manage')
  @ApiOperation({
    summary: 'Replace clinic invoice settings using optimistic version control',
    description:
      'SAR is the initial currency only. Tax and numbering rules must be explicitly configured; no tax, price, or legal invoice field is inferred.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: [
        'expectedVersion',
        'currencyCode',
        'lineRounding',
        'customFields',
        'taxPolicies',
        'numberingPolicy',
      ],
    },
  })
  @ApiOkResponse({ description: 'Settings updated and revision recorded' })
  @ApiBadRequestResponse({ description: 'Settings are invalid' })
  @ApiConflictResponse({ description: 'Settings version changed or audit capacity is reached' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Finance settings permission is required' })
  saveSettings(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(updateClinicFinanceSettingsSchema))
    body: UpdateClinicFinanceSettingsInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.updateSettings(context, body, actor);
  }

  @Get('invoices')
  @RequireTenantPermissions('tenant.finance.read')
  @ApiOperation({ summary: 'Search invoices for the trusted tenant' })
  @ApiQuery({ name: 'status', required: false, enum: ['DRAFT', 'REVIEWED', 'ISSUED'] })
  @ApiQuery({ name: 'search', required: false, type: String, maxLength: 100 })
  @ApiQuery({ name: 'limit', required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({ name: 'offset', required: false, type: Number, minimum: 0, maximum: 100_000 })
  @ApiOkResponse({ description: 'Tenant invoice page returned' })
  @ApiBadRequestResponse({ description: 'Invoice filters are invalid' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Tenant finance read permission is required' })
  listInvoices(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicInvoicesQuerySchema)) query: ListClinicInvoicesQuery,
  ) {
    return this.finance.listInvoices(context, query);
  }

  @Get('eligible-encounters')
  @RequireTenantPermissions('tenant.finance.manage')
  @ApiOperation({
    summary: 'List completed visits with billing-safe patient references',
    description:
      'Returns only completed visit identifiers and basic patient labels for invoice linking; clinical notes and diagnoses are not included.',
  })
  @ApiQuery({
    name: 'search',
    required: false,
    type: String,
    description:
      'Search active patients by name or patient number; results include completed visits only.',
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, minimum: 1, maximum: 100 })
  @ApiQuery({ name: 'offset', required: false, type: Number, minimum: 0, maximum: 100_000 })
  @ApiOkResponse({ description: 'Invoice-eligible encounter references returned' })
  @ApiForbiddenResponse({ description: 'Tenant invoice management permission is required' })
  listInvoiceEncounters(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(listClinicInvoiceEncountersQuerySchema))
    query: ListClinicInvoiceEncountersQuery,
  ) {
    return this.finance.listInvoiceEncounters(context, query);
  }

  @Post('invoices')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.finance.manage')
  @ApiOperation({ summary: 'Create a tenant-owned invoice draft' })
  @ApiBody({ schema: { type: 'object', additionalProperties: false } })
  @ApiCreatedResponse({ description: 'Draft created or returned for an idempotent retry' })
  @ApiBadRequestResponse({ description: 'Invoice draft or idempotency key is invalid' })
  @ApiConflictResponse({ description: 'Idempotency key conflicts with a different draft' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Tenant invoice management permission is required' })
  createInvoice(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createClinicInvoiceSchema)) body: CreateClinicInvoiceInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Headers('idempotency-key') idempotencyKey: string | string[] | undefined,
  ) {
    if (Array.isArray(idempotencyKey)) {
      throw new ClinicFinanceInputError();
    }
    return this.finance.createInvoice(context, body, actor, idempotencyKey);
  }

  @Get('invoices/:invoiceId')
  @RequireTenantPermissions('tenant.finance.read')
  @ApiOperation({ summary: 'Read an invoice and its audit history' })
  @ApiParam({ name: 'invoiceId', format: 'uuid' })
  @ApiOkResponse({ description: 'Invoice returned' })
  @ApiBadRequestResponse({ description: 'Invoice identifier is invalid' })
  @ApiNotFoundResponse({ description: 'Invoice was not found in the trusted tenant' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Tenant finance read permission is required' })
  getInvoice(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
  ) {
    return this.finance.getInvoice(context, invoiceId);
  }

  @Post('invoices/:invoiceId/manual-payments')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.manage')
  @ApiOperation({
    summary: 'Record a manually collected deposit or installment against an issued invoice',
    description:
      'This records an existing receipt only; it does not initiate a payment or transfer.',
  })
  @ApiCreatedResponse({ description: 'Manual payment recorded and invoice balance recalculated' })
  @ApiBadRequestResponse({ description: 'Payment exceeds the invoice balance or input is invalid' })
  @ApiConflictResponse({ description: 'Invoice state or version changed' })
  recordManualPayment(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
    @Body(new ZodValidationPipe(recordClinicInvoicePaymentSchema))
    body: RecordClinicInvoicePaymentInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.recordManualPayment(context, invoiceId, body, actor);
  }

  @Patch('invoices/:invoiceId')
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.manage')
  @ApiOperation({ summary: 'Update a draft invoice' })
  @ApiParam({ name: 'invoiceId', format: 'uuid' })
  @ApiBody({ schema: { type: 'object', additionalProperties: false } })
  @ApiOkResponse({ description: 'Draft updated' })
  @ApiBadRequestResponse({ description: 'Invoice update is invalid' })
  @ApiConflictResponse({ description: 'Invoice version or lifecycle changed' })
  @ApiNotFoundResponse({ description: 'Invoice was not found in the trusted tenant' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Tenant invoice management permission is required' })
  updateInvoice(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
    @Body(new ZodValidationPipe(updateClinicInvoiceSchema)) body: UpdateClinicInvoiceInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.updateInvoice(context, invoiceId, body, actor);
  }

  @Post('invoices/:invoiceId/review')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.review')
  @ApiOperation({ summary: 'Validate settings and move a draft to reviewed' })
  @ApiParam({ name: 'invoiceId', format: 'uuid' })
  @ApiBody({
    schema: { type: 'object', additionalProperties: false, required: ['expectedVersion'] },
  })
  @ApiOkResponse({ description: 'Invoice reviewed and totals frozen' })
  @ApiBadRequestResponse({ description: 'Review request is invalid' })
  @ApiConflictResponse({ description: 'Invoice state or version changed' })
  @ApiUnprocessableEntityResponse({
    description: 'Required invoice policies or fields are missing',
  })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Invoice review permission is required' })
  reviewInvoice(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
    @Body(new ZodValidationPipe(clinicInvoiceTransitionSchema))
    body: { expectedVersion: number },
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.reviewInvoice(context, invoiceId, body, actor);
  }

  @Post('invoices/:invoiceId/return-to-draft')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.review')
  @ApiOperation({ summary: 'Return a reviewed invoice for correction with a reason' })
  @ApiParam({ name: 'invoiceId', format: 'uuid' })
  @ApiBody({ schema: { type: 'object', additionalProperties: false } })
  @ApiOkResponse({ description: 'Invoice returned to draft' })
  @ApiBadRequestResponse({ description: 'Return request or reason is invalid' })
  @ApiConflictResponse({ description: 'Invoice state or version changed' })
  @ApiNotFoundResponse({ description: 'Invoice was not found in the trusted tenant' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Invoice review permission is required' })
  returnToDraft(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
    @Body(new ZodValidationPipe(returnClinicInvoiceToDraftSchema))
    body: { expectedVersion: number; reason: string },
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.returnToDraft(context, invoiceId, body, actor);
  }

  @Post('invoices/:invoiceId/issue')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.finance.read', 'tenant.finance.issue')
  @ApiOperation({
    summary: 'Issue a reviewed invoice; issued financial details become immutable',
  })
  @ApiParam({ name: 'invoiceId', format: 'uuid' })
  @ApiBody({
    schema: { type: 'object', additionalProperties: false, required: ['expectedVersion'] },
  })
  @ApiOkResponse({ description: 'Invoice issued; no payment is collected' })
  @ApiBadRequestResponse({ description: 'Issue request is invalid' })
  @ApiConflictResponse({ description: 'Invoice or numbering policy changed' })
  @ApiNotFoundResponse({ description: 'Invoice was not found in the trusted tenant' })
  @ApiUnprocessableEntityResponse({ description: 'Required invoice policy is not configured' })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  @ApiForbiddenResponse({ description: 'Invoice issue permission is required' })
  issueInvoice(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
    @Body(new ZodValidationPipe(clinicInvoiceTransitionSchema))
    body: { expectedVersion: number },
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.issueInvoice(context, invoiceId, body, actor);
  }

  @Post('invoices/:invoiceId/transfers')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.finance.payments.read', 'tenant.finance.payments.submit')
  @ApiOperation({ summary: 'Submit a transfer receipt for an issued clinic invoice' })
  @ApiCreatedResponse({ description: 'Receipt stored for admin review' })
  @ApiBadRequestResponse({ description: 'Receipt file or request is invalid' })
  @ApiConflictResponse({ description: 'Invoice already has a pending or approved transfer' })
  @ApiUnprocessableEntityResponse({ description: 'Bank transfer is disabled or not configured' })
  submitInvoiceTransfer(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
    @Headers('idempotency-key') idempotencyKey: string | string[] | undefined,
  ) {
    if (Array.isArray(idempotencyKey)) throw new ClinicFinanceInputError();
    return readReceiptMultipartForm(request).then(({ receipt }) =>
      this.finance.submitInvoiceTransfer(context, invoiceId, receipt, actor, idempotencyKey),
    );
  }

  @Get('invoices/:invoiceId/transfers')
  @RequireTenantPermissions('tenant.finance.payments.read')
  @ApiOperation({ summary: 'List transfer submissions for a tenant invoice' })
  @ApiOkResponse({ description: 'Invoice transfer submissions returned without file bytes' })
  listInvoiceTransfers(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('invoiceId', new ZodValidationPipe(clinicInvoiceIdSchema)) invoiceId: string,
  ) {
    return this.finance.listInvoiceTransfers(context, { invoiceId });
  }

  @Get('transfers')
  @RequireTenantPermissions('tenant.finance.payments.read')
  @ApiOperation({ summary: 'List transfer submissions for the trusted tenant' })
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING_REVIEW', 'APPROVED', 'REJECTED'] })
  listTransfers(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query('status', new ZodValidationPipe(clinicInvoiceTransferStatusSchema.optional()))
    status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | undefined,
  ) {
    return this.finance.listInvoiceTransfers(context, { status });
  }

  @Get('transfers/:transferId/receipt')
  @RequireTenantPermissions('tenant.finance.payments.read')
  @ApiOperation({ summary: 'Download a tenant-scoped transfer receipt' })
  async downloadTransferReceipt(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('transferId', new ZodValidationPipe(clinicInvoiceTransferIdSchema)) transferId: string,
    @Res() reply: FastifyReply,
  ) {
    const transfer = await this.finance.getTransferReceipt(context, transferId);
    const fileName = transfer.receiptFileName.replace(/["\\\r\n]/gu, '_').slice(0, 120);
    return reply
      .type(transfer.receiptMimeType)
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .send(transfer.receiptBytes);
  }

  @Post('transfers/:transferId/approve')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.finance.payments.read', 'tenant.finance.payments.review')
  @ApiOperation({ summary: 'Approve a pending transfer receipt with a reason' })
  @ApiOkResponse({ description: 'Transfer receipt approved and audit event recorded' })
  @ApiBadRequestResponse({ description: 'Review reason or version is invalid' })
  @ApiConflictResponse({ description: 'Transfer is not pending or its version changed' })
  approveTransfer(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('transferId', new ZodValidationPipe(clinicInvoiceTransferIdSchema)) transferId: string,
    @Body(new ZodValidationPipe(reviewClinicInvoiceTransferSchema))
    body: { expectedVersion: number; reason: string },
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.reviewInvoiceTransfer(context, transferId, body, 'APPROVED', actor);
  }

  @Post('transfers/:transferId/reject')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.finance.payments.read', 'tenant.finance.payments.review')
  @ApiOperation({ summary: 'Reject a pending transfer receipt with a reason' })
  @ApiOkResponse({ description: 'Transfer receipt rejected and audit event recorded' })
  @ApiBadRequestResponse({ description: 'Review reason or version is invalid' })
  @ApiConflictResponse({ description: 'Transfer is not pending or its version changed' })
  rejectTransfer(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('transferId', new ZodValidationPipe(clinicInvoiceTransferIdSchema)) transferId: string,
    @Body(new ZodValidationPipe(reviewClinicInvoiceTransferSchema))
    body: { expectedVersion: number; reason: string },
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ) {
    return this.finance.reviewInvoiceTransfer(context, transferId, body, 'REJECTED', actor);
  }
}
