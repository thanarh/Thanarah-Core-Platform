export const ClinicalWorkKind = {
  PRESCRIPTION: 'PRESCRIPTION',
  LAB: 'LAB',
  IMAGING: 'IMAGING',
  INSURANCE: 'INSURANCE',
} as const;

export type ClinicalWorkKind = (typeof ClinicalWorkKind)[keyof typeof ClinicalWorkKind];

export type ClinicalWorkStatus =
  | 'DRAFT'
  | 'SIGNED'
  | 'DISPENSED'
  | 'ORDERED'
  | 'RESULTED'
  | 'REPORTED'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'DENIED'
  | 'CANCELLED';

export type ClinicalWorkDetails =
  | {
      medicationName: string;
      strength: string | null;
      dose: string;
      route: string;
      frequency: string;
      durationDays: number;
      quantity: number;
      refills: number;
      instructions: string | null;
    }
  | {
      tests: Array<{ name: string; specimen: string | null }>;
      priority: 'ROUTINE' | 'URGENT';
    }
  | {
      modality: 'XRAY' | 'CT' | 'MRI' | 'ULTRASOUND' | 'MAMMOGRAPHY' | 'FLUOROSCOPY' | 'OTHER';
      bodyRegion: string;
      priority: 'ROUTINE' | 'URGENT';
      indication: string | null;
    }
  | {
      payerName: string;
      serviceDescription: string;
      requestNotes: string | null;
    };

export interface ClinicalLabResult {
  results: Array<{
    testName: string;
    value: string;
    unit: string | null;
    referenceRange: string | null;
  }>;
  recordedAt: Date;
  recordedBy: string;
}

export interface ClinicalImagingReport {
  findings: string;
  impression: string;
  reportedAt: Date;
  reportedBy: string;
}

export interface ClinicalInsuranceDecision {
  decision: 'APPROVED' | 'DENIED';
  reason: string;
  decidedAt: Date;
  decidedBy: string;
}

export type ClinicalWorkHistoryAction =
  | 'CREATED'
  | 'SIGNED'
  | 'DISPENSED'
  | 'RESULT_RECORDED'
  | 'REPORT_RECORDED'
  | 'SUBMITTED'
  | 'REVIEWED'
  | 'CANCELLED';

/** Metadata only; clinical or financial content must not be copied into this trail. */
export interface ClinicalWorkHistoryEvent {
  id: string;
  action: ClinicalWorkHistoryAction;
  actorUserId: string;
  occurredAt: Date;
  fromVersion: number;
  toVersion: number;
  changedFields: string[];
}

export interface ClinicalWorkOrder {
  id: string;
  kind: ClinicalWorkKind;
  patientId: string;
  patientNumber: string;
  encounterId: string;
  doctorId: string;
  facilityId: string;
  branchId: string | null;
  status: ClinicalWorkStatus;
  details: ClinicalWorkDetails;
  labResult: ClinicalLabResult | null;
  imagingReport: ClinicalImagingReport | null;
  insuranceDecision: ClinicalInsuranceDecision | null;
  signedAt: Date | null;
  signedBy: string | null;
  dispensedAt: Date | null;
  dispensedBy: string | null;
  submittedAt: Date | null;
  submittedBy: string | null;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
  history: ClinicalWorkHistoryEvent[];
}

export interface ClinicalWorkAccessScope {
  unrestricted: boolean;
  facilityIds: string[];
  branchIds: string[];
}

export interface ClinicalWorkListFilter {
  kind?: ClinicalWorkKind;
  patientId?: string;
  encounterId?: string;
  status?: ClinicalWorkStatus;
  accessScope: ClinicalWorkAccessScope;
  limit: number;
  offset: number;
}

export interface ClinicalWorkListResult {
  items: ClinicalWorkOrder[];
  total: number;
  limit: number;
  offset: number;
  hasNext: boolean;
}
