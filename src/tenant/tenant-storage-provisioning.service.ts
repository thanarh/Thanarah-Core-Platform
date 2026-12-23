import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { PlatformAuditEventType } from '../common/domain-enums';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import { TENANT_PERSISTENCE } from '../persistence/platform-persistence.ports';
import type { TenantPersistencePort } from '../persistence/platform-persistence.ports';
import { MongoTenantStorageActivationService } from '../platform-mongo/mongo-tenant-storage-activation.service';
import { MongoTenantStorageRegistryService } from '../platform-mongo/mongo-tenant-storage-registry.service';
import { ConfigService } from '../config/config.service';
import { TenantNotFoundError } from './tenant.errors';
import { tenantIdSchema } from './tenant.dto';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from './tenant-storage.errors';

export type TenantStorageProvisioningStatus =
  'READY' | 'NOT_CONFIGURED' | 'PENDING' | 'REVIEW_REQUIRED';

export interface TenantStorageProvisioningResult {
  status: TenantStorageProvisioningStatus;
}

export interface TenantStorageAuditContext {
  requestId?: string;
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class TenantStorageProvisioningService {
  constructor(
    @Inject(TENANT_PERSISTENCE) private readonly tenants: TenantPersistencePort,
    private readonly config: ConfigService,
    private readonly registry: MongoTenantStorageRegistryService,
    private readonly activation: MongoTenantStorageActivationService,
    private readonly audit: PlatformAuditService,
  ) {}

  async status(tenantIdInput: string): Promise<TenantStorageProvisioningResult> {
    const tenantId = this.validateTenantId(tenantIdInput);
    await this.assertTenantExists(tenantId);
    if (this.config.tenantStorageProvider !== 'mongodb') {
      throw new TenantStorageNotConfiguredError();
    }

    const targets = await this.registry.listTargetsForTenant(tenantId);
    if (targets.some((target) => target.status === 'ACTIVE' && target.isPrimary)) {
      return { status: 'READY' };
    }
    if (targets.length > 1) return { status: 'REVIEW_REQUIRED' };
    return { status: targets.length === 1 ? 'PENDING' : 'NOT_CONFIGURED' };
  }

  async provision(
    tenantIdInput: string,
    actor: AuthenticatedPlatformUser,
    context: TenantStorageAuditContext = {},
  ): Promise<TenantStorageProvisioningResult> {
    const tenantId = this.validateTenantId(tenantIdInput);
    await this.assertTenantExists(tenantId);
    if (this.config.tenantStorageProvider !== 'mongodb') {
      throw new TenantStorageNotConfiguredError();
    }

    let targets = await this.registry.listTargetsForTenant(tenantId);
    if (targets.some((target) => target.status === 'ACTIVE' && target.isPrimary)) {
      return { status: 'READY' };
    }
    if (targets.length > 1) {
      throw new ConflictException({
        code: 'TENANT_STORAGE_REVIEW_REQUIRED',
        message: 'Multiple storage targets exist; review them before changing clinic routing.',
      });
    }

    let target = targets[0];
    if (!target) {
      const databaseName = `thanarah_t_${tenantId.replaceAll('-', '')}`;
      try {
        target = await this.registry.registerTarget(tenantId, databaseName);
      } catch {
        // A retry may arrive after another request registered the same target.
        targets = await this.registry.listTargetsForTenant(tenantId);
        if (targets.length !== 1 || targets[0].databaseName !== databaseName) {
          throw new TenantStorageUnavailableError({
            stage: 'storage_target_registration',
            errorType: 'TargetRegistrationRejected',
          });
        }
        target = targets[0];
      }
    }

    if (target.status !== 'ACTIVE') {
      const activated = await this.activation.setTargetStatus(tenantId, target.id, 'ACTIVE');
      if (!activated) {
        throw new TenantStorageUnavailableError({
          stage: 'storage_target_activation',
          errorType: 'TargetNotActivated',
        });
      }
    }
    const primary = await this.activation.setPrimaryTarget(tenantId, target.id);
    if (!primary) {
      throw new TenantStorageUnavailableError({
        stage: 'storage_target_primary',
        errorType: 'PrimaryTargetNotSet',
      });
    }

    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.TENANT_STORAGE_CONFIGURED,
      actorUserId: actor.userId,
      sessionId: actor.sessionId,
      subjectTenantId: tenantId,
      ...context,
      metadata: { provider: 'MONGODB', status: 'ACTIVE', primary: true },
    });
    return { status: 'READY' };
  }

  private validateTenantId(value: string): string {
    const parsed = tenantIdSchema.safeParse(value);
    if (!parsed.success) throw new TenantStorageUnavailableError();
    return parsed.data;
  }

  private async assertTenantExists(tenantId: string): Promise<void> {
    if (!(await this.tenants.findById(tenantId))) throw new TenantNotFoundError();
  }
}
