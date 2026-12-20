import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantAuthorizationService } from './tenant-authorization.service';
import { TenantStaffScopeService } from './tenant-staff-scope.service';
import type {
  CancelTreatmentPlanInput,
  CreateTreatmentPlanInput,
  ListTreatmentPlansQuery,
  TransitionTreatmentPlanPhaseInput,
  UpdateTreatmentPlanPhaseInput,
} from './treatment-plan.dto';
import {
  cancelTreatmentPlanSchema,
  createTreatmentPlanSchema,
  listTreatmentPlansQuerySchema,
  treatmentPlanIdSchema,
  treatmentPlanPhaseIdSchema,
  transitionTreatmentPlanPhaseSchema,
  updateTreatmentPlanPhaseSchema,
} from './treatment-plan.dto';
import {
  TreatmentPlanConflictError,
  TreatmentPlanInputError,
  TreatmentPlanNotFoundError,
  TreatmentPlanReferenceError,
  TreatmentPlanScopeError,
} from './treatment-plan.errors';
import type {
  TreatmentPlan,
  TreatmentPlanAccessScope,
  TreatmentPlanHistoryAction,
  TreatmentPlanHistoryEvent,
  TreatmentPlanPhase,
  TreatmentPlanPhaseStatus,
  TreatmentPlanTransition,
} from './treatment-plan.model';
import type { TreatmentPlanRepository } from './treatment-plan.repository';
import { TREATMENT_PLAN_REPOSITORY } from './treatment-plan.storage';
import type { EncounterRecord } from './encounter.model';
import type { EncounterRepository } from './encounter.repository';
import { ENCOUNTER_REPOSITORY } from './tenant-encounter.storage';
import type { PatientRepository } from './patient.repository';
import { PATIENT_REPOSITORY } from './patient.repository';
import { ServiceCatalogService } from './service-catalog.service';
import { ClinicFinanceService } from './clinic-finance.service';

const MAX_HISTORY_EVENTS = 500;
const FINAL_PHASE_STATUSES = new Set<TreatmentPlanPhaseStatus>([
  'COMPLETED',
  'DECLINED',
  'CANCELLED',
]);

@Injectable()
export class TreatmentPlanService {
  constructor(
    @Inject(TREATMENT_PLAN_REPOSITORY)
    private readonly plans: TreatmentPlanRepository,
    @Inject(ENCOUNTER_REPOSITORY)
    private readonly encounters: EncounterRepository,
    @Inject(PATIENT_REPOSITORY)
    private readonly patients: PatientRepository,
    private readonly services: ServiceCatalogService,
    private readonly finance: ClinicFinanceService,
    private readonly authorization: TenantAuthorizationService,
    private readonly staffScopes: TenantStaffScopeService,
  ) {}

  async list(context: TrustedTenantContext, query: ListTreatmentPlansQuery) {
    await this.authorization.authorize(context, 'tenant.treatment-plans.read');
    const parsed = listTreatmentPlansQuerySchema.safeParse(query);
    if (!parsed.success) throw new TreatmentPlanInputError();
    const result = await this.plans.list(context, {
      ...parsed.data,
      accessScope: await this.accessScope(context),
    });
    const canReadFinance = await this.canReadFinance(context);
    return {
      ...result,
      items: result.items.map((plan) => this.present(plan, canReadFinance)),
    };
  }

  async listForPatient(
    context: TrustedTenantContext,
    patientId: string,
    query: ListTreatmentPlansQuery,
  ) {
    await this.authorization.authorize(context, 'tenant.patients.read');
    const parsedId = treatmentPlanIdSchema.safeParse(patientId);
    const parsedQuery = listTreatmentPlansQuerySchema.safeParse({
      ...query,
      patientId: parsedId.success ? parsedId.data : patientId,
    });
    if (!parsedId.success || !parsedQuery.success) throw new TreatmentPlanInputError();
    const permissions = new Set(
      await this.authorization.getGrantedPermissionCodes(context, ['tenant.treatment-plans.read']),
    );
    if (!permissions.has('tenant.treatment-plans.read')) {
      return {
        authorized: false,
        items: [],
        total: 0,
        limit: parsedQuery.data.limit,
        offset: parsedQuery.data.offset,
        hasNext: false,
      };
    }
    const result = await this.plans.list(context, {
      ...parsedQuery.data,
      accessScope: await this.accessScope(context),
    });
    const canReadFinance = await this.canReadFinance(context);
    return {
      authorized: true,
      ...result,
      items: result.items.map((plan) => this.present(plan, canReadFinance)),
    };
  }

