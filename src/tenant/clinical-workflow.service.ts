import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantAuthorizationService } from './tenant-authorization.service';
import { TenantStaffScopeService } from './tenant-staff-scope.service';
import type {
  CancelClinicalWorkInput,
  CreateImagingOrderInput,
  CreateInsuranceRequestInput,
  CreateLabOrderInput,
  CreatePrescriptionInput,
  ListClinicalWorkQuery,
  ListPatientClinicalOrdersQuery,
  RecordImagingReportInput,
  RecordLabResultInput,
  ReviewInsuranceRequestInput,
} from './clinical-workflow.dto';
import { clinicalWorkIdSchema } from './clinical-workflow.dto';
import {
  ClinicalWorkInputValidationError,
  ClinicalWorkNotFoundError,
  ClinicalWorkScopeForbiddenError,
  ClinicalWorkStateConflictError,
} from './clinical-workflow.errors';
import type { EncounterRecord } from './encounter.model';
import type {
  ClinicalWorkAccessScope,
  ClinicalWorkHistoryAction,
  ClinicalWorkHistoryEvent,
  ClinicalWorkKind,
  ClinicalWorkListResult,
  ClinicalWorkOrder,
  ClinicalWorkStatus,
} from './clinical-workflow.model';
import type { ClinicalWorkRepository } from './clinical-workflow.repository';
import { CLINICAL_WORK_REPOSITORY } from './clinical-workflow.storage';
import type { EncounterRepository } from './encounter.repository';
import { ENCOUNTER_REPOSITORY } from './tenant-encounter.storage';
import type { PatientRepository } from './patient.repository';
import { PATIENT_REPOSITORY } from './patient.repository';

@Injectable()
export class ClinicalWorkflowService {
  constructor(
    @Inject(CLINICAL_WORK_REPOSITORY)
    private readonly records: ClinicalWorkRepository,
    @Inject(ENCOUNTER_REPOSITORY)
    private readonly encounters: EncounterRepository,
    @Inject(PATIENT_REPOSITORY)
    private readonly patients: PatientRepository,
    private readonly authorization: TenantAuthorizationService,
    private readonly staffScopes: TenantStaffScopeService,
  ) {}

  async list(
    context: TrustedTenantContext,
    kind: ClinicalWorkKind,
    query: ListClinicalWorkQuery,
  ): Promise<ClinicalWorkListResult> {
    const [authResult, scopeResult] = await Promise.allSettled([
      this.authorization.authorize(context, this.readPermission(kind)),
      this.accessScope(context),
    ]);
    if (authResult.status === 'rejected') throw authResult.reason;
    if (scopeResult.status === 'rejected') throw scopeResult.reason;
    const accessScope = scopeResult.value;
    const result = await this.records.list(context, {
      kind,
      encounterId: query.encounterId,
      status: query.status,
      accessScope,
      limit: query.limit,
      offset: query.offset,
    });
    return {
      ...result,
      items: result.items.map((record) => this.orderSummary(record)),
    };
  }

