import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  ClinicInvoice,
  ClinicInvoiceAuditEvent,
  ClinicInvoiceListResult,
  ClinicInvoiceManualPayment,
  ClinicInvoiceReviewedPolicy,
  ClinicInvoiceSettings,
  ClinicInvoiceSettingsRevision,
  ClinicInvoiceTotals,
  ClinicInvoiceTransfer,
  ClinicInvoiceTransferStatus,
  ClinicServicePrice,
  ClinicExpense,
  ClinicExpenseListResult,
  ClinicExpenseStatus,
} from './clinic-finance.model';
import type { TrustedPatientPortalContext } from './tenant-context.contract';
import type {
  ListClinicInvoicesQuery,
  UpdateClinicFinanceSettingsInput,
  UpdateClinicExpenseInput,
  ListClinicExpensesQuery,
  ClinicServicePricesQuery,
  UpdateClinicInvoiceInput,
} from './clinic-finance.dto';
import {
  ClinicFinanceAuditCapacityError,
  ClinicInvoiceNumberConflictError,
} from './clinic-finance.errors';
import {
  TenantContextInvalidError,
  isWellFormedTrustedTenantStorageContext,
} from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TrustedTenantStorageContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from './tenant-storage.errors';
import { DEFAULT_CLINIC_INVOICE_SETTINGS } from './clinic-finance.model';

export const CLINIC_FINANCE_STORAGE = Symbol('CLINIC_FINANCE_STORAGE');

export type ClinicInvoiceCreateResult =
  | { kind: 'created'; invoice: ClinicInvoice }
  | { kind: 'existing'; invoice: ClinicInvoice }
  | { kind: 'idempotency-conflict' };

export type ClinicFinanceSettingsSaveInput = UpdateClinicFinanceSettingsInput & {
  bankTransfer?: ClinicInvoiceSettings['bankTransfer'];
};

export interface ClinicInvoiceAccessScope {
  facilityIds: ReadonlyArray<string>;
  branchIds: ReadonlyArray<string>;
}

export interface ClinicFinanceStorage {
  getSettings(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<ClinicInvoiceSettings>;
  getPatientPortalPaymentSettings(
    context: TrustedPatientPortalContext,
    route: TenantStorageRoute,
  ): Promise<Pick<ClinicInvoiceSettings, 'currencyCode' | 'bankTransfer'>>;
  saveSettings(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: ClinicFinanceSettingsSaveInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoiceSettings | null>;
  createInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoice: ClinicInvoice,
  ): Promise<ClinicInvoiceCreateResult>;
  listInvoices(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    query: ListClinicInvoicesQuery,
    accessScope?: ClinicInvoiceAccessScope,
  ): Promise<ClinicInvoiceListResult>;
  listPatientInvoices(
    context: TrustedPatientPortalContext,
    route: TenantStorageRoute,
    patientId: string,
  ): Promise<ClinicInvoice[]>;
  findPatientInvoice(
    context: TrustedPatientPortalContext,
    route: TenantStorageRoute,
    patientId: string,
    invoiceId: string,
  ): Promise<ClinicInvoice | null>;
  findInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
  ): Promise<ClinicInvoice | null>;
  updateDraft(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    patch: UpdateClinicInvoiceInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null>;
  reviewInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    reviewedPolicy: ClinicInvoiceReviewedPolicy,
    totals: ClinicInvoiceTotals,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null>;
  returnToDraft(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    reason: string,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null>;
  issueInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null>;
  createTransfer(
    context: TrustedTenantStorageContext,
    route: TenantStorageRoute,
    transfer: ClinicInvoiceTransfer,
  ): Promise<ClinicInvoiceTransfer>;
  listTransfers(
    context: TrustedTenantStorageContext,
    route: TenantStorageRoute,
    filters: { invoiceId?: string; status?: ClinicInvoiceTransferStatus },
    accessScope?: ClinicInvoiceAccessScope,
  ): Promise<ClinicInvoiceTransfer[]>;
  findTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transferId: string,
    includeReceipt?: boolean,
  ): Promise<ClinicInvoiceTransfer | null>;
  reviewTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transferId: string,
    expectedVersion: number,
    status: 'APPROVED' | 'REJECTED',
    actorUserId: string,
    reason: string,
    at: Date,
  ): Promise<ClinicInvoiceTransfer | null>;
  recordManualPayment(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    payment: ClinicInvoiceManualPayment,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null>;
  listServicePrices(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    query: ClinicServicePricesQuery,
  ): Promise<{ items: ClinicServicePrice[]; total: number; limit: number; offset: number }>;
  appendServicePrice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    price: ClinicServicePrice,
    expectedVersion: number,
  ): Promise<ClinicServicePrice | null>;
  createExpense(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    expense: ClinicExpense,
  ): Promise<ClinicExpense>;
  listExpenses(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    query: ListClinicExpensesQuery,
  ): Promise<ClinicExpenseListResult>;
  updateExpense(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    expenseId: string,
    patch: UpdateClinicExpenseInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicExpense | null>;
  reviewExpense(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    expenseId: string,
    expectedVersion: number,
    decision: Exclude<ClinicExpenseStatus, 'PENDING_REVIEW'>,
    actorUserId: string,
    reason: string,
    at: Date,
  ): Promise<ClinicExpense | null>;
}

@Injectable()
export class InMemoryClinicFinanceStorage implements ClinicFinanceStorage {
  private readonly settingsByTenant = new Map<string, ClinicInvoiceSettings>();
  private readonly invoicesByTenant = new Map<string, Map<string, ClinicInvoice>>();
  private readonly transfersByTenant = new Map<string, Map<string, ClinicInvoiceTransfer>>();
  private readonly pricesByTenant = new Map<string, ClinicServicePrice[]>();
  private readonly expensesByTenant = new Map<string, Map<string, ClinicExpense>>();

