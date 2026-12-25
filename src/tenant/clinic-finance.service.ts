import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import type {
  ClinicBankTransferSettings,
  ClinicInvoice,
  ClinicInvoiceLineInput,
  ClinicInvoicePage,
  ClinicExpense,
  ClinicExpenseListResult,
  ClinicExpenseView,
  ClinicInvoiceManualPayment,
  ClinicInvoiceReviewedPolicy,
  ClinicInvoiceSettings,
  ClinicInvoiceSettingsRevision,
  ClinicInvoiceTotals,
  ClinicInvoiceTransfer,
  ClinicInvoiceTransferStatus,
  ClinicInvoiceTransferView,
  PatientClinicInvoiceView,
  PatientInvoiceTransferStatusView,
} from './clinic-finance.model';
import {
  calculateClinicInvoiceTotals,
  isSupportedCurrencyCode,
} from './clinic-finance.calculation';
import {
  clinicInvoiceIdSchema,
  clinicInvoiceTransferIdSchema,
  clinicInvoiceTransitionSchema,
  createClinicInvoiceSchema,
  listClinicInvoiceEncountersQuerySchema,
  listClinicInvoicesQuerySchema,
  returnClinicInvoiceToDraftSchema,
  updateClinicFinanceSettingsSchema,
  updateClinicPaymentSettingsSchema,
  updateClinicInvoiceSchema,
  createClinicExpenseSchema,
  updateClinicExpenseSchema,
  reviewClinicExpenseSchema,
  clinicExpenseIdSchema,
  listClinicExpensesQuerySchema,
  recordClinicInvoicePaymentSchema,
} from './clinic-finance.dto';
import type {
  CreateClinicInvoiceInput,
  ListClinicInvoiceEncountersQuery,
  ListClinicInvoicesQuery,
  UpdateClinicFinanceSettingsInput,
  UpdateClinicPaymentSettingsInput,
  UpdateClinicInvoiceInput,
  CreateClinicExpenseInput,
  ListClinicExpensesQuery,
  ReviewClinicExpenseInput,
  UpdateClinicExpenseInput,
  RecordClinicInvoicePaymentInput,
} from './clinic-finance.dto';
import type { TrustedPatientPortalContext } from './tenant-context.contract';
import {
  ClinicFinanceInputError,
  ClinicFinanceSettingsConflictError,
  ClinicInvoiceBranchVisitRequiredError,
  ClinicInvoiceIdempotencyConflictError,
  ClinicInvoiceNotFoundError,
  ClinicInvoicePaymentUnavailableError,
  ClinicInvoicePatientSearchChangedError,
  ClinicInvoicePatientSearchTooBroadError,
  ClinicInvoicePolicyUnavailableError,
  ClinicInvoiceStateConflictError,
  ClinicInvoiceTransferNotFoundError,
  ClinicExpenseStateConflictError,
  ClinicServicePriceConflictError,
  ClinicServicePriceUnavailableError,
} from './clinic-finance.errors';
import { ClinicFinanceRepository } from './clinic-finance.repository';
import {
  createClinicInvoiceAuditEvent,
  newClinicInvoiceId,
  type ClinicInvoiceAccessScope,
} from './tenant-clinic-finance.storage';
import type { ReceiptUpload } from '../common/receipt-upload';
import { PATIENT_REPOSITORY, type PatientRepository } from './patient.repository';
import { PatientStatus } from './patient.model';
import { Optional } from '@nestjs/common';
import { ENCOUNTER_REPOSITORY } from './tenant-encounter.storage';
import type { EncounterRepository } from './encounter.repository';
import type { EncounterAccessScope, EncounterListResult, EncounterRecord } from './encounter.model';
import { TenantStaffScopeService } from './tenant-staff-scope.service';
import type { PatientRecord } from './patient.model';
import { ServiceCatalogService } from './service-catalog.service';

const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{1,128}$/u;
const MAX_INVOICE_HISTORY = 1_000;
const INVOICE_SEARCH_PATIENT_PAGE_SIZE = 100;
const MAX_INVOICE_SEARCH_PATIENT_MATCHES = 1_000;

export interface ClinicInvoicePaymentSettingsView {
  version: number;
  bankTransfer: ClinicBankTransferSettings;
  revisions: Array<
    Pick<ClinicInvoiceSettingsRevision, 'version' | 'changedAt' | 'changedBy'> & {
      bankTransfer: ClinicBankTransferSettings;
    }
  >;
}

type ClinicInvoiceFinanceSettingsView = Omit<
  ClinicInvoiceSettings,
  'tenantId' | 'bankTransfer' | 'revisions'
> & {
  revisions: Array<Pick<ClinicInvoiceSettingsRevision, 'version' | 'changedAt' | 'changedBy'>>;
};

export interface ClinicFinanceRequestContext {
  requestId?: string;
}

@Injectable()
export class ClinicFinanceService {
  constructor(
    @Inject(ClinicFinanceRepository) private readonly repository: ClinicFinanceRepository,
    @Optional() @Inject(PATIENT_REPOSITORY) private readonly patients?: PatientRepository,
    @Optional() @Inject(ENCOUNTER_REPOSITORY) private readonly encounters?: EncounterRepository,
    @Optional()
    @Inject(TenantStaffScopeService)
    private readonly staffScopes?: TenantStaffScopeService,
    @Optional()
    @Inject(ServiceCatalogService)
    private readonly serviceCatalog?: ServiceCatalogService,
  ) {}

  async getSettings(context: Parameters<ClinicFinanceRepository['getSettings']>[0]) {
    return presentInvoiceSettings(await this.repository.getSettings(context));
  }

  async updateSettings(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    input: UpdateClinicFinanceSettingsInput,
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const parsed = updateClinicFinanceSettingsSchema.safeParse(input);
    if (!parsed.success) throw new ClinicFinanceInputError();
    validateSettings(parsed.data);
    const settings = await this.repository.saveSettings(
      context,
      parsed.data,
      actor.userId,
      new Date(),
    );
    if (!settings) throw new ClinicFinanceSettingsConflictError();
    return presentInvoiceSettings(settings);
  }

  async getPaymentSettings(context: Parameters<ClinicFinanceRepository['getSettings']>[0]) {
    return presentPaymentSettings(await this.repository.getSettings(context));
  }