  async listPatientOrders(
    context: TrustedTenantContext,
    patientId: string,
    query: ListPatientClinicalOrdersQuery,
  ) {
    await this.authorization.authorize(context, 'tenant.patients.read');
    const parsedPatientId = clinicalWorkIdSchema.safeParse(patientId);
    if (!parsedPatientId.success) throw new ClinicalWorkInputValidationError();
    const permissions = new Set(
      await this.authorization.getGrantedPermissionCodes(context, [
        'tenant.prescriptions.read',
        'tenant.labs.orders.read',
        'tenant.labs.results.read',
        'tenant.imaging.orders.read',
        'tenant.imaging.reports.read',
        'tenant.insurance.read',
      ]),
    );
    const kinds = [
      {
        kind: 'PRESCRIPTION' as const,
        permission: 'tenant.prescriptions.read',
        key: 'prescriptions' as const,
      },
      {
        kind: 'LAB' as const,
        permission: 'tenant.labs.orders.read',
        key: 'laboratory' as const,
      },
      {
        kind: 'IMAGING' as const,
        permission: 'tenant.imaging.orders.read',
        key: 'imaging' as const,
      },
      {
        kind: 'INSURANCE' as const,
        permission: 'tenant.insurance.read',
        key: 'insurance' as const,
      },
    ];
    const accessible = Object.fromEntries(
      kinds.map((item) => [item.key, permissions.has(item.permission)]),
    ) as Record<(typeof kinds)[number]['key'], boolean>;
    const labResultsAuthorized =
      accessible.laboratory && permissions.has('tenant.labs.results.read');
    const imagingReportsAuthorized =
      accessible.imaging && permissions.has('tenant.imaging.reports.read');

    const scope = await this.accessScope(context);
    const pages = await Promise.all(
      kinds.map(async ({ kind, key }) => {
        if (!accessible[key]) {
          return [
            key,
            {
              authorized: false,
              items: [],
              total: 0,
              limit: query.limit,
              offset: query.offset,
              hasNext: false,
            },
          ] as const;
        }
        const page = await this.records.list(context, {
          kind,
          patientId: parsedPatientId.data,
          accessScope: scope,
          limit: query.limit,
          offset: query.offset,
        });
        return [
          key,
          {
            authorized: true,
            ...(key === 'laboratory' ? { resultsAuthorized: labResultsAuthorized } : {}),
            ...(key === 'imaging' ? { reportsAuthorized: imagingReportsAuthorized } : {}),
            items: page.items.map((record) =>
              this.patientOrderSummary(record, {
                labResultsAuthorized,
                imagingReportsAuthorized,
              }),
            ),
            total: page.total,
            limit: page.limit,
            offset: page.offset,
            hasNext: page.hasNext,
          },
        ] as const;
      }),
    );
    return Object.fromEntries(pages);
  }

  async createPrescription(
    context: TrustedTenantContext,
    input: CreatePrescriptionInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.prescriptions.create');
    await this.authorization.authorize(context, 'tenant.encounters.read');
    this.assertActor(context, actor);
    const encounter = await this.getOpenEncounter(context, input.encounterId);
    return this.createRecord(context, actor, encounter, 'PRESCRIPTION', 'DRAFT', {
      medicationName: input.medicationName,
      strength: input.strength ?? null,
      dose: input.dose,
      route: input.route,
      frequency: input.frequency,
      durationDays: input.durationDays,
      quantity: input.quantity,
      refills: input.refills,
      instructions: input.instructions ?? null,
    });
  }

  async createLabOrder(
    context: TrustedTenantContext,
    input: CreateLabOrderInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.labs.orders.create');
    await this.authorization.authorize(context, 'tenant.encounters.read');
    this.assertActor(context, actor);
    const encounter = await this.getOpenEncounter(context, input.encounterId);
    return this.createRecord(context, actor, encounter, 'LAB', 'ORDERED', {
      tests: input.tests.map(({ name, specimen }) => ({
        name,
        specimen: specimen ?? null,
      })),
      priority: input.priority,
    });
  }

  async createImagingOrder(
    context: TrustedTenantContext,
    input: CreateImagingOrderInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.imaging.orders.create');
    await this.authorization.authorize(context, 'tenant.encounters.read');
    this.assertActor(context, actor);
    const encounter = await this.getOpenEncounter(context, input.encounterId);
    return this.createRecord(context, actor, encounter, 'IMAGING', 'ORDERED', {
      modality: input.modality,
      bodyRegion: input.bodyRegion,
      priority: input.priority,
      indication: input.indication ?? null,
    });
  }

  async createInsuranceRequest(
    context: TrustedTenantContext,
    input: CreateInsuranceRequestInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.insurance.manage');
    this.assertActor(context, actor);
    const encounter = await this.getOpenEncounter(context, input.encounterId);
    return this.createRecord(context, actor, encounter, 'INSURANCE', 'DRAFT', {
      payerName: input.payerName,
      serviceDescription: input.serviceDescription,
      requestNotes: input.requestNotes ?? null,
    });
  }

  async listEligibleInsuranceEncounters(
    context: TrustedTenantContext,
    query: ListClinicalWorkQuery,
  ) {
    await this.authorization.authorize(context, 'tenant.insurance.manage');
    const result = await this.encounters.list(context, {
      status: 'DRAFT',
      accessScope: await this.accessScope(context),
      limit: query.limit,
      offset: query.offset,
    });
    const items = await Promise.all(
      result.items.map(async (encounter) => ({
        id: encounter.id,
        patientId: encounter.patientId,
        patientNumber:
          (await this.patients.findByIdForTenant(context, encounter.patientId))?.patientNumber ??
          null,
        doctorId: encounter.doctorId,
        facilityId: encounter.facilityId,
        branchId: encounter.branchId,
        encounterAt: encounter.encounterAt,
        status: encounter.status,
      })),
    );
    return {
      items,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      hasNext: result.hasNext,
    };
  }