  async getSettings(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<ClinicInvoiceSettings> {
    this.assertScope(context, route);
    return clone(this.settingsByTenant.get(keyFor(context)) ?? this.defaultSettings(context));
  }

  async getPatientPortalPaymentSettings(
    context: TrustedPatientPortalContext,
    route: TenantStorageRoute,
  ): Promise<Pick<ClinicInvoiceSettings, 'currencyCode' | 'bankTransfer'>> {
    this.assertPortalScope(context, route);
    const settings =
      this.settingsByTenant.get(context.tenantId.toLowerCase()) ??
      ({
        tenantId: context.tenantId,
        ...clone(DEFAULT_CLINIC_INVOICE_SETTINGS),
      } satisfies ClinicInvoiceSettings);
    return {
      currencyCode: settings.currencyCode,
      bankTransfer: clone(settings.bankTransfer),
    };
  }

  async saveSettings(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    input: ClinicFinanceSettingsSaveInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoiceSettings | null> {
    this.assertScope(context, route);
    const current = this.settingsByTenant.get(keyFor(context)) ?? this.defaultSettings(context);
    if (current.version !== input.expectedVersion) return null;
    if (current.revisions.length >= 1_000) throw new ClinicFinanceAuditCapacityError();
    const nextVersion = current.version + 1;
    const nextSequence =
      input.numberingPolicy?.mode !== 'SEQUENTIAL'
        ? current.nextSequence
        : (current.nextSequence ?? input.numberingPolicy.startingNumber);
    const settings: ClinicInvoiceSettings = {
      tenantId: context.tenantId,
      version: nextVersion,
      currencyCode: input.currencyCode,
      lineRounding: input.lineRounding,
      customFields: clone(input.customFields),
      taxPolicies: clone(input.taxPolicies),
      numberingPolicy: clone(input.numberingPolicy),
      bankTransfer: clone(input.bankTransfer ?? current.bankTransfer),
      nextSequence,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      revisions: [
        ...current.revisions,
        createSettingsRevision(nextVersion, actorUserId, at, {
          currencyCode: input.currencyCode,
          lineRounding: input.lineRounding,
          customFields: input.customFields,
          taxPolicies: input.taxPolicies,
          numberingPolicy: input.numberingPolicy,
          bankTransfer: input.bankTransfer ?? current.bankTransfer,
          nextSequence,
        }),
      ],
    };
    this.settingsByTenant.set(keyFor(context), settings);
    return clone(settings);
  }

  async createInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoice: ClinicInvoice,
  ): Promise<ClinicInvoiceCreateResult> {
    this.assertScope(context, route);
    const invoices = this.partition(context);
    if (invoice.creationKeyHash) {
      const existing = [...invoices.values()].find(
        (candidate) =>
          candidate.createdBy === invoice.createdBy &&
          candidate.creationKeyHash === invoice.creationKeyHash,
      );
      if (existing) {
        if (existing.creationFingerprint !== invoice.creationFingerprint) {
          return { kind: 'idempotency-conflict' };
        }
        return { kind: 'existing', invoice: clone(existing) };
      }
    }
    invoices.set(invoice.id, clone(invoice));
    return { kind: 'created', invoice: clone(invoice) };
  }

  async listInvoices(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    query: ListClinicInvoicesQuery,
    accessScope?: ClinicInvoiceAccessScope,
  ): Promise<ClinicInvoiceListResult> {
    this.assertScope(context, route);
    if (accessScope || query.facilityId || query.branchId) {
      throw new TenantStorageUnavailableError();
    }
    const search = query.search?.toLocaleLowerCase();
    const filtered = [...this.partition(context).values()]
      .filter((invoice) => !query.status || invoice.status === query.status)
      .filter(
        (invoice) =>
          !query.issuedFrom ||
          !query.issuedTo ||
          Boolean(
            invoice.issuedAt &&
            invoice.issuedAt >= query.issuedFrom &&
            invoice.issuedAt < query.issuedTo,
          ),
      )
      .filter(
        (invoice) =>
          !search ||
          [invoice.invoiceNumber, invoice.manualInvoiceNumber, invoice.recipientName].some(
            (value) => value?.toLocaleLowerCase().includes(search),
          ),
      )
      .sort(
        (left, right) =>
          right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id),
      );
    const items = filtered
      .slice(query.offset, query.offset + query.limit)
      .map((invoice) => clone(invoice));
    return {
      items,
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
      hasNext: query.offset + items.length < filtered.length,
    };
  }

