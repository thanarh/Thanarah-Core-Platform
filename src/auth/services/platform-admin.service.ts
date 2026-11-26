import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PLATFORM_ROLE_CODES, type PlatformRoleCode } from '../platform-authorization.constants';
import {
  PLATFORM_ADMIN_PERSISTENCE,
  type PlatformAdminPersistencePort,
} from '../../persistence/platform-persistence.ports';
import {
  PlatformAuditEventType,
  PlatformAuditService,
} from '../../platform-security/platform-audit.service';
import type { TrustedSecurityContext } from '../../platform-security/platform-security.types';
import { PasswordHasherService } from '../security/password-hasher.service';
import { PasswordPolicyService } from '../security/password-policy.service';
import { TokenGeneratorService } from '../security/token-generator.service';
import { TokenHasherService } from '../security/token-hasher.service';
import { PlatformRolePolicyService } from './platform-role-policy.service';
import { PlatformSessionService } from './platform-session.service';
import { PlatformAuthorizationService } from './platform-authorization.service';

const INVITE_TTL_MS = 48 * 60 * 60 * 1000;
const MAX_PAGE_SIZE = 100;

@Injectable()
export class PlatformAdminService {
  constructor(
    @Inject(PLATFORM_ADMIN_PERSISTENCE)
    private readonly repository: PlatformAdminPersistencePort,
    private readonly passwordHasher: PasswordHasherService,
    private readonly passwordPolicy: PasswordPolicyService,
    private readonly tokens: TokenGeneratorService,
    private readonly tokenHasher: TokenHasherService,
    private readonly rolePolicy: PlatformRolePolicyService,
    private readonly authorization: PlatformAuthorizationService,
    private readonly sessions: PlatformSessionService,
    private readonly audit: PlatformAuditService,
  ) {}

