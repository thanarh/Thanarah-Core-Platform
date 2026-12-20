import { Injectable } from '@nestjs/common';
import { TenantStorageNotConfiguredError } from './tenant-storage.errors';
import type { TreatmentPlanStorage } from './treatment-plan.storage';

@Injectable()
export class UnconfiguredTreatmentPlanStorage implements TreatmentPlanStorage {
  create(): never {
    throw new TenantStorageNotConfiguredError();
  }
  list(): never {
    throw new TenantStorageNotConfiguredError();
  }
  findById(): never {
    throw new TenantStorageNotConfiguredError();
  }
  update(): never {
    throw new TenantStorageNotConfiguredError();
  }
}