  async listPatientInvoices(
    context: TrustedPatientPortalContext,
    route: TenantStorageRoute,
    patientId: string,
  ): Promise<ClinicInvoice[]> {
    this.assertPortalScope(context, route);
    return [...(this.invoicesByTenant.get(context.tenantId.toLowerCase())?.values() ?? [])]
      .filter(
        (invoice) =>
          invoice.patientId === patientId && invoice.status === 'ISSUED' && invoice.totals !== null,
      )
      .sort(
        (left, right) =>
          (right.issuedAt?.getTime() ?? 0) - (left.issuedAt?.getTime() ?? 0) ||
          right.id.localeCompare(left.id),
      )
      .map(clone);
  }

  async findPatientInvoice(
    context: TrustedPatientPortalContext,
    route: TenantStorageRoute,
    patientId: string,
    invoiceId: string,
  ): Promise<ClinicInvoice | null> {
    this.assertPortalScope(context, route);
    const invoice = this.invoicesByTenant.get(context.tenantId.toLowerCase())?.get(invoiceId);
    return invoice?.patientId === patientId && invoice.status === 'ISSUED' ? clone(invoice) : null;
  }

  async findInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
  ): Promise<ClinicInvoice | null> {
    this.assertScope(context, route);
    const invoice = this.partition(context).get(invoiceId);
    return invoice ? clone(invoice) : null;
  }

