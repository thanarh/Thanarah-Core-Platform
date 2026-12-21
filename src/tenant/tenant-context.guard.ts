import { CanActivate, ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantContextRequiredError } from './tenant-context.contract';
import { PlatformAuthorizationService } from '../auth/services/platform-authorization.service';
import { TenantStatus } from '../common/domain-enums';
import { TenantService } from './tenant.service';
import {
  TenantMembershipValidatorService,
  TrustedTenantContextFactoryService,
} from './tenant-context.service';

declare module 'fastify' {
  interface FastifyRequest {
    trustedTenantContext?: TrustedTenantContext;
  }
}

@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(
    private readonly memberships: TenantMembershipValidatorService,
    private readonly contextFactory: TrustedTenantContextFactoryService,
    @Optional()
    @Inject(PlatformAuthorizationService)
    private readonly platformAuthorization?: PlatformAuthorizationService,
    @Optional() @Inject(TenantService) private readonly tenants?: TenantService,
  ) {}

  async canActivate(executionContext: ExecutionContext): Promise<boolean> {
    const request = executionContext.switchToHttp().getRequest<FastifyRequest>();
    const authenticatedPlatformUser = request.authenticatedPlatformUser;
    if (!authenticatedPlatformUser) throw new TenantContextRequiredError();

    const params = request.params;
    if (!params || typeof params !== 'object' || !('tenantId' in params)) {
      throw new TenantContextRequiredError();
    }
    const tenantIdCandidate = (params as Record<string, unknown>).tenantId;
    if (typeof tenantIdCandidate !== 'string' || !tenantIdCandidate.trim()) {
      throw new TenantContextRequiredError();
    }

    const roleCodes = this.platformAuthorization
      ? await this.platformAuthorization.getRoleCodes(authenticatedPlatformUser.userId)
      : [];
    if (roleCodes.includes('SUPER_ADMIN')) {
      if (!this.tenants) throw new TenantContextRequiredError();
      const tenant = await this.tenants.findById(tenantIdCandidate);
      if (tenant.status !== TenantStatus.ACTIVE) throw new TenantContextRequiredError();
      request.trustedTenantContext = this.contextFactory.fromPlatformSuperAdmin(
        tenant.id,
        authenticatedPlatformUser.userId,
      );
    } else {
      const membership = await this.memberships.validateMembership({
        authenticatedPlatformUser,
        tenantIdCandidate,
      });
      request.trustedTenantContext = this.contextFactory.fromValidatedMembership(membership);
    }
    return true;
  }
}
