import { HttpException, Inject, Injectable } from '@nestjs/common';
import { TENANT_STORAGE_RESOLVER } from './tenant-storage.resolver';
import type { TenantStorageResolver } from './tenant-storage.contract';
import {
  TenantContextInvalidError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TrustedPatientPortalContext } from './tenant-context.contract';
import type { TrustedTenantStorageContext } from './tenant-context.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from './tenant-storage.errors';
import type {
  ClinicInvoice,
  ClinicInvoiceListResult,
  ClinicInvoiceManualPayment,
  ClinicInvoiceReviewedPolicy,
  ClinicInvoiceSettings,
  ClinicInvoiceTotals,
  ClinicInvoiceTransfer,
  ClinicInvoiceTransferStatus,
  ClinicServicePrice,
  ClinicExpense,
  ClinicExpenseListResult,
  ClinicExpenseStatus,
} from './clinic-finance.model';
import type {
  ClinicServicePricesQuery,
  ListClinicExpensesQuery,
  ListClinicInvoicesQuery,
  UpdateClinicExpenseInput,
  UpdateClinicInvoiceInput,
} from './clinic-finance.dto';
import {
  CLINIC_FINANCE_STORAGE,
  type ClinicFinanceSettingsSaveInput,
  type ClinicFinanceStorage,
  type ClinicInvoiceAccessScope,
  type ClinicInvoiceCreateResult,
} from './tenant-clinic-finance.storage';

@Injectable()
export class ClinicFinanceRepository {
  constructor(
    @Inject(CLINIC_FINANCE_STORAGE) private readonly storage: ClinicFinanceStorage,
    @Inject(TENANT_STORAGE_RESOLVER) private readonly resolver: TenantStorageResolver,
  ) {}

  getSettings(context: TrustedTenantContext): Promise<ClinicInvoiceSettings> {
    return this.withRoute(context, (route) => this.storage.getSettings(context, route));
  }

  getPatientPortalPaymentSettings(
    context: TrustedPatientPortalContext,
  ): Promise<Pick<ClinicInvoiceSettings, 'currencyCode' | 'bankTransfer'>> {
    return this.withPortalRoute(context, (route) =>
      this.storage.getPatientPortalPaymentSettings(context, route),
    );
  }