  async labResult(
    context: TrustedTenantContext,
    orderId: string,
  ): Promise<ClinicalWorkOrder['labResult']> {
    await this.authorization.authorize(context, 'tenant.labs.results.read');
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'LAB') throw new ClinicalWorkNotFoundError();
    return order.labResult;
  }

  async recordLabResult(
    context: TrustedTenantContext,
    orderId: string,
    input: RecordLabResultInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.labs.results.write');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'LAB' || order.status !== 'ORDERED' || order.labResult) {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      'RESULTED',
      'RESULT_RECORDED',
      ['labResult', 'status'],
      {
        status: 'RESULTED',
        labResult: {
          results: input.results.map(({ testName, value, unit, referenceRange }) => ({
            testName,
            value,
            unit: unit ?? null,
            referenceRange: referenceRange ?? null,
          })),
          recordedAt: occurredAt,
          recordedBy: actor.userId,
        },
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  async imagingReport(
    context: TrustedTenantContext,
    orderId: string,
  ): Promise<ClinicalWorkOrder['imagingReport']> {
    await this.authorization.authorize(context, 'tenant.imaging.reports.read');
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'IMAGING') throw new ClinicalWorkNotFoundError();
    return order.imagingReport;
  }

  async recordImagingReport(
    context: TrustedTenantContext,
    orderId: string,
    input: RecordImagingReportInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.imaging.reports.write');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'IMAGING' || order.status !== 'ORDERED' || order.imagingReport) {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      'REPORTED',
      'REPORT_RECORDED',
      ['imagingReport', 'status'],
      {
        status: 'REPORTED',
        imagingReport: {
          findings: input.findings,
          impression: input.impression,
          reportedAt: occurredAt,
          reportedBy: actor.userId,
        },
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  async signPrescription(
    context: TrustedTenantContext,
    orderId: string,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.prescriptions.sign');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'PRESCRIPTION' || order.status !== 'DRAFT') {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(context, actor, order, 'SIGNED', 'SIGNED', ['status', 'signedAt'], {
      status: 'SIGNED',
      signedAt: occurredAt,
      signedBy: actor.userId,
      updatedAt: occurredAt,
      updatedBy: actor.userId,
    });
  }

  async dispensePrescription(
    context: TrustedTenantContext,
    orderId: string,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.prescriptions.dispense');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'PRESCRIPTION' || order.status !== 'SIGNED') {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      'DISPENSED',
      'DISPENSED',
      ['status', 'dispensedAt'],
      {
        status: 'DISPENSED',
        dispensedAt: occurredAt,
        dispensedBy: actor.userId,
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  async cancelPrescription(
    context: TrustedTenantContext,
    orderId: string,
    input: CancelClinicalWorkInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.prescriptions.cancel');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'PRESCRIPTION' || order.status !== 'DRAFT') {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      'CANCELLED',
      'CANCELLED',
      ['status', 'cancellationReason'],
      {
        status: 'CANCELLED',
        cancelledAt: occurredAt,
        cancelledBy: actor.userId,
        cancellationReason: input.reason,
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  async submitInsuranceRequest(
    context: TrustedTenantContext,
    orderId: string,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.insurance.submit');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'INSURANCE' || order.status !== 'DRAFT') {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      'SUBMITTED',
      'SUBMITTED',
      ['status', 'submittedAt'],
      {
        status: 'SUBMITTED',
        submittedAt: occurredAt,
        submittedBy: actor.userId,
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  async reviewInsuranceRequest(
    context: TrustedTenantContext,
    orderId: string,
    input: ReviewInsuranceRequestInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.insurance.review');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'INSURANCE' || order.status !== 'SUBMITTED') {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      input.decision,
      'REVIEWED',
      ['status', 'insuranceDecision'],
      {
        status: input.decision,
        insuranceDecision: {
          decision: input.decision,
          reason: input.reason,
          decidedAt: occurredAt,
          decidedBy: actor.userId,
        },
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  async cancelInsuranceRequest(
    context: TrustedTenantContext,
    orderId: string,
    input: CancelClinicalWorkInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<ClinicalWorkOrder> {
    await this.authorization.authorize(context, 'tenant.insurance.manage');
    this.assertActor(context, actor);
    const order = await this.getScopedOrder(context, orderId);
    if (order.kind !== 'INSURANCE' || order.status !== 'DRAFT') {
      throw new ClinicalWorkStateConflictError();
    }
    const occurredAt = new Date();
    return this.updateRecord(
      context,
      actor,
      order,
      'CANCELLED',
      'CANCELLED',
      ['status', 'cancellationReason'],
      {
        status: 'CANCELLED',
        cancelledAt: occurredAt,
        cancelledBy: actor.userId,
        cancellationReason: input.reason,
        updatedAt: occurredAt,
        updatedBy: actor.userId,
      },
    );
  }

  private async createRecord(
    context: TrustedTenantContext,
    actor: AuthenticatedPlatformUser,
    encounter: EncounterRecord,
    kind: ClinicalWorkKind,
    status: ClinicalWorkStatus,
    details: ClinicalWorkOrder['details'],
  ): Promise<ClinicalWorkOrder> {
    if (!encounter) throw new ClinicalWorkNotFoundError();
    const patient = await this.patients.findByIdForTenant(context, encounter.patientId);
    if (!patient || patient.status !== 'ACTIVE') throw new ClinicalWorkNotFoundError();
    const occurredAt = new Date();
    const event = this.event(actor, 'CREATED', occurredAt, 0, ['created']);
    return this.records.create(context, {
      id: randomUUID(),
      kind,
      patientId: encounter.patientId,
      patientNumber: patient.patientNumber,
      encounterId: encounter.id,
      doctorId: encounter.doctorId,
      facilityId: encounter.facilityId,
      branchId: encounter.branchId,
      status,
      details,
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
      createdAt: occurredAt,
      updatedAt: occurredAt,
      createdBy: actor.userId,
      updatedBy: actor.userId,
      history: [{ ...event, fromVersion: 0, toVersion: 1 }],
    });
  }

  private async getOpenEncounter(context: TrustedTenantContext, id: string) {
    const encounter = await this.encounters.findById(context, id);
    if (!encounter) throw new ClinicalWorkNotFoundError();
    await this.assertLocationScope(context, encounter.facilityId, encounter.branchId);
    if (encounter.status !== 'DRAFT') throw new ClinicalWorkStateConflictError();
    return encounter;
  }

  private async getScopedOrder(
    context: TrustedTenantContext,
    id: string,
  ): Promise<ClinicalWorkOrder> {
    const order = await this.records.findById(context, id);
    if (!order) throw new ClinicalWorkNotFoundError();
    await this.assertLocationScope(context, order.facilityId, order.branchId, true);
    return order;
  }

  private async updateRecord(
    context: TrustedTenantContext,
    actor: AuthenticatedPlatformUser,
    order: ClinicalWorkOrder,
    status: ClinicalWorkStatus,
    action: ClinicalWorkHistoryAction,
    changedFields: string[],
    patch: Parameters<ClinicalWorkRepository['update']>[4],
  ): Promise<ClinicalWorkOrder> {
    const occurredAt = new Date();
    const event = this.event(actor, action, occurredAt, order.version, changedFields);
    const updated = await this.records.update(
      context,
      order.id,
      order.version,
      order.status,
      { ...patch, status, updatedAt: occurredAt, updatedBy: actor.userId },
      { ...event, toVersion: order.version + 1 },
    );
    if (!updated) throw new ClinicalWorkStateConflictError();
    return updated;
  }

  private event(
    actor: AuthenticatedPlatformUser,
    action: ClinicalWorkHistoryAction,
    occurredAt: Date,
    version: number,
    changedFields: string[],
  ): ClinicalWorkHistoryEvent {
    return {
      id: randomUUID(),
      action,
      actorUserId: actor.userId,
      occurredAt,
      fromVersion: version,
      toVersion: version + 1,
      changedFields,
    };
  }

  private async accessScope(context: TrustedTenantContext): Promise<ClinicalWorkAccessScope> {
    const membershipScope = await this.staffScopes.resolveMembershipScope(context);
    if (membershipScope === null) return { unrestricted: true, facilityIds: [], branchIds: [] };
    return {
      unrestricted: false,
      facilityIds: membershipScope.facilities.map(({ id }) => id),
      branchIds: membershipScope.branches.map(({ id }) => id),
    };
  }

  private async assertLocationScope(
    context: TrustedTenantContext,
    facilityId: string,
    branchId: string | null,
    hideOutOfScope = false,
  ): Promise<void> {
    const scope = await this.accessScope(context);
    const allowed =
      scope.unrestricted ||
      scope.facilityIds.includes(facilityId) ||
      (branchId !== null && scope.branchIds.includes(branchId));
    if (!allowed) {
      if (hideOutOfScope) throw new ClinicalWorkNotFoundError();
      throw new ClinicalWorkScopeForbiddenError();
    }
  }

  private orderSummary(order: ClinicalWorkOrder): ClinicalWorkOrder {
    if (order.kind === 'LAB') return { ...order, labResult: null, history: [] };
    if (order.kind === 'IMAGING') return { ...order, imagingReport: null, history: [] };
    return { ...order, history: [] };
  }

  private patientOrderSummary(
    order: ClinicalWorkOrder,
    detailsAccess: { labResultsAuthorized: boolean; imagingReportsAuthorized: boolean },
  ) {
    const common = {
      id: order.id,
      encounterId: order.encounterId,
      facilityId: order.facilityId,
      branchId: order.branchId,
      status: order.status,
      createdAt: order.createdAt,
    };
    if (order.kind === 'PRESCRIPTION') {
      const details = order.details as Extract<
        ClinicalWorkOrder['details'],
        { medicationName: string }
      >;
      return {
        ...common,
        medication: {
          medicationName: details.medicationName,
          strength: details.strength,
          dose: details.dose,
          route: details.route,
          frequency: details.frequency,
          durationDays: details.durationDays,
          quantity: details.quantity,
          refills: details.refills,
          instructions: details.instructions,
        },
      };
    }
    if (order.kind === 'LAB') {
      const details = order.details as Extract<ClinicalWorkOrder['details'], { tests: unknown[] }>;
      return {
        ...common,
        tests: details.tests.map(({ name, specimen }) => ({ name, specimen })),
        priority: details.priority,
        ...(detailsAccess.labResultsAuthorized
          ? {
              labResult: order.labResult
                ? {
                    results: order.labResult.results.map(
                      ({ testName, value, unit, referenceRange }) => ({
                        testName,
                        value,
                        unit,
                        referenceRange,
                      }),
                    ),
                    recordedAt: order.labResult.recordedAt,
                  }
                : null,
            }
          : {}),
      };
    }
    if (order.kind === 'IMAGING') {
      const details = order.details as Extract<ClinicalWorkOrder['details'], { modality: string }>;
      return {
        ...common,
        modality: details.modality,
        bodyRegion: details.bodyRegion,
        priority: details.priority,
        ...(detailsAccess.imagingReportsAuthorized
          ? {
              imagingReport: order.imagingReport
                ? {
                    findings: order.imagingReport.findings,
                    impression: order.imagingReport.impression,
                    reportedAt: order.imagingReport.reportedAt,
                  }
                : null,
            }
          : {}),
      };
    }
    const details = order.details as Extract<ClinicalWorkOrder['details'], { payerName: string }>;
    return {
      ...common,
      payerName: details.payerName,
      serviceDescription: details.serviceDescription,
      submittedAt: order.submittedAt,
      insuranceDecision: order.insuranceDecision
        ? {
            decision: order.insuranceDecision.decision,
            reason: order.insuranceDecision.reason,
            decidedAt: order.insuranceDecision.decidedAt,
          }
        : null,
    };
  }

  private readPermission(kind: ClinicalWorkKind): string {
    switch (kind) {
      case 'PRESCRIPTION':
        return 'tenant.prescriptions.read';
      case 'LAB':
        return 'tenant.labs.orders.read';
      case 'IMAGING':
        return 'tenant.imaging.orders.read';
      case 'INSURANCE':
        return 'tenant.insurance.read';
    }
  }

  private assertActor(context: TrustedTenantContext, actor: AuthenticatedPlatformUser): void {
    if (
      !actor ||
      typeof actor.userId !== 'string' ||
      actor.userId.toLowerCase() !== context.platformUserId.toLowerCase()
    ) {
      throw new ClinicalWorkInputValidationError();
    }
  }
}