  async updateDraft(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    patch: UpdateClinicInvoiceInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    this.assertScope(context, route);
    const invoices = this.partition(context);
    const current = invoices.get(invoiceId);
    if (!current || current.status !== 'DRAFT' || current.version !== expectedVersion) return null;
    const version = current.version + 1;
    const updated: ClinicInvoice = {
      ...current,
      ...(patch.currencyCode === undefined ? {} : { currencyCode: patch.currencyCode }),
      ...(patch.patientId === undefined ? {} : { patientId: patch.patientId }),
      ...(patch.encounterId === undefined ? {} : { encounterId: patch.encounterId }),
      ...(patch.recipientName === undefined ? {} : { recipientName: patch.recipientName }),
      ...(patch.invoiceDate === undefined ? {} : { invoiceDate: patch.invoiceDate }),
      ...(patch.customFieldValues === undefined
        ? {}
        : { customFieldValues: clone(patch.customFieldValues) }),
      ...(patch.taxPolicyId === undefined ? {} : { taxPolicyId: patch.taxPolicyId }),
      ...(patch.manualInvoiceNumber === undefined
        ? {}
        : { manualInvoiceNumber: patch.manualInvoiceNumber }),
      ...(patch.lines === undefined ? {} : { lines: clone(patch.lines) as ClinicInvoice['lines'] }),
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      history: [
        ...current.history,
        auditEvent('UPDATED', actorUserId, at, version, 'Draft updated'),
      ],
    };
    invoices.set(invoiceId, updated);
    return clone(updated);
  }

