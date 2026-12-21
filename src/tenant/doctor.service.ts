import { Inject, Injectable } from '@nestjs/common';
import {
  PlatformAuditEventType,
  StaffStatus,
  TenantCatalogStatus,
  TenantStatus,
} from '../common/domain-enums';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import type { TrustedSecurityContext } from '../platform-security/platform-security.types';
import { TenantContextInvalidError, TenantContextRequiredError } from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import { hasValidTenantActorIdentity } from './tenant-context.contract';
import { tenantIdSchema } from './tenant.dto';
import {
  createDoctorSchema,
  doctorDepartmentAssignmentSchema,
  doctorIdSchema,
  doctorServiceAssignmentLocationSchema,
  doctorServiceAssignmentSchema,
  doctorSpecialtyAssignmentSchema,
  listDoctorsQuerySchema,
  updateDoctorSchema,
  type CreateDoctorInput,
  type DoctorDepartmentAssignmentInput,
  type DoctorServiceAssignmentInput,
  type DoctorServiceAssignmentLocation,
  type DoctorSpecialtyAssignmentInput,
  type ListDoctorsQuery,
  type UpdateDoctorInput,
} from './doctor.dto';
import {
  DoctorAlreadyExistsError,
  DoctorAssignmentConflictError,
  DoctorAssignmentNotFoundError,
  DoctorAssignmentTargetNotFoundError,
  DoctorIdInvalidError,
  DoctorInputValidationError,
  DoctorLifecycleConflictError,
  DoctorNotFoundError,
  DoctorProfessionalCodeConflictError,
  DoctorServiceAssignmentConflictError,
  DoctorServiceAssignmentNotFoundError,
  DoctorServiceAssignmentScopeConflictError,
  DoctorServiceAssignmentTargetNotFoundError,
  DoctorStaffIneligibleError,
  DoctorStaffNotFoundError,
  DoctorTenantUnavailableError,
} from './doctor.errors';
import {
  DOCTOR_PERSISTENCE,
  type CreateDoctorResult,
  type DoctorMutationResult,
  type DoctorPersistencePort,
  type DoctorRecord,
  type DoctorServiceAssignmentRecord,
} from '../persistence/platform-persistence.ports';

export type DoctorAuditContext = Pick<
  TrustedSecurityContext,
  'requestId' | 'ipAddress' | 'userAgent'
>;

export interface DoctorDepartmentResponse {
  id: string;
  name: string;
  status: TenantCatalogStatus;
  assignedAt: Date;
}

export interface DoctorSpecialtyResponse {
  id: string;
  name: string;
  status: TenantCatalogStatus;
  assignedAt: Date;
}

export type DoctorServiceAssignmentResponse = DoctorServiceAssignmentRecord;

export interface DoctorResponse {
  id: string;
  tenantId: string;
  staffId: string;
  staff: { id: string; displayName: string; status: StaffStatus };
  professionalDisplayName: string | null;
  professionalTitle: string | null;
  professionalCode: string | null;
  bio: string | null;
  status: StaffStatus;
  operationallyActive: boolean;
  departments: DoctorDepartmentResponse[];
  specialties: DoctorSpecialtyResponse[];
  statusChangedAt: Date;
  suspendedAt: Date | null;
  deactivatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DoctorListResponse {
  items: DoctorResponse[];
  limit: number;
  offset: number;
}

@Injectable()
export class DoctorService {
  constructor(
    @Inject(DOCTOR_PERSISTENCE) private readonly doctors: DoctorPersistencePort,
    private readonly audit: PlatformAuditService,
  ) {}

