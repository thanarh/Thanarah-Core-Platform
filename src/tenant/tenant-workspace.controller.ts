import { Controller, Get, Inject, Optional, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { TenantAuthorizationService } from './tenant-authorization.service';
import {
  TENANT_MEMBERSHIP_PERSISTENCE,
  type TenantMembershipPersistencePort,
} from '../persistence/platform-persistence.ports';
import { TenantWorkspaceListResponseDto } from './tenant-workspace.openapi';
import { PlatformAuthorizationService } from '../auth/services/platform-authorization.service';
import { TenantService } from './tenant.service';
import { TenantStatus } from '../common/domain-enums';
import { TENANT_PERMISSION_CODES } from './tenant-authorization.constants';

@ApiTags('Tenant Workspace')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/session/tenants`)
export class TenantWorkspaceController {
  constructor(
    @Inject(TENANT_MEMBERSHIP_PERSISTENCE)
    private readonly memberships: TenantMembershipPersistencePort,
    private readonly authorization: TenantAuthorizationService,
    @Optional()
    @Inject(PlatformAuthorizationService)
    private readonly platformAuthorization?: PlatformAuthorizationService,
    @Optional() @Inject(TenantService) private readonly tenants?: TenantService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List active tenant workspaces and server-resolved permissions',
    description:
      'Ordinary users receive active memberships. SUPER_ADMIN receives active tenant support workspaces without a synthetic membership.',
  })
  @ApiOkResponse({ type: TenantWorkspaceListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Platform authentication is required' })
  async list(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): Promise<TenantWorkspaceListResponseDto> {
    const roleCodes = this.platformAuthorization
      ? await this.platformAuthorization.getRoleCodes(actor.userId)
      : [];
    if (roleCodes.includes('SUPER_ADMIN') && this.tenants) {
      const items: TenantWorkspaceListResponseDto['items'] = [];
      for (let offset = 0; offset < 100_000; offset += 100) {
        const page = await this.tenants.list({
          status: TenantStatus.ACTIVE,
          limit: 100,
          offset,
        });
        items.push(
          ...page.items.map((tenant) => ({
            tenantId: tenant.id,
            displayName: tenant.displayName,
            slug: tenant.slug,
            membershipId: null,
            permissionCodes: [...TENANT_PERMISSION_CODES],
            platformAdminAccess: true,
          })),
        );
        if (page.items.length < 100) break;
      }
      return { items };
    }

    const memberships = await this.memberships.listActiveForPlatformUser(actor.userId);
    const resolvedItems = await Promise.all(
      memberships.map(async (membership) => {
        const permissionCodes = await this.authorization.resolveActivePermissionCodes({
          tenantId: membership.tenantId,
          membershipId: membership.id,
          platformUserId: actor.userId,
        });
        if (permissionCodes === null) return null;

        return {
          tenantId: membership.tenantId,
          displayName: membership.tenant.displayName,
          slug: membership.tenant.slug,
          membershipId: membership.id,
          permissionCodes,
        };
      }),
    );
    const items = resolvedItems.filter((item) => item !== null);

    return { items };
  }
}
