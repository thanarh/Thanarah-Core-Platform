import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import {
  TreatmentPlanConflictError,
  TreatmentPlanReferenceError,
} from '../src/tenant/treatment-plan.errors';
import type { TreatmentPlan } from '../src/tenant/treatment-plan.model';
import type { TreatmentPlanRepository } from '../src/tenant/treatment-plan.repository';
import { TreatmentPlanService } from '../src/tenant/treatment-plan.service';
import type { EncounterRepository } from '../src/tenant/encounter.repository';
import type { PatientRepository } from '../src/tenant/patient.repository';
import type { TenantAuthorizationService } from '../src/tenant/tenant-authorization.service';
import type { TenantStaffScopeService } from '../src/tenant/tenant-staff-scope.service';
import type { ServiceCatalogService } from '../src/tenant/service-catalog.service';
import type { ClinicFinanceService } from '../src/tenant/clinic-finance.service';

const tenantId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const patientId = '33333333-3333-4333-8333-333333333333';
const encounterId = '44444444-4444-4444-8444-444444444444';
const facilityId = '55555555-5555-4555-8555-555555555555';
const serviceOneId = '66666666-6666-4666-8666-666666666666';
const serviceTwoId = '77777777-7777-4777-8777-777777777777';
const invoiceId = '88888888-8888-4888-8888-888888888888';
const serviceRecordOneId = '99999999-9999-4999-8999-999999999999';
const serviceRecordTwoId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const context = {
  tenantId,
  membershipId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  platformUserId: actorId,
} as unknown as TrustedTenantContext;
const actor: AuthenticatedPlatformUser = {
  userId: actorId,
  sessionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  tokenVersion: 1,
  platformRoleIds: [],
};
const encounter = {
  id: encounterId,
  patientId,
  doctorId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  facilityId,
  branchId: null,
  status: 'DRAFT',
  serviceRecords: [
    { id: serviceRecordOneId, serviceId: serviceOneId, serviceName: 'Consultation' },
    { id: serviceRecordTwoId, serviceId: serviceTwoId, serviceName: 'Review' },
  ],
};
const services = new Map([
  [serviceOneId, { id: serviceOneId, code: 'CONSULT', name: 'Consultation', status: 'ACTIVE' }],
  [serviceTwoId, { id: serviceTwoId, code: 'REVIEW', name: 'Review', status: 'ACTIVE' }],
]);

