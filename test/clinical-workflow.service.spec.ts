import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import {
  ClinicalWorkScopeForbiddenError,
  ClinicalWorkStateConflictError,
} from '../src/tenant/clinical-workflow.errors';
import { TenantPermissionDeniedError } from '../src/tenant/tenant-authorization.errors';
import type { ClinicalWorkOrder } from '../src/tenant/clinical-workflow.model';
import type { ClinicalWorkRepository } from '../src/tenant/clinical-workflow.repository';
import type { EncounterRepository } from '../src/tenant/encounter.repository';
import type { TenantAuthorizationService } from '../src/tenant/tenant-authorization.service';
import type { TenantStaffScopeService } from '../src/tenant/tenant-staff-scope.service';
import { ClinicalWorkflowService } from '../src/tenant/clinical-workflow.service';
import { InMemoryClinicalWorkStorage } from '../src/tenant/in-memory-clinical-workflow.storage';
import type { TenantStorageRoute } from '../src/tenant/tenant-storage.contract';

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
  const authorization = {
    authorize: vi.fn(),
    getGrantedPermissionCodes: vi.fn(),
  };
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
    authorization.getGrantedPermissionCodes.mockImplementation(
      async (_context, permissionCodes) => permissionCodes,
    );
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

  it('aggregates only permitted patient orders and returns allowlisted fields in assigned scope', async () => {
    const prescription = clinicalOrder({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      kind: 'PRESCRIPTION',
      status: 'SIGNED',
      details: {
        medicationName: 'Example medication',
        strength: '10 mg',
        dose: 'One tablet',
        route: 'Oral',
        frequency: 'Daily',
        durationDays: 7,
        quantity: 7,
        refills: 0,
        instructions: 'Take with water',
      },
      cancellationReason: 'private cancellation reason',
      history: [
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          action: 'SIGNED',
          actorUserId: actorId,
          occurredAt: now,
          fromVersion: 1,
          toVersion: 2,
          changedFields: ['status'],
        },
      ],
    });
    const imaging = clinicalOrder({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      kind: 'IMAGING',
      status: 'REPORTED',
      details: {
        modality: 'XRAY',
        bodyRegion: 'Chest',
        priority: 'ROUTINE',
        indication: 'private indication',
      },
      imagingReport: {
        findings: 'private findings',
        impression: 'private impression',
        reportedAt: now,
        reportedBy: actorId,
      },
    });
    authorization.getGrantedPermissionCodes.mockImplementation(
      async (_context, permissionCodes) =>
        permissionCodes.filter(
          (permission) =>
            permission !== 'tenant.labs.orders.read' && permission !== 'tenant.insurance.read',
        ),
    );
    staffScopes.resolveMembershipScope.mockResolvedValue({
      facilities: [{ id: facilityId }],
      branches: [],
    });
    records.list.mockImplementation(async (_context, filter) => ({
      items: filter.kind === 'PRESCRIPTION' ? [prescription] : [imaging],
      total: 1,
      limit: filter.limit,
      offset: filter.offset,
      hasNext: false,
    }));

    const result = await service.listPatientOrders(context, encounter.patientId, {
      limit: 100,
      offset: 0,
    });

    expect(result).toMatchObject({
      prescriptions: {
        authorized: true,
        items: [
          {
            id: prescription.id,
            encounterId,
            facilityId,
            branchId: null,
            status: 'SIGNED',
            medication: {
              medicationName: 'Example medication',
              strength: '10 mg',
              dose: 'One tablet',
            },
          },
        ],
      },
      laboratory: { authorized: false, items: [], total: 0 },
      imaging: {
        authorized: true,
        items: [{ id: imaging.id, modality: 'XRAY', bodyRegion: 'Chest', status: 'REPORTED' }],
      },
      insurance: { authorized: false, items: [], total: 0 },
    });
    expect(JSON.stringify(result)).not.toContain('private cancellation reason');
    expect(JSON.stringify(result)).not.toContain('private indication');
    expect(result.imaging.reportsAuthorized).toBe(true);
    expect(result.imaging.items[0]).toMatchObject({
      imagingReport: {
        findings: 'private findings',
        impression: 'private impression',
        reportedAt: now,
      },
    });
    expect(JSON.stringify(result)).not.toContain('reportedBy');
    expect(JSON.stringify(result)).not.toContain(actorId);
    expect(records.list).toHaveBeenCalledTimes(2);
    expect(records.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        patientId: encounter.patientId,
        accessScope: { unrestricted: false, facilityIds: [facilityId], branchIds: [] },
      }),
    );
    expect(records.list.mock.calls.map(([, filter]) => filter.kind)).toEqual([
      'PRESCRIPTION',
      'IMAGING',
    ]);
  });

  it('never leaks laboratory result values and skips all queries when no order permissions exist', async () => {
    const labOrder = clinicalOrder({
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      kind: 'LAB',
      status: 'RESULTED',
      labResult: {
        results: [
          {
            testName: 'Glucose',
            value: '999-secret-lab-value',
            unit: 'mg/dL',
            referenceRange: '70-99',
          },
        ],
        recordedAt: now,
        recordedBy: actorId,
      },
    });
    authorization.getGrantedPermissionCodes.mockImplementation(
      async (_context, permissionCodes) =>
        permissionCodes.filter(
          (permission) =>
            permission !== 'tenant.prescriptions.read' &&
            permission !== 'tenant.imaging.orders.read' &&
            permission !== 'tenant.labs.results.read' &&
            permission !== 'tenant.insurance.read',
        ),
    );
    records.list.mockResolvedValueOnce({
      items: [labOrder],
      total: 1,
      limit: 25,
      offset: 0,
      hasNext: false,
    });

    const labOnlyResult = await service.listPatientOrders(context, encounter.patientId, {
      limit: 25,
      offset: 0,
    });

    expect(labOnlyResult.laboratory.authorized).toBe(true);
    expect(labOnlyResult.laboratory.resultsAuthorized).toBe(false);
    expect(labOnlyResult.laboratory.items[0]).toMatchObject({
      id: labOrder.id,
      status: 'RESULTED',
      tests: [{ name: 'CBC', specimen: 'Blood' }],
      priority: 'ROUTINE',
    });
    expect(JSON.stringify(labOnlyResult)).not.toContain('999-secret-lab-value');
    expect(labOnlyResult.prescriptions).toMatchObject({ authorized: false, items: [], total: 0 });
    expect(labOnlyResult.imaging).toMatchObject({ authorized: false, items: [], total: 0 });
    expect(labOnlyResult.insurance).toMatchObject({ authorized: false, items: [], total: 0 });

    records.list.mockClear();
    authorization.getGrantedPermissionCodes.mockResolvedValue([]);
    authorization.authorize.mockImplementation(async (_context, permission) => {
      if (permission !== 'tenant.patients.read') throw new TenantPermissionDeniedError();
    });

    const noneResult = await service.listPatientOrders(context, encounter.patientId, {
      limit: 25,
      offset: 0,
    });

    expect(noneResult.prescriptions.authorized).toBe(false);
    expect(noneResult.laboratory.authorized).toBe(false);
    expect(noneResult.imaging.authorized).toBe(false);
    expect(noneResult.insurance.authorized).toBe(false);
    expect(records.list).not.toHaveBeenCalled();
  });

  it('returns patient insurance request statuses only with tenant.insurance.read and omits internal notes', async () => {
    const insurance = clinicalOrder({
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      kind: 'INSURANCE',
      status: 'APPROVED',
      details: {
        payerName: 'Synthetic Payer',
        serviceDescription: 'Synthetic outpatient procedure',
        requestNotes: 'private internal request note',
      },
      submittedAt: now,
      submittedBy: actorId,
      insuranceDecision: {
        decision: 'APPROVED',
        reason: 'Policy covers service',
        decidedAt: now,
        decidedBy: actorId,
      },
      cancellationReason: 'private cancellation note',
    });
    authorization.getGrantedPermissionCodes.mockResolvedValueOnce(['tenant.insurance.read']);
    records.list.mockResolvedValueOnce({
      items: [insurance],
      total: 1,
      limit: 25,
      offset: 0,
      hasNext: false,
    });

    const result = await service.listPatientOrders(context, encounter.patientId, {
      limit: 25,
      offset: 0,
    });

    expect(result.insurance).toMatchObject({
      authorized: true,
      total: 1,
      items: [
        {
          id: insurance.id,
          encounterId,
          status: 'APPROVED',
          payerName: 'Synthetic Payer',
          serviceDescription: 'Synthetic outpatient procedure',
          submittedAt: now,
          insuranceDecision: {
            decision: 'APPROVED',
            reason: 'Policy covers service',
            decidedAt: now,
          },
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain('private internal request note');
    expect(JSON.stringify(result)).not.toContain('private cancellation note');
    expect(JSON.stringify(result)).not.toContain('decidedBy');
    expect(JSON.stringify(result)).not.toContain('submittedBy');
    expect(JSON.stringify(result)).not.toContain(actorId);
    expect(records.list).toHaveBeenCalledTimes(1);
    expect(records.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        kind: 'INSURANCE',
        patientId: encounter.patientId,
      }),
    );
  });

  it('includes laboratory values only with the dedicated results permission', async () => {
    const labOrder = clinicalOrder({
      kind: 'LAB',
      status: 'RESULTED',
      labResult: {
        results: [
          {
            testName: 'Glucose',
            value: '95',
            unit: 'mg/dL',
            referenceRange: '70-99',
          },
        ],
        recordedAt: now,
        recordedBy: actorId,
      },
    });
    authorization.getGrantedPermissionCodes.mockImplementation(
      async (_context, permissionCodes) =>
        permissionCodes.filter(
          (permission) =>
            permission !== 'tenant.prescriptions.read' &&
            permission !== 'tenant.imaging.orders.read' &&
            permission !== 'tenant.imaging.reports.read',
        ),
    );
    records.list.mockImplementation(async (_context, filter) => ({
      items: filter.kind === 'LAB' ? [labOrder] : [],
      total: filter.kind === 'LAB' ? 1 : 0,
      limit: filter.limit,
      offset: filter.offset,
      hasNext: false,
    }));

    const result = await service.listPatientOrders(context, encounter.patientId, {
      limit: 25,
      offset: 0,
    });

    expect(result.laboratory.resultsAuthorized).toBe(true);
    expect(result.laboratory.items[0]).toMatchObject({
      labResult: {
        results: [
          {
            testName: 'Glucose',
            value: '95',
            unit: 'mg/dL',
            referenceRange: '70-99',
          },
        ],
        recordedAt: now,
      },
    });
    expect(JSON.stringify(result)).not.toContain('recordedBy');
    expect(JSON.stringify(result)).not.toContain(actorId);
  });

  it('rejects listPatientOrders when tenant.patients.read is denied', async () => {
    authorization.authorize.mockRejectedValueOnce(new TenantPermissionDeniedError());

    await expect(
      service.listPatientOrders(context, encounter.patientId, { limit: 25, offset: 0 }),
    ).rejects.toBeInstanceOf(TenantPermissionDeniedError);
    expect(records.list).not.toHaveBeenCalled();
  });

  it('isolates in-memory clinical orders by patientId, tenantId, and facility scope', async () => {
    const storage = new InMemoryClinicalWorkStorage();
    const route = { placements: [] } as unknown as TenantStorageRoute;
    const otherPatientId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const otherTenantContext = {
      tenantId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      membershipId,
      platformUserId: actorId,
    } as unknown as TrustedTenantContext;

    await storage.create(
      context,
      route,
      clinicalOrder({
        id: '10000000-0000-4000-8000-000000000001',
        patientId: encounter.patientId,
        facilityId,
      }),
    );
    await storage.create(
      context,
      route,
      clinicalOrder({
        id: '10000000-0000-4000-8000-000000000002',
        patientId: otherPatientId,
        facilityId,
      }),
    );
    await storage.create(
      otherTenantContext,
      route,
      clinicalOrder({
        id: '10000000-0000-4000-8000-000000000003',
        patientId: encounter.patientId,
        facilityId,
      }),
    );

    const listed = await storage.list(context, route, {
      kind: 'LAB',
      patientId: encounter.patientId.toUpperCase(),
      accessScope: { unrestricted: false, facilityIds: [facilityId], branchIds: [] },
      limit: 25,
      offset: 0,
    });

    expect(listed.total).toBe(1);
    expect(listed.items.map((item) => item.id)).toEqual(['10000000-0000-4000-8000-000000000001']);
    expect(listed.items[0]?.patientId).toBe(encounter.patientId);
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
    const history = records.update.mock.calls[0]?.[5] as {
      changedFields: string[];
      labResult?: unknown;
      results?: unknown;
    };
    expect(history.changedFields).toEqual(['labResult', 'status']);
    expect(history).not.toHaveProperty('labResult');
    expect(history).not.toHaveProperty('results');
    expect(JSON.stringify(history)).not.toContain('"value":"5.2"');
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
