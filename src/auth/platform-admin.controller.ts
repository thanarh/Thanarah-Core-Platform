import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { PLATFORM_ROLE_CODES } from './platform-authorization.constants';
import { CurrentPlatformUser } from './decorators/current-platform-user.decorator';
import { Public } from './decorators/public.decorator';
import { RequirePermissions } from './decorators/require-permissions.decorator';
import { PlatformAuthGuard } from './guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from './guards/platform-authorization.guard';
import type { AuthenticatedPlatformUser } from './auth.types';
import { PlatformAdminService } from './services/platform-admin.service';
import type { TrustedSecurityContext } from '../platform-security/platform-security.types';

const inviteSchema = z
  .object({
    email: z.string().trim().email().max(254),
    fullName: z.string().trim().min(1).max(191),
    roleCodes: z.array(z.enum(PLATFORM_ROLE_CODES)).min(1).max(PLATFORM_ROLE_CODES.length),
  })
  .strict();
const roleUpdateSchema = z
  .object({
    roleCodes: z.array(z.enum(PLATFORM_ROLE_CODES)).min(1).max(PLATFORM_ROLE_CODES.length),
  })
  .strict();
const acceptInviteSchema = z
  .object({
    token: z.string().min(32).max(128),
    password: z.string().min(1).max(128),
  })
  .strict();
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
});

function parseBody<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException('تحقق من البيانات المدخلة ثم أعد المحاولة.');
  return parsed.data;
}

@ApiTags('Platform administration')
@Controller(`${APP_CONSTANTS.apiVersion}/platform/admin`)
export class PlatformAdminController {
  constructor(private readonly platformAdmin: PlatformAdminService) {}

  @Get('users')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('platform_users.read')
  listUsers(
    @Query() query: Record<string, unknown>,
  ): ReturnType<PlatformAdminService['listUsers']> {
    const parsed = parseBody(pageSchema, query);
    return this.platformAdmin.listUsers(parsed);
  }

  @Get('roles')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('roles.read')
  listRoles(): ReturnType<PlatformAdminService['listRoles']> {
    return this.platformAdmin.listRoles();
  }

  @Post('users/invitations')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('platform_users.create', 'platform_users.assign_roles', 'roles.assign')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  async inviteUser(
    @Body() body: unknown,
    @CurrentPlatformUser() user: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): Promise<Awaited<ReturnType<PlatformAdminService['inviteUser']>>> {
    return this.platformAdmin.inviteUser(
      parseBody(inviteSchema, body),
      this.securityContext(user, request),
    );
  }

  @Post('users/:userId/invitations')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('platform_users.update')
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  reissueInvitation(
    @Param('userId') userId: string,
    @CurrentPlatformUser() user: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): ReturnType<PlatformAdminService['reissueInvitation']> {
    if (!z.string().uuid().safeParse(userId).success) {
      throw new BadRequestException('معرّف الحساب غير صالح.');
    }
    return this.platformAdmin.reissueInvitation(userId, this.securityContext(user, request));
  }

  @Patch('users/:userId/roles')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('platform_users.assign_roles', 'roles.assign')
  async replaceRoles(
    @Param('userId') userId: string,
    @Body() body: unknown,
    @CurrentPlatformUser() user: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): Promise<{ updated: true }> {
    if (!z.string().uuid().safeParse(userId).success) {
      throw new BadRequestException('معرّف الحساب غير صالح.');
    }
    const input = parseBody(roleUpdateSchema, body);
    return this.platformAdmin.replaceUserRoles(
      userId,
      input.roleCodes,
      this.securityContext(user, request),
    );
  }

  @Post('users/:userId/disable')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('platform_users.disable')
  @HttpCode(HttpStatus.OK)
  async disableUser(
    @Param('userId') userId: string,
    @CurrentPlatformUser() user: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): Promise<{ updated: true }> {
    return this.changeStatus(userId, 'SUSPENDED', user, request);
  }

  @Post('users/:userId/enable')
  @ApiBearerAuth()
  @UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
  @RequirePermissions('platform_users.enable')
  @HttpCode(HttpStatus.OK)
  async enableUser(
    @Param('userId') userId: string,
    @CurrentPlatformUser() user: AuthenticatedPlatformUser,
    @Req() request: FastifyRequest,
  ): Promise<{ updated: true }> {
    return this.changeStatus(userId, 'ACTIVE', user, request);
  }

  @Post('invitations/accept')
  @Public()
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  acceptInvitation(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ): Promise<{ accepted: true }> {
    const input = parseBody(acceptInviteSchema, body);
    return this.platformAdmin.acceptInvitation(input.token, input.password, {
      requestId: this.requestId(request),
      ipAddress: request.ip,
      userAgent: this.userAgent(request),
    });
  }

  private changeStatus(
    userId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    user: AuthenticatedPlatformUser,
    request: FastifyRequest,
  ): Promise<{ updated: true }> {
    if (!z.string().uuid().safeParse(userId).success) {
      throw new BadRequestException('معرّف الحساب غير صالح.');
    }
    return this.platformAdmin.changeUserStatus(userId, status, this.securityContext(user, request));
  }

  private securityContext(
    user: AuthenticatedPlatformUser,
    request: FastifyRequest,
  ): TrustedSecurityContext & { actorUserId: string } {
    return {
      actorUserId: user.userId,
      sessionId: user.sessionId,
      requestId: this.requestId(request),
      ipAddress: request.ip,
      userAgent: this.userAgent(request),
    };
  }

  private requestId(request: FastifyRequest): string | undefined {
    const value = request.headers['x-request-id'];
    return typeof value === 'string' ? value.slice(0, 128) : undefined;
  }

  private userAgent(request: FastifyRequest): string | undefined {
    const value = request.headers['user-agent'];
    return typeof value === 'string' ? value.slice(0, 512) : undefined;
  }
}
