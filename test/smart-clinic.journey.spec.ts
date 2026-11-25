import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import type { AppointmentRecord } from '../src/tenant/appointment.model';
import { AppointmentService } from '../src/tenant/appointment.service';
import type { ClinicalWorkOrder } from '../src/tenant/clinical-workflow.model';
import { ClinicalWorkflowService } from '../src/tenant/clinical-workflow.service';
import { ClinicFinanceRepository } from '../src/tenant/clinic-finance.repository';
import { ClinicFinanceService } from '../src/tenant/clinic-finance.service';
import { InMemoryClinicFinanceStorage } from '../src/tenant/tenant-clinic-finance.storage';
import {
  DevelopmentTenantDatabaseRegistry,
  TenantStorageResolverService,
} from '../src/tenant/tenant-storage.resolver';
import type { EncounterRecord } from '../src/tenant/encounter.model';
import { EncounterService } from '../src/tenant/encounter.service';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';

const tenantId = '11111111-1111-4111-8111-111111111111';
const patientId = '22222222-2222-4222-8222-222222222222';
const doctorId = '33333333-3333-4333-8333-333333333333';
const facilityId = '44444444-4444-4444-8444-444444444444';
const staffId = '55555555-5555-4555-8555-555555555555';

const users = {
  reception: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  doctor: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  pharmacist: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  labTech: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  imagingTech: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  financePreparer: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  financeApprover: '99999999-9999-4999-8999-999999999999',
};

const memberships = {
  reception: 'a1111111-1111-4111-8111-111111111111',
  doctor: 'b1111111-1111-4111-8111-111111111111',
  pharmacist: 'c1111111-1111-4111-8111-111111111111',
  labTech: 'd1111111-1111-4111-8111-111111111111',
  imagingTech: 'e1111111-1111-4111-8111-111111111111',
  financePreparer: 'f1111111-1111-4111-8111-111111111111',
  financeApprover: '91111111-1111-4111-8111-111111111111',
};

const grants = new Map<string, Set<string>>([
  [memberships.reception, new Set(['tenant.appointments.create', 'tenant.appointments.read'])],
  [
    memberships.doctor,
    new Set([
      'tenant.appointments.read',
      'tenant.encounters.create',
      'tenant.encounters.read',
      'tenant.encounters.diagnoses.read',
      'tenant.encounters.services.read',
      'tenant.encounters.complete',
      'tenant.prescriptions.create',
      'tenant.prescriptions.sign',
      'tenant.labs.orders.create',
      'tenant.labs.results.read',
      'tenant.imaging.orders.create',
      'tenant.imaging.reports.read',
    ]),
  ],
  [memberships.pharmacist, new Set(['tenant.prescriptions.dispense'])],
  [memberships.labTech, new Set(['tenant.labs.results.write'])],
  [memberships.imagingTech, new Set(['tenant.imaging.reports.write'])],
  [memberships.financePreparer, new Set(['tenant.insurance.manage', 'tenant.insurance.submit'])],
  [memberships.financeApprover, new Set(['tenant.insurance.review'])],
]);

function contextFor(role: keyof typeof users): TrustedTenantContext {
  return {
    tenantId,
    membershipId: memberships[role],
    platformUserId: users[role],
  } as TrustedTenantContext;
}

function actorFor(role: keyof typeof users): AuthenticatedPlatformUser {
  return {
    userId: users[role],
    sessionId: `session-${role}`,
    tokenVersion: 1,
    platformRoleIds: [],
  };
}