  async listUsers(input: { page: number; pageSize: number; search?: string }): Promise<{
    items: Awaited<ReturnType<PlatformAdminPersistencePort['listUsers']>>['items'];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const page = Math.max(1, Math.trunc(input.page) || 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(input.pageSize) || 25));
    const result = await this.repository.listUsers({
      limit: pageSize,
      offset: (page - 1) * pageSize,
      search: input.search?.trim().slice(0, 120),
    });
    return { ...result, page, pageSize };
  }

  listRoles(): ReturnType<PlatformAdminPersistencePort['listRoles']> {
    return this.repository.listRoles();
  }

  async inviteUser(
    input: { email: string; fullName: string; roleCodes: readonly string[] },
    context: TrustedSecurityContext & { actorUserId: string },
  ): Promise<{
    userId: string;
    email: string;
    fullName: string;
    roleCodes: PlatformRoleCode[];
    setupToken: string;
    expiresAt: Date;
  }> {
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    const roleCodes = this.normalizeRoleCodes(input.roleCodes);
    if (!email || email.length > 254 || !fullName || fullName.length > 191 || !roleCodes.length) {
      throw new BadRequestException('بيانات المسؤول غير مكتملة أو غير صالحة.');
    }
    await this.ensureAssignable(context.actorUserId, roleCodes);

    const setupToken = this.tokens.generateOneTimeToken();
    const userId = randomUUID();
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const result = await this.repository.createInvitation({
      id: userId,
      email,
      fullName,
      // The invited account is INACTIVE until the one-time setup token is redeemed.
      passwordHash: await this.passwordHasher.hash(this.tokens.generateRefreshToken()),
      roleCodes,
      inviteId: randomUUID(),
      tokenHash: this.tokenHasher.hash(setupToken),
      expiresAt,
      actorUserId: context.actorUserId,
      now: new Date(),
    });
    this.assertMutationSucceeded(result);
    await this.audit.recordAudit({
      ...context,
      subjectUserId: userId,
      eventType: PlatformAuditEventType.PLATFORM_USER_INVITED,
      metadata: { email, roleCount: roleCodes.length },
    });
    return {
      userId,
      email,
      fullName,
      roleCodes,
      setupToken,
      expiresAt,
    };
  }

  async acceptInvitation(
    token: string,
    password: string,
    context: TrustedSecurityContext = {},
  ): Promise<{ accepted: true }> {
    if (token.length < 32 || token.length > 128) {
      throw new BadRequestException('رابط التفعيل غير صالح أو انتهت صلاحيته.');
    }
    this.passwordPolicy.validate(password);
    const result = await this.repository.acceptInvitation({
      tokenHash: this.tokenHasher.hash(token),
      passwordHash: await this.passwordHasher.hash(password),
      now: new Date(),
    });
    if (result.kind !== 'accepted') {
      throw new BadRequestException('رابط التفعيل غير صالح أو انتهت صلاحيته.');
    }
    await this.audit.recordAudit({
      ...context,
      subjectUserId: result.userId,
      eventType: PlatformAuditEventType.PLATFORM_USER_ACTIVATED,
      metadata: { activationMethod: 'one_time_setup_link' },
    });
    return { accepted: true };
  }

  async reissueInvitation(
    userId: string,
    context: TrustedSecurityContext & { actorUserId: string },
  ): Promise<{
    userId: string;
    email: string;
    fullName: string;
    roleCodes: PlatformRoleCode[];
    setupToken: string;
    expiresAt: Date;
  }> {
    const setupToken = this.tokens.generateOneTimeToken();
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const result = await this.repository.reissueInvitation({
      userId,
      inviteId: randomUUID(),
      tokenHash: this.tokenHasher.hash(setupToken),
      expiresAt,
      actorUserId: context.actorUserId,
      now: new Date(),
    });
    if (result.kind === 'not-found') throw new NotFoundException('حساب مسؤول المنصة غير موجود.');
    if (result.kind === 'not-pending') {
      throw new ConflictException('لا يمكن إصدار دعوة جديدة لحساب فُعّل بالفعل.');
    }
    await this.audit.recordAudit({
      ...context,
      subjectUserId: result.user.id,
      eventType: PlatformAuditEventType.PLATFORM_USER_INVITED,
      metadata: {
        email: result.user.email,
        roleCount: result.user.roleCodes.length,
        reissued: true,
      },
    });
    return {
      userId: result.user.id,
      email: result.user.email,
      fullName: result.user.fullName,
      roleCodes: result.user.roleCodes,
      setupToken,
      expiresAt,
    };
  }

  async changeUserStatus(
    userId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    context: TrustedSecurityContext & { actorUserId: string },
  ): Promise<{ updated: true }> {
    if (userId === context.actorUserId) {
      throw new ForbiddenException('لا يمكن تغيير حالة الحساب المستخدم حاليًا.');
    }
    const result = await this.repository.changeUserStatus({
      userId,
      status,
      actorUserId: context.actorUserId,
      now: new Date(),
    });
    this.assertMutationSucceeded(result);
    if (result === 'updated') {
      await this.sessions.revokeAllForUser(
        userId,
        context.actorUserId,
        'PLATFORM_ADMIN_STATUS_CHANGE',
      );
      await this.audit.recordAudit({
        ...context,
        subjectUserId: userId,
        eventType: PlatformAuditEventType.PLATFORM_USER_STATUS_CHANGED,
        metadata: { status },
      });
    }
    return { updated: true };
  }

  async replaceUserRoles(
    userId: string,
    requestedRoleCodes: readonly string[],
    context: TrustedSecurityContext & { actorUserId: string },
  ): Promise<{ updated: true }> {
    if (userId === context.actorUserId) {
      throw new ForbiddenException('لا يمكن تغيير أدوار الحساب المستخدم حاليًا.');
    }
    const roleCodes = this.normalizeRoleCodes(requestedRoleCodes);
    if (!roleCodes.length) throw new BadRequestException('يجب إسناد دور واحد على الأقل.');
    const current = await this.repository.getUserRoleCodes(userId);
    if (current === null) throw new NotFoundException('حساب مسؤول المنصة غير موجود.');
    const protectedRoles = current.includes('OWNER') ? ['OWNER' as const] : [];
    await this.ensureAssignable(context.actorUserId, [
      ...new Set([...roleCodes, ...protectedRoles]),
    ]);
    const result = await this.repository.replaceUserRoles({
      userId,
      roleCodes,
      actorUserId: context.actorUserId,
      now: new Date(),
    });
    this.assertMutationSucceeded(result);
    if (result === 'updated') {
      await this.sessions.revokeAllForUser(
        userId,
        context.actorUserId,
        'PLATFORM_ADMIN_ROLE_CHANGE',
      );
      await this.audit.recordAudit({
        ...context,
        subjectUserId: userId,
        eventType: PlatformAuditEventType.PLATFORM_USER_ROLES_CHANGED,
        metadata: { roleCodes: roleCodes.join(','), roleCount: roleCodes.length },
      });
    }
    return { updated: true };
  }

  private normalizeRoleCodes(values: readonly string[]): PlatformRoleCode[] {
    if (!Array.isArray(values) || values.length > PLATFORM_ROLE_CODES.length) {
      throw new BadRequestException('الأدوار المختارة غير صالحة.');
    }
    const unique = [...new Set(values)];
    if (unique.some((value) => !(PLATFORM_ROLE_CODES as readonly string[]).includes(value))) {
      throw new BadRequestException('الأدوار المختارة غير صالحة.');
    }
    return unique as PlatformRoleCode[];
  }

  private async ensureAssignable(
    actorUserId: string,
    roleCodes: readonly PlatformRoleCode[],
  ): Promise<void> {
    const [actorPermissions, roles] = await Promise.all([
      this.authorization.getPermissionCodes(actorUserId),
      this.repository.listRoles(),
    ]);
    const granted = new Set(actorPermissions);
    for (const roleCode of roleCodes) {
      if (!(await this.rolePolicy.canAssignRole(actorUserId, roleCode))) {
        throw new ForbiddenException('لا تملك صلاحية إسناد هذا الدور.');
      }
      const role = roles.find(({ code }) => code === roleCode);
      if (!role || role.permissionCodes.some((permission) => !granted.has(permission))) {
        throw new ForbiddenException('لا يمكنك إسناد دور يمنح صلاحيات لا تملكها.');
      }
    }
  }

  private assertMutationSucceeded(result: string): void {
    if (result === 'not-found') throw new NotFoundException('حساب مسؤول المنصة غير موجود.');
    if (result === 'email-exists') throw new ConflictException('يوجد حساب بهذا البريد بالفعل.');
    if (result === 'invalid-role') throw new BadRequestException('أحد الأدوار المحددة غير متاح.');
    if (result === 'invalid-status')
      throw new ConflictException('لا يمكن تغيير حالة هذا الحساب من المسار الحالي.');
    if (result === 'last-platform-admin') {
      throw new ConflictException('لا يمكن إزالة أو تعطيل آخر مسؤول نشط للمنصة.');
    }
    if (result === 'invite-invalid' || result === 'invite-expired') {
      throw new BadRequestException('رابط التفعيل غير صالح أو انتهت صلاحيته.');
    }
    if (result !== 'updated' && result !== 'unchanged') {
      throw new ConflictException('تعذر حفظ التغيير. أعد المحاولة.');
    }
  }
}
