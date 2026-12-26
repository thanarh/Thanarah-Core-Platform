import { Body, Controller, Inject, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantAuthorizationGuard } from './tenant-authorization.guard';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantContextGuard } from './tenant-context.guard';
import { CurrentTenantContext } from './tenant-current-context.decorator';
import { RequireTenantPermissions } from './tenant-require-permissions.decorator';
import { addTeamMemberSchema, type AddTeamMemberInput, TenantTeamService } from './tenant-team.service';

@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/team-members`)
export class TenantTeamController {
  constructor(@Inject(TenantTeamService) private readonly team: TenantTeamService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @RequireTenantPermissions('tenant.staff.manage', 'tenant.members.roles.manage')
  add(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(addTeamMemberSchema)) body: AddTeamMemberInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store');
    return this.team.add(context, body, actor);
  }
}
