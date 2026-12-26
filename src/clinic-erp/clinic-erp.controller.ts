import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantAuthorizationGuard } from '../tenant/tenant-authorization.guard';
import { TenantContextGuard } from '../tenant/tenant-context.guard';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import { CurrentTenantContext } from '../tenant/tenant-current-context.decorator';
import { RequireTenantPermissions } from '../tenant/tenant-require-permissions.decorator';
import { ERP_DEFINITIONS } from './clinic-erp.definitions';
import { ClinicErpService } from './clinic-erp.service';

// Patient data is reachable only through the patient-permission reception routes.
const receptionType = z.enum(['consent', 'visit', 'patientProfile']);
const listFilter = z.object({ patientId: z.string().uuid().optional(), state: z.enum(['WAITING', 'DONE', 'ARCHIVED']).optional() }).strict();
const qrQuery = z.object({ text: z.string().min(1).max(200) }).strict();
const financeType = z.string().refine((value) => !receptionType.safeParse(value).success && ERP_DEFINITIONS.some((entry) => entry.type === value));
const optionType = z.enum(['account', 'costCenter', 'paymentMethod', 'itemGroup', 'assetGroup', 'asset', 'supplier']);
const id = z.string().uuid();
const day = z.string().regex(/^(19|20)\d{2}-\d{2}-\d{2}$/u);
const recordBody = z.object({ data: z.record(z.string(), z.unknown()) }).strict();
const updateBody = z.object({ version: z.number().int().min(1), data: z.record(z.string(), z.unknown()) }).strict();
const range = z.object({ from: day, to: day, account: id.optional() }).strict();
const depreciation = z.object({ month: z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/u) }).strict();
const disposal = z.object({ assetId: id, date: day, proceeds: z.number().min(0).max(1_000_000_000), cashAccount: id }).strict();
const yearClose = z.object({ year: z.number().int().min(2000).max(2100) }).strict();
const period = z.object({ from: day, to: day }).strict();
const reportKey = z.enum(['journals', 'trialBalance', 'ledger', 'operating', 'assets', 'purchases']);
const clinicReportKey = z.enum(['medical', 'cashier']);

const riyadhToday = (): string => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/clinic-erp`)
export class ClinicErpController {
  constructor(@Inject(ClinicErpService) private readonly erp: ClinicErpService) {}

  @Get('definitions')
  @RequireTenantPermissions('tenant.finance.read')
  definitions() {
    return { items: ERP_DEFINITIONS.filter((entry) => !receptionType.safeParse(entry.type).success) };
  }

  @Get('invoice-qr/:id')
  @RequireTenantPermissions('tenant.finance.read')
  invoiceQr(@CurrentTenantContext() context: TrustedTenantContext, @Param('id', new ZodValidationPipe(id)) invoiceId: string) {
    return this.erp.invoiceQr(context.tenantId, invoiceId);
  }

  @Get('options/:type')
  @RequireTenantPermissions('tenant.finance.read')
  async options(@CurrentTenantContext() context: TrustedTenantContext, @Param('type', new ZodValidationPipe(optionType)) type: string) {
    return { items: await this.erp.options(context.tenantId, type) };
  }

  @Get('records/:type')
  @RequireTenantPermissions('tenant.finance.read')
  async list(@CurrentTenantContext() context: TrustedTenantContext, @Param('type', new ZodValidationPipe(financeType)) type: string) {
    return { items: await this.erp.list(context.tenantId, type) };
  }

  @Get('records/:type/:id')
  @RequireTenantPermissions('tenant.finance.read')
  get(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(financeType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
  ) {
    return this.erp.get(context.tenantId, type, recordId);
  }

  @Post('records/:type')
  @RequireTenantPermissions('tenant.finance.manage')
  create(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('type', new ZodValidationPipe(financeType)) type: string,
    @Body(new ZodValidationPipe(recordBody)) body: z.infer<typeof recordBody>,
  ) {
    return this.erp.create(context.tenantId, actor.userId, type, body.data);
  }

  @Patch('records/:type/:id')
  @RequireTenantPermissions('tenant.finance.manage')
  update(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(financeType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
    @Body(new ZodValidationPipe(updateBody)) body: z.infer<typeof updateBody>,
  ) {
    return this.erp.update(context.tenantId, type, recordId, body.version, body.data);
  }

  @Delete('records/:type/:id')
  @RequireTenantPermissions('tenant.finance.manage')
  remove(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(financeType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
  ) {
    return this.erp.remove(context.tenantId, type, recordId);
  }

  @Post('records/:type/:id/post')
  @RequireTenantPermissions('tenant.finance.review')
  post(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('type', new ZodValidationPipe(financeType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
  ) {
    return this.erp.post(context.tenantId, actor.userId, type, recordId);
  }

  @Post('records/:type/:id/reverse')
  @RequireTenantPermissions('tenant.finance.review')
  reverse(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('type', new ZodValidationPipe(financeType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
  ) {
    return this.erp.reverse(context.tenantId, actor.userId, type, recordId, riyadhToday());
  }

  @Post('default-accounts')
  @RequireTenantPermissions('tenant.finance.manage')
  seed(@CurrentTenantContext() context: TrustedTenantContext, @CurrentPlatformUser() actor: AuthenticatedPlatformUser) {
    return this.erp.seedAccounts(context.tenantId, actor.userId);
  }

  @Post('depreciation')
  @RequireTenantPermissions('tenant.finance.review')
  depreciate(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(depreciation)) body: z.infer<typeof depreciation>,
  ) {
    return this.erp.depreciate(context.tenantId, actor.userId, body.month);
  }

  @Post('asset-disposals')
  @RequireTenantPermissions('tenant.finance.review')
  dispose(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(disposal)) body: z.infer<typeof disposal>,
  ) {
    return this.erp.dispose(context.tenantId, actor.userId, body as { assetId: string; date: string; proceeds: number; cashAccount: string });
  }

  @Post('year-close')
  @RequireTenantPermissions('tenant.finance.review')
  closeYear(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(yearClose)) body: z.infer<typeof yearClose>,
  ) {
    return this.erp.closeYear(context.tenantId, actor.userId, body.year, Number(riyadhToday().slice(0, 4)));
  }

  @Post('revenue-posting')
  @RequireTenantPermissions('tenant.finance.review')
  postRevenue(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(period)) body: z.infer<typeof period>,
  ) {
    return this.erp.postRevenue(context.tenantId, actor.userId, body.from!, body.to!);
  }

  @Get('reports/:key')
  @RequireTenantPermissions('tenant.finance.read')
  report(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('key', new ZodValidationPipe(reportKey)) key: string,
    @Query(new ZodValidationPipe(range)) query: z.infer<typeof range>,
  ) {
    return this.erp.report(context.tenantId, key, query.from!, query.to!, query.account);
  }

  // Invoice-derived reports are clinic-wide, so they need the approver permission.
  @Get('clinic-reports/:key')
  @RequireTenantPermissions('tenant.finance.review')
  clinicReport(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('key', new ZodValidationPipe(clinicReportKey)) key: string,
    @Query(new ZodValidationPipe(range)) query: z.infer<typeof range>,
  ) {
    return this.erp.report(context.tenantId, key, query.from!, query.to!);
  }
}

@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/clinic-reception`)
export class ClinicReceptionController {
  constructor(@Inject(ClinicErpService) private readonly erp: ClinicErpService) {}

