import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import {
  ClinicalWorkScopeForbiddenError,
  ClinicalWorkStateConflictError,
} from '../src/tenant/clinical-workflow.errors';
import type { ClinicalWorkOrder } from '../src/tenant/clinical-workflow.model';
import type { ClinicalWorkRepository } from '../src/tenant/clinical-workflow.repository';
import type { EncounterRepository } from '../src/tenant/encounter.repository';
import type { TenantAuthorizationService } from '../src/tenant/tenant-authorization.service';
import type { TenantStaffScopeService } from '../src/tenant/tenant-staff-scope.service';
import { ClinicalWorkflowService } from '../src/tenant/clinical-workflow.service';

const tenantId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const membershipId = '33333333-3333-4333-8333-333333333333';
const encounterId = '44444444-4444-4444-8444-444444444444';
const facilityId = '55555555-5555-4555-8555-555555555555';
const context = {
  tenantId,
  membershipId,
  platformUserId: actorId,
} as unknown as TrustedTenantContext;
const actor: AuthenticatedPlatformUser = {
  userId: actorId,
  sessionId: '66666666-6666-4666-8666-666666666666',
  tokenVersion: 1,
  platformRoleIds: [],
};
const now = new Date('2026-11-21T08:00:00.000Z');
const encounter = {
  id: encounterId,
  patientId: '77777777-7777-4777-8777-777777777777',
  doctorId: '88888888-8888-4888-8888-888888888888',
  facilityId,
  branchId: null,
  status: 'DRAFT' as const,
};

function clinicalOrder(overrides: Partial<ClinicalWorkOrder> = {}): ClinicalWorkOrder {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    kind: 'LAB',
    patientId: encounter.patientId,
    patientNumber: 'PT-1001',
    encounterId,
    doctorId: encounter.doctorId,
    facilityId,
    branchId: null,
    status: 'ORDERED',
    details: { tests: [{ name: 'CBC', specimen: 'Blood' }], priority: 'ROUTINE' },
    labResult: null,
    imagingReport: null,
    insuranceDecision: null,
    signedAt: null,
    signedBy: null,
    dispensedAt: null,
    dispensedBy: null,
    submittedAt: null,
    submittedBy: null,
    cancelledAt: null,
    cancelledBy: null,
    cancellationReason: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: actorId,
    updatedBy: actorId,
    history: [],
    ...overrides,
  };
}

