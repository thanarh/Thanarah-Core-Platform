import { Inject, Injectable } from '@nestjs/common';
import { PlatformAuditEventType } from '../common/domain-enums';
import type { TenantAuthorizationService as TenantAuthorizationContract } from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TENANT_PERMISSION_CODES } from './tenant-authorization.constants';
import { TenantPermissionDeniedError } from './tenant-authorization.errors';
import { isTrustedPlatformSuperAdminTenantContext } from './tenant-context.contract';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import {
  TENANT_MEMBERSHIP_ROLE_PERSISTENCE,
  type TenantMembershipRolePersistencePort,
} from '../persistence/platform-persistence.ports';

@Injectable()
export class TenantAuthorizationService implements TenantAuthorizationContract {
  constructor(
    @Inject(TENANT_MEMBERSHIP_ROLE_PERSISTENCE)
    private readonly memberships: TenantMembershipRolePersistencePort,
    private readonly audit: PlatformAuditService,
  ) {}

  getEffectivePermissionCodes(context: TrustedTenantContext): Promise<string[]> {
    if (isTrustedPlatformSuperAdminTenantContext(context)) {
      return Promise.resolve([...TENANT_PERMISSION_CODES]);
    }
    return this.memberships.resolvePermissionCodes(context);
  }

  resolveActivePermissionCodes(context: {
    tenantId: string;
    membershipId: string;
    platformUserId: string;
  }): Promise<string[] | null> {
    return this.memberships.resolveActivePermissionCodes(context);
  }

  async getGrantedPermissionCodes(
    context: TrustedTenantContext,
    permissionCodes: readonly string[],
  ): Promise<string[]> {
    const requested = [...new Set(permissionCodes)];
    if (
      requested.some(
        (permissionCode) =>
          !(TENANT_PERMISSION_CODES as readonly string[]).includes(permissionCode),
      )
    ) {
      throw new TenantPermissionDeniedError();
    }

    if (!requested.length) return [];
    if (isTrustedPlatformSuperAdminTenantContext(context)) return requested;
    const effectivePermissions = new Set(await this.memberships.resolvePermissionCodes(context));
    const granted: string[] = [];

    for (const permissionCode of requested) {
      if (effectivePermissions.has(permissionCode)) {
        granted.push(permissionCode);
      } else {
        await this.audit.recordAudit({
          eventType: PlatformAuditEventType.TENANT_AUTHORIZATION_DENIED,
          actorUserId: context.platformUserId,
          subjectTenantId: context.tenantId,
          metadata: { permissionCode },
        });
      }
    }
    return granted;
  }

  async authorize(context: TrustedTenantContext, permissionCode: string): Promise<void> {
    const granted = await this.getGrantedPermissionCodes(context, [permissionCode]);
    if (!granted.includes(permissionCode)) throw new TenantPermissionDeniedError();
  }
}