  @Get('setup')
  @RequireTenantPermissions('tenant.patients.read')
  async setup(@CurrentTenantContext() context: TrustedTenantContext) {
    const [priceList, printSettings, salesReps] = await Promise.all([
      this.erp.list(context.tenantId, 'priceItem'),
      this.erp.list(context.tenantId, 'printSettings'),
      this.erp.options(context.tenantId, 'salesRep'),
    ]);
    return {
      definitions: ERP_DEFINITIONS.filter((entry) => receptionType.safeParse(entry.type).success),
      priceList, printSettings: printSettings[0] ?? null, salesReps,
    };
  }

  @Post('file-numbers')
  @RequireTenantPermissions('tenant.patients.manage')
  fileNumber(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.erp.nextFileNumber(context.tenantId);
  }

  @Get('qr')
  @RequireTenantPermissions('tenant.patients.read')
  qr(@Query(new ZodValidationPipe(qrQuery)) query: z.infer<typeof qrQuery>) {
    return this.erp.qr(query.text!);
  }

  @Get(':type')
  @RequireTenantPermissions('tenant.patients.read')
  async list(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(receptionType)) type: string,
    @Query(new ZodValidationPipe(listFilter)) filter: z.infer<typeof listFilter>,
  ) {
    return {
      definition: ERP_DEFINITIONS.find((entry) => entry.type === type),
      items: await this.erp.list(context.tenantId, type, filter),
    };
  }

  @Get(':type/:id')
  @RequireTenantPermissions('tenant.patients.read')
  get(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(receptionType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
  ) {
    return this.erp.get(context.tenantId, type, recordId);
  }

  @Post(':type')
  @RequireTenantPermissions('tenant.patients.manage')
  create(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('type', new ZodValidationPipe(receptionType)) type: string,
    @Body(new ZodValidationPipe(recordBody)) body: z.infer<typeof recordBody>,
  ) {
    return this.erp.create(context.tenantId, actor.userId, type, body.data);
  }

  @Patch(':type/:id')
  @RequireTenantPermissions('tenant.patients.manage')
  update(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(receptionType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
    @Body(new ZodValidationPipe(updateBody)) body: z.infer<typeof updateBody>,
  ) {
    return this.erp.update(context.tenantId, type, recordId, body.version, body.data);
  }

  @Delete(':type/:id')
  @RequireTenantPermissions('tenant.patients.manage')
  remove(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('type', new ZodValidationPipe(receptionType)) type: string,
    @Param('id', new ZodValidationPipe(id)) recordId: string,
  ) {
    return this.erp.remove(context.tenantId, type, recordId);
  }
}
