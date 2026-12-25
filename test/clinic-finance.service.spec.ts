import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import {
  ClinicFinanceInputError,
  ClinicFinanceSettingsConflictError,
  ClinicExpenseStateConflictError,
  ClinicServicePriceConflictError,
  ClinicServicePriceUnavailableError,
  ClinicInvoiceBranchVisitRequiredError,
  ClinicInvoiceIdempotencyConflictError,
  ClinicInvoiceNotFoundError,
  ClinicInvoicePaymentUnavailableError,
  ClinicInvoicePatientSearchTooBroadError,
  ClinicInvoicePolicyUnavailableError,
  ClinicInvoiceStateConflictError,
  ClinicInvoiceTransferNotFoundError,
} from '../src/tenant/clinic-finance.errors';
import { ClinicFinanceService } from '../src/tenant/clinic-finance.service';
import type { ReceiptUpload } from '../src/common/receipt-upload';
import { ClinicFinanceRepository } from '../src/tenant/clinic-finance.repository';
import { InMemoryClinicFinanceStorage } from '../src/tenant/tenant-clinic-finance.storage';
import { TenantStorageUnavailableError } from '../src/tenant/tenant-storage.errors';
import { TrustedTenantContextFactoryService } from '../src/tenant/tenant-context.service';
import {
  DevelopmentTenantDatabaseRegistry,
  TenantStorageResolverService,
} from '../src/tenant/tenant-storage.resolver';
import type {
  TrustedPatientPortalContext,
  TrustedTenantContext,
} from '../src/tenant/tenant-context.contract';

const tenantId = '11111111-1111-4111-8111-111111111111';
const otherTenantId = '55555555-5555-4555-8555-555555555555';
const membershipId = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const taxPolicyId = '88888888-8888-4888-8888-888888888888';
const actor: AuthenticatedPlatformUser = {
  userId,
  sessionId: '44444444-4444-4444-8444-444444444444',
  tokenVersion: 1,
  platformRoleIds: [],
};

function trustedContext(
  scopeTenantId: string,
  scopeMembershipId = membershipId,
): TrustedTenantContext {
  return new TrustedTenantContextFactoryService().fromValidatedMembership({
    tenantId: scopeTenantId as never,
    membershipId: scopeMembershipId as never,
    platformUserId: userId,
  } as never);
}

function serviceFixture(serviceCatalog?: unknown) {
  const storage = new InMemoryClinicFinanceStorage();
  const resolver = new TenantStorageResolverService(new DevelopmentTenantDatabaseRegistry());
  const repository = new ClinicFinanceRepository(storage, resolver);
  const staffScopes = { resolveMembershipScope: vi.fn().mockResolvedValue(null) };
  return new ClinicFinanceService(
    repository,
    undefined,
    undefined,
    staffScopes as never,
    serviceCatalog as never,
  );
}

function invoiceInput(description = 'Clinic visit') {
  return {
    recipientName: 'Synthetic recipient',
    invoiceDate: '2026-11-09',
    customFieldValues: {},
    taxPolicyId,
    lines: [
      {
        id: '99999999-9999-4999-8999-999999999999',
        description,
        quantityMilli: 1_000,
        unitPriceMinor: 12_500,
      },
    ],
  };
}

function settingsInput(expectedVersion = 0) {
  return {
    expectedVersion,
    currencyCode: 'SAR',
    lineRounding: 'HALF_UP' as const,
    customFields: [],
    taxPolicies: [{ id: taxPolicyId, name: 'Configured no-tax rule', type: 'NO_TAX' as const }],
    numberingPolicy: {
      mode: 'SEQUENTIAL' as const,
      prefix: 'INV-',
      minimumDigits: 3,
      startingNumber: 1,
    },
  };
}

