import { describe, expect, it, vi } from 'vitest';
import { TenantPermissionDeniedError } from '../src/tenant/tenant-authorization.errors';
import { HealthOsService } from '../src/health-os/health-os.service';
import {
  healthOsReportQuerySchema,
  healthOsSearchQuerySchema,
} from '../src/health-os/health-os-reporting.dto';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';

const tenantId = '11111111-1111-4111-8111-111111111111';
const facilityId = '22222222-2222-4222-8222-222222222222';
const branchId = '33333333-3333-4333-8333-333333333333';
const context = {
  tenantId,
  platformUserId: '44444444-4444-4444-8444-444444444444',
  membershipId: '55555555-5555-4555-8555-555555555555',
} as TrustedTenantContext;
const actor = {
  userId: context.platformUserId,
  sessionId: '66666666-6666-4666-8666-666666666666',
  tokenVersion: 1,
  platformRoleIds: [],
};
const query = {
  facilityId,
  branchId,
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
};

function makeService(permissionCodes: string[]) {
  const appointments = {
    effectiveTimeZones: vi.fn().mockResolvedValue({
      items: [{ facilityId, timeZone: 'Asia/Riyadh', status: 'ACTIVE_POLICY' }],
    }),
    list: vi.fn().mockResolvedValue({
      items: [
        { id: 'a1', status: 'SCHEDULED', startsAt: '2026-12-20T08:00:00.000Z' },
        { id: 'a2', status: 'CANCELLED', startsAt: '2026-12-20T09:00:00.000Z' },
      ],
      total: 2,
      hasNext: false,
    }),
    listReceptionQueue: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'a1',
          reception: {
            status: 'WAITING',
            checkedInAt: new Date(Date.now() - 25 * 60_000).toISOString(),
          },
        },
      ],
      total: 1,
      hasNext: false,
    }),
  };
  const finance = {
    listInvoices: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'invoice-1',
          status: 'ISSUED',
          currencyCode: 'SAR',
          totals: { totalMinor: 12_000 },
          amountPaidMinor: 2_000,
          balanceDueMinor: 10_000,
        },
      ],
      total: 1,
      hasNext: false,
    }),
  };
  const inventory = {
    listInventory: vi.fn().mockResolvedValue({
      items: [],
      overview: {
        itemCount: 3,
        totalUnits: 48,
        lowStockBatchCount: 1,
        expiredBatchCount: 0,
        expiringSoonBatchCount: 2,
      },
    }),
  };
  const patients = { list: vi.fn().mockResolvedValue({ items: [], total: 0 }) };
  const tenantAuthorization = {
    getEffectivePermissionCodes: vi.fn().mockResolvedValue(permissionCodes),
  };
  const audit = { recordClinicSensitiveAction: vi.fn().mockResolvedValue(undefined) };
  const service = new HealthOsService(
    undefined,
    undefined,
    appointments as never,
    finance as never,
    inventory as never,
    patients as never,
    tenantAuthorization as never,
    audit as never,
  );
  return { service, appointments, finance, inventory, patients, audit };
}

describe('Health OS reporting', () => {
  it('validates facility-local report ranges and rejects reversed or oversized periods', () => {
    expect(healthOsReportQuerySchema.safeParse(query).success).toBe(true);
    expect(
      healthOsReportQuerySchema.safeParse({
        ...query,
        fromDate: '2026-12-21',
        toDate: '2026-12-20',
      }).success,
    ).toBe(false);
    expect(
      healthOsReportQuerySchema.safeParse({
        ...query,
        fromDate: '2025-12-19',
        toDate: '2026-12-20',
      }).success,
    ).toBe(false);
    expect(healthOsSearchQuerySchema.safeParse({ ...query, query: '  \u0000 ' }).success).toBe(
      false,
    );
  });

  it('returns scoped operational metrics with explicit date and source definitions', async () => {
    const dependencies = makeService([
      'tenant.reports.read',
      'tenant.appointments.read',
      'tenant.finance.read',
      'tenant.inventory.read',
    ]);

    const report = await dependencies.service.getAnalyticsOverview(context, query);

    expect(report.filters).toEqual({
      facilityId,
      branchId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      timeZone: 'Asia/Riyadh',
    });
    expect(report.appointments).toEqual({ total: 2, scheduled: 1, cancelled: 1 });
    expect(report.waiting.currentCount).toBe(1);
    expect(report.waiting.averageMinutes).toBeGreaterThanOrEqual(24);
    expect(report.billing.currencies).toEqual([
      {
        currencyCode: 'SAR',
        issuedCount: 1,
        billedMinor: 12_000,
        paidMinor: 2_000,
        balanceDueMinor: 10_000,
      },
    ]);
    expect(report.inventory).toMatchObject({
      totalUnits: 48,
      lowStockBatchCount: 1,
      expiredBatchCount: 0,
      expiringSoonBatchCount: 2,
    });
    expect(report.definitions.appointments.ar).toContain('الفترة المحلية');
    expect(dependencies.appointments.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        facilityId,
        branchId,
        fromDate: query.fromDate,
        toDate: query.toDate,
      }),
    );
    expect(dependencies.finance.listInvoices).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        facilityId,
        branchId,
        status: 'ISSUED',
        issuedFrom: new Date('2026-12-19T21:00:00.000Z'),
        issuedTo: new Date('2026-12-20T21:00:00.000Z'),
      }),
    );
    expect(dependencies.inventory.listInventory).toHaveBeenCalledWith(context, {
      facilityId,
      branchId,
    });
  });

  it('keeps search results within the caller’s record permissions and omits search text from audit', async () => {
    const dependencies = makeService(['tenant.reports.read', 'tenant.finance.read']);
    const searchText = 'Confidential patient name';
    dependencies.finance.listInvoices.mockResolvedValue({
      items: [
        {
          id: 'invoice-1',
          invoiceNumber: 'INV-100',
          manualInvoiceNumber: null,
          currencyCode: 'SAR',
          status: 'ISSUED',
        },
      ],
      total: 1,
      hasNext: false,
    } as never);

    const result = await dependencies.service.searchClinicRecords(
      context,
      { ...query, query: searchText },
      actor,
    );

    expect(result.results.patients).toEqual([]);
    expect(result.results.appointments).toEqual([]);
    expect(result.results.inventory).toEqual([]);
    expect(result.results.invoices[0]).toMatchObject({ label: 'INV-100', recordType: 'INVOICE' });
    expect(dependencies.patients.list).not.toHaveBeenCalled();
    expect(dependencies.appointments.list).not.toHaveBeenCalled();
    expect(dependencies.inventory.listInventory).not.toHaveBeenCalled();
    const auditInput = dependencies.audit.recordClinicSensitiveAction.mock.calls[0][0];
    expect(auditInput).toMatchObject({
      action: 'SEARCH',
      resourceType: 'REPORT',
      actorUserId: actor.userId,
      subjectTenantId: tenantId,
      facilityId,
      branchId,
      resultCount: 1,
    });
    expect(JSON.stringify(auditInput)).not.toContain(searchText);
  });

  it('denies report reads when the caller lacks the report permission', async () => {
    const dependencies = makeService(['tenant.appointments.read']);
    await expect(dependencies.service.getAnalyticsOverview(context, query)).rejects.toBeInstanceOf(
      TenantPermissionDeniedError,
    );
    expect(dependencies.appointments.effectiveTimeZones).not.toHaveBeenCalled();
  });
});