  async create(
    context: TrustedTenantContext,
    input: CreateDoctorInput,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const parsed = createDoctorSchema.safeParse(input);
    if (!parsed.success) throw new DoctorInputValidationError();

    const result = await this.doctors.create(tenantId, parsed.data);
    const doctor = this.createdRecord(result);

    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.DOCTOR_CREATED,
      actorUserId: actor.userId,
      subjectUserId: doctor.staff.userId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      ...requestContext,
      metadata: {
        doctorId: doctor.id,
        staffId: doctor.staffId,
        status: doctor.status,
        professionalFields: [
          'professionalDisplayName',
          'professionalTitle',
          'professionalCode',
          'bio',
        ].filter((field) => doctor[field as keyof DoctorRecord] !== null),
      },
    });
    for (const assignment of doctor.departmentAssignments) {
      await this.auditAssignment(
        PlatformAuditEventType.DOCTOR_DEPARTMENT_ASSIGNED,
        actor,
        tenantId,
        doctor,
        { departmentId: assignment.department.id },
        requestContext,
      );
    }
    for (const assignment of doctor.specialtyAssignments) {
      await this.auditAssignment(
        PlatformAuditEventType.DOCTOR_SPECIALTY_ASSIGNED,
        actor,
        tenantId,
        doctor,
        { specialtyId: assignment.specialty.id },
        requestContext,
      );
    }
    return this.present(doctor);
  }

  async list(context: TrustedTenantContext, query: ListDoctorsQuery): Promise<DoctorListResponse> {
    const tenantId = this.tenantId(context);
    const parsed = listDoctorsQuerySchema.safeParse(query);
    if (!parsed.success) throw new DoctorInputValidationError();
    const { limit, offset, status } = parsed.data;
    const items = await this.doctors.listForTenant(tenantId, { status, limit, offset });
    return { items: items.map((doctor) => this.present(doctor)), limit, offset };
  }

  async findById(context: TrustedTenantContext, doctorId: string): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    const id = this.id(doctorId);
    const doctor = await this.doctors.findByIdForTenant(tenantId, id);
    if (!doctor) throw new DoctorNotFoundError();
    return this.present(doctor);
  }

  async update(
    context: TrustedTenantContext,
    doctorId: string,
    input: UpdateDoctorInput,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const parsed = updateDoctorSchema.safeParse(input);
    if (!parsed.success) throw new DoctorInputValidationError();
    const current = await this.doctors.findByIdForTenant(tenantId, id);
    if (!current) throw new DoctorNotFoundError();
    const changedFields = (Object.keys(parsed.data) as Array<keyof UpdateDoctorInput>).filter(
      (field) => current[field] !== parsed.data[field],
    );
    if (changedFields.length === 0) return this.present(current);

    const updated = this.changedRecord(
      await this.doctors.updateForTenant(tenantId, id, parsed.data),
    );
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.DOCTOR_UPDATED,
      actorUserId: actor.userId,
      subjectUserId: updated.staff.userId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      ...requestContext,
      metadata: {
        doctorId: updated.id,
        staffId: updated.staffId,
        changedFields: changedFields.join(','),
      },
    });
    return this.present(updated);
  }

  activate(
    context: TrustedTenantContext,
    doctorId: string,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    return this.transition(context, doctorId, StaffStatus.ACTIVE, actor, requestContext);
  }

  suspend(
    context: TrustedTenantContext,
    doctorId: string,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    return this.transition(context, doctorId, StaffStatus.SUSPENDED, actor, requestContext);
  }

  deactivate(
    context: TrustedTenantContext,
    doctorId: string,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    return this.transition(context, doctorId, StaffStatus.DEACTIVATED, actor, requestContext);
  }

  async listDepartments(
    context: TrustedTenantContext,
    doctorId: string,
  ): Promise<{ items: DoctorDepartmentResponse[] }> {
    const doctor = await this.findById(context, doctorId);
    return { items: doctor.departments };
  }

  async assignDepartment(
    context: TrustedTenantContext,
    doctorId: string,
    input: DoctorDepartmentAssignmentInput,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const parsed = doctorDepartmentAssignmentSchema.safeParse(input);
    if (!parsed.success) throw new DoctorInputValidationError();
    const updated = this.changedRecord(
      await this.doctors.assignDepartment(tenantId, id, parsed.data.departmentId),
      'department',
    );
    await this.auditAssignment(
      PlatformAuditEventType.DOCTOR_DEPARTMENT_ASSIGNED,
      actor,
      tenantId,
      updated,
      { departmentId: parsed.data.departmentId },
      requestContext,
    );
    return this.present(updated);
  }

  async unassignDepartment(
    context: TrustedTenantContext,
    doctorId: string,
    departmentId: string,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const targetId = this.id(departmentId);
    const updated = this.changedRecord(
      await this.doctors.unassignDepartment(tenantId, id, targetId),
      'department',
    );
    await this.auditAssignment(
      PlatformAuditEventType.DOCTOR_DEPARTMENT_UNASSIGNED,
      actor,
      tenantId,
      updated,
      { departmentId: targetId },
      requestContext,
    );
    return this.present(updated);
  }

  async listSpecialties(
    context: TrustedTenantContext,
    doctorId: string,
  ): Promise<{ items: DoctorSpecialtyResponse[] }> {
    const doctor = await this.findById(context, doctorId);
    return { items: doctor.specialties };
  }

  async listServiceAssignments(
    context: TrustedTenantContext,
    doctorId: string,
  ): Promise<{ items: DoctorServiceAssignmentResponse[] }> {
    const tenantId = this.tenantId(context);
    const id = this.id(doctorId);
    if (!(await this.doctors.findByIdForTenant(tenantId, id))) throw new DoctorNotFoundError();
    const items = await this.doctors.listServiceAssignments(tenantId, id);
    return { items };
  }

  async assignService(
    context: TrustedTenantContext,
    doctorId: string,
    input: DoctorServiceAssignmentInput,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorServiceAssignmentResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const parsed = doctorServiceAssignmentSchema.safeParse(input);
    if (!parsed.success) throw new DoctorInputValidationError();
    const assignment = this.serviceAssignmentChanged(
      await this.doctors.assignService(tenantId, id, {
        serviceId: parsed.data.serviceId,
        facilityId: parsed.data.facilityId,
        branchId: parsed.data.branchId,
      }),
    );
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.DOCTOR_SERVICE_ASSIGNED,
      actorUserId: actor.userId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      ...requestContext,
      metadata: {
        doctorId: id,
        serviceId: assignment.serviceId,
        facilityId: assignment.facilityId,
        branchId: assignment.branchId,
        scopeType: assignment.scopeType,
      },
    });
    return assignment;
  }

  async unassignService(
    context: TrustedTenantContext,
    doctorId: string,
    serviceId: string,
    location: DoctorServiceAssignmentLocation,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorServiceAssignmentResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const targetId = this.id(serviceId);
    const parsed = doctorServiceAssignmentLocationSchema.safeParse(location);
    if (!parsed.success) throw new DoctorInputValidationError();
    const assignment = this.serviceAssignmentChanged(
      await this.doctors.unassignService(tenantId, id, {
        serviceId: targetId,
        facilityId: parsed.data.facilityId,
        branchId: parsed.data.branchId,
      }),
    );
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.DOCTOR_SERVICE_UNASSIGNED,
      actorUserId: actor.userId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      ...requestContext,
      metadata: {
        doctorId: id,
        serviceId: targetId,
        facilityId: assignment.facilityId,
        branchId: assignment.branchId,
        scopeType: assignment.scopeType,
      },
    });
    return assignment;
  }

  async hasServiceAssignment(
    context: TrustedTenantContext,
    doctorId: string,
    serviceId: string,
    facilityId: string,
    branchId: string | null,
  ): Promise<boolean> {
    const tenantId = this.tenantId(context);
    const id = this.id(doctorId);
    const service = this.id(serviceId);
    const facility = this.id(facilityId);
    const branch = branchId === null ? null : this.id(branchId);
    return this.doctors.hasServiceAssignment(tenantId, id, service, facility, branch);
  }

  async assignSpecialty(
    context: TrustedTenantContext,
    doctorId: string,
    input: DoctorSpecialtyAssignmentInput,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const parsed = doctorSpecialtyAssignmentSchema.safeParse(input);
    if (!parsed.success) throw new DoctorInputValidationError();
    const updated = this.changedRecord(
      await this.doctors.assignSpecialty(tenantId, id, parsed.data.specialtyId),
      'specialty',
    );
    await this.auditAssignment(
      PlatformAuditEventType.DOCTOR_SPECIALTY_ASSIGNED,
      actor,
      tenantId,
      updated,
      { specialtyId: parsed.data.specialtyId },
      requestContext,
    );
    return this.present(updated);
  }

  async unassignSpecialty(
    context: TrustedTenantContext,
    doctorId: string,
    specialtyId: string,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext = {},
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const targetId = this.id(specialtyId);
    const updated = this.changedRecord(
      await this.doctors.unassignSpecialty(tenantId, id, targetId),
      'specialty',
    );
    await this.auditAssignment(
      PlatformAuditEventType.DOCTOR_SPECIALTY_UNASSIGNED,
      actor,
      tenantId,
      updated,
      { specialtyId: targetId },
      requestContext,
    );
    return this.present(updated);
  }

  private async transition(
    context: TrustedTenantContext,
    doctorId: string,
    nextStatus: StaffStatus,
    actor: AuthenticatedPlatformUser,
    requestContext: DoctorAuditContext,
  ): Promise<DoctorResponse> {
    const tenantId = this.tenantId(context);
    this.assertActor(context, actor);
    const id = this.id(doctorId);
    const current = await this.doctors.findByIdForTenant(tenantId, id);
    if (!current) throw new DoctorNotFoundError();
    if (current.status === nextStatus) return this.present(current);
    if (!this.canTransition(current.status, nextStatus)) {
      throw new DoctorLifecycleConflictError();
    }
    const result = await this.doctors.changeStatusIfCurrent(
      tenantId,
      id,
      current.status,
      nextStatus,
      new Date(),
    );
    if (result.kind === 'not-changed') {
      const latest = await this.doctors.findByIdForTenant(tenantId, id);
      if (!latest) throw new DoctorNotFoundError();
      if (latest.status === nextStatus) return this.present(latest);
      throw new DoctorLifecycleConflictError();
    }
    const updated = this.changedRecord(result);
    await this.audit.recordAudit({
      eventType: this.statusAuditEvent(nextStatus),
      actorUserId: actor.userId,
      subjectUserId: updated.staff.userId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      ...requestContext,
      metadata: {
        doctorId: updated.id,
        staffId: updated.staffId,
        fromStatus: current.status,
        toStatus: updated.status,
      },
    });
    return this.present(updated);
  }

  private async auditAssignment(
    eventType: PlatformAuditEventType,
    actor: AuthenticatedPlatformUser,
    tenantId: string,
    doctor: DoctorRecord,
    target: { departmentId: string } | { specialtyId: string },
    requestContext: DoctorAuditContext,
  ): Promise<void> {
    await this.audit.recordAudit({
      eventType,
      actorUserId: actor.userId,
      subjectUserId: doctor.staff.userId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      ...requestContext,
      metadata: { doctorId: doctor.id, staffId: doctor.staffId, ...target },
    });
  }

  private createdRecord(result: CreateDoctorResult): DoctorRecord {
    if (result.kind === 'created') return result.doctor;
    if (result.kind === 'tenant-inactive') throw new DoctorTenantUnavailableError();
    if (result.kind === 'staff-not-found') throw new DoctorStaffNotFoundError();
    if (result.kind === 'staff-ineligible') throw new DoctorStaffIneligibleError();
    if (result.kind === 'professional-code-conflict') {
      throw new DoctorProfessionalCodeConflictError();
    }
    if (result.kind === 'already-exists') throw new DoctorAlreadyExistsError();
    throw new DoctorAssignmentTargetNotFoundError('catalog');
  }

  private changedRecord(
    result: DoctorMutationResult,
    target?: 'department' | 'specialty',
  ): DoctorRecord {
    if (result.kind === 'changed') return result.doctor;
    if (result.kind === 'tenant-inactive') throw new DoctorTenantUnavailableError();
    if (result.kind === 'not-found') throw new DoctorNotFoundError();
    if (result.kind === 'doctor-deactivated') throw new DoctorLifecycleConflictError();
    if (result.kind === 'professional-code-conflict') {
      throw new DoctorProfessionalCodeConflictError();
    }
    if (result.kind === 'assignment-target-not-found') {
      throw new DoctorAssignmentTargetNotFoundError(target ?? 'catalog');
    }
    if (result.kind === 'assignment-conflict') {
      throw new DoctorAssignmentConflictError(target ?? 'department');
    }
    if (result.kind === 'assignment-not-found') {
      throw new DoctorAssignmentNotFoundError(target ?? 'department');
    }
    throw new DoctorLifecycleConflictError();
  }

  private serviceAssignmentChanged(
    result: Awaited<ReturnType<DoctorPersistencePort['assignService']>>,
  ): DoctorServiceAssignmentRecord {
    if (result.kind === 'changed') return result.assignment;
    if (result.kind === 'tenant-inactive') throw new DoctorTenantUnavailableError();
    if (result.kind === 'doctor-not-found') throw new DoctorNotFoundError();
    if (result.kind === 'doctor-deactivated') throw new DoctorLifecycleConflictError();
    if (result.kind === 'target-not-found') throw new DoctorServiceAssignmentTargetNotFoundError();
    if (result.kind === 'doctor-out-of-scope')
      throw new DoctorServiceAssignmentScopeConflictError();
    if (result.kind === 'assignment-conflict') throw new DoctorServiceAssignmentConflictError();
    throw new DoctorServiceAssignmentNotFoundError();
  }

  private tenantId(context: TrustedTenantContext): string {
    if (!context) throw new TenantContextRequiredError();
    if (
      !tenantIdSchema.safeParse(context.tenantId).success ||
      !hasValidTenantActorIdentity(context) ||
      !z.string().uuid().safeParse(context.platformUserId).success
    ) {
      throw new TenantContextInvalidError();
    }
    return context.tenantId.toLowerCase();
  }

  private id(id: string): string {
    const parsed = doctorIdSchema.safeParse(id);
    if (!parsed.success) throw new DoctorIdInvalidError();
    return parsed.data;
  }

  private assertActor(context: TrustedTenantContext, actor: AuthenticatedPlatformUser): void {
    if (
      !actor ||
      typeof actor.userId !== 'string' ||
      actor.userId.toLowerCase() !== context.platformUserId.toLowerCase()
    ) {
      throw new TenantContextInvalidError();
    }
  }

  private canTransition(current: StaffStatus, next: StaffStatus): boolean {
    if (current === StaffStatus.ACTIVE) {
      return next === StaffStatus.SUSPENDED || next === StaffStatus.DEACTIVATED;
    }
    if (current === StaffStatus.SUSPENDED) {
      return next === StaffStatus.ACTIVE || next === StaffStatus.DEACTIVATED;
    }
    return false;
  }

  private statusAuditEvent(status: StaffStatus): PlatformAuditEventType {
    if (status === StaffStatus.SUSPENDED) return PlatformAuditEventType.DOCTOR_SUSPENDED;
    if (status === StaffStatus.ACTIVE) return PlatformAuditEventType.DOCTOR_ACTIVATED;
    return PlatformAuditEventType.DOCTOR_DEACTIVATED;
  }

  private present(record: DoctorRecord): DoctorResponse {
    return {
      id: record.id,
      tenantId: record.tenantId,
      staffId: record.staffId,
      staff: {
        id: record.staff.id,
        displayName: record.staff.displayName,
        status: record.staff.status,
      },
      professionalDisplayName: record.professionalDisplayName,
      professionalTitle: record.professionalTitle,
      professionalCode: record.professionalCode,
      bio: record.bio,
      status: record.status,
      operationallyActive:
        record.tenant.status === TenantStatus.ACTIVE &&
        record.staff.status === StaffStatus.ACTIVE &&
        record.status === StaffStatus.ACTIVE,
      departments: record.departmentAssignments.map(({ createdAt, department }) => ({
        ...department,
        assignedAt: createdAt,
      })),
      specialties: record.specialtyAssignments.map(({ createdAt, specialty }) => ({
        ...specialty,
        assignedAt: createdAt,
      })),
      statusChangedAt: record.statusChangedAt,
      suspendedAt: record.suspendedAt,
      deactivatedAt: record.deactivatedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