describe('ClinicFinanceService', () => {
  it('keeps clinic finance scoped to the trusted tenant and actor', async () => {
    const service = serviceFixture();
    const contextA = trustedContext(tenantId);
    const contextB = trustedContext(otherTenantId, '66666666-6666-4666-8666-666666666666');

    const invoice = await service.createInvoice(
      contextA,
      { ...invoiceInput(), taxPolicyId: null },
      actor,
    );
    await expect(service.getInvoice(contextB, invoice.id)).rejects.toBeInstanceOf(
      ClinicInvoiceNotFoundError,
    );
    await expect(
      service.updateSettings(contextA, settingsInput(), {
        ...actor,
        userId: '77777777-7777-4777-8777-777777777777',
      }),
    ).rejects.toBeInstanceOf(ClinicFinanceInputError);
  });

  it('applies branch scope to invoice reads, mutations, and transfer access', async () => {
    const context = trustedContext(tenantId);
    const invoiceId = '99999999-9999-4999-8999-999999999998';
    const transferId = '99999999-9999-4999-8999-999999999997';
    const foreignEncounterId = '99999999-9999-4999-8999-999999999996';
    const repository = {
      listInvoices: vi.fn().mockResolvedValue({
        items: [],
        total: 0,
        limit: 20,
        offset: 0,
        hasNext: false,
      }),
      findInvoice: vi.fn().mockResolvedValue({
        id: invoiceId,
        encounterId: foreignEncounterId,
        history: [],
        status: 'DRAFT',
        version: 1,
      }),
      returnToDraft: vi.fn(),
      reviewInvoice: vi.fn(),
      issueInvoice: vi.fn(),
      listTransfers: vi.fn(),
      findTransfer: vi.fn().mockResolvedValue({
        id: transferId,
        invoiceId,
        status: 'PENDING_REVIEW',
        version: 1,
      }),
      reviewTransfer: vi.fn(),
    };
    const encounters = {
      findById: vi.fn().mockResolvedValue({
        id: foreignEncounterId,
        facilityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        branchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      }),
    };
    const staffScopes = {
      resolveMembershipScope: vi.fn().mockResolvedValue({
        facilities: [],
        branches: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }],
      }),
    };
    const service = new ClinicFinanceService(
      repository as never,
      undefined,
      encounters as never,
      staffScopes as never,
    );

    await service.listInvoices(context, {
      facilityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      branchId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      limit: 20,
      offset: 0,
    });
    expect(repository.listInvoices).toHaveBeenCalledWith(
      context,
      {
        facilityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        branchId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        limit: 20,
        offset: 0,
      },
      { facilityIds: [], branchIds: ['cccccccc-cccc-4ccc-8ccc-cccccccccccc'] },
    );
    await expect(service.getInvoice(context, invoiceId)).rejects.toBeInstanceOf(
      ClinicInvoiceNotFoundError,
    );
    await expect(
      service.reviewInvoice(context, invoiceId, { expectedVersion: 1 }, actor),
    ).rejects.toBeInstanceOf(ClinicInvoiceNotFoundError);
    await expect(
      service.issueInvoice(context, invoiceId, { expectedVersion: 1 }, actor),
    ).rejects.toBeInstanceOf(ClinicInvoiceNotFoundError);
    await expect(
      service.returnToDraft(
        context,
        invoiceId,
        { expectedVersion: 1, reason: 'Wrong branch' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicInvoiceNotFoundError);
    await expect(service.listInvoiceTransfers(context, { invoiceId })).rejects.toBeInstanceOf(
      ClinicInvoiceNotFoundError,
    );
    await expect(service.getTransferReceipt(context, transferId)).rejects.toBeInstanceOf(
      ClinicInvoiceTransferNotFoundError,
    );
    await expect(
      service.reviewInvoiceTransfer(
        context,
        transferId,
        { expectedVersion: 1, reason: 'Wrong branch' },
        'APPROVED',
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicInvoiceTransferNotFoundError);
    expect(repository.returnToDraft).not.toHaveBeenCalled();
    expect(repository.reviewInvoice).not.toHaveBeenCalled();
    expect(repository.issueInvoice).not.toHaveBeenCalled();
    expect(repository.listTransfers).not.toHaveBeenCalled();
    expect(repository.reviewTransfer).not.toHaveBeenCalled();
  });

  it('requires branch-scoped staff to link a new invoice to an allowed visit', async () => {
    const context = trustedContext(tenantId);
    const repository = { getSettings: vi.fn() };
    const staffScopes = {
      resolveMembershipScope: vi.fn().mockResolvedValue({
        facilities: [],
        branches: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }],
      }),
    };
    const service = new ClinicFinanceService(
      repository as never,
      undefined,
      undefined,
      staffScopes as never,
    );

    await expect(service.createInvoice(context, invoiceInput(), actor)).rejects.toBeInstanceOf(
      ClinicInvoiceBranchVisitRequiredError,
    );
    expect(repository.getSettings).not.toHaveBeenCalled();
  });

  it('asks users to narrow invoice searches beyond the bounded patient-match limit', async () => {
    const context = trustedContext(tenantId);
    const patients = {
      list: vi.fn().mockResolvedValue({
        items: Array.from({ length: 100 }, (_, index) => ({ id: `patient-${index}` })),
        total: 1_001,
      }),
      findByIdForTenant: vi.fn(),
    };
    const encounters = { list: vi.fn(), findById: vi.fn() };
    const staffScopes = { resolveMembershipScope: vi.fn().mockResolvedValue(null) };
    const service = new ClinicFinanceService(
      {} as never,
      patients as never,
      encounters as never,
      staffScopes as never,
    );

    await expect(
      service.listInvoiceEncounters(context, { search: 'CommonName', limit: 100, offset: 0 }),
    ).rejects.toBeInstanceOf(ClinicInvoicePatientSearchTooBroadError);
    expect(patients.list).toHaveBeenCalledTimes(1);
    expect(encounters.list).not.toHaveBeenCalled();
  });

  it('saves versioned settings, retries idempotently, reviews, then issues without payment', async () => {
    const service = serviceFixture();
    const context = trustedContext(tenantId);
    const settings = await service.updateSettings(context, settingsInput(), actor);
    expect(settings).toMatchObject({ version: 1, currencyCode: 'SAR', nextSequence: 1 });

    const input = invoiceInput();
    const created = await service.createInvoice(context, input, actor, 'finance-create-1');
    const retry = await service.createInvoice(context, input, actor, 'finance-create-1');
    expect(retry.id).toBe(created.id);
    expect(retry.status).toBe('DRAFT');

    await expect(
      service.createInvoice(context, invoiceInput('Different line'), actor, 'finance-create-1'),
    ).rejects.toBeInstanceOf(ClinicInvoiceIdempotencyConflictError);

    const reviewed = await service.reviewInvoice(
      context,
      created.id,
      { expectedVersion: created.version },
      actor,
    );
    expect(reviewed).toMatchObject({
      status: 'REVIEWED',
      totals: { subtotalMinor: 12_500, taxMinor: 0, totalMinor: 12_500 },
    });

    const issued = await service.issueInvoice(
      context,
      created.id,
      { expectedVersion: reviewed.version },
      actor,
    );
    expect(issued).toMatchObject({
      status: 'ISSUED',
      invoiceNumber: 'INV-001',
      currencyCode: 'SAR',
    });
    expect(issued).not.toHaveProperty('creationKeyHash');
    expect((await service.getSettings(context)).nextSequence).toBe(2);
  });

  it('records return-to-draft and accepts an explicitly configured manual numbering mode', async () => {
    const service = serviceFixture();
    const context = trustedContext(tenantId);
    await service.updateSettings(context, settingsInput(), actor);
    const invoice = await service.createInvoice(context, invoiceInput(), actor);
    const reviewed = await service.reviewInvoice(
      context,
      invoice.id,
      { expectedVersion: invoice.version },
      actor,
    );
    const returned = await service.returnToDraft(
      context,
      invoice.id,
      { expectedVersion: reviewed.version, reason: 'Correction requested' },
      actor,
    );
    expect(returned.status).toBe('DRAFT');
    expect(returned.history.at(-1)?.action).toBe('RETURNED_TO_DRAFT');

    const issuedDraft = await service.createInvoice(context, invoiceInput('Second line'), actor);
    const issuedReview = await service.reviewInvoice(
      context,
      issuedDraft.id,
      { expectedVersion: issuedDraft.version },
      actor,
    );
    await service.issueInvoice(
      context,
      issuedDraft.id,
      { expectedVersion: issuedReview.version },
      actor,
    );

    const manualSettings = {
      ...settingsInput(1),
      numberingPolicy: {
        mode: 'MANUAL' as const,
        prefix: 'M-',
        minimumDigits: 3,
      },
    };
    const saved = await service.updateSettings(context, manualSettings, actor);
    expect(saved.nextSequence).toBe(2);

    const reenabled = await service.updateSettings(
      context,
      {
        ...settingsInput(saved.version),
        numberingPolicy: {
          mode: 'SEQUENTIAL' as const,
          prefix: 'INV-',
          minimumDigits: 3,
          startingNumber: 1,
        },
      },
      actor,
    );
    expect(reenabled.nextSequence).toBe(2);

    const nextInvoice = await service.createInvoice(context, invoiceInput('Third line'), actor);
    const nextReview = await service.reviewInvoice(
      context,
      nextInvoice.id,
      { expectedVersion: nextInvoice.version },
      actor,
    );
    const nextIssued = await service.issueInvoice(
      context,
      nextInvoice.id,
      { expectedVersion: nextReview.version },
      actor,
    );
    expect(nextIssued.invoiceNumber).toBe('INV-002');
  });

  it('rejects stale settings versions and requires explicit policies before review', async () => {
    const service = serviceFixture();
    const context = trustedContext(tenantId);
    await service.updateSettings(context, settingsInput(), actor);
    await expect(service.updateSettings(context, settingsInput(0), actor)).rejects.toBeInstanceOf(
      ClinicFinanceSettingsConflictError,
    );

    const unconfigured = serviceFixture();
    const draft = await unconfigured.createInvoice(
      context,
      {
        ...invoiceInput(),
        taxPolicyId: null,
      },
      actor,
    );
    await expect(
      unconfigured.reviewInvoice(context, draft.id, { expectedVersion: draft.version }, actor),
    ).rejects.toBeInstanceOf(ClinicInvoicePolicyUnavailableError);
  });

  it('keeps transfer receipts disabled by default and accepts only issued invoices', async () => {
    const service = serviceFixture();
    const context = trustedContext(tenantId);
    const draft = await service.createInvoice(
      context,
      { ...invoiceInput(), taxPolicyId: null },
      actor,
    );
    const receipt: ReceiptUpload = {
      bytes: Buffer.from('%PDF-1.4\nfixture'),
      fileName: 'receipt.pdf',
      mimeType: 'application/pdf',
      sha256: 'a'.repeat(64),
    };

    await expect(
      service.submitInvoiceTransfer(context, draft.id, receipt, actor),
    ).rejects.toBeInstanceOf(ClinicInvoicePaymentUnavailableError);

    await service.updateSettings(context, settingsInput(), actor);
    await service.updatePaymentSettings(
      context,
      {
        expectedVersion: 1,
        bankTransfer: {
          enabled: true,
          bankName: 'Configured Bank',
          accountHolder: 'Clinic Account',
          iban: 'SA0000000000000000000000',
          currencyCode: 'SAR',
        },
      },
      actor,
    );
    await expect(
      service.submitInvoiceTransfer(context, draft.id, receipt, actor),
    ).rejects.toBeInstanceOf(ClinicInvoicePaymentUnavailableError);
  });

  it.each(['APPROVED', 'REJECTED'] as const)(
    'limits transfers to five attempts with a final %s review',
    async (decision) => {
      const service = serviceFixture();
      const context = trustedContext(tenantId);
      await service.updateSettings(context, settingsInput(), actor);
      await service.updatePaymentSettings(
        context,
        {
          expectedVersion: 1,
          bankTransfer: {
            enabled: true,
            bankName: 'Configured Bank',
            accountHolder: 'Clinic Account',
            iban: 'SA0000000000000000000000',
            currencyCode: 'SAR',
          },
        },
        actor,
      );
      const financeSettings = await service.getSettings(context);
      const paymentSettings = await service.getPaymentSettings(context);
      expect(financeSettings).not.toHaveProperty('bankTransfer');
      expect(financeSettings.revisions[1]).not.toHaveProperty('settings');
      expect(paymentSettings).toMatchObject({
        version: 2,
        bankTransfer: {
          enabled: true,
          bankName: 'Configured Bank',
          currencyCode: 'SAR',
        },
      });
      expect(paymentSettings.revisions[1]).toMatchObject({
        version: 2,
        bankTransfer: { bankName: 'Configured Bank' },
      });
      const invoice = await service.createInvoice(context, invoiceInput(), actor);
      const reviewedInvoice = await service.reviewInvoice(
        context,
        invoice.id,
        { expectedVersion: invoice.version },
        actor,
      );
      const issuedInvoice = await service.issueInvoice(
        context,
        invoice.id,
        { expectedVersion: reviewedInvoice.version },
        actor,
      );
      const receipt: ReceiptUpload = {
        bytes: Buffer.from('%PDF-1.4\nclinic receipt'),
        fileName: 'clinic-transfer.pdf',
        mimeType: 'application/pdf',
        sha256: 'b'.repeat(64),
      };

      for (let n = 0; n < 4; n++) {
        const attempt = await service.submitInvoiceTransfer(
          context,
          issuedInvoice.id,
          receipt,
          actor,
          `rejected-transfer-${n}`,
        );
        await service.reviewInvoiceTransfer(
          context,
          attempt.id,
          { expectedVersion: attempt.version, reason: 'Invalid receipt' },
          'REJECTED',
          actor,
        );
      }
      const submitted = await service.submitInvoiceTransfer(
        context,
        issuedInvoice.id,
        receipt,
        actor,
        'invoice-transfer-1',
      );
      const retried = await service.submitInvoiceTransfer(
        context,
        issuedInvoice.id,
        receipt,
        actor,
        'invoice-transfer-1',
      );

      expect(submitted).toMatchObject({
        status: 'PENDING_REVIEW',
        amountMinor: 12_500,
        currencyCode: 'SAR',
        receiptFileName: 'clinic-transfer.pdf',
      });
      expect(submitted.id).toBe(retried.id);
      expect((await service.getTransferReceipt(context, submitted.id)).receiptBytes).toEqual(
        receipt.bytes,
      );
      expect(submitted).not.toHaveProperty('receiptBytes');
      expect(submitted).not.toHaveProperty('idempotencyKeyHash');
      await expect(
        service.submitInvoiceTransfer(
          context,
          issuedInvoice.id,
          { ...receipt, sha256: 'c'.repeat(64) },
          actor,
          'invoice-transfer-1',
        ),
      ).rejects.toBeInstanceOf(ClinicInvoiceStateConflictError);

      const approved = await service.reviewInvoiceTransfer(
        context,
        submitted.id,
        { expectedVersion: submitted.version, reason: 'Receipt checked against bank record' },
        decision,
        actor,
      );
      expect(approved).toMatchObject({
        status: decision,
        reviewReason: 'Receipt checked against bank record',
        history: [
          { action: 'SUBMITTED' },
          { action: decision, reason: 'Receipt checked against bank record' },
        ],
      });
      await expect(
        service.submitInvoiceTransfer(
          context,
          issuedInvoice.id,
          receipt,
          actor,
          'invoice-transfer-6',
        ),
      ).rejects.toBeInstanceOf(ClinicInvoiceStateConflictError);
      expect(
        (
          await service.submitInvoiceTransfer(
            context,
            issuedInvoice.id,
            receipt,
            actor,
            'invoice-transfer-1',
          )
        ).id,
      ).toBe(submitted.id);
      expect((await service.getInvoice(context, issuedInvoice.id)).status).toBe('ISSUED');
    },
  );

  it('limits patient transfer access to linked issued invoices and exposes review status only', async () => {
    const storage = new InMemoryClinicFinanceStorage();
    const resolver = new TenantStorageResolverService(new DevelopmentTenantDatabaseRegistry());
    const repository = new ClinicFinanceRepository(storage, resolver);
    const patientId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const patients = {
      findByIdForTenant: vi.fn().mockResolvedValue({ id: patientId, status: 'ACTIVE' }),
    };
    const staffScopes = { resolveMembershipScope: vi.fn().mockResolvedValue(null) };
    const service = new ClinicFinanceService(
      repository,
      patients as never,
      undefined,
      staffScopes as never,
    );
    const context = trustedContext(tenantId);
    const portalContext = {
      tenantId,
      platformUserId: userId,
    } as TrustedPatientPortalContext;
    const receipt: ReceiptUpload = {
      bytes: Buffer.from('%PDF-1.4\nsynthetic receipt'),
      fileName: 'receipt.pdf',
      mimeType: 'application/pdf',
      sha256: 'c'.repeat(64),
    };

    await service.updateSettings(context, settingsInput(), actor);
    await service.updatePaymentSettings(
      context,
      {
        expectedVersion: 1,
        bankTransfer: {
          enabled: true,
          bankName: 'Configured Bank',
          accountHolder: 'Clinic Account',
          iban: 'SA0000000000000000000000',
          currencyCode: 'SAR',
        },
      },
      actor,
    );
    const draft = await service.createInvoice(context, { ...invoiceInput(), patientId }, actor);
    const reviewed = await service.reviewInvoice(
      context,
      draft.id,
      { expectedVersion: draft.version },
      actor,
    );
    const issued = await service.issueInvoice(
      context,
      draft.id,
      { expectedVersion: reviewed.version },
      actor,
    );

    await expect(service.listPatientInvoices(portalContext, patientId)).resolves.toMatchObject([
      {
        id: issued.id,
        status: 'ISSUED',
        transferStatus: null,
      },
    ]);
    await expect(
      service.getPatientInvoice(
        { ...portalContext, tenantId: otherTenantId } as TrustedPatientPortalContext,
        patientId,
        issued.id,
      ),
    ).rejects.toBeInstanceOf(ClinicInvoiceNotFoundError);

    await expect(
      service.submitPatientInvoiceTransfer(
        portalContext,
        patientId,
        issued.id,
        receipt,
        actor,
        'patient-transfer-1',
      ),
    ).resolves.toMatchObject({ status: 'PENDING_REVIEW' });
    const pending = await service.listPatientInvoices(portalContext, patientId);
    expect(pending[0]?.transferStatus).toMatchObject({ status: 'PENDING_REVIEW' });
    expect(pending[0]?.transferStatus).not.toHaveProperty('submittedBy');
    expect(pending[0]?.transferStatus).not.toHaveProperty('receiptSha256');

    const staffTransfers = await service.listInvoiceTransfers(context, { invoiceId: issued.id });
    await service.reviewInvoiceTransfer(
      context,
      staffTransfers[0]!.id,
      { expectedVersion: staffTransfers[0]!.version, reason: 'Receipt checked' },
      'APPROVED',
      actor,
    );
    await expect(service.getInvoice(context, issued.id)).resolves.toMatchObject({
      status: 'ISSUED',
    });
    await expect(
      service.getPatientInvoice(portalContext, patientId, issued.id),
    ).resolves.toMatchObject({
      transferStatus: { status: 'APPROVED', reviewReason: 'Receipt checked' },
    });
  });

  it('links invoices to completed visits and exposes only billing-safe visit references', async () => {
    const storage = new InMemoryClinicFinanceStorage();
    const resolver = new TenantStorageResolverService(new DevelopmentTenantDatabaseRegistry());
    const repository = new ClinicFinanceRepository(storage, resolver);
    const patientId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const encounterId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const encounter = {
      id: encounterId,
      patientId,
      facilityId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      branchId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      status: 'COMPLETED',
      encounterAt: new Date('2026-11-20T10:00:00.000Z'),
    };
    const encounters = {
      findById: vi.fn().mockResolvedValue(encounter),
      list: vi.fn().mockResolvedValue({
        items: [encounter],
        total: 1,
        limit: 100,
        offset: 0,
        hasNext: false,
      }),
    };
    const patients = {
      findByIdForTenant: vi.fn().mockResolvedValue({
        id: patientId,
        patientNumber: 'PT-SYNTHETIC-01',
        firstName: 'Synthetic',
        middleName: null,
        lastName: 'Patient',
        preferredName: null,
        status: 'ACTIVE',
      }),
      list: vi.fn().mockResolvedValue({
        items: [{ id: patientId }],
        total: 1,
      }),
    };
    const staffScopes = { resolveMembershipScope: vi.fn().mockResolvedValue(null) };
    const service = new ClinicFinanceService(
      repository,
      patients as never,
      encounters as never,
      staffScopes as never,
    );
    const context = trustedContext(tenantId);

    const invoice = await service.createInvoice(
      context,
      { ...invoiceInput(), patientId: null, encounterId, taxPolicyId: null },
      actor,
    );
    expect(invoice).toMatchObject({ patientId, encounterId });
    await expect(
      service.createInvoice(
        context,
        {
          ...invoiceInput(),
          patientId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          encounterId,
          taxPolicyId: null,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicFinanceInputError);

    await expect(
      service.listInvoiceEncounters(context, { limit: 100, offset: 0 }),
    ).resolves.toMatchObject({
      total: 1,
      items: [
        {
          encounterId,
          patientId,
          patientNumber: 'PT-SYNTHETIC-01',
          patientName: 'Synthetic Patient',
          status: 'COMPLETED',
        },
      ],
    });
    expect(encounters.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        status: 'COMPLETED',
        accessScope: { unrestricted: true, facilityIds: [], branchIds: [] },
      }),
    );
    expect(
      JSON.stringify(await service.listInvoiceEncounters(context, { limit: 100, offset: 0 })),
    ).not.toContain('clinical');
    await expect(
      service.listInvoiceEncounters(context, {
        search: 'PT-SYNTHETIC-01',
        limit: 1,
        offset: 0,
      }),
    ).resolves.toMatchObject({
      items: [{ encounterId, patientNumber: 'PT-SYNTHETIC-01' }],
    });
    expect(patients.list).toHaveBeenCalledWith(context, {
      search: 'PT-SYNTHETIC-01',
      status: 'ACTIVE',
      limit: 100,
      offset: 0,
    });
    expect(encounters.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ patientIds: [patientId], limit: 1, offset: 0 }),
    );

    staffScopes.resolveMembershipScope.mockResolvedValue({
      facilities: [],
      branches: [{ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }],
    });
    await expect(
      service.createInvoice(
        context,
        { ...invoiceInput(), patientId: null, encounterId, taxPolicyId: null },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicFinanceInputError);
    await expect(service.listInvoices(context, { limit: 50, offset: 0 })).rejects.toBeInstanceOf(
      TenantStorageUnavailableError,
    );
  });

  it('resolves catalog-priced invoice lines on the server and rejects stale price snapshots', async () => {
    const catalogPrice = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      serviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      version: 1,
      effectiveFrom: '2026-11-01',
      unitPriceMinor: 12_500,
      currencyCode: 'SAR',
    };
    const catalog = {
      findById: vi.fn().mockResolvedValue({
        id: catalogPrice.serviceId,
        name: 'Consultation',
      }),
      priceForDate: vi.fn().mockResolvedValue(catalogPrice),
    };
    const service = serviceFixture(catalog);
    const context = trustedContext(tenantId);
    await service.updateSettings(context, settingsInput(), actor);
    const invoice = await service.createInvoice(
      context,
      {
        ...invoiceInput(),
        lines: [
          {
            id: '99999999-9999-4999-8999-999999999999',
            serviceId: catalogPrice.serviceId,
            quantityMilli: 1_000,
          },
        ],
      },
      actor,
    );

    expect(invoice.lines[0]).toMatchObject({
      description: 'Consultation',
      unitPriceMinor: 12_500,
      serviceId: catalogPrice.serviceId,
      catalogPriceId: catalogPrice.id,
      catalogPriceVersion: 1,
    });
    await service.reviewInvoice(context, invoice.id, { expectedVersion: invoice.version }, actor);

    const staleDraft = await service.createInvoice(
      context,
      {
        ...invoiceInput(),
        lines: [
          {
            id: '88888888-8888-4888-8888-888888888888',
            serviceId: catalogPrice.serviceId,
            quantityMilli: 1_000,
          },
        ],
      },
      actor,
    );
    catalog.priceForDate.mockResolvedValue({
      ...catalogPrice,
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      version: 2,
      unitPriceMinor: 13_000,
    });
    await expect(
      service.reviewInvoice(context, staleDraft.id, { expectedVersion: staleDraft.version }, actor),
    ).rejects.toBeInstanceOf(ClinicServicePriceConflictError);

    const unavailable = serviceFixture({
      findById: vi.fn().mockResolvedValue({ id: catalogPrice.serviceId, name: 'Consultation' }),
      priceForDate: vi.fn().mockRejectedValue(new ClinicServicePriceUnavailableError()),
    });
    await unavailable.updateSettings(context, settingsInput(), actor);
    await expect(
      unavailable.createInvoice(
        context,
        {
          ...invoiceInput(),
          lines: [
            {
              id: '77777777-7777-4777-8777-777777777777',
              serviceId: catalogPrice.serviceId,
              quantityMilli: 1_000,
            },
          ],
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicServicePriceUnavailableError);
  });

  it('stores append-only service price versions within each tenant', async () => {
    const storage = new InMemoryClinicFinanceStorage();
    const resolver = new TenantStorageResolverService(new DevelopmentTenantDatabaseRegistry());
    const repository = new ClinicFinanceRepository(storage, resolver);
    const context = trustedContext(tenantId);
    const otherContext = trustedContext(otherTenantId, '66666666-6666-4666-8666-666666666666');
    const serviceId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const first = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      tenantId,
      serviceId,
      version: 1,
      effectiveFrom: '2026-11-01',
      unitPriceMinor: 12_500,
      currencyCode: 'SAR',
      changedAt: new Date('2026-11-01T00:00:00.000Z'),
      changedBy: userId,
    };
    await expect(repository.appendServicePrice(context, first, 0)).resolves.toEqual(first);
    await expect(repository.appendServicePrice(context, { ...first, version: 2 }, 0)).resolves.toBe(
      null,
    );
    const second = {
      ...first,
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      version: 2,
      effectiveFrom: '2026-12-01',
      unitPriceMinor: 13_000,
    };
    await expect(repository.appendServicePrice(context, second, 1)).resolves.toEqual(second);
    await expect(
      repository.listServicePrices(context, { serviceId, limit: 100, offset: 0 }),
    ).resolves.toMatchObject({ total: 2, items: [{ version: 2 }, { version: 1 }] });
    await expect(
      repository.listServicePrices(otherContext, { serviceId, limit: 100, offset: 0 }),
    ).resolves.toMatchObject({ total: 0, items: [] });
  });

  it('records invoice deposits and installments with tenant isolation and balance checks', async () => {
    const service = serviceFixture();
    const context = trustedContext(tenantId);
    const otherContext = trustedContext(otherTenantId, '66666666-6666-4666-8666-666666666666');
    await service.updateSettings(context, settingsInput(), actor);
    const draft = await service.createInvoice(context, invoiceInput(), actor);
    const reviewed = await service.reviewInvoice(
      context,
      draft.id,
      { expectedVersion: draft.version },
      actor,
    );
    const issued = await service.issueInvoice(
      context,
      draft.id,
      { expectedVersion: reviewed.version },
      actor,
    );
    const deposit = await service.recordManualPayment(
      context,
      issued.id,
      {
        expectedVersion: issued.version,
        kind: 'DEPOSIT',
        amountMinor: 2_500,
        receivedOn: '2026-11-10',
        source: 'استلام يدوي',
        reference: 'CASH-01',
      },
      actor,
    );
    expect(deposit).toMatchObject({
      status: 'ISSUED',
      amountPaidMinor: 2_500,
      balanceDueMinor: 10_000,
      manualPayments: [{ kind: 'DEPOSIT', amountMinor: 2_500, reference: 'CASH-01' }],
    });
    expect(deposit.history.at(-1)?.action).toBe('PAYMENT_RECORDED');
    expect(deposit.manualPayments[0]).not.toHaveProperty('recordedBy');
    await expect(
      service.recordManualPayment(
        context,
        issued.id,
        {
          expectedVersion: issued.version,
          kind: 'DEPOSIT',
          amountMinor: 100,
          receivedOn: '2026-11-12',
          source: 'استلام يدوي',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicInvoiceStateConflictError);
    await expect(
      service.recordManualPayment(
        context,
        issued.id,
        {
          expectedVersion: deposit.version,
          kind: 'INSTALLMENT',
          amountMinor: 10_001,
          receivedOn: '2026-11-11',
          source: 'استلام يدوي',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicFinanceInputError);
    const installment = await service.recordManualPayment(
      context,
      issued.id,
      {
        expectedVersion: deposit.version,
        kind: 'INSTALLMENT',
        amountMinor: 10_000,
        receivedOn: '2026-11-11',
        source: 'استلام يدوي',
      },
      actor,
    );
    expect(installment).toMatchObject({ amountPaidMinor: 12_500, balanceDueMinor: 0 });
    await expect(service.getInvoice(otherContext, issued.id)).rejects.toBeInstanceOf(
      ClinicInvoiceNotFoundError,
    );
    expect(installment).not.toHaveProperty('tenantId');
  });

  it('tracks clinic expenses through rejection, correction, approval, and tenant-scoped reads', async () => {
    const service = serviceFixture();
    const context = trustedContext(tenantId);
    const otherContext = trustedContext(otherTenantId, '66666666-6666-4666-8666-666666666666');
    await service.updateSettings(context, settingsInput(), actor);
    const expense = await service.createExpense(
      context,
      {
        expenseDate: '2026-11-12',
        category: 'مستلزمات',
        sourceName: 'مورد تجريبي',
        sourceReference: 'PO-01',
        description: 'مواد مكتبية اصطناعية',
        amountMinor: 4_250,
      },
      actor,
    );
    expect(expense).toMatchObject({
      status: 'PENDING_REVIEW',
      amountMinor: 4_250,
      currencyCode: 'SAR',
      history: [{ action: 'SUBMITTED', version: 1 }],
    });
    expect(expense).not.toHaveProperty('tenantId');
    expect(expense).not.toHaveProperty('createdBy');
    await expect(
      service.listExpenses(otherContext, { limit: 50, offset: 0 }),
    ).resolves.toMatchObject({
      items: [],
      total: 0,
    });

    const rejected = await service.reviewExpense(
      context,
      expense.id,
      { expectedVersion: expense.version, decision: 'REJECTED', reason: 'أرفق المرجع' },
      actor,
    );
    await expect(
      service.updateExpense(
        context,
        expense.id,
        {
          expectedVersion: expense.version,
          expenseDate: '2026-11-12',
          category: 'مستلزمات',
          sourceName: 'مورد تجريبي',
          sourceReference: 'PO-01',
          description: 'مواد مكتبية اصطناعية',
          amountMinor: 4_250,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicExpenseStateConflictError);
    const resubmitted = await service.updateExpense(
      context,
      expense.id,
      {
        expectedVersion: rejected.version,
        expenseDate: '2026-11-12',
        category: 'مستلزمات',
        sourceName: 'مورد تجريبي',
        sourceReference: 'PO-02',
        description: 'مواد مكتبية اصطناعية مع مرجع',
        amountMinor: 4_250,
      },
      actor,
    );
    const approved = await service.reviewExpense(
      context,
      expense.id,
      {
        expectedVersion: resubmitted.version,
        decision: 'APPROVED',
        reason: 'تمت مطابقة المستند',
      },
      actor,
    );
    expect(approved).toMatchObject({
      status: 'APPROVED',
      version: 4,
      history: [
        { action: 'SUBMITTED' },
        { action: 'REJECTED', reason: 'أرفق المرجع' },
        { action: 'RESUBMITTED' },
        { action: 'APPROVED', reason: 'تمت مطابقة المستند' },
      ],
    });
    expect(JSON.stringify(approved)).not.toContain(userId);
  });
});