describe('TreatmentPlanService', () => {
  const authorization = {
    authorize: vi.fn(),
    getGrantedPermissionCodes: vi.fn(),
  };
  const staffScopes = { resolveMembershipScope: vi.fn() };
  const encounters = { findById: vi.fn() };
  const patients = { findByIdForTenant: vi.fn() };
  const catalog = { findById: vi.fn() };
  const finance = { getInvoice: vi.fn() };
  let records: TreatmentPlanRepository & { values: Map<string, TreatmentPlan> };
  let service: TreatmentPlanService;

  beforeEach(() => {
    vi.clearAllMocks();
    records = {
      values: new Map(),
      create: vi.fn(async (_context, plan) => {
        records.values.set(plan.id, structuredClone(plan));
        return structuredClone(plan);
      }),
      list: vi.fn(),
      findById: vi.fn(async (_context, id) => {
        const plan = records.values.get(id);
        return plan ? structuredClone(plan) : null;
      }),
      update: vi.fn(async (_context, id, version, plan) => {
        const current = records.values.get(id);
        if (!current || current.version !== version) return null;
        records.values.set(id, structuredClone(plan));
        return structuredClone(plan);
      }),
    } as unknown as TreatmentPlanRepository & { values: Map<string, TreatmentPlan> };
    encounters.findById.mockResolvedValue(encounter);
    patients.findByIdForTenant.mockResolvedValue({ patientNumber: 'PT-2001', status: 'ACTIVE' });
    catalog.findById.mockImplementation(async (_context, id) => services.get(id));
    finance.getInvoice.mockResolvedValue({
      id: invoiceId,
      patientId,
      encounterId,
      status: 'ISSUED',
      lines: [{ serviceId: serviceOneId }, { serviceId: serviceTwoId }],
    });
    authorization.authorize.mockResolvedValue(undefined);
    authorization.getGrantedPermissionCodes.mockImplementation(
      async (_context, permissions) => permissions,
    );
    staffScopes.resolveMembershipScope.mockResolvedValue(null);
    service = new TreatmentPlanService(
      records,
      encounters as unknown as EncounterRepository,
      patients as unknown as PatientRepository,
      catalog as unknown as ServiceCatalogService,
      finance as unknown as ClinicFinanceService,
      authorization as unknown as TenantAuthorizationService,
      staffScopes as unknown as TenantStaffScopeService,
    );
  });

  async function createPlan(): Promise<TreatmentPlan> {
    return service.create(
      context,
      {
        encounterId,
        title: 'Two-stage care',
        phases: [
          { serviceId: serviceOneId, plannedFor: '2026-12-22', approvalRequired: true },
          { serviceId: serviceTwoId, plannedFor: '2026-12-29', approvalRequired: false },
        ],
      },
      actor,
    );
  }

  it('creates from trusted visit data and enforces approval before a stage starts', async () => {
    const plan = await createPlan();
    expect(plan).toMatchObject({
      patientId,
      patientNumber: 'PT-2001',
      encounterId,
      doctorId: encounter.doctorId,
      facilityId,
      status: 'DRAFT',
      version: 1,
    });
    expect(plan.phases[0]).toMatchObject({
      serviceId: serviceOneId,
      serviceName: 'Consultation',
      status: 'PLANNED',
      approvalStatus: 'PENDING',
    });
    expect(finance.getInvoice).not.toHaveBeenCalled();
    expect(encounters.findById).toHaveBeenCalledWith(context, encounterId);

    await expect(
      service.transitionPhase(
        context,
        plan.id,
        plan.phases[0]!.id,
        {
          expectedVersion: 1,
          action: 'START',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(TreatmentPlanConflictError);

    const approved = await service.transitionPhase(
      context,
      plan.id,
      plan.phases[0]!.id,
      { expectedVersion: 1, action: 'APPROVE' },
      actor,
    );
    expect(approved.phases[0]).toMatchObject({
      status: 'APPROVED',
      approvalStatus: 'APPROVED',
      approvedBy: actorId,
    });
    expect(approved.history.at(-1)).toMatchObject({
      action: 'PHASE_APPROVED',
      fromVersion: 1,
      toVersion: 2,
      changedFields: ['status', 'approvalStatus'],
    });

    const started = await service.transitionPhase(
      context,
      plan.id,
      plan.phases[0]!.id,
      { expectedVersion: 2, action: 'START' },
      actor,
    );
    const firstDone = await service.transitionPhase(
      context,
      plan.id,
      plan.phases[0]!.id,
      { expectedVersion: 3, action: 'COMPLETE' },
      actor,
    );
    expect(started.phases[0]?.status).toBe('IN_PROGRESS');
    expect(firstDone.status).toBe('ACTIVE');

    const secondStarted = await service.transitionPhase(
      context,
      plan.id,
      plan.phases[1]!.id,
      { expectedVersion: 4, action: 'START' },
      actor,
    );
    const allDone = await service.transitionPhase(
      context,
      plan.id,
      plan.phases[1]!.id,
      { expectedVersion: 5, action: 'COMPLETE' },
      actor,
    );
    expect(secondStarted.phases[1]?.status).toBe('IN_PROGRESS');
    expect(allDone.status).toBe('COMPLETED');
    expect(allDone.version).toBe(6);
  });

  it('links existing encounter services and matching invoices without creating duplicates', async () => {
    const plan = await createPlan();
    const phaseOne = plan.phases[0]!;
    const linked = await service.updatePhase(
      context,
      plan.id,
      phaseOne.id,
      {
        expectedVersion: 1,
        encounterId,
        encounterServiceId: serviceRecordOneId,
        invoiceIds: [invoiceId],
      },
      actor,
    );
    expect(linked.phases[0]).toMatchObject({
      encounterId,
      encounterServiceId: serviceRecordOneId,
      invoiceIds: [invoiceId],
    });
    expect(finance.getInvoice).toHaveBeenCalledWith(context, invoiceId);

    await expect(
      service.updatePhase(
        context,
        plan.id,
        plan.phases[1]!.id,
        {
          expectedVersion: 2,
          encounterId,
          encounterServiceId: serviceRecordTwoId,
          invoiceIds: [invoiceId],
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(TreatmentPlanReferenceError);
  });

  it('hides invoice identifiers from readers without finance permission', async () => {
    const plan = await createPlan();
    const linked = await service.updatePhase(
      context,
      plan.id,
      plan.phases[0]!.id,
      { expectedVersion: 1, encounterId, invoiceIds: [invoiceId] },
      actor,
    );
    records.list = vi.fn().mockResolvedValue({
      items: [records.values.get(plan.id)!],
      total: 1,
      limit: 50,
      offset: 0,
      hasNext: false,
    });
    authorization.getGrantedPermissionCodes.mockResolvedValue([]);
    const result = await service.list(context, { limit: 50, offset: 0 });

    expect(linked.phases[0]?.invoiceIds).toEqual([invoiceId]);
    expect(result.items[0]?.phases[0]).toMatchObject({
      invoiceIds: [],
      invoiceCount: 1,
    });
  });
});