  async getPatientPortalPaymentSettings(context: TrustedPatientPortalContext) {
    const settings = await this.repository.getPatientPortalPaymentSettings(context);
    const configured =
      settings.bankTransfer.enabled &&
      Boolean(
        settings.bankTransfer.bankName &&
        settings.bankTransfer.accountHolder &&
        settings.bankTransfer.iban &&
        settings.bankTransfer.currencyCode,
      );
    return {
      currencyCode: settings.currencyCode,
      bankTransfer: configured ? settings.bankTransfer : null,
    };
  }

  async updatePaymentSettings(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    input: UpdateClinicPaymentSettingsInput,
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const parsed = updateClinicPaymentSettingsSchema.safeParse(input);
    if (
      !parsed.success ||
      (parsed.data.bankTransfer.enabled &&
        !isSupportedCurrencyCode(parsed.data.bankTransfer.currencyCode ?? ''))
    ) {
      throw new ClinicFinanceInputError();
    }
    const current = await this.repository.getSettings(context);
    const settings = await this.repository.saveSettings(
      context,
      {
        expectedVersion: parsed.data.expectedVersion,
        currencyCode: current.currencyCode,
        lineRounding: current.lineRounding,
        customFields: current.customFields,
        taxPolicies: current.taxPolicies,
        numberingPolicy: current.numberingPolicy,
        bankTransfer: parsed.data.bankTransfer,
      },
      actor.userId,
      new Date(),
    );
    if (!settings) throw new ClinicFinanceSettingsConflictError();
    return presentPaymentSettings(settings);
  }

  async listInvoices(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    query: ListClinicInvoicesQuery,
  ): Promise<ClinicInvoicePage> {
    const parsed = listClinicInvoicesQuerySchema.safeParse(query);
    if (!parsed.success) throw new ClinicFinanceInputError();
    const accessScope = await this.resolveInvoiceAccessScope(context);
    const result = await this.repository.listInvoices(context, parsed.data, accessScope);
    return { ...result, items: result.items.map(presentInvoice) };
  }

  async listInvoiceEncounters(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    query: ListClinicInvoiceEncountersQuery,
  ) {
    if (!this.encounters || !this.patients || !this.staffScopes) {
      throw new ClinicFinanceInputError();
    }
    const parsed = listClinicInvoiceEncountersQuerySchema.safeParse(query);
    if (!parsed.success) throw new ClinicFinanceInputError();
    const membershipScope = await this.staffScopes.resolveMembershipScope(context);
    const accessScope: EncounterAccessScope = membershipScope
      ? {
          unrestricted: false,
          facilityIds: membershipScope.facilities.map(({ id }) => id),
          branchIds: membershipScope.branches.map(({ id }) => id),
        }
      : { unrestricted: true, facilityIds: [], branchIds: [] };
    const filter = {
      status: 'COMPLETED',
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      accessScope,
    } as const;
    let result: EncounterListResult;
    if (parsed.data.search) {
      const patientIds = await this.searchInvoicePatientIds(context, parsed.data.search);
      result = patientIds.length
        ? await this.encounters.list(context, { ...filter, patientIds })
        : {
            items: [],
            total: 0,
            limit: parsed.data.limit,
            offset: parsed.data.offset,
            hasNext: false,
          };
    } else {
      result = await this.encounters.list(context, filter);
    }
    const items = [];
    for (const encounter of result.items) {
      const patient = await this.patients.findByIdForTenant(context, encounter.patientId);
      if (!patient || patient.status !== PatientStatus.ACTIVE) continue;
      items.push(presentInvoiceEncounter(encounter, patient));
    }
    const requestedEncounterId = parsed.data.encounterId?.toLowerCase();
    if (requestedEncounterId && !items.some((item) => item.encounterId === requestedEncounterId)) {
      const encounter = await this.encounters.findById(context, requestedEncounterId);
      const inScope =
        encounter &&
        (membershipScope === null ||
          membershipScope.facilities.some(({ id }) => id === encounter.facilityId) ||
          (encounter.branchId !== null &&
            membershipScope.branches.some(({ id }) => id === encounter.branchId)));
      if (encounter?.status === 'COMPLETED' && inScope) {
        const patient = await this.patients.findByIdForTenant(context, encounter.patientId);
        if (patient?.status === PatientStatus.ACTIVE) {
          items.push(presentInvoiceEncounter(encounter, patient));
        }
      }
    }
    return { ...result, items };
  }

  async listPatientInvoices(
    context: TrustedPatientPortalContext,
    patientId: string,
  ): Promise<PatientClinicInvoiceView[]> {
    const invoices = await this.repository.listPatientInvoices(context, patientId);
    return Promise.all(
      invoices.map(async (invoice) => ({
        ...presentPatientInvoice(invoice),
        transferStatus: latestPatientTransferStatus(
          await this.repository.listTransfers(context, { invoiceId: invoice.id }),
        ),
      })),
    );
  }

  async getPatientInvoice(
    context: TrustedPatientPortalContext,
    patientId: string,
    invoiceId: string,
  ): Promise<PatientClinicInvoiceView> {
    const parsedId = clinicInvoiceIdSchema.safeParse(invoiceId);
    if (!parsedId.success) throw new ClinicFinanceInputError();
    const invoice = await this.repository.findPatientInvoice(context, patientId, parsedId.data);
    if (!invoice) throw new ClinicInvoiceNotFoundError();
    return {
      ...presentPatientInvoice(invoice),
      transferStatus: latestPatientTransferStatus(
        await this.repository.listTransfers(context, { invoiceId: invoice.id }),
      ),
    };
  }

  async getInvoice(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
  ) {
    const parsedId = clinicInvoiceIdSchema.safeParse(invoiceId);
    if (!parsedId.success) throw new ClinicFinanceInputError();
    const accessScope = await this.resolveInvoiceAccessScope(context);
    const invoice = await this.requireInvoiceInScope(context, parsedId.data, accessScope);
    return presentInvoice(invoice);
  }

