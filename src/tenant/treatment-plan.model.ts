export type TreatmentPlanStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type TreatmentPlanPhaseStatus =
  'PLANNED' | 'APPROVED' | 'IN_PROGRESS' | 'COMPLETED' | 'DECLINED' | 'CANCELLED';
export type TreatmentPlanApprovalStatus = 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'DECLINED';
export type TreatmentPlanTransition = 'APPROVE' | 'DECLINE' | 'START' | 'COMPLETE' | 'CANCEL';

export interface TreatmentPlanPhase {
  id: string;
  serviceId: string;
  serviceCode: string | null;
  serviceName: string;
  plannedFor: string;
  followUpAt: string | null;
  notes: string | null;
  status: TreatmentPlanPhaseStatus;
  approvalRequired: boolean;
  approvalStatus: TreatmentPlanApprovalStatus;
  approvalReason: string | null;
  cancellationReason: string | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  encounterId: string | null;
  encounterServiceId: string | null;
  invoiceIds: string[];
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}

export type TreatmentPlanHistoryAction =
  | 'CREATED'
  | 'PHASE_UPDATED'
  | 'PHASE_APPROVED'
  | 'PHASE_DECLINED'
  | 'PHASE_STARTED'
  | 'PHASE_COMPLETED'
  | 'PHASE_CANCELLED'
  | 'CANCELLED';

/** Metadata only; never copy notes, patient details, or invoice contents into history. */
export interface TreatmentPlanHistoryEvent {
  id: string;
  action: TreatmentPlanHistoryAction;
  actorUserId: string;
  occurredAt: Date;
  fromVersion: number;
  toVersion: number;
  changedFields: string[];
  phaseId: string | null;
}

export interface TreatmentPlan {
  id: string;
  patientId: string;
  patientNumber: string;
  encounterId: string;
  doctorId: string;
  facilityId: string;
  branchId: string | null;
  title: string;
  notes: string | null;
  status: TreatmentPlanStatus;
  phases: TreatmentPlanPhase[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  history: TreatmentPlanHistoryEvent[];
}

export interface TreatmentPlanAccessScope {
  unrestricted: boolean;
  facilityIds: string[];
  branchIds: string[];
}

export interface TreatmentPlanListFilter {
  patientId?: string;
  encounterId?: string;
  status?: TreatmentPlanStatus;
  accessScope: TreatmentPlanAccessScope;
  limit: number;
  offset: number;
}

export interface TreatmentPlanListResult {
  items: TreatmentPlan[];
  total: number;
  limit: number;
  offset: number;
  hasNext: boolean;
}
