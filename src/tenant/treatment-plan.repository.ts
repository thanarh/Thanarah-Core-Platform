import { Inject, Injectable } from '@nestjs/common';
import type { TrustedTenantContext } from './tenant-context.contract';
import {
  TenantContextInvalidError,
  TenantContextRequiredError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from './tenant-storage.errors';
import type { TenantStorageResolver, TenantStorageRoute } from './tenant-storage.contract';
import { TENANT_STORAGE_RESOLVER } from './tenant-storage.resolver';
import type {
  TreatmentPlan,
  TreatmentPlanListFilter,
  TreatmentPlanListResult,
} from './treatment-plan.model';
import type { TreatmentPlanStorage } from './treatment-plan.storage';
import { TREATMENT_PLAN_STORAGE } from './treatment-plan.storage';

export interface TreatmentPlanRepository {
  create(context: TrustedTenantContext, record: TreatmentPlan): Promise<TreatmentPlan>;
  list(
    context: TrustedTenantContext,
    filter: TreatmentPlanListFilter,
  ): Promise<TreatmentPlanListResult>;
  findById(context: TrustedTenantContext, id: string): Promise<TreatmentPlan | null>;
  update(
    context: TrustedTenantContext,
    id: string,
    expectedVersion: number,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan | null>;
}

@Injectable()
export class TenantStorageTreatmentPlanRepository implements TreatmentPlanRepository {
  constructor(
    @Inject(TENANT_STORAGE_RESOLVER)
    private readonly resolver: TenantStorageResolver,
    @Inject(TREATMENT_PLAN_STORAGE)
    private readonly storage: TreatmentPlanStorage,
  ) {}

  create(context: TrustedTenantContext, record: TreatmentPlan): Promise<TreatmentPlan> {
    return this.withRoute(context, (route) => this.storage.create(context, route, record));
  }

  list(
    context: TrustedTenantContext,
    filter: TreatmentPlanListFilter,
  ): Promise<TreatmentPlanListResult> {
    return this.withRoute(context, (route) => this.storage.list(context, route, filter));
  }

  findById(context: TrustedTenantContext, id: string): Promise<TreatmentPlan | null> {
    return this.withRoute(context, (route) => this.storage.findById(context, route, id));
  }

  update(
    context: TrustedTenantContext,
    id: string,
    expectedVersion: number,
    record: TreatmentPlan,
  ): Promise<TreatmentPlan | null> {
    return this.withRoute(context, (route) =>
      this.storage.update(context, route, id, expectedVersion, record),
    );
  }

  private async withRoute<T>(
    context: TrustedTenantContext,
    operation: (route: TenantStorageRoute) => Promise<T>,
  ): Promise<T> {
    if (!context) throw new TenantContextRequiredError();
    if (!isWellFormedTrustedTenantContext(context)) throw new TenantContextInvalidError();
    try {
      return await operation(await this.resolver.resolve(context));
    } catch (error) {
      if (
        error instanceof TenantContextRequiredError ||
        error instanceof TenantContextInvalidError ||
        error instanceof TenantStorageNotConfiguredError ||
        error instanceof TenantStorageUnavailableError
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }
}