  async reviewInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    reviewedPolicy: ClinicInvoiceReviewedPolicy,
    totals: ClinicInvoiceTotals,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    this.assertScope(context, route);
    const invoices = this.partition(context);
    const current = invoices.get(invoiceId);
    if (!current || current.status !== 'DRAFT' || current.version !== expectedVersion) return null;
    const version = current.version + 1;
    const reviewed: ClinicInvoice = {
      ...current,
      status: 'REVIEWED',
      totals: clone(totals),
      reviewedPolicy: clone(reviewedPolicy),
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      reviewedAt: new Date(at),
      reviewedBy: actorUserId,
      history: [
        ...current.history,
        auditEvent('REVIEWED', actorUserId, at, version, 'Invoice reviewed'),
      ],
    };
    invoices.set(invoiceId, reviewed);
    return clone(reviewed);
  }

  async returnToDraft(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    reason: string,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    this.assertScope(context, route);
    const invoices = this.partition(context);
    const current = invoices.get(invoiceId);
    if (!current || current.status !== 'REVIEWED' || current.version !== expectedVersion) {
      return null;
    }
    const version = current.version + 1;
    const updated: ClinicInvoice = {
      ...current,
      status: 'DRAFT',
      invoiceNumber: null,
      totals: null,
      reviewedPolicy: null,
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      reviewedAt: null,
      reviewedBy: null,
      history: [
        ...current.history,
        auditEvent('RETURNED_TO_DRAFT', actorUserId, at, version, `Returned to draft: ${reason}`),
      ],
    };
    invoices.set(invoiceId, updated);
    return clone(updated);
  }

  async issueInvoice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    this.assertScope(context, route);
    const invoices = this.partition(context);
    const current = invoices.get(invoiceId);
    if (current?.status === 'ISSUED') return clone(current);
    if (
      !current ||
      current.status !== 'REVIEWED' ||
      current.version !== expectedVersion ||
      !current.reviewedPolicy
    ) {
      return null;
    }

    const numberPolicy = current.reviewedPolicy.numberingPolicy;
    const invoiceNumber =
      numberPolicy.mode === 'MANUAL'
        ? current.manualInvoiceNumber
        : formatSequentialNumber(
            numberPolicy.prefix,
            this.reserveSequence(context, current.reviewedPolicy.settingsVersion),
            numberPolicy.minimumDigits,
          );
    if (!invoiceNumber) return null;
    if (
      [...invoices.values()].some(
        (candidate) =>
          candidate.id !== invoiceId &&
          candidate.status === 'ISSUED' &&
          candidate.invoiceNumber === invoiceNumber,
      )
    ) {
      throw new ClinicInvoiceNumberConflictError();
    }
    const version = current.version + 1;
    const issued: ClinicInvoice = {
      ...current,
      invoiceNumber,
      status: 'ISSUED',
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      issuedAt: new Date(at),
      issuedBy: actorUserId,
      history: [
        ...current.history,
        auditEvent('ISSUED', actorUserId, at, version, 'Invoice issued'),
      ],
    };
    invoices.set(invoiceId, issued);
    return clone(issued);
  }

  async createTransfer(
    context: TrustedTenantStorageContext,
    route: TenantStorageRoute,
    transfer: ClinicInvoiceTransfer,
  ): Promise<ClinicInvoiceTransfer> {
    this.assertScope(context, route);
    const transfers = this.transferPartition(context);
    const existing = [...transfers.values()].find(
      (candidate) =>
        candidate.invoiceId === transfer.invoiceId &&
        ((transfer.idempotencyKeyHash &&
          candidate.idempotencyKeyHash === transfer.idempotencyKeyHash &&
          candidate.submittedBy === transfer.submittedBy) ||
          candidate.status === 'PENDING_REVIEW' ||
          candidate.status === 'APPROVED'),
    );
    if (existing) return cloneTransfer(existing);
    transfers.set(transfer.id, cloneTransfer(transfer));
    return cloneTransfer(transfer);
  }

  async listTransfers(
    context: TrustedTenantStorageContext,
    route: TenantStorageRoute,
    filters: { invoiceId?: string; status?: ClinicInvoiceTransferStatus },
    accessScope?: ClinicInvoiceAccessScope,
  ): Promise<ClinicInvoiceTransfer[]> {
    this.assertScope(context, route);
    if (accessScope) throw new TenantStorageUnavailableError();
    return [...this.transferPartition(context).values()]
      .filter((transfer) => !filters.invoiceId || transfer.invoiceId === filters.invoiceId)
      .filter((transfer) => !filters.status || transfer.status === filters.status)
      .sort((left, right) => right.submittedAt.getTime() - left.submittedAt.getTime())
      .map((transfer) => cloneTransfer({ ...transfer, receiptBytes: undefined }));
  }

  async findTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transferId: string,
    includeReceipt = false,
  ): Promise<ClinicInvoiceTransfer | null> {
    this.assertScope(context, route);
    const transfer = this.transferPartition(context).get(transferId);
    return transfer
      ? cloneTransfer(includeReceipt ? transfer : { ...transfer, receiptBytes: undefined })
      : null;
  }

  async reviewTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transferId: string,
    expectedVersion: number,
    status: 'APPROVED' | 'REJECTED',
    actorUserId: string,
    reason: string,
    at: Date,
  ): Promise<ClinicInvoiceTransfer | null> {
    this.assertScope(context, route);
    const transfers = this.transferPartition(context);
    const current = transfers.get(transferId);
    if (
      !current ||
      current.status !== 'PENDING_REVIEW' ||
      current.version !== expectedVersion ||
      current.history.length >= 100
    ) {
      return null;
    }
    if (
      status === 'APPROVED' &&
      [...transfers.values()].some(
        (candidate) => candidate.invoiceId === current.invoiceId && candidate.status === 'APPROVED',
      )
    ) {
      return null;
    }
    const updated: ClinicInvoiceTransfer = {
      ...current,
      status,
      reviewedBy: actorUserId,
      reviewedAt: new Date(at),
      reviewReason: reason,
      version: current.version + 1,
      history: [...current.history, { action: status, actorUserId, at: new Date(at), reason }],
    };
    transfers.set(transferId, updated);
    return cloneTransfer({ ...updated, receiptBytes: undefined });
  }

  async recordManualPayment(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    invoiceId: string,
    expectedVersion: number,
    payment: ClinicInvoiceManualPayment,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    this.assertScope(context, route);
    const invoices = this.partition(context);
    const current = invoices.get(invoiceId);
    const paid = current?.amountPaidMinor ?? 0;
    if (
      !current ||
      current.status !== 'ISSUED' ||
      current.version !== expectedVersion ||
      !current.totals ||
      current.history.length >= 1_000 ||
      (current.manualPayments?.length ?? 0) >= 1_000 ||
      paid + payment.amountMinor > current.totals.totalMinor
    ) {
      return null;
    }
    const version = current.version + 1;
    const updated: ClinicInvoice = {
      ...current,
      manualPayments: [...(current.manualPayments ?? []), clone(payment)],
      amountPaidMinor: paid + payment.amountMinor,
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      history: [
        ...current.history,
        auditEvent('PAYMENT_RECORDED', actorUserId, at, version, 'Manual payment recorded'),
      ],
    };
    invoices.set(invoiceId, updated);
    return clone(updated);
  }

  async listServicePrices(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    query: ClinicServicePricesQuery,
  ): Promise<{ items: ClinicServicePrice[]; total: number; limit: number; offset: number }> {
    this.assertScope(context, route);
    const filtered = (this.pricesByTenant.get(keyFor(context)) ?? [])
      .filter((price) => !query.serviceId || price.serviceId === query.serviceId)
      .sort(
        (left, right) =>
          right.version - left.version || right.effectiveFrom.localeCompare(left.effectiveFrom),
      );
    return {
      items: filtered.slice(query.offset, query.offset + query.limit).map(clone),
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async appendServicePrice(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    price: ClinicServicePrice,
    expectedVersion: number,
  ): Promise<ClinicServicePrice | null> {
    this.assertScope(context, route);
    const key = keyFor(context);
    const prices = this.pricesByTenant.get(key) ?? [];
    const latest = prices
      .filter((item) => item.serviceId === price.serviceId)
      .reduce((version, item) => Math.max(version, item.version), 0);
    if (latest !== expectedVersion || price.version !== expectedVersion + 1) return null;
    prices.push(clone(price));
    this.pricesByTenant.set(key, prices);
    return clone(price);
  }

  async createExpense(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    expense: ClinicExpense,
  ): Promise<ClinicExpense> {
    this.assertScope(context, route);
    const expenses = this.expensePartition(context);
    expenses.set(expense.id, clone(expense));
    return clone(expense);
  }

  async listExpenses(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    query: ListClinicExpensesQuery,
  ): Promise<ClinicExpenseListResult> {
    this.assertScope(context, route);
    const filtered = [...this.expensePartition(context).values()]
      .filter((expense) => !query.status || expense.status === query.status)
      .sort(
        (left, right) =>
          right.expenseDate.localeCompare(left.expenseDate) ||
          right.createdAt.getTime() - left.createdAt.getTime(),
      );
    const items = filtered.slice(query.offset, query.offset + query.limit).map(clone);
    return {
      items,
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
      hasNext: query.offset + items.length < filtered.length,
    };
  }

  async updateExpense(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    expenseId: string,
    patch: UpdateClinicExpenseInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicExpense | null> {
    this.assertScope(context, route);
    const expenses = this.expensePartition(context);
    const current = expenses.get(expenseId);
    if (
      !current ||
      current.status !== 'REJECTED' ||
      current.version !== patch.expectedVersion ||
      current.history.length >= 1_000
    ) {
      return null;
    }
    const version = current.version + 1;
    const updated: ClinicExpense = {
      ...current,
      expenseDate: patch.expenseDate,
      category: patch.category,
      sourceName: patch.sourceName,
      sourceReference: patch.sourceReference ?? null,
      description: patch.description,
      amountMinor: patch.amountMinor,
      status: 'PENDING_REVIEW',
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      reviewedAt: null,
      reviewedBy: null,
      reviewReason: null,
      history: [
        ...current.history,
        { action: 'RESUBMITTED', actorUserId, at: new Date(at), reason: null, version },
      ],
    };
    expenses.set(expenseId, updated);
    return clone(updated);
  }

  async reviewExpense(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    expenseId: string,
    expectedVersion: number,
    decision: Exclude<ClinicExpenseStatus, 'PENDING_REVIEW'>,
    actorUserId: string,
    reason: string,
    at: Date,
  ): Promise<ClinicExpense | null> {
    this.assertScope(context, route);
    const expenses = this.expensePartition(context);
    const current = expenses.get(expenseId);
    if (
      !current ||
      current.status !== 'PENDING_REVIEW' ||
      current.version !== expectedVersion ||
      current.history.length >= 1_000
    ) {
      return null;
    }
    const version = current.version + 1;
    const updated: ClinicExpense = {
      ...current,
      status: decision,
      version,
      updatedAt: new Date(at),
      updatedBy: actorUserId,
      reviewedAt: new Date(at),
      reviewedBy: actorUserId,
      reviewReason: reason,
      history: [
        ...current.history,
        {
          action: decision,
          actorUserId,
          at: new Date(at),
          reason,
          version,
        },
      ],
    };
    expenses.set(expenseId, updated);
    return clone(updated);
  }

  private reserveSequence(context: TrustedTenantContext, settingsVersion: number): number {
    const current = this.settingsByTenant.get(keyFor(context));
    if (
      !current ||
      current.version !== settingsVersion ||
      current.numberingPolicy?.mode !== 'SEQUENTIAL' ||
      current.nextSequence === null
    ) {
      throw new TenantStorageUnavailableError();
    }
    const next = current.nextSequence;
    if (!Number.isSafeInteger(next) || next >= Number.MAX_SAFE_INTEGER) {
      throw new TenantStorageUnavailableError();
    }
    this.settingsByTenant.set(keyFor(context), {
      ...current,
      nextSequence: next + 1,
    });
    return next;
  }

  private defaultSettings(context: TrustedTenantContext): ClinicInvoiceSettings {
    return { tenantId: context.tenantId, ...clone(DEFAULT_CLINIC_INVOICE_SETTINGS) };
  }

  private partition(context: TrustedTenantContext): Map<string, ClinicInvoice> {
    const key = keyFor(context);
    let invoices = this.invoicesByTenant.get(key);
    if (!invoices) {
      invoices = new Map();
      this.invoicesByTenant.set(key, invoices);
    }
    return invoices;
  }

  private transferPartition(
    context: TrustedTenantStorageContext,
  ): Map<string, ClinicInvoiceTransfer> {
    const key = keyFor(context);
    let transfers = this.transfersByTenant.get(key);
    if (!transfers) {
      transfers = new Map();
      this.transfersByTenant.set(key, transfers);
    }
    return transfers;
  }

  private expensePartition(context: TrustedTenantContext): Map<string, ClinicExpense> {
    const key = keyFor(context);
    let expenses = this.expensesByTenant.get(key);
    if (!expenses) {
      expenses = new Map();
      this.expensesByTenant.set(key, expenses);
    }
    return expenses;
  }

  private assertScope(context: TrustedTenantStorageContext, route: TenantStorageRoute): void {
    if (!context || !isWellFormedTrustedTenantStorageContext(context)) {
      throw new TenantContextInvalidError();
    }
    if (!route || !Array.isArray(route.placements) || route.placements.length === 0) {
      throw new TenantStorageNotConfiguredError();
    }
  }

  private assertPortalScope(context: TrustedPatientPortalContext, route: TenantStorageRoute): void {
    if (
      !context ||
      !/^[0-9a-f-]{36}$/iu.test(context.tenantId) ||
      !/^[0-9a-f-]{36}$/iu.test(context.platformUserId)
    ) {
      throw new TenantContextInvalidError();
    }
    if (!route || !Array.isArray(route.placements) || route.placements.length === 0) {
      throw new TenantStorageNotConfiguredError();
    }
  }
}

@Injectable()
export class UnconfiguredClinicFinanceStorage implements ClinicFinanceStorage {
  async getSettings(): Promise<ClinicInvoiceSettings> {
    throw new TenantStorageUnavailableError();
  }

  async getPatientPortalPaymentSettings(): Promise<
    Pick<ClinicInvoiceSettings, 'currencyCode' | 'bankTransfer'>
  > {
    throw new TenantStorageUnavailableError();
  }

  async saveSettings(): Promise<ClinicInvoiceSettings | null> {
    throw new TenantStorageUnavailableError();
  }

  async createInvoice(): Promise<ClinicInvoiceCreateResult> {
    throw new TenantStorageUnavailableError();
  }

  async listInvoices(): Promise<ClinicInvoiceListResult> {
    throw new TenantStorageUnavailableError();
  }

  async listPatientInvoices(): Promise<ClinicInvoice[]> {
    throw new TenantStorageUnavailableError();
  }

  async findPatientInvoice(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async findInvoice(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async updateDraft(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async reviewInvoice(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async returnToDraft(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async issueInvoice(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async createTransfer(): Promise<ClinicInvoiceTransfer> {
    throw new TenantStorageUnavailableError();
  }

  async listTransfers(): Promise<ClinicInvoiceTransfer[]> {
    throw new TenantStorageUnavailableError();
  }

  async findTransfer(): Promise<ClinicInvoiceTransfer | null> {
    throw new TenantStorageUnavailableError();
  }

  async reviewTransfer(): Promise<ClinicInvoiceTransfer | null> {
    throw new TenantStorageUnavailableError();
  }

  async recordManualPayment(): Promise<ClinicInvoice | null> {
    throw new TenantStorageUnavailableError();
  }

  async listServicePrices(): Promise<{
    items: ClinicServicePrice[];
    total: number;
    limit: number;
    offset: number;
  }> {
    throw new TenantStorageUnavailableError();
  }

  async appendServicePrice(): Promise<ClinicServicePrice | null> {
    throw new TenantStorageUnavailableError();
  }

  async createExpense(): Promise<ClinicExpense> {
    throw new TenantStorageUnavailableError();
  }

  async listExpenses(): Promise<ClinicExpenseListResult> {
    throw new TenantStorageUnavailableError();
  }

  async updateExpense(): Promise<ClinicExpense | null> {
    throw new TenantStorageUnavailableError();
  }

  async reviewExpense(): Promise<ClinicExpense | null> {
    throw new TenantStorageUnavailableError();
  }
}

export function createClinicInvoiceAuditEvent(
  action: ClinicInvoiceAuditEvent['action'],
  actorUserId: string,
  at: Date,
  version: number,
  summary: string,
): ClinicInvoiceAuditEvent {
  return auditEvent(action, actorUserId, at, version, summary);
}

export function createSettingsRevision(
  version: number,
  actorUserId: string,
  at: Date,
  settings: ClinicInvoiceSettingsRevision['settings'],
): ClinicInvoiceSettingsRevision {
  return {
    version,
    changedAt: new Date(at),
    changedBy: actorUserId,
    settings: clone(settings),
  };
}

export function newClinicInvoiceId(): string {
  return randomUUID();
}

function auditEvent(
  action: ClinicInvoiceAuditEvent['action'],
  actorUserId: string,
  at: Date,
  version: number,
  summary: string,
): ClinicInvoiceAuditEvent {
  return {
    id: randomUUID(),
    action,
    actorUserId,
    at: new Date(at),
    version,
    summary: summary.slice(0, 256),
  };
}

function formatSequentialNumber(prefix: string, sequence: number, minimumDigits: number): string {
  return `${prefix}${String(sequence).padStart(minimumDigits, '0')}`;
}

function keyFor(context: TrustedTenantStorageContext): string {
  return context.tenantId.toLowerCase();
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function cloneTransfer(transfer: ClinicInvoiceTransfer): ClinicInvoiceTransfer {
  return {
    ...structuredClone(transfer),
    ...(transfer.receiptBytes ? { receiptBytes: Buffer.from(transfer.receiptBytes) } : {}),
  };
}