describe('Smart Clinic synthetic patient journey', () => {
  it('books a visit, records clinical work by role, and closes the encounter', async () => {
    const appointmentStore = new Map<string, AppointmentRecord>();
    const encounterStore = new Map<string, EncounterRecord>();
    const clinicalWorkStore = new Map<string, ClinicalWorkOrder>();
    const audit = { recordAudit: async () => undefined };
    const authorization = {
      authorize: async (context: TrustedTenantContext, permission: string) => {
        if (!grants.get(context.membershipId)?.has(permission)) {
          throw new ForbiddenException();
        }
      },
    };
    const patients = {
      findById: async () => ({ id: patientId, status: 'ACTIVE' }),
      findByIdForTenant: async () => ({
        patientNumber: 'PT-SYNTHETIC-01',
        status: 'ACTIVE',
      }),
    };
    const doctors = {
      findById: async () => ({ id: doctorId, staffId, operationallyActive: true }),
      hasServiceAssignment: async () => true,
    };
    const facilities = {
      findById: async () => ({ id: facilityId, status: 'ACTIVE' }),
    };
    const branches = { findById: async () => null };
    const staffScopes = {
      resolveMembershipScope: async () => null,
      listFacilities: async () => ({ items: [{ facilityId, facilityStatus: 'ACTIVE' }] }),
      listBranches: async () => ({ items: [] }),
    };
    const schedulingPolicies = {
      effectiveTimeZone: async () => 'Asia/Riyadh',
      effectiveTimeZones: async (_context: TrustedTenantContext, ids: string[]) =>
        new Map(ids.map((id) => [id, 'Asia/Riyadh'])),
      assertBookingAllowed: async () => undefined,
      assertCancellationAllowed: async () => undefined,
      assertReschedulingAllowed: async () => undefined,
    };

    const appointmentRepository = {
      findById: async (_context: TrustedTenantContext, id: string) =>
        appointmentStore.get(id) ?? null,
      list: async () => ({
        items: [...appointmentStore.values()],
        total: appointmentStore.size,
        limit: 50,
        offset: 0,
        hasNext: false,
      }),
      hasProviderOverlap: async () => false,
      update: async (
        _context: TrustedTenantContext,
        id: string,
        version: number,
        patch: Partial<AppointmentRecord>,
      ) => {
        const current = appointmentStore.get(id);
        if (!current || current.version !== version) return null;
        const updated = { ...current, ...patch, version: version + 1 };
        appointmentStore.set(id, updated);
        return updated;
      },
      withSchedulingLocks: async (
        _context: TrustedTenantContext,
        _locks: unknown[],
        operation: (storage: {
          create: (record: AppointmentRecord) => Promise<AppointmentRecord>;
          findById: (id: string) => Promise<AppointmentRecord | null>;
          hasProviderOverlap: () => Promise<boolean>;
          update: (
            id: string,
            version: number,
            patch: Partial<AppointmentRecord>,
          ) => Promise<AppointmentRecord | null>;
        }) => Promise<unknown>,
      ) =>
        operation({
          create: async (record) => {
            appointmentStore.set(record.id, record);
            return record;
          },
          findById: async (id) => appointmentStore.get(id) ?? null,
          hasProviderOverlap: async () => false,
          update: async (id, version, patch) => {
            const current = appointmentStore.get(id);
            if (!current || current.version !== version) return null;
            const updated = { ...current, ...patch, version: version + 1 };
            appointmentStore.set(id, updated);
            return updated;
          },
        }),
    };
    const appointments = new AppointmentService(
      appointmentRepository as never,
      patients as never,
      doctors as never,
      facilities as never,
      branches as never,
      {} as never,
      staffScopes as never,
      schedulingPolicies as never,
      authorization as never,
      audit as never,
    );

    const encounterRepository = {
      create: async (_context: TrustedTenantContext, record: EncounterRecord) => {
        encounterStore.set(record.id, record);
        return record;
      },
      list: async () => ({
        items: [...encounterStore.values()],
        total: encounterStore.size,
        limit: 50,
        offset: 0,
        hasNext: false,
      }),
      findById: async (_context: TrustedTenantContext, id: string) =>
        encounterStore.get(id) ?? null,
      findActiveByAppointment: async (_context: TrustedTenantContext, id: string) =>
        [...encounterStore.values()].find(
          (record) => record.appointmentId === id && record.status === 'DRAFT',
        ) ?? null,
      update: async (
        _context: TrustedTenantContext,
        id: string,
        version: number,
        status: EncounterRecord['status'],
        patch: Partial<EncounterRecord>,
        event: EncounterRecord['history'][number],
      ) => {
        const current = encounterStore.get(id);
        if (!current || current.version !== version || current.status !== status) return null;
        const updated: EncounterRecord = {
          ...current,
          ...patch,
          status: patch.status ?? current.status,
          version: current.version + 1,
          history: [...current.history, event],
        };
        encounterStore.set(id, updated);
        return updated;
      },
      history: async (_context: TrustedTenantContext, id: string) =>
        encounterStore.get(id)?.history ?? [],
    };
    const encounters = new EncounterService(
      encounterRepository as never,
      appointments,
      patients as never,
      doctors as never,
      {} as never,
      facilities as never,
      branches as never,
      staffScopes as never,
      schedulingPolicies as never,
      authorization as never,
      audit as never,
    );
    const clinicalRecords = {
      create: async (_context: TrustedTenantContext, record: ClinicalWorkOrder) => {
        clinicalWorkStore.set(record.id, record);
        return record;
      },
      list: async () => ({
        items: [...clinicalWorkStore.values()],
        total: clinicalWorkStore.size,
        limit: 25,
        offset: 0,
        hasNext: false,
      }),
      findById: async (_context: TrustedTenantContext, id: string) =>
        clinicalWorkStore.get(id) ?? null,
      update: async (
        _context: TrustedTenantContext,
        id: string,
        version: number,
        status: ClinicalWorkOrder['status'],
        patch: Partial<ClinicalWorkOrder>,
        event: ClinicalWorkOrder['history'][number],
      ) => {
        const current = clinicalWorkStore.get(id);
        if (!current || current.version !== version || current.status !== status) return null;
        const updated: ClinicalWorkOrder = {
          ...current,
          ...patch,
          version: current.version + 1,
          history: [...current.history, event],
        };
        clinicalWorkStore.set(id, updated);
        return updated;
      },
    };
    const clinical = new ClinicalWorkflowService(
      clinicalRecords as never,
      encounterRepository as never,
      patients as never,
      authorization as never,
      staffScopes as never,
    );
    const financeStorage = new InMemoryClinicFinanceStorage();
    const financeRepository = new ClinicFinanceRepository(
      financeStorage,
      new TenantStorageResolverService(new DevelopmentTenantDatabaseRegistry()),
    );
    const finance = new ClinicFinanceService(
      financeRepository,
      patients as never,
      encounterRepository as never,
      staffScopes as never,
    );

    const appointment = await appointments.create(
      contextFor('reception'),
      {
        patientId,
        doctorId,
        facilityId,
        startsAt: '2030-01-10T09:00:00.000Z',
        endsAt: '2030-01-10T09:30:00.000Z',
        reason: 'Synthetic annual check',
      },
      actorFor('reception'),
    );
    const encounter = await encounters.createFromAppointment(
      contextFor('doctor'),
      { appointmentId: appointment.id },
      actorFor('doctor'),
    );
    expect(encounter).toMatchObject({
      appointmentId: appointment.id,
      patientId,
      status: 'DRAFT',
    });

    const prescription = await clinical.createPrescription(
      contextFor('doctor'),
      {
        encounterId: encounter.id,
        medicationName: 'Synthetic medication',
        dose: '1 tablet',
        route: 'oral',
        frequency: 'once daily',
        durationDays: 5,
        quantity: 5,
        refills: 0,
      },
      actorFor('doctor'),
    );
    await clinical.signPrescription(contextFor('doctor'), prescription.id, actorFor('doctor'));
    await clinical.dispensePrescription(
      contextFor('pharmacist'),
      prescription.id,
      actorFor('pharmacist'),
    );

    const labOrder = await clinical.createLabOrder(
      contextFor('doctor'),
      {
        encounterId: encounter.id,
        tests: [{ name: 'CBC', specimen: 'Blood' }],
        priority: 'ROUTINE',
      },
      actorFor('doctor'),
    );
    await clinical.recordLabResult(
      contextFor('labTech'),
      labOrder.id,
      { results: [{ testName: 'CBC', value: 'Synthetic result' }] },
      actorFor('labTech'),
    );

    const imagingOrder = await clinical.createImagingOrder(
      contextFor('doctor'),
      {
        encounterId: encounter.id,
        modality: 'XRAY',
        bodyRegion: 'Chest',
        priority: 'ROUTINE',
      },
      actorFor('doctor'),
    );
    await clinical.recordImagingReport(
      contextFor('imagingTech'),
      imagingOrder.id,
      { findings: 'Synthetic finding', impression: 'Synthetic report' },
      actorFor('imagingTech'),
    );

    const insuranceRequest = await clinical.createInsuranceRequest(
      contextFor('financePreparer'),
      {
        encounterId: encounter.id,
        payerName: 'Synthetic payer',
        serviceDescription: 'Synthetic consultation coverage',
      },
      actorFor('financePreparer'),
    );
    await clinical.submitInsuranceRequest(
      contextFor('financePreparer'),
      insuranceRequest.id,
      actorFor('financePreparer'),
    );
    await clinical.reviewInsuranceRequest(
      contextFor('financeApprover'),
      insuranceRequest.id,
      { decision: 'APPROVED', reason: 'Synthetic approval' },
      actorFor('financeApprover'),
    );

    await expect(
      clinical.createPrescription(
        contextFor('reception'),
        {
          encounterId: encounter.id,
          medicationName: 'Unauthorized',
          dose: '1',
          route: 'oral',
          frequency: 'daily',
          durationDays: 1,
          quantity: 1,
          refills: 0,
        },
        actorFor('reception'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      clinical.reviewInsuranceRequest(
        contextFor('financePreparer'),
        insuranceRequest.id,
        { decision: 'APPROVED', reason: 'Not an approver' },
        actorFor('financePreparer'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const completed = await encounters.complete(
      contextFor('doctor'),
      encounter.id,
      { expectedVersion: encounter.version },
      actorFor('doctor'),
    );
    const taxPolicyId = 'f1111111-1111-4111-8111-111111111111';
    await finance.updateSettings(
      contextFor('financePreparer'),
      {
        expectedVersion: 0,
        currencyCode: 'SAR',
        lineRounding: 'HALF_UP',
        customFields: [],
        taxPolicies: [{ id: taxPolicyId, name: 'Synthetic no-tax policy', type: 'NO_TAX' }],
        numberingPolicy: {
          mode: 'SEQUENTIAL',
          prefix: 'SYN-',
          minimumDigits: 3,
          startingNumber: 1,
        },
      },
      actorFor('financePreparer'),
    );
    const invoice = await finance.createInvoice(
      contextFor('financePreparer'),
      {
        encounterId: encounter.id,
        recipientName: 'Synthetic patient',
        invoiceDate: '2030-01-10',
        customFieldValues: {},
        taxPolicyId,
        lines: [
          {
            id: 'f2222222-2222-4222-8222-222222222222',
            description: 'Synthetic consultation',
            quantityMilli: 1_000,
            unitPriceMinor: 12_500,
          },
        ],
      },
      actorFor('financePreparer'),
    );

    expect(appointmentStore.has(appointment.id)).toBe(true);
    expect(encounterStore.get(encounter.id)?.status).toBe('COMPLETED');
    expect(completed.status).toBe('COMPLETED');
    expect(invoice).toMatchObject({
      patientId,
      encounterId: encounter.id,
      status: 'DRAFT',
      currencyCode: 'SAR',
      totals: null,
    });
    expect([...clinicalWorkStore.values()]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: prescription.id, status: 'DISPENSED' }),
        expect.objectContaining({ id: labOrder.id, status: 'RESULTED' }),
        expect.objectContaining({ id: imagingOrder.id, status: 'REPORTED' }),
        expect.objectContaining({ id: insuranceRequest.id, status: 'APPROVED' }),
      ]),
    );
    expect(
      [...clinicalWorkStore.values()].every((order) => order.encounterId === encounter.id),
    ).toBe(true);
    expect(
      [...clinicalWorkStore.values()].every((order) => order.patientNumber === 'PT-SYNTHETIC-01'),
    ).toBe(true);
  });
});