describe('ClinicalWorkflowService', () => {
  const records = {
    create: vi.fn(),
    list: vi.fn(),
    findById: vi.fn(),
    update: vi.fn(),
  };
  const encounters = { findById: vi.fn(), list: vi.fn() };
  const patients = { findByIdForTenant: vi.fn() };
  const authorization = { authorize: vi.fn() };
  const staffScopes = { resolveMembershipScope: vi.fn() };
  let service: ClinicalWorkflowService;

  beforeEach(() => {
    vi.clearAllMocks();
    records.create.mockImplementation(async (_context, record) => record);
    records.list.mockResolvedValue({
      items: [],
      total: 0,
      limit: 25,
      offset: 0,
      hasNext: false,
    });
    records.findById.mockResolvedValue(clinicalOrder());
    records.update.mockImplementation(async (_context, id, version, _status, patch, event) => ({
      ...clinicalOrder({ id, version: version + 1 }),
      ...patch,
      history: [event],
    }));
    encounters.findById.mockResolvedValue(encounter);
    encounters.list.mockResolvedValue({
      items: [{ ...encounter, encounterAt: now }],
      total: 1,
      limit: 25,
      offset: 0,
      hasNext: false,
    });
    patients.findByIdForTenant.mockResolvedValue({
      patientNumber: 'PT-1001',
      status: 'ACTIVE',
    });
    authorization.authorize.mockResolvedValue(undefined);
    staffScopes.resolveMembershipScope.mockResolvedValue(null);
    service = new ClinicalWorkflowService(
      records as unknown as ClinicalWorkRepository,
      encounters as unknown as EncounterRepository,
      patients as never,
      authorization as unknown as TenantAuthorizationService,
      staffScopes as unknown as TenantStaffScopeService,
    );
  });

  it('creates orders from trusted encounter references, not caller-supplied patient data', async () => {
    const result = await service.createPrescription(
      context,
      {
        encounterId,
        medicationName: 'Example medication',
        strength: '10 mg',
        dose: '1 tablet',
        route: 'oral',
        frequency: 'once daily',
        durationDays: 7,
        quantity: 7,
        refills: 0,
        instructions: 'Take with water',
      },
      actor,
    );

    expect(result.kind).toBe('PRESCRIPTION');
    expect(result.patientId).toBe(encounter.patientId);
    expect(result.patientNumber).toBe('PT-1001');
    expect(result.doctorId).toBe(encounter.doctorId);
    expect(result.facilityId).toBe(facilityId);
    expect(result.status).toBe('DRAFT');
    expect(records.create).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        patientId: encounter.patientId,
        encounterId,
        kind: 'PRESCRIPTION',
        createdBy: actorId,
      }),
    );
    expect(authorization.authorize).toHaveBeenCalledWith(context, 'tenant.prescriptions.create');
  });

  it('blocks order creation outside the membership facility scope', async () => {
    staffScopes.resolveMembershipScope.mockResolvedValueOnce({
      facilities: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }],
      branches: [],
    });

    await expect(
      service.createLabOrder(
        context,
        { encounterId, tests: [{ name: 'CBC' }], priority: 'ROUTINE' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ClinicalWorkScopeForbiddenError);
    expect(records.create).not.toHaveBeenCalled();
  });

  it('records results once and keeps result content out of the audit history', async () => {
    const order = clinicalOrder();
    records.findById.mockResolvedValueOnce(order);

    const result = await service.recordLabResult(
      context,
      order.id,
      { results: [{ testName: 'CBC', value: '5.2', unit: 'x10^9/L' }] },
      actor,
    );

    expect(result.status).toBe('RESULTED');
    expect(result.labResult?.results[0]?.value).toBe('5.2');
    expect(records.update).toHaveBeenCalledWith(
      context,
      order.id,
      order.version,
      'ORDERED',
      expect.objectContaining({ status: 'RESULTED' }),
      expect.objectContaining({
        action: 'RESULT_RECORDED',
        changedFields: ['labResult', 'status'],
      }),
    );
    const history = records.update.mock.calls[0]?.[5] as { changedFields: string[] };
    expect(JSON.stringify(history)).not.toContain('5.2');
  });

  it('requires the finance review permission before deciding an insurance request', async () => {
    authorization.authorize.mockImplementation(async (_context, permission) => {
      if (permission === 'tenant.insurance.review') throw new Error('denied');
    });

    await expect(
      service.reviewInsuranceRequest(
        context,
        clinicalOrder({ kind: 'INSURANCE' }).id,
        { decision: 'APPROVED', reason: 'Documents reviewed' },
        actor,
      ),
    ).rejects.toThrow('denied');
    expect(records.findById).not.toHaveBeenCalled();
  });

  it('lets insurance preparers select only minimal open encounter references', async () => {
    staffScopes.resolveMembershipScope.mockResolvedValueOnce({
      facilities: [{ id: facilityId }],
      branches: [],
    });

    const result = await service.listEligibleInsuranceEncounters(context, {
      limit: 25,
      offset: 0,
    });

    expect(authorization.authorize).toHaveBeenCalledWith(context, 'tenant.insurance.manage');
    expect(authorization.authorize).not.toHaveBeenCalledWith(context, 'tenant.encounters.read');
    expect(result.items[0]).toEqual({
      id: encounterId,
      patientId: encounter.patientId,
      patientNumber: 'PT-1001',
      doctorId: encounter.doctorId,
      facilityId,
      branchId: null,
      encounterAt: now,
      status: 'DRAFT',
    });
    expect(result.items[0]).not.toHaveProperty('clinical');
    expect(encounters.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        status: 'DRAFT',
        accessScope: {
          unrestricted: false,
          facilityIds: [facilityId],
          branchIds: [],
        },
      }),
    );
  });

  it('uses optimistic status and version checks to prevent duplicate transitions', async () => {
    const order = clinicalOrder({ kind: 'PRESCRIPTION', status: 'DRAFT' });
    records.findById.mockResolvedValueOnce(order);
    records.update.mockResolvedValueOnce(null);

    await expect(service.signPrescription(context, order.id, actor)).rejects.toBeInstanceOf(
      ClinicalWorkStateConflictError,
    );
  });

  it('filters listed records to the membership facility and omits laboratory result values', async () => {
    const order = clinicalOrder({
      labResult: {
        results: [{ testName: 'CBC', value: '5.2', unit: null, referenceRange: null }],
        recordedAt: now,
        recordedBy: actorId,
      },
    });
    staffScopes.resolveMembershipScope.mockResolvedValueOnce({
      facilities: [{ id: facilityId }],
      branches: [],
    });
    records.list.mockResolvedValueOnce({
      items: [order],
      total: 1,
      limit: 25,
      offset: 0,
      hasNext: false,
    });

    const result = await service.list(context, 'LAB', { limit: 25, offset: 0 });

    expect(result.items[0]?.labResult).toBeNull();
    expect(records.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        kind: 'LAB',
        accessScope: {
          unrestricted: false,
          facilityIds: [facilityId],
          branchIds: [],
        },
      }),
    );
  });
});
