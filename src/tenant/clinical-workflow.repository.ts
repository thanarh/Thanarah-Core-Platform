import { Inject, Injectable } from '@nestjs/common';
import {
  TenantContextInvalidError,
  TenantContextRequiredError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from './tenant-storage.errors';
import type { TenantStorageResolver, TenantStorageRoute } from './tenant-storage.contract';
import { TENANT_STORAGE_RESOLVER } from './tenant-storage.resolver';
import type {
  ClinicalWorkHistoryEvent,
  ClinicalWorkListFilter,
  ClinicalWorkListResult,
  ClinicalWorkOrder,
  ClinicalWorkStatus,
} from './clinical-workflow.model';
import { ClinicalWorkStateConflictError } from './clinical-workflow.errors';
import type { ClinicalWorkMutationPatch, ClinicalWorkStorage } from './clinical-workflow.storage';
import { CLINICAL_WORK_STORAGE } from './clinical-workflow.storage';

export interface ClinicalWorkRepository {
  create(context: TrustedTenantContext, record: ClinicalWorkOrder): Promise<ClinicalWorkOrder>;
  list(
    context: TrustedTenantContext,
    filter: ClinicalWorkListFilter,
  ): Promise<ClinicalWorkListResult>;
  findById(context: TrustedTenantContext, id: string): Promise<ClinicalWorkOrder | null>;
  update(
    context: TrustedTenantContext,
    id: string,
    expectedVersion: number,
    expectedStatus: ClinicalWorkStatus,
    patch: ClinicalWorkMutationPatch,
    event: ClinicalWorkHistoryEvent,
  ): Promise<ClinicalWorkOrder | null>;
}

@Injectable()
export class TenantStorageClinicalWorkRepository implements ClinicalWorkRepository {
  constructor(
    @Inject(TENANT_STORAGE_RESOLVER)
    private readonly resolver: TenantStorageResolver,
    @Inject(CLINICAL_WORK_STORAGE)
    private readonly storage: ClinicalWorkStorage,
  ) {}

  create(context: TrustedTenantContext, record: ClinicalWorkOrder): Promise<ClinicalWorkOrder> {
    return this.withRoute(context, (route) => this.storage.create(context, route, record));
  }

  list(
    context: TrustedTenantContext,
    filter: ClinicalWorkListFilter,
  ): Promise<ClinicalWorkListResult> {
    return this.withRoute(context, (route) => this.storage.list(context, route, filter));
  }

  findById(context: TrustedTenantContext, id: string): Promise<ClinicalWorkOrder | null> {
    return this.withRoute(context, (route) => this.storage.findById(context, route, id));
  }

  update(
    context: TrustedTenantContext,
    id: string,
    expectedVersion: number,
    expectedStatus: ClinicalWorkStatus,
    patch: ClinicalWorkMutationPatch,
    event: ClinicalWorkHistoryEvent,
  ): Promise<ClinicalWorkOrder | null> {
    return this.withRoute(context, async (route) => {
      const updated = await this.storage.update(
        context,
        route,
        id,
        expectedVersion,
        expectedStatus,
        patch,
        event,
      );
      if (!updated) throw new ClinicalWorkStateConflictError();
      return updated;
    });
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
        error instanceof TenantStorageUnavailableError ||
        error instanceof ClinicalWorkStateConflictError
      ) {
        throw error;
      }
      throw new TenantStorageUnavailableError();
    }
  }
}
