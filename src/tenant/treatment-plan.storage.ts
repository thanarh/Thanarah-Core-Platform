import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import type {
  TreatmentPlan,
  TreatmentPlanListFilter,
  TreatmentPlanListResult,
} from './treatment-plan.model';

export interface TreatmentPlanMutation {
  plan: TreatmentPlan;
}

export interface TreatmentPlanStorage {
  create(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan>;
  list(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    filter: TreatmentPlanListFilter,
  ): Promise<TreatmentPlanListResult>;
  findById(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<TreatmentPlan | null>;
  update(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    expectedVersion: number,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan | null>;
}

export const TREATMENT_PLAN_STORAGE = Symbol('TREATMENT_PLAN_STORAGE');
export const TREATMENT_PLAN_REPOSITORY = Symbol('TREATMENT_PLAN_REPOSITORY');