  async create(
    context: TrustedTenantContext,
    input: CreateTreatmentPlanInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<TreatmentPlan> {
    await this.authorization.authorize(context, 'tenant.treatment-plans.create');
    await this.authorization.authorize(context, 'tenant.encounters.read');
    await this.authorization.authorize(context, 'tenant.services.read');
    this.assertActor(context, actor);
    const parsed = createTreatmentPlanSchema.safeParse(input);
    if (!parsed.success) throw new TreatmentPlanInputError();

    const encounter = await this.getEncounter(context, parsed.data.encounterId);
    if (encounter.status !== 'DRAFT') throw new TreatmentPlanConflictError();
    await this.assertLocationScope(context, encounter.facilityId, encounter.branchId);
    const patient = await this.patients.findByIdForTenant(context, encounter.patientId);
    if (!patient || patient.status !== 'ACTIVE') throw new TreatmentPlanReferenceError();

    const now = new Date();
    const phases: TreatmentPlanPhase[] = [];
    for (const phase of parsed.data.phases) {
      const service = await this.getActiveService(context, phase.serviceId);
      phases.push({
        id: randomUUID(),
        serviceId: service.id,
        serviceCode: service.code ?? null,
        serviceName: service.name,
        plannedFor: phase.plannedFor,
        followUpAt: phase.followUpAt ?? null,
        notes: phase.notes ?? null,
        status: 'PLANNED',
        approvalRequired: phase.approvalRequired,
        approvalStatus: phase.approvalRequired ? 'PENDING' : 'NOT_REQUIRED',
        approvalReason: null,
        cancellationReason: null,
        approvedAt: null,
        approvedBy: null,
        startedAt: null,
        completedAt: null,
        cancelledAt: null,
        encounterId: null,
        encounterServiceId: null,
        invoiceIds: [],
        createdAt: now,
        updatedAt: now,
        updatedBy: actor.userId,
      });
    }

    const plan: TreatmentPlan = {
      id: randomUUID(),
      patientId: encounter.patientId,
      patientNumber: patient.patientNumber,
      encounterId: encounter.id,
      doctorId: encounter.doctorId,
      facilityId: encounter.facilityId,
      branchId: encounter.branchId,
      title: parsed.data.title,
      notes: parsed.data.notes ?? null,
      status: 'DRAFT',
      phases,
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: actor.userId,
      updatedBy: actor.userId,
      cancelledAt: null,
      cancelledBy: null,
      cancellationReason: null,
      history: [
        this.historyEvent(
          actor,
          'CREATED',
          now,
          0,
          ['title', 'notes', 'phases', 'encounterId'],
          null,
        ),
      ],
    };
    return this.present(await this.plans.create(context, plan), await this.canReadFinance(context));
  }

  async updatePhase(
    context: TrustedTenantContext,
    planId: string,
    phaseId: string,
    input: UpdateTreatmentPlanPhaseInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<TreatmentPlan> {
    await this.authorization.authorize(context, 'tenant.treatment-plans.manage');
    await this.authorization.authorize(context, 'tenant.treatment-plans.read');
    this.assertActor(context, actor);
    const parsedPlanId = treatmentPlanIdSchema.safeParse(planId);
    const parsedPhaseId = treatmentPlanPhaseIdSchema.safeParse(phaseId);
    const parsed = updateTreatmentPlanPhaseSchema.safeParse(input);
    if (!parsedPlanId.success || !parsedPhaseId.success || !parsed.success) {
      throw new TreatmentPlanInputError();
    }

    const current = await this.requirePlan(context, parsedPlanId.data);
    this.assertVersion(current, parsed.data.expectedVersion);
    this.assertEditable(current);
    const phaseIndex = current.phases.findIndex((item) => item.id === parsedPhaseId.data);
    if (phaseIndex < 0) throw new TreatmentPlanNotFoundError();
    const phase = current.phases[phaseIndex]!;
    if (FINAL_PHASE_STATUSES.has(phase.status)) throw new TreatmentPlanConflictError();

    const patch = parsed.data;
    if (patch.plannedFor !== undefined && phase.status !== 'PLANNED') {
      throw new TreatmentPlanConflictError();
    }
    const referencesChanged =
      patch.encounterId !== undefined ||
      patch.encounterServiceId !== undefined ||
      patch.invoiceIds !== undefined;
    if (referencesChanged) {
      await this.authorization.authorize(context, 'tenant.encounters.read');
      await this.authorization.authorize(context, 'tenant.encounters.diagnoses.read');
      await this.authorization.authorize(context, 'tenant.encounters.services.read');
      if (phase.invoiceIds.length || patch.invoiceIds?.length) {
        await this.authorization.authorize(context, 'tenant.finance.read');
      }
    }

    const nextPhase: TreatmentPlanPhase = {
      ...phase,
      ...(patch.plannedFor !== undefined ? { plannedFor: patch.plannedFor } : {}),
      ...(patch.followUpAt !== undefined ? { followUpAt: patch.followUpAt } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.encounterId !== undefined ? { encounterId: patch.encounterId } : {}),
      ...(patch.encounterServiceId !== undefined
        ? { encounterServiceId: patch.encounterServiceId }
        : {}),
      ...(patch.invoiceIds !== undefined
        ? { invoiceIds: [...new Set(patch.invoiceIds.map((id) => id.toLowerCase()))] }
        : {}),
      updatedAt: new Date(),
      updatedBy: actor.userId,
    };
    this.assertPhaseSchedule(nextPhase);

    if (referencesChanged) {
      await this.validatePhaseReferences(context, current, nextPhase);
    }
    const phases = current.phases.map((item, index) => (index === phaseIndex ? nextPhase : item));
    this.assertUniqueLinkedRecords(phases);
    const updated = this.updatedPlan(
      current,
      phases,
      actor,
      'PHASE_UPDATED',
      Object.keys(patch).filter((key) => key !== 'expectedVersion'),
      nextPhase.id,
      nextPhase.updatedAt,
    );
    return this.save(context, current, updated);
  }

  async transitionPhase(
    context: TrustedTenantContext,
    planId: string,
    phaseId: string,
    input: TransitionTreatmentPlanPhaseInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<TreatmentPlan> {
    const parsedPlanId = treatmentPlanIdSchema.safeParse(planId);
    const parsedPhaseId = treatmentPlanPhaseIdSchema.safeParse(phaseId);
    const parsed = transitionTreatmentPlanPhaseSchema.safeParse(input);
    if (!parsedPlanId.success || !parsedPhaseId.success || !parsed.success) {
      throw new TreatmentPlanInputError();
    }
    const approvalAction = parsed.data.action === 'APPROVE' || parsed.data.action === 'DECLINE';
    await this.authorization.authorize(
      context,
      approvalAction ? 'tenant.treatment-plans.approve' : 'tenant.treatment-plans.manage',
    );
    await this.authorization.authorize(context, 'tenant.treatment-plans.read');
    this.assertActor(context, actor);

    const current = await this.requirePlan(context, parsedPlanId.data);
    this.assertVersion(current, parsed.data.expectedVersion);
    this.assertEditable(current);
    const phaseIndex = current.phases.findIndex((item) => item.id === parsedPhaseId.data);
    if (phaseIndex < 0) throw new TreatmentPlanNotFoundError();
    const phase = current.phases[phaseIndex]!;
    const now = new Date();
    const action = parsed.data.action as TreatmentPlanTransition;
    const nextPhase = this.applyTransition(phase, action, parsed.data.reason ?? null, actor, now);
    const phases = current.phases.map((item, index) => (index === phaseIndex ? nextPhase : item));
    const updated = this.updatedPlan(
      current,
      phases,
      actor,
      this.historyAction(action),
      ['status', ...(action === 'APPROVE' || action === 'DECLINE' ? ['approvalStatus'] : [])],
      nextPhase.id,
      now,
    );
    return this.save(context, current, updated);
  }

  async cancel(
    context: TrustedTenantContext,
    planId: string,
    input: CancelTreatmentPlanInput,
    actor: AuthenticatedPlatformUser,
  ): Promise<TreatmentPlan> {
    await this.authorization.authorize(context, 'tenant.treatment-plans.manage');
    await this.authorization.authorize(context, 'tenant.treatment-plans.read');
    this.assertActor(context, actor);
    const parsedPlanId = treatmentPlanIdSchema.safeParse(planId);
    const parsed = cancelTreatmentPlanSchema.safeParse(input);
    if (!parsedPlanId.success || !parsed.success) throw new TreatmentPlanInputError();
    const current = await this.requirePlan(context, parsedPlanId.data);
    this.assertVersion(current, parsed.data.expectedVersion);
    if (current.status === 'COMPLETED' || current.status === 'CANCELLED') {
      throw new TreatmentPlanConflictError();
    }
    const now = new Date();
    const phases = current.phases.map((phase) =>
      FINAL_PHASE_STATUSES.has(phase.status)
        ? phase
        : {
            ...phase,
            status: 'CANCELLED' as const,
            cancelledAt: now,
            cancellationReason: parsed.data.reason,
            updatedAt: now,
            updatedBy: actor.userId,
          },
    );
    const updated = this.updatedPlan(
      current,
      phases,
      actor,
      'CANCELLED',
      ['status', 'phases'],
      null,
      now,
      {
        status: 'CANCELLED',
        cancelledAt: now,
        cancelledBy: actor.userId,
        cancellationReason: parsed.data.reason,
      },
    );
    return this.save(context, current, updated);
  }

  private applyTransition(
    phase: TreatmentPlanPhase,
    action: TreatmentPlanTransition,
    reason: string | null,
    actor: AuthenticatedPlatformUser,
    now: Date,
  ): TreatmentPlanPhase {
    if (FINAL_PHASE_STATUSES.has(phase.status)) throw new TreatmentPlanConflictError();
    switch (action) {
      case 'APPROVE':
        if (
          !phase.approvalRequired ||
          phase.approvalStatus !== 'PENDING' ||
          phase.status !== 'PLANNED'
        ) {
          throw new TreatmentPlanConflictError();
        }
        return {
          ...phase,
          status: 'APPROVED',
          approvalStatus: 'APPROVED',
          approvalReason: reason,
          approvedAt: now,
          approvedBy: actor.userId,
          updatedAt: now,
          updatedBy: actor.userId,
        };
      case 'DECLINE':
        if (
          !phase.approvalRequired ||
          phase.approvalStatus !== 'PENDING' ||
          phase.status !== 'PLANNED'
        ) {
          throw new TreatmentPlanConflictError();
        }
        return {
          ...phase,
          status: 'DECLINED',
          approvalStatus: 'DECLINED',
          approvalReason: reason,
          updatedAt: now,
          updatedBy: actor.userId,
        };
      case 'START':
        if (
          (phase.status !== 'APPROVED' &&
            !(phase.status === 'PLANNED' && !phase.approvalRequired)) ||
          (phase.approvalRequired && phase.approvalStatus !== 'APPROVED')
        ) {
          throw new TreatmentPlanConflictError();
        }
        return {
          ...phase,
          status: 'IN_PROGRESS',
          startedAt: now,
          updatedAt: now,
          updatedBy: actor.userId,
        };
      case 'COMPLETE':
        if (phase.status !== 'IN_PROGRESS') throw new TreatmentPlanConflictError();
        return {
          ...phase,
          status: 'COMPLETED',
          completedAt: now,
          updatedAt: now,
          updatedBy: actor.userId,
        };
      case 'CANCEL':
        return {
          ...phase,
          status: 'CANCELLED',
          cancelledAt: now,
          cancellationReason: reason,
          updatedAt: now,
          updatedBy: actor.userId,
        };
    }
  }

  private async validatePhaseReferences(
    context: TrustedTenantContext,
    plan: TreatmentPlan,
    phase: TreatmentPlanPhase,
  ): Promise<void> {
    const hasLink = phase.encounterId || phase.encounterServiceId || phase.invoiceIds.length;
    if (!hasLink) return;
    if (!phase.encounterId) throw new TreatmentPlanReferenceError();
    const encounter = await this.getEncounter(context, phase.encounterId);
    if (
      encounter.patientId.toLowerCase() !== plan.patientId.toLowerCase() ||
      encounter.facilityId.toLowerCase() !== plan.facilityId.toLowerCase() ||
      (encounter.branchId ?? null)?.toLowerCase() !== (plan.branchId ?? null)?.toLowerCase()
    ) {
      throw new TreatmentPlanReferenceError();
    }
    await this.assertLocationScope(context, encounter.facilityId, encounter.branchId, true);
    if (phase.encounterServiceId) {
      const serviceRecord = encounter.serviceRecords.find(
        (service) => service.id === phase.encounterServiceId,
      );
      if (
        !serviceRecord ||
        serviceRecord.serviceId.toLowerCase() !== phase.serviceId.toLowerCase()
      ) {
        throw new TreatmentPlanReferenceError();
      }
    }
    for (const invoiceId of phase.invoiceIds) {
      const invoice = await this.finance.getInvoice(context, invoiceId);
      if (
        invoice.encounterId?.toLowerCase() !== encounter.id.toLowerCase() ||
        invoice.patientId?.toLowerCase() !== plan.patientId.toLowerCase() ||
        !invoice.lines.some(
          (line) => line.serviceId?.toLowerCase() === phase.serviceId.toLowerCase(),
        )
      ) {
        throw new TreatmentPlanReferenceError();
      }
    }
  }

  private assertUniqueLinkedRecords(phases: TreatmentPlanPhase[]): void {
    const serviceRecordIds = new Set<string>();
    const invoiceIds = new Set<string>();
    for (const phase of phases) {
      if (phase.encounterServiceId) {
        const key = phase.encounterServiceId.toLowerCase();
        if (serviceRecordIds.has(key)) throw new TreatmentPlanReferenceError();
        serviceRecordIds.add(key);
      }
      for (const invoiceId of phase.invoiceIds) {
        const key = invoiceId.toLowerCase();
        if (invoiceIds.has(key)) throw new TreatmentPlanReferenceError();
        invoiceIds.add(key);
      }
    }
  }

  private async getActiveService(context: TrustedTenantContext, serviceId: string) {
    const service = await this.services.findById(context, serviceId);
    if (service.status !== 'ACTIVE') throw new TreatmentPlanReferenceError();
    return service;
  }

  private async getEncounter(context: TrustedTenantContext, id: string): Promise<EncounterRecord> {
    const encounter = await this.encounters.findById(context, id);
    if (!encounter) throw new TreatmentPlanReferenceError();
    return encounter;
  }

  private async requirePlan(context: TrustedTenantContext, id: string): Promise<TreatmentPlan> {
    const plan = await this.plans.findById(context, id);
    if (!plan) throw new TreatmentPlanNotFoundError();
    await this.assertLocationScope(context, plan.facilityId, plan.branchId, true);
    return plan;
  }

  private async save(
    context: TrustedTenantContext,
    current: TreatmentPlan,
    next: TreatmentPlan,
  ): Promise<TreatmentPlan> {
    const saved = await this.plans.update(context, current.id, current.version, next);
    if (!saved) throw new TreatmentPlanConflictError();
    return this.present(saved, await this.canReadFinance(context));
  }

  private updatedPlan(
    current: TreatmentPlan,
    phases: TreatmentPlanPhase[],
    actor: AuthenticatedPlatformUser,
    action: TreatmentPlanHistoryAction,
    changedFields: string[],
    phaseId: string | null,
    now: Date,
    override: Partial<
      Pick<TreatmentPlan, 'status' | 'cancelledAt' | 'cancelledBy' | 'cancellationReason'>
    > = {},
  ): TreatmentPlan {
    if (current.history.length >= MAX_HISTORY_EVENTS) {
      throw new TreatmentPlanConflictError();
    }
    const nextVersion = current.version + 1;
    const event = this.historyEvent(actor, action, now, current.version, changedFields, phaseId);
    const status =
      override.status ??
      (current.status === 'CANCELLED' ? current.status : this.derivePlanStatus(phases));
    return {
      ...current,
      ...override,
      phases,
      status,
      version: nextVersion,
      updatedAt: now,
      updatedBy: actor.userId,
      history: [...current.history, event],
    };
  }

  private derivePlanStatus(phases: TreatmentPlanPhase[]): TreatmentPlan['status'] {
    if (phases.every((phase) => FINAL_PHASE_STATUSES.has(phase.status))) {
      return phases.some((phase) => phase.status === 'COMPLETED') ? 'COMPLETED' : 'CANCELLED';
    }
    return phases.some((phase) => phase.status !== 'PLANNED') ? 'ACTIVE' : 'DRAFT';
  }

  private historyAction(action: TreatmentPlanTransition): TreatmentPlanHistoryAction {
    switch (action) {
      case 'APPROVE':
        return 'PHASE_APPROVED';
      case 'DECLINE':
        return 'PHASE_DECLINED';
      case 'START':
        return 'PHASE_STARTED';
      case 'COMPLETE':
        return 'PHASE_COMPLETED';
      case 'CANCEL':
        return 'PHASE_CANCELLED';
    }
  }

  private historyEvent(
    actor: AuthenticatedPlatformUser,
    action: TreatmentPlanHistoryAction,
    occurredAt: Date,
    fromVersion: number,
    changedFields: string[],
    phaseId: string | null,
  ): TreatmentPlanHistoryEvent {
    return {
      id: randomUUID(),
      action,
      actorUserId: actor.userId,
      occurredAt,
      fromVersion,
      toVersion: fromVersion + 1,
      changedFields,
      phaseId,
    };
  }

  private async accessScope(context: TrustedTenantContext): Promise<TreatmentPlanAccessScope> {
    const membershipScope = await this.staffScopes.resolveMembershipScope(context);
    if (membershipScope === null) return { unrestricted: true, facilityIds: [], branchIds: [] };
    return {
      unrestricted: false,
      facilityIds: membershipScope.facilities.map(({ id }) => id.toLowerCase()),
      branchIds: membershipScope.branches.map(({ id }) => id.toLowerCase()),
    };
  }

  private async assertLocationScope(
    context: TrustedTenantContext,
    facilityId: string,
    branchId: string | null,
    hideOutOfScope = false,
  ): Promise<void> {
    const scope = await this.accessScope(context);
    if (
      scope.unrestricted ||
      scope.facilityIds.includes(facilityId.toLowerCase()) ||
      (branchId !== null && scope.branchIds.includes(branchId.toLowerCase()))
    ) {
      return;
    }
    if (hideOutOfScope) throw new TreatmentPlanNotFoundError();
    throw new TreatmentPlanScopeError();
  }

  private assertEditable(plan: TreatmentPlan): void {
    if (plan.status === 'COMPLETED' || plan.status === 'CANCELLED') {
      throw new TreatmentPlanConflictError();
    }
  }

  private assertPhaseSchedule(phase: TreatmentPlanPhase): void {
    if (phase.followUpAt && phase.followUpAt < phase.plannedFor) {
      throw new TreatmentPlanInputError();
    }
  }

  private assertVersion(plan: TreatmentPlan, expectedVersion: number): void {
    if (plan.version !== expectedVersion) throw new TreatmentPlanConflictError();
  }

  private assertActor(context: TrustedTenantContext, actor: AuthenticatedPlatformUser): void {
    if (
      !actor ||
      typeof actor.userId !== 'string' ||
      actor.userId.toLowerCase() !== context.platformUserId.toLowerCase()
    ) {
      throw new TreatmentPlanInputError();
    }
  }

  private async canReadFinance(context: TrustedTenantContext): Promise<boolean> {
    const grants = await this.authorization.getGrantedPermissionCodes(context, [
      'tenant.finance.read',
    ]);
    return grants.includes('tenant.finance.read');
  }

  private present(plan: TreatmentPlan, canReadFinance: boolean): TreatmentPlan {
    const response = structuredClone(plan);
    if (!canReadFinance) {
      response.phases = response.phases.map((phase) => {
        const invoiceCount = phase.invoiceIds.length;
        return {
          ...phase,
          invoiceIds: [],
          invoiceCount,
        } as TreatmentPlan['phases'][number];
      });
    }
    return response;
  }
}
