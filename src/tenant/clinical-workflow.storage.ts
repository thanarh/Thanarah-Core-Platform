import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import type {
  ClinicalWorkHistoryEvent,
  ClinicalWorkListFilter,
  ClinicalWorkListResult,
  ClinicalWorkOrder,
  ClinicalWorkStatus,
} from './clinical-workflow.model';

export type ClinicalWorkMutationPatch = Partial<
  Pick<
    ClinicalWorkOrder,
    | 'status'
    | 'labResult'
    | 'imagingReport'
    | 'insuranceDecision'
    | 'signedAt'
    | 'signedBy'
    | 'dispensedAt'
    | 'dispensedBy'
    | 'submittedAt'
    | 'submittedBy'
    | 'cancelledAt'
    | 'cancelledBy'
    | 'cancellationReason'
  >
> &
  Pick<ClinicalWorkOrder, 'updatedAt' | 'updatedBy'>;

export interface ClinicalWorkStorage {
  create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: ClinicalWorkOrder,
  ): Promise<ClinicalWorkOrder>;
  list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: ClinicalWorkListFilter,
  ): Promise<ClinicalWorkListResult>;
  findById(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicalWorkOrder | null>;
  update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    expectedStatus: ClinicalWorkStatus,
    patch: ClinicalWorkMutationPatch,
    event: ClinicalWorkHistoryEvent,
  ): Promise<ClinicalWorkOrder | null>;
}

export const CLINICAL_WORK_STORAGE = Symbol('CLINICAL_WORK_STORAGE');
export const CLINICAL_WORK_REPOSITORY = Symbol('CLINICAL_WORK_REPOSITORY');
