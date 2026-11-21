import { Injectable } from '@nestjs/common';
import { TenantStorageNotConfiguredError } from './tenant-storage.errors';
import type { ClinicalWorkStorage } from './clinical-workflow.storage';

@Injectable()
export class UnconfiguredClinicalWorkStorage implements ClinicalWorkStorage {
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