  async createInvoice(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    input: CreateClinicInvoiceInput,
    actor: AuthenticatedPlatformUser,
    idempotencyKey?: string,
  ) {
    this.assertActor(context, actor);
    const parsed = createClinicInvoiceSchema.safeParse(input);
    if (!parsed.success || (idempotencyKey && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey))) {
      throw new ClinicFinanceInputError();
    }
    const accessScope = await this.resolveInvoiceAccessScope(context);
    if (accessScope && !parsed.data.encounterId) {
      throw new ClinicInvoiceBranchVisitRequiredError();
    }
    const settings = await this.repository.getSettings(context);
    const lines = await this.resolveInvoiceLines(
      context,
      parsed.data.lines as ClinicInvoiceLineInput[],
      parsed.data.invoiceDate,
      settings.currencyCode,
    );
    const invoiceInput = { ...parsed.data, lines };
    validateInvoiceContents(invoiceInput, settings, false);
    const encounter = parsed.data.encounterId
      ? await this.requireCompletedTenantEncounter(context, parsed.data.encounterId)
      : null;
    if (
      encounter &&
      parsed.data.patientId &&
      parsed.data.patientId.toLowerCase() !== encounter.patientId.toLowerCase()
    ) {
      throw new ClinicFinanceInputError();
    }
    const patientId = encounter?.patientId ?? parsed.data.patientId ?? null;
    if (patientId) {
      const patient = await this.requireTenantPatient(context, patientId);
      if (patient.status !== PatientStatus.ACTIVE) throw new ClinicFinanceInputError();
    }
    const now = new Date();
    const id = newClinicInvoiceId();
    const creationKeyHash = idempotencyKey
      ? createHash('sha256').update(`${actor.userId}:${idempotencyKey}`).digest('hex')
      : null;
    const creationFingerprint = idempotencyKey ? fingerprint(parsed.data) : null;
    const invoice: ClinicInvoice = {
      id,
      tenantId: context.tenantId,
      patientId,
      encounterId: encounter?.id ?? null,
      invoiceNumber: null,
      manualInvoiceNumber: parsed.data.manualInvoiceNumber ?? null,
      status: 'DRAFT',
      recipientName: parsed.data.recipientName,
      invoiceDate: parsed.data.invoiceDate,
      customFieldValues: parsed.data.customFieldValues,
      taxPolicyId: parsed.data.taxPolicyId ?? null,
      currencyCode: settings.currencyCode,
      lines,
      totals: null,
      reviewedPolicy: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: actor.userId,
      updatedBy: actor.userId,
      reviewedAt: null,
      reviewedBy: null,
      issuedAt: null,
      issuedBy: null,
      creationKeyHash,
      creationFingerprint,
      history: [createClinicInvoiceAuditEvent('CREATED', actor.userId, now, 1, 'Draft created')],
    };
    const result = await this.repository.createInvoice(context, invoice);
    if (result.kind === 'idempotency-conflict') {
      throw new ClinicInvoiceIdempotencyConflictError();
    }
    return presentInvoice(result.invoice);
  }

  async updateInvoice(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    input: UpdateClinicInvoiceInput,
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    const parsed = updateClinicInvoiceSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    const accessScope = await this.resolveInvoiceAccessScope(context);
    const current = await this.requireInvoiceInScope(context, id.data, accessScope);
    if (current.status !== 'DRAFT' || current.version !== parsed.data.expectedVersion) {
      throw new ClinicInvoiceStateConflictError();
    }
    const settings = await this.repository.getSettings(context);
    const requestedEncounterId =
      parsed.data.encounterId === undefined ? current.encounterId : parsed.data.encounterId;
    if (accessScope && !requestedEncounterId) {
      throw new ClinicInvoiceBranchVisitRequiredError();
    }
    const encounter = requestedEncounterId
      ? await this.requireCompletedTenantEncounter(context, requestedEncounterId)
      : null;
    const requestedPatientId =
      parsed.data.patientId === undefined ? current.patientId : parsed.data.patientId;
    if (
      encounter &&
      requestedPatientId &&
      requestedPatientId.toLowerCase() !== encounter.patientId.toLowerCase()
    ) {
      throw new ClinicFinanceInputError();
    }
    const patientId = encounter?.patientId ?? requestedPatientId ?? null;
    if (patientId) {
      const patient = await this.requireTenantPatient(context, patientId);
      if (patient.status !== PatientStatus.ACTIVE) throw new ClinicFinanceInputError();
    }
    const nextCurrency = parsed.data.currencyCode ?? current.currencyCode;
    if (
      nextCurrency !== settings.currencyCode ||
      (nextCurrency !== current.currencyCode && !parsed.data.lines)
    ) {
      throw new ClinicFinanceInputError();
    }
    const shouldRefreshLines =
      parsed.data.lines !== undefined ||
      (parsed.data.invoiceDate !== undefined && parsed.data.invoiceDate !== current.invoiceDate);
    const lines = shouldRefreshLines
      ? await this.resolveInvoiceLines(
          context,
          (parsed.data.lines ?? current.lines) as ClinicInvoiceLineInput[],
          parsed.data.invoiceDate ?? current.invoiceDate,
          nextCurrency,
        )
      : undefined;
    const patchInput = {
      ...parsed.data,
      ...(lines ? { lines } : {}),
    };
    validateInvoicePatch(patchInput, settings);
    const updated = await this.repository.updateDraft(
      context,
      id.data,
      parsed.data.expectedVersion,
      {
        ...patchInput,
        patientId,
        encounterId: encounter?.id ?? null,
      },
      actor.userId,
      new Date(),
    );
    if (!updated) throw new ClinicInvoiceStateConflictError();
    return presentInvoice(updated);
  }

  async reviewInvoice(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    input: { expectedVersion: number },
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    const parsed = clinicInvoiceTransitionSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    const invoice = await this.requireInvoice(context, id.data);
    if (invoice.status !== 'DRAFT' || invoice.version !== parsed.data.expectedVersion) {
      throw new ClinicInvoiceStateConflictError();
    }
    const settings = await this.repository.getSettings(context);
    await this.assertServicePriceSnapshots(context, invoice);
    const policy = buildReviewedPolicy(invoice, settings);
    const totals = calculateTotals(invoice, policy);
    const reviewed = await this.repository.reviewInvoice(
      context,
      invoice.id,
      invoice.version,
      policy,
      totals,
      actor.userId,
      new Date(),
    );
    if (!reviewed) throw new ClinicInvoiceStateConflictError();
    return presentInvoice(reviewed);
  }

  async returnToDraft(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    input: { expectedVersion: number; reason: string },
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    const parsed = returnClinicInvoiceToDraftSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    await this.requireInvoice(context, id.data);
    const returned = await this.repository.returnToDraft(
      context,
      id.data,
      parsed.data.expectedVersion,
      parsed.data.reason,
      actor.userId,
      new Date(),
    );
    if (!returned) throw new ClinicInvoiceStateConflictError();
    return presentInvoice(returned);
  }

  async issueInvoice(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    input: { expectedVersion: number },
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    const parsed = clinicInvoiceTransitionSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    const current = await this.requireInvoice(context, id.data);
    if (current.status === 'ISSUED') return presentInvoice(current);
    if (
      current.status !== 'REVIEWED' ||
      current.version !== parsed.data.expectedVersion ||
      !current.reviewedPolicy
    ) {
      throw new ClinicInvoiceStateConflictError();
    }
    const settings = await this.repository.getSettings(context);
    if (current.reviewedPolicy.settingsVersion !== settings.version) {
      throw new ClinicInvoiceStateConflictError();
    }
    const issued = await this.repository.issueInvoice(
      context,
      id.data,
      parsed.data.expectedVersion,
      actor.userId,
      new Date(),
    );
    if (!issued) throw new ClinicInvoiceStateConflictError();
    return presentInvoice(issued);
  }

  async recordManualPayment(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    input: RecordClinicInvoicePaymentInput,
    actor: AuthenticatedPlatformUser,
  ) {
    this.assertActor(context, actor);
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    const parsed = recordClinicInvoicePaymentSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    const accessScope = await this.resolveInvoiceAccessScope(context);
    const invoice = await this.requireInvoiceInScope(context, id.data, accessScope);
    if (invoice.status !== 'ISSUED' || !invoice.totals) {
      throw new ClinicInvoiceStateConflictError();
    }
    const amountPaidMinor =
      invoice.amountPaidMinor ??
      (invoice.manualPayments ?? []).reduce((sum, payment) => sum + payment.amountMinor, 0);
    const balanceDueMinor = invoice.totals.totalMinor - amountPaidMinor;
    if (
      parsed.data.amountMinor > balanceDueMinor ||
      (parsed.data.kind === 'SETTLEMENT' && parsed.data.amountMinor !== balanceDueMinor)
    ) {
      throw new ClinicFinanceInputError();
    }
    const now = new Date();
    const payment: ClinicInvoiceManualPayment = {
      id: randomUUID(),
      kind: parsed.data.kind,
      amountMinor: parsed.data.amountMinor,
      receivedOn: parsed.data.receivedOn,
      source: parsed.data.source,
      reference: parsed.data.reference ?? null,
      recordedAt: now,
      recordedBy: actor.userId,
    };
    const updated = await this.repository.recordManualPayment(
      context,
      invoice.id,
      parsed.data.expectedVersion,
      payment,
      actor.userId,
      now,
    );
    if (!updated) throw new ClinicInvoiceStateConflictError();
    return presentInvoice(updated);
  }

  async createExpense(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    input: CreateClinicExpenseInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicExpenseView> {
    this.assertActor(context, actor);
    const parsed = createClinicExpenseSchema.safeParse(input);
    if (!parsed.success) throw new ClinicFinanceInputError();
    const settings = await this.repository.getSettings(context);
    const now = new Date();
    const expense: ClinicExpense = {
      id: randomUUID(),
      tenantId: context.tenantId,
      status: 'PENDING_REVIEW',
      expenseDate: parsed.data.expenseDate,
      category: parsed.data.category,
      sourceName: parsed.data.sourceName,
      sourceReference: parsed.data.sourceReference ?? null,
      description: parsed.data.description,
      amountMinor: parsed.data.amountMinor,
      currencyCode: settings.currencyCode,
      version: 1,
      createdAt: now,
      createdBy: actor.userId,
      updatedAt: now,
      updatedBy: actor.userId,
      reviewedAt: null,
      reviewedBy: null,
      reviewReason: null,
      history: [
        { action: 'SUBMITTED', actorUserId: actor.userId, at: now, reason: null, version: 1 },
      ],
    };
    return presentExpense(await this.repository.createExpense(context, expense));
  }

  async listExpenses(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    query: ListClinicExpensesQuery,
  ) {
    const parsed = listClinicExpensesQuerySchema.safeParse(query);
    if (!parsed.success) throw new ClinicFinanceInputError();
    const result: ClinicExpenseListResult = await this.repository.listExpenses(
      context,
      parsed.data,
    );
    return { ...result, items: result.items.map(presentExpense) };
  }

  async updateExpense(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    expenseId: string,
    input: UpdateClinicExpenseInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicExpenseView> {
    this.assertActor(context, actor);
    const id = clinicExpenseIdSchema.safeParse(expenseId);
    const parsed = updateClinicExpenseSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    const updated = await this.repository.updateExpense(
      context,
      id.data,
      parsed.data,
      actor.userId,
      new Date(),
    );
    if (!updated) throw new ClinicExpenseStateConflictError();
    return presentExpense(updated);
  }

  async reviewExpense(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    expenseId: string,
    input: ReviewClinicExpenseInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicExpenseView> {
    this.assertActor(context, actor);
    const id = clinicExpenseIdSchema.safeParse(expenseId);
    const parsed = reviewClinicExpenseSchema.safeParse(input);
    if (!id.success || !parsed.success) throw new ClinicFinanceInputError();
    const updated = await this.repository.reviewExpense(
      context,
      id.data,
      parsed.data.expectedVersion,
      parsed.data.decision,
      actor.userId,
      parsed.data.reason,
      new Date(),
    );
    if (!updated) throw new ClinicExpenseStateConflictError();
    return presentExpense(updated);
  }

  async submitInvoiceTransfer(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    receipt: ReceiptUpload,
    actor: AuthenticatedPlatformUser,
    idempotencyKey?: string,
  ): Promise<ClinicInvoiceTransferView> {
    this.assertActor(context, actor);
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    if (!id.success || (idempotencyKey && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey))) {
      throw new ClinicFinanceInputError();
    }
    const settings = await this.repository.getSettings(context);
    const invoice = await this.requireInvoice(context, id.data);
    if (
      !settings.bankTransfer.enabled ||
      !settings.bankTransfer.bankName ||
      !settings.bankTransfer.accountHolder ||
      !settings.bankTransfer.iban ||
      !settings.bankTransfer.currencyCode ||
      !isSupportedCurrencyCode(settings.bankTransfer.currencyCode) ||
      invoice.status !== 'ISSUED' ||
      !invoice.totals ||
      settings.bankTransfer.currencyCode !== invoice.currencyCode
    ) {
      throw new ClinicInvoicePaymentUnavailableError();
    }
    const keyHash = idempotencyKey
      ? createHash('sha256').update(`${actor.userId}:${idempotencyKey}`).digest('hex')
      : null;
    const existing = await this.repository.listTransfers(context, { invoiceId: id.data });
    const retry = existing.find(
      (candidate) =>
        keyHash &&
        candidate.idempotencyKeyHash === keyHash &&
        candidate.submittedBy === actor.userId,
    );
    if (retry) {
      if (retry.receiptSha256 !== receipt.sha256) {
        throw new ClinicInvoiceStateConflictError();
      }
      return presentTransfer(retry);
    }
    if (
      existing.length >= 5 ||
      existing.some(({ status }) => status === 'PENDING_REVIEW' || status === 'APPROVED')
    ) {
      throw new ClinicInvoiceStateConflictError();
    }
    const now = new Date();
    const transfer: ClinicInvoiceTransfer = {
      id: transferSlot(context.tenantId, id.data, existing.length),
      tenantId: context.tenantId,
      invoiceId: invoice.id,
      status: 'PENDING_REVIEW',
      amountMinor: invoice.totals.totalMinor,
      currencyCode: invoice.currencyCode,
      receiptFileName: receipt.fileName,
      receiptMimeType: receipt.mimeType,
      receiptSha256: receipt.sha256,
      receiptBytes: Buffer.from(receipt.bytes),
      submittedBy: actor.userId,
      submittedAt: now,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      version: 1,
      history: [{ action: 'SUBMITTED', actorUserId: actor.userId, at: now, reason: null }],
      idempotencyKeyHash: keyHash,
    };
    const saved = await this.repository.createTransfer(context, transfer);
    if (saved.id !== transfer.id) {
      if (
        !keyHash ||
        saved.idempotencyKeyHash !== keyHash ||
        saved.receiptSha256 !== receipt.sha256
      ) {
        throw new ClinicInvoiceStateConflictError();
      }
    }
    return presentTransfer(saved);
  }

  async submitPatientInvoiceTransfer(
    context: TrustedPatientPortalContext,
    patientId: string,
    invoiceId: string,
    receipt: ReceiptUpload,
    actor: AuthenticatedPlatformUser,
    idempotencyKey?: string,
  ): Promise<PatientInvoiceTransferStatusView> {
    if (!actor?.userId || actor.userId !== context.platformUserId) {
      throw new ClinicFinanceInputError();
    }
    const id = clinicInvoiceIdSchema.safeParse(invoiceId);
    if (!id.success || (idempotencyKey && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey))) {
      throw new ClinicFinanceInputError();
    }
    const settings = await this.repository.getPatientPortalPaymentSettings(context);
    const invoice = await this.repository.findPatientInvoice(context, patientId, id.data);
    if (!invoice) throw new ClinicInvoiceNotFoundError();
    if (
      !settings.bankTransfer.enabled ||
      !settings.bankTransfer.bankName ||
      !settings.bankTransfer.accountHolder ||
      !settings.bankTransfer.iban ||
      !settings.bankTransfer.currencyCode ||
      !isSupportedCurrencyCode(settings.bankTransfer.currencyCode) ||
      invoice.status !== 'ISSUED' ||
      !invoice.totals ||
      settings.bankTransfer.currencyCode !== invoice.currencyCode
    ) {
      throw new ClinicInvoicePaymentUnavailableError();
    }
    const keyHash = idempotencyKey
      ? createHash('sha256').update(`${actor.userId}:${idempotencyKey}`).digest('hex')
      : null;
    const existing = await this.repository.listTransfers(context, { invoiceId: id.data });
    const retry = existing.find(
      (candidate) =>
        keyHash &&
        candidate.idempotencyKeyHash === keyHash &&
        candidate.submittedBy === actor.userId,
    );
    if (retry) {
      if (retry.receiptSha256 !== receipt.sha256) throw new ClinicInvoiceStateConflictError();
      return presentPatientTransferStatus(retry);
    }
    if (
      existing.length >= 5 ||
      existing.some(({ status }) => status === 'PENDING_REVIEW' || status === 'APPROVED')
    ) {
      throw new ClinicInvoiceStateConflictError();
    }
    const now = new Date();
    const transfer: ClinicInvoiceTransfer = {
      id: transferSlot(context.tenantId, id.data, existing.length),
      tenantId: context.tenantId,
      invoiceId: invoice.id,
      status: 'PENDING_REVIEW',
      amountMinor: invoice.totals.totalMinor,
      currencyCode: invoice.currencyCode,
      receiptFileName: receipt.fileName,
      receiptMimeType: receipt.mimeType,
      receiptSha256: receipt.sha256,
      receiptBytes: Buffer.from(receipt.bytes),
      submittedBy: actor.userId,
      submittedAt: now,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      version: 1,
      history: [{ action: 'SUBMITTED', actorUserId: actor.userId, at: now, reason: null }],
      idempotencyKeyHash: keyHash,
    };
    const saved = await this.repository.createTransfer(context, transfer);
    if (
      saved.id !== transfer.id &&
      (!keyHash || saved.idempotencyKeyHash !== keyHash || saved.receiptSha256 !== receipt.sha256)
    ) {
      throw new ClinicInvoiceStateConflictError();
    }
    return presentPatientTransferStatus(saved);
  }

  async listInvoiceTransfers(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    filters: { invoiceId?: string; status?: ClinicInvoiceTransferStatus },
  ): Promise<ClinicInvoiceTransferView[]> {
    const parsedInvoiceId = filters.invoiceId
      ? clinicInvoiceIdSchema.safeParse(filters.invoiceId)
      : undefined;
    if (parsedInvoiceId && !parsedInvoiceId.success) {
      throw new ClinicFinanceInputError();
    }
    const accessScope = await this.resolveInvoiceAccessScope(context);
    if (parsedInvoiceId?.success) {
      await this.requireInvoiceInScope(context, parsedInvoiceId.data, accessScope);
    }
    return (await this.repository.listTransfers(context, filters, accessScope)).map(
      presentTransfer,
    );
  }

  async getTransferReceipt(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    transferId: string,
  ): Promise<ClinicInvoiceTransfer & { receiptBytes: Buffer }> {
    if (!clinicInvoiceTransferIdSchema.safeParse(transferId).success) {
      throw new ClinicFinanceInputError();
    }
    const accessScope = await this.resolveInvoiceAccessScope(context);
    await this.requireTransferInScope(context, transferId, accessScope);
    const receipt = await this.repository.findTransfer(context, transferId, true);
    if (!receipt?.receiptBytes) throw new ClinicInvoiceTransferNotFoundError();
    return { ...receipt, receiptBytes: receipt.receiptBytes };
  }

  async reviewInvoiceTransfer(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    transferId: string,
    input: { expectedVersion: number; reason: string },
    status: 'APPROVED' | 'REJECTED',
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicInvoiceTransferView> {
    this.assertActor(context, actor);
    const parsedId = clinicInvoiceTransferIdSchema.safeParse(transferId);
    if (
      !parsedId.success ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      typeof input.reason !== 'string' ||
      input.reason.trim().length < 3 ||
      input.reason.trim().length > 500
    ) {
      throw new ClinicFinanceInputError();
    }
    const accessScope = await this.resolveInvoiceAccessScope(context);
    await this.requireTransferInScope(context, parsedId.data, accessScope);
    const updated = await this.repository.reviewTransfer(
      context,
      parsedId.data,
      input.expectedVersion,
      status,
      actor.userId,
      input.reason.trim(),
      new Date(),
    );
    if (!updated) {
      if (!(await this.repository.findTransfer(context, parsedId.data))) {
        throw new ClinicInvoiceTransferNotFoundError();
      }
      throw new ClinicInvoiceStateConflictError();
    }
    return presentTransfer(updated);
  }

  private async requireInvoice(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
  ): Promise<ClinicInvoice> {
    const accessScope = await this.resolveInvoiceAccessScope(context);
    const invoice = await this.requireInvoiceInScope(context, invoiceId, accessScope);
    if (invoice.history.length >= MAX_INVOICE_HISTORY) {
      throw new ClinicInvoiceStateConflictError();
    }
    return invoice;
  }

  private async resolveInvoiceLines(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    lines: ClinicInvoiceLineInput[],
    invoiceDate: string,
    currencyCode: string,
  ): Promise<ClinicInvoiceLineInput[]> {
    return Promise.all(
      lines.map(async (line) => {
        if (!line.serviceId) {
          if (!line.description.trim() || !Number.isSafeInteger(line.unitPriceMinor)) {
            throw new ClinicFinanceInputError();
          }
          return { ...line, serviceId: null, catalogPriceId: null, catalogPriceVersion: null };
        }
        if (!this.serviceCatalog) throw new ClinicServicePriceUnavailableError();
        const service = await this.serviceCatalog.findById(context, line.serviceId);
        const price = await this.serviceCatalog.priceForDate(
          context,
          service.id,
          invoiceDate,
          currencyCode,
        );
        return {
          id: line.id,
          description: service.name,
          quantityMilli: line.quantityMilli,
          unitPriceMinor: price.unitPriceMinor,
          serviceId: service.id,
          catalogPriceId: price.id,
          catalogPriceVersion: price.version,
        };
      }),
    );
  }

  private async assertServicePriceSnapshots(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoice: ClinicInvoice,
  ): Promise<void> {
    for (const line of invoice.lines) {
      if (!line.serviceId) continue;
      if (!this.serviceCatalog || !line.catalogPriceId || !line.catalogPriceVersion) {
        throw new ClinicServicePriceUnavailableError();
      }
      const price = await this.serviceCatalog.priceForDate(
        context,
        line.serviceId,
        invoice.invoiceDate,
        invoice.currencyCode,
      );
      if (
        price.id !== line.catalogPriceId ||
        price.version !== line.catalogPriceVersion ||
        price.unitPriceMinor !== line.unitPriceMinor
      ) {
        throw new ClinicServicePriceConflictError();
      }
    }
  }

  private async resolveInvoiceAccessScope(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
  ): Promise<ClinicInvoiceAccessScope | undefined> {
    if (!this.staffScopes) throw new ClinicFinanceInputError();
    const membershipScope = await this.staffScopes.resolveMembershipScope(context);
    if (membershipScope === null) return undefined;
    return {
      facilityIds: membershipScope.facilities.map(({ id }) => id.toLowerCase()),
      branchIds: membershipScope.branches.map(({ id }) => id.toLowerCase()),
    };
  }

  private async searchInvoicePatientIds(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    search: string,
  ): Promise<string[]> {
    if (!this.patients) throw new ClinicFinanceInputError();
    const firstPage = await this.patients.list(context, {
      search,
      status: PatientStatus.ACTIVE,
      limit: INVOICE_SEARCH_PATIENT_PAGE_SIZE,
      offset: 0,
    });
    if (firstPage.total > MAX_INVOICE_SEARCH_PATIENT_MATCHES) {
      throw new ClinicInvoicePatientSearchTooBroadError(MAX_INVOICE_SEARCH_PATIENT_MATCHES);
    }

    const offsets: number[] = [];
    for (
      let offset = INVOICE_SEARCH_PATIENT_PAGE_SIZE;
      offset < firstPage.total;
      offset += INVOICE_SEARCH_PATIENT_PAGE_SIZE
    ) {
      offsets.push(offset);
    }
    const remainingPages = await Promise.all(
      offsets.map((offset) =>
        this.patients!.list(context, {
          search,
          status: PatientStatus.ACTIVE,
          limit: INVOICE_SEARCH_PATIENT_PAGE_SIZE,
          offset,
        }),
      ),
    );
    if (remainingPages.some((page) => page.total !== firstPage.total)) {
      throw new ClinicInvoicePatientSearchChangedError();
    }

    const patientIds = [
      ...new Set(
        [firstPage, ...remainingPages].flatMap((page) =>
          page.items.map(({ id }) => id.toLowerCase()),
        ),
      ),
    ];
    if (patientIds.length !== firstPage.total) {
      throw new ClinicInvoicePatientSearchChangedError();
    }
    return patientIds;
  }

  private async requireInvoiceInScope(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    invoiceId: string,
    accessScope: ClinicInvoiceAccessScope | undefined,
  ): Promise<ClinicInvoice> {
    const invoice = await this.repository.findInvoice(context, invoiceId);
    if (!invoice) throw new ClinicInvoiceNotFoundError();
    if (accessScope) {
      if (!invoice.encounterId || !this.encounters) {
        throw new ClinicInvoiceNotFoundError();
      }
      const encounter = await this.encounters.findById(context, invoice.encounterId.toLowerCase());
      const locationIsAllowed =
        encounter !== null &&
        (accessScope.facilityIds.includes(encounter.facilityId.toLowerCase()) ||
          (encounter.branchId !== null &&
            accessScope.branchIds.includes(encounter.branchId.toLowerCase())));
      if (!locationIsAllowed) throw new ClinicInvoiceNotFoundError();
    }
    return invoice;
  }

  private async requireTransferInScope(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    transferId: string,
    accessScope: ClinicInvoiceAccessScope | undefined,
  ): Promise<ClinicInvoiceTransfer> {
    const transfer = await this.repository.findTransfer(context, transferId);
    if (!transfer) throw new ClinicInvoiceTransferNotFoundError();
    try {
      await this.requireInvoiceInScope(context, transfer.invoiceId, accessScope);
    } catch (error) {
      if (error instanceof ClinicInvoiceNotFoundError) {
        throw new ClinicInvoiceTransferNotFoundError();
      }
      throw error;
    }
    return transfer;
  }

  private async requireTenantPatient(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    patientId: string,
  ) {
    if (!this.patients) throw new ClinicFinanceInputError();
    const patient = await this.patients.findByIdForTenant(context, patientId);
    if (!patient) throw new ClinicFinanceInputError();
    return patient;
  }

  private async requireCompletedTenantEncounter(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    encounterId: string,
  ) {
    if (!this.encounters || !this.staffScopes) throw new ClinicFinanceInputError();
    const encounter = await this.encounters.findById(context, encounterId.toLowerCase());
    if (!encounter || encounter.status !== 'COMPLETED') throw new ClinicFinanceInputError();
    const membershipScope = await this.staffScopes.resolveMembershipScope(context);
    if (
      membershipScope !== null &&
      !membershipScope.facilities.some(({ id }) => id === encounter.facilityId) &&
      (encounter.branchId === null ||
        !membershipScope.branches.some(({ id }) => id === encounter.branchId))
    ) {
      throw new ClinicFinanceInputError();
    }
    return encounter;
  }

  private assertActor(
    context: Parameters<ClinicFinanceRepository['getSettings']>[0],
    actor: AuthenticatedPlatformUser,
  ): void {
    if (!actor?.userId || actor.userId !== context.platformUserId) {
      throw new ClinicFinanceInputError();
    }
  }
}

function presentInvoiceEncounter(
  encounter: Pick<EncounterRecord, 'id' | 'encounterAt' | 'status'>,
  patient: Pick<
    PatientRecord,
    'id' | 'patientNumber' | 'preferredName' | 'firstName' | 'middleName' | 'lastName'
  >,
) {
  return {
    encounterId: encounter.id,
    patientId: patient.id,
    patientNumber: patient.patientNumber,
    patientName:
      patient.preferredName ||
      [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(' '),
    encounterAt: encounter.encounterAt,
    status: encounter.status,
  };
}

function validateSettings(input: UpdateClinicFinanceSettingsInput): void {
  if (new Set(input.customFields.map(({ key }) => key)).size !== input.customFields.length) {
    throw new ClinicFinanceInputError();
  }
  if (new Set(input.taxPolicies.map(({ id }) => id)).size !== input.taxPolicies.length) {
    throw new ClinicFinanceInputError();
  }
  if (input.numberingPolicy && !isSafePrefix(input.numberingPolicy.prefix)) {
    throw new ClinicFinanceInputError();
  }
}

function validateInvoiceContents(
  input: CreateClinicInvoiceInput,
  settings: ClinicInvoiceSettings,
  reviewing: boolean,
): void {
  if (new Set(input.lines.map(({ id }) => id)).size !== input.lines.length) {
    throw new ClinicFinanceInputError();
  }
  validateCustomFieldValues(input.customFieldValues, settings.customFields);
  if (input.taxPolicyId && !settings.taxPolicies.some(({ id }) => id === input.taxPolicyId)) {
    throw new ClinicFinanceInputError();
  }
  if (input.manualInvoiceNumber && !isValidManualNumber(input.manualInvoiceNumber)) {
    throw new ClinicFinanceInputError();
  }
  if (reviewing && settings.numberingPolicy?.mode === 'MANUAL' && !input.manualInvoiceNumber) {
    throw new ClinicInvoicePolicyUnavailableError();
  }
}

function validateInvoicePatch(
  input: UpdateClinicInvoiceInput,
  settings: ClinicInvoiceSettings,
): void {
  if (input.customFieldValues !== undefined) {
    validateCustomFieldValues(input.customFieldValues, settings.customFields);
  }
  if (input.taxPolicyId && !settings.taxPolicies.some(({ id }) => id === input.taxPolicyId)) {
    throw new ClinicFinanceInputError();
  }
  if (input.manualInvoiceNumber && !isValidManualNumber(input.manualInvoiceNumber)) {
    throw new ClinicFinanceInputError();
  }
  if (input.lines && new Set(input.lines.map(({ id }) => id)).size !== input.lines.length) {
    throw new ClinicFinanceInputError();
  }
}

function validateCustomFieldValues(
  values: Record<string, string | boolean>,
  fields: ClinicInvoiceSettings['customFields'],
): void {
  const definitions = new Map(fields.map((field) => [field.key, field]));
  for (const [key, value] of Object.entries(values)) {
    const definition = definitions.get(key);
    if (!definition) throw new ClinicFinanceInputError();
    if (
      (definition.type === 'BOOLEAN' && typeof value !== 'boolean') ||
      (definition.type !== 'BOOLEAN' && typeof value !== 'string') ||
      (definition.type === 'DATE' && typeof value === 'string' && !isDateOnly(value))
    ) {
      throw new ClinicFinanceInputError();
    }
  }
}

function buildReviewedPolicy(
  invoice: ClinicInvoice,
  settings: ClinicInvoiceSettings,
): ClinicInvoiceReviewedPolicy {
  if (
    !settings.version ||
    !settings.lineRounding ||
    !settings.numberingPolicy ||
    invoice.currencyCode !== settings.currencyCode ||
    !invoice.taxPolicyId
  ) {
    throw new ClinicInvoicePolicyUnavailableError();
  }
  const taxPolicy = settings.taxPolicies.find(({ id }) => id === invoice.taxPolicyId);
  if (!taxPolicy) throw new ClinicInvoicePolicyUnavailableError();
  validateInvoiceContents(
    {
      recipientName: invoice.recipientName,
      invoiceDate: invoice.invoiceDate,
      customFieldValues: invoice.customFieldValues,
      taxPolicyId: invoice.taxPolicyId,
      manualInvoiceNumber: invoice.manualInvoiceNumber,
      lines: invoice.lines,
    },
    settings,
    false,
  );
  for (const field of settings.customFields) {
    const value = invoice.customFieldValues[field.key];
    if (field.required && (value === undefined || value === '')) {
      throw new ClinicInvoicePolicyUnavailableError();
    }
  }
  if (settings.numberingPolicy.mode === 'MANUAL') {
    if (
      !invoice.manualInvoiceNumber ||
      (settings.numberingPolicy.prefix &&
        !invoice.manualInvoiceNumber.startsWith(settings.numberingPolicy.prefix))
    ) {
      throw new ClinicInvoicePolicyUnavailableError();
    }
  } else if (invoice.manualInvoiceNumber || settings.nextSequence === null) {
    throw new ClinicInvoicePolicyUnavailableError();
  }
  return {
    settingsVersion: settings.version,
    currencyCode: settings.currencyCode,
    lineRounding: settings.lineRounding,
    taxPolicy,
    numberingPolicy: settings.numberingPolicy,
  };
}

function calculateTotals(
  invoice: ClinicInvoice,
  policy: ClinicInvoiceReviewedPolicy,
): ClinicInvoiceTotals {
  try {
    return calculateClinicInvoiceTotals(invoice.lines, policy.taxPolicy, policy.lineRounding);
  } catch {
    throw new ClinicFinanceInputError();
  }
}

function isSafePrefix(value: string): boolean {
  return !/[\u0000-\u001f\u007f]/u.test(value);
}

function isValidManualNumber(value: string): boolean {
  return value.length <= 64 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function fingerprint(input: CreateClinicInvoiceInput): string {
  return createHash('sha256').update(stableStringify(input)).digest('hex');
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function presentInvoiceSettings(settings: ClinicInvoiceSettings): ClinicInvoiceFinanceSettingsView {
  const { revisions, ...settingsWithoutRevisions } = settings;
  const safeSettings = Object.fromEntries(
    Object.entries(settingsWithoutRevisions).filter(
      ([key]) => key !== 'tenantId' && key !== 'bankTransfer',
    ),
  ) as Omit<ClinicInvoiceSettings, 'tenantId' | 'bankTransfer' | 'revisions'>;
  return {
    ...safeSettings,
    revisions: revisions.map(({ version, changedAt, changedBy }) => ({
      version,
      changedAt,
      changedBy,
    })),
  };
}

function presentPaymentSettings(settings: ClinicInvoiceSettings): ClinicInvoicePaymentSettingsView {
  return {
    version: settings.version,
    bankTransfer: settings.bankTransfer,
    revisions: settings.revisions.map(({ version, changedAt, changedBy, settings: revision }) => ({
      version,
      changedAt,
      changedBy,
      bankTransfer: revision.bankTransfer,
    })),
  };
}

function presentInvoice(invoice: ClinicInvoice) {
  const rawManualPayments = invoice.manualPayments ?? [];
  const manualPayments = rawManualPayments.map(
    ({ recordedBy: _recordedBy, ...payment }) => payment,
  );
  const amountPaidMinor =
    invoice.amountPaidMinor ??
    rawManualPayments.reduce((total, payment) => total + payment.amountMinor, 0);
  const balanceDueMinor =
    invoice.status === 'ISSUED' && invoice.totals
      ? Math.max(0, invoice.totals.totalMinor - amountPaidMinor)
      : null;
  const privateFields = new Set([
    'tenantId',
    'creationKeyHash',
    'creationFingerprint',
    'createdBy',
    'updatedBy',
    'reviewedBy',
    'issuedBy',
  ]);
  const safe = Object.fromEntries(
    Object.entries(invoice).filter(([key]) => !privateFields.has(key)),
  ) as Omit<
    ClinicInvoice,
    | 'tenantId'
    | 'creationKeyHash'
    | 'creationFingerprint'
    | 'createdBy'
    | 'updatedBy'
    | 'reviewedBy'
    | 'issuedBy'
  >;
  return {
    ...safe,
    manualPayments,
    amountPaidMinor,
    balanceDueMinor,
  };
}

function presentExpense(expense: ClinicExpense): ClinicExpenseView {
  const view = { ...expense };
  delete (view as Partial<ClinicExpense>).tenantId;
  delete (view as Partial<ClinicExpense>).createdBy;
  delete (view as Partial<ClinicExpense>).updatedBy;
  delete (view as Partial<ClinicExpense>).reviewedBy;
  return {
    ...view,
    history: expense.history.map(({ action, at, reason, version }) => ({
      action,
      at,
      reason,
      version,
    })),
  } as ClinicExpenseView;
}

function presentPatientInvoice(invoice: ClinicInvoice): PatientClinicInvoiceView {
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    recipientName: invoice.recipientName,
    invoiceDate: invoice.invoiceDate,
    customFieldValues: structuredClone(invoice.customFieldValues),
    currencyCode: invoice.currencyCode,
    lines: structuredClone(invoice.lines),
    totals: invoice.totals ? structuredClone(invoice.totals) : null,
    version: invoice.version,
    issuedAt: invoice.issuedAt,
    transferStatus: null,
  };
}

// A stable UUID per attempt makes Mongo's unique _id enforce the cap even
// when a concurrent submission is rejected between another read and insert.
function transferSlot(tenant: string, invoice: string, attempt: number): string {
  const hex = createHash('sha256')
    .update(`${tenant}:${invoice}:${attempt}`.toLowerCase())
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function presentTransfer(transfer: ClinicInvoiceTransfer): ClinicInvoiceTransferView {
  const view = { ...transfer };
  delete (view as Partial<ClinicInvoiceTransfer>).tenantId;
  delete (view as Partial<ClinicInvoiceTransfer>).receiptBytes;
  delete (view as Partial<ClinicInvoiceTransfer>).idempotencyKeyHash;
  return view;
}

function latestPatientTransferStatus(
  transfers: ClinicInvoiceTransfer[],
): PatientInvoiceTransferStatusView | null {
  const latest = transfers[0];
  return latest
    ? {
        status: latest.status,
        submittedAt: new Date(latest.submittedAt),
        reviewedAt: latest.reviewedAt ? new Date(latest.reviewedAt) : null,
        reviewReason: latest.reviewReason,
        version: latest.version,
      }
    : null;
}

function presentPatientTransferStatus(
  transfer: ClinicInvoiceTransfer,
): PatientInvoiceTransferStatusView {
  return {
    status: transfer.status,
    submittedAt: new Date(transfer.submittedAt),
    reviewedAt: transfer.reviewedAt ? new Date(transfer.reviewedAt) : null,
    reviewReason: transfer.reviewReason,
    version: transfer.version,
  };
}