  saveSettings(
    context: TrustedTenantContext,
    input: ClinicFinanceSettingsSaveInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoiceSettings | null> {
    return this.withRoute(context, (route) =>
      this.storage.saveSettings(context, route, input, actorUserId, at),
    );
  }

  createInvoice(
    context: TrustedTenantContext,
    invoice: ClinicInvoice,
  ): Promise<ClinicInvoiceCreateResult> {
    return this.withRoute(context, (route) => this.storage.createInvoice(context, route, invoice));
  }

  listInvoices(
    context: TrustedTenantContext,
    query: ListClinicInvoicesQuery,
    accessScope?: ClinicInvoiceAccessScope,
  ): Promise<ClinicInvoiceListResult> {
    return this.withRoute(context, (route) =>
      this.storage.listInvoices(context, route, query, accessScope),
    );
  }

  listPatientInvoices(
    context: TrustedPatientPortalContext,
    patientId: string,
  ): Promise<ClinicInvoice[]> {
    return this.withPortalRoute(context, (route) =>
      this.storage.listPatientInvoices(context, route, patientId),
    );
  }

  findPatientInvoice(
    context: TrustedPatientPortalContext,
    patientId: string,
    invoiceId: string,
  ): Promise<ClinicInvoice | null> {
    return this.withPortalRoute(context, (route) =>
      this.storage.findPatientInvoice(context, route, patientId, invoiceId),
    );
  }

  findInvoice(context: TrustedTenantContext, invoiceId: string): Promise<ClinicInvoice | null> {
    return this.withRoute(context, (route) => this.storage.findInvoice(context, route, invoiceId));
  }

  updateDraft(
    context: TrustedTenantContext,
    invoiceId: string,
    expectedVersion: number,
    patch: UpdateClinicInvoiceInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    return this.withRoute(context, (route) =>
      this.storage.updateDraft(context, route, invoiceId, expectedVersion, patch, actorUserId, at),
    );
  }

  reviewInvoice(
    context: TrustedTenantContext,
    invoiceId: string,
    expectedVersion: number,
    policy: ClinicInvoiceReviewedPolicy,
    totals: ClinicInvoiceTotals,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    return this.withRoute(context, (route) =>
      this.storage.reviewInvoice(
        context,
        route,
        invoiceId,
        expectedVersion,
        policy,
        totals,
        actorUserId,
        at,
      ),
    );
  }

  returnToDraft(
    context: TrustedTenantContext,
    invoiceId: string,
    expectedVersion: number,
    reason: string,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    return this.withRoute(context, (route) =>
      this.storage.returnToDraft(
        context,
        route,
        invoiceId,
        expectedVersion,
        reason,
        actorUserId,
        at,
      ),
    );
  }

  issueInvoice(
    context: TrustedTenantContext,
    invoiceId: string,
    expectedVersion: number,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    return this.withRoute(context, (route) =>
      this.storage.issueInvoice(context, route, invoiceId, expectedVersion, actorUserId, at),
    );
  }

  createTransfer(
    context: TrustedTenantStorageContext,
    transfer: ClinicInvoiceTransfer,
  ): Promise<ClinicInvoiceTransfer> {
    return this.withStorageRoute(context, (route) =>
      this.storage.createTransfer(context, route, transfer),
    );
  }

  listTransfers(
    context: TrustedTenantStorageContext,
    filters: { invoiceId?: string; status?: ClinicInvoiceTransferStatus },
    accessScope?: ClinicInvoiceAccessScope,
  ): Promise<ClinicInvoiceTransfer[]> {
    return this.withStorageRoute(context, (route) =>
      this.storage.listTransfers(context, route, filters, accessScope),
    );
  }

  findTransfer(
    context: TrustedTenantContext,
    transferId: string,
    includeReceipt = false,
  ): Promise<ClinicInvoiceTransfer | null> {
    return this.withRoute(context, (route) =>
      this.storage.findTransfer(context, route, transferId, includeReceipt),
    );
  }

  reviewTransfer(
    context: TrustedTenantContext,
    transferId: string,
    expectedVersion: number,
    status: 'APPROVED' | 'REJECTED',
    actorUserId: string,
    reason: string,
    at: Date,
  ): Promise<ClinicInvoiceTransfer | null> {
    return this.withRoute(context, (route) =>
      this.storage.reviewTransfer(
        context,
        route,
        transferId,
        expectedVersion,
        status,
        actorUserId,
        reason,
        at,
      ),
    );
  }

  recordManualPayment(
    context: TrustedTenantContext,
    invoiceId: string,
    expectedVersion: number,
    payment: ClinicInvoiceManualPayment,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicInvoice | null> {
    return this.withRoute(context, (route) =>
      this.storage.recordManualPayment(
        context,
        route,
        invoiceId,
        expectedVersion,
        payment,
        actorUserId,
        at,
      ),
    );
  }

  listServicePrices(
    context: TrustedTenantContext,
    query: ClinicServicePricesQuery,
  ): Promise<{ items: ClinicServicePrice[]; total: number; limit: number; offset: number }> {
    return this.withRoute(context, (route) =>
      this.storage.listServicePrices(context, route, query),
    );
  }

  appendServicePrice(
    context: TrustedTenantContext,
    price: ClinicServicePrice,
    expectedVersion: number,
  ): Promise<ClinicServicePrice | null> {
    return this.withRoute(context, (route) =>
      this.storage.appendServicePrice(context, route, price, expectedVersion),
    );
  }

  createExpense(context: TrustedTenantContext, expense: ClinicExpense): Promise<ClinicExpense> {
    return this.withRoute(context, (route) => this.storage.createExpense(context, route, expense));
  }

  listExpenses(
    context: TrustedTenantContext,
    query: ListClinicExpensesQuery,
  ): Promise<ClinicExpenseListResult> {
    return this.withRoute(context, (route) => this.storage.listExpenses(context, route, query));
  }

  updateExpense(
    context: TrustedTenantContext,
    expenseId: string,
    patch: UpdateClinicExpenseInput,
    actorUserId: string,
    at: Date,
  ): Promise<ClinicExpense | null> {
    return this.withRoute(context, (route) =>
      this.storage.updateExpense(context, route, expenseId, patch, actorUserId, at),
    );
  }

  reviewExpense(
    context: TrustedTenantContext,
    expenseId: string,
    expectedVersion: number,
    decision: Exclude<ClinicExpenseStatus, 'PENDING_REVIEW'>,
    actorUserId: string,
    reason: string,
    at: Date,
  ): Promise<ClinicExpense | null> {
    return this.withRoute(context, (route) =>
      this.storage.reviewExpense(
        context,
        route,
        expenseId,
        expectedVersion,
        decision,
        actorUserId,
        reason,
        at,
      ),
    );
  }

  private async withRoute<T>(
    context: TrustedTenantContext,
    operation: (route: Awaited<ReturnType<TenantStorageResolver['resolve']>>) => Promise<T>,
  ): Promise<T> {
    if (!context || !isWellFormedTrustedTenantContext(context)) {
      throw new TenantContextInvalidError();
    }
    try {
      return await operation(await this.resolver.resolve(context));
    } catch (error) {
      if (
        error instanceof TenantContextInvalidError ||
        error instanceof TenantStorageNotConfiguredError ||
        error instanceof TenantStorageUnavailableError ||
        error instanceof HttpException
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }

  private async withPortalRoute<T>(
    context: TrustedPatientPortalContext,
    operation: (route: Awaited<ReturnType<TenantStorageResolver['resolve']>>) => Promise<T>,
  ): Promise<T> {
    if (!context) throw new TenantContextInvalidError();
    try {
      return await operation(await this.resolver.resolve(context));
    } catch (error) {
      if (
        error instanceof TenantContextInvalidError ||
        error instanceof TenantStorageNotConfiguredError ||
        error instanceof TenantStorageUnavailableError ||
        error instanceof HttpException
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }

  private async withStorageRoute<T>(
    context: TrustedTenantStorageContext,
    operation: (route: Awaited<ReturnType<TenantStorageResolver['resolve']>>) => Promise<T>,
  ): Promise<T> {
    if (!context) throw new TenantContextInvalidError();
    try {
      return await operation(await this.resolver.resolve(context));
    } catch (error) {
      if (
        error instanceof TenantContextInvalidError ||
        error instanceof TenantStorageNotConfiguredError ||
        error instanceof TenantStorageUnavailableError ||
        error instanceof HttpException
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }
}
