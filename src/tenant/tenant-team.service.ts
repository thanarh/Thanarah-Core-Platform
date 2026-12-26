import { HttpException, Inject, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import { PlatformAuditEventType } from '../common/domain-enums';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import {
  documentTimestamps,
  newStableId,
  platformUserSchema,
  stableAssignmentId,
  tenantMembershipRoleSchema,
  tenantMembershipSchema,
} from '../platform-mongo/platform-mongo.models';
import { PlatformAuditService } from '../platform-security/platform-audit.service';
import { FacilityService } from './facility.service';
import { TenantAuthorizationService } from './tenant-authorization.service';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TenantRoleService } from './tenant-role.service';
import { TenantStaffScopeService } from './tenant-staff-scope.service';
import { TenantStaffService } from './tenant-staff.service';

export const addTeamMemberSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email().max(254),
    jobTitle: z.string().trim().max(120).optional(),
    roleId: z.string().uuid(),
  })
  .strict();
export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>;

function temporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return `Thn#${Array.from({ length: 12 }, () => chars[randomInt(chars.length)]).join('')}9!`;
}

/** Lets a clinic manager create an employee sign-in inside their own clinic. */
@Injectable()
export class TenantTeamService {
  constructor(
    @Inject(PlatformMongoClientManager) private readonly mongo: PlatformMongoClientManager,
    @Inject(PasswordHasherService) private readonly passwords: PasswordHasherService,
    @Inject(TenantRoleService) private readonly roles: TenantRoleService,
    @Inject(TenantAuthorizationService) private readonly authorization: TenantAuthorizationService,
    @Inject(TenantStaffService) private readonly staff: TenantStaffService,
    @Inject(TenantStaffScopeService) private readonly scopes: TenantStaffScopeService,
    @Inject(FacilityService) private readonly facilities: FacilityService,
    private readonly audit: PlatformAuditService,
  ) {}

  async add(context: TrustedTenantContext, input: AddTeamMemberInput, actor: AuthenticatedPlatformUser) {
    const role = (await this.roles.listRoles(context)).find((item) => item.id === input.roleId);
    if (!role || role.code === 'OWNER') throw new HttpException('اختر دورًا صالحًا للموظف.', 400);
    // Nobody can hand out a permission they do not hold themselves.
    for (const code of role.permissionCodes) await this.authorization.authorize(context, code);

    const password = temporaryPassword();
    const passwordHash = await this.passwords.hash(password);
    const now = new Date();
    const user = platformUserSchema.parse({
      _id: newStableId(),
      ...documentTimestamps(now),
      schemaVersion: 1,
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      status: 'ACTIVE',
      tokenVersion: 1,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    const membership = tenantMembershipSchema.parse({
      _id: newStableId(),
      ...documentTimestamps(now),
      schemaVersion: 1,
      tenantId: context.tenantId,
      platformUserId: user._id,
      status: 'ACTIVE',
      statusChangedAt: now,
      activatedAt: now,
      suspendedAt: null,
      removedAt: null,
    });
    // Written with the account: the role service needs an actor membership, which platform support lacks.
    const assignment = tenantMembershipRoleSchema.parse({
      _id: stableAssignmentId(membership._id, role.id),
      tenantId: context.tenantId,
      membershipId: membership._id,
      tenantRoleId: role.id,
      assignedAt: now,
    });
    const db = await this.mongo.getDatabase();
    const users = db.collection<typeof user>('platform_users');
    const taken = () => new HttpException('هذا البريد مستخدم في حساب آخر. استخدم بريدًا مختلفًا.', 409);
    if (await users.findOne({ email: input.email }, { collation: { locale: 'en', strength: 1 } })) throw taken();
    try {
      await this.mongo.withTransaction(async (session) => {
        await users.insertOne(user, { session });
        await db.collection<typeof membership>('tenant_memberships').insertOne(membership, { session });
        await db.collection<typeof assignment>('tenant_membership_roles').insertOne(assignment, { session });
      });
    } catch (error) {
      if (await users.findOne({ email: input.email, _id: { $ne: user._id } })) throw taken();
      throw error;
    }
    await this.audit.recordAudit({
      eventType: PlatformAuditEventType.TENANT_MEMBERSHIP_ACTIVATED,
      actorUserId: actor.userId,
      sessionId: actor.sessionId,
      subjectUserId: user._id,
      subjectTenantId: context.tenantId,
      metadata: { membershipId: membership._id, roleId: role.id, roleCode: role.code, source: 'clinic-team' },
    });

    // The sign-in exists from here on, so a later failure must not hide its password.
    let complete = true;
    try {
      const profile = await this.staff.create(
        context,
        { membershipId: membership._id, ...(input.jobTitle ? { jobTitle: input.jobTitle } : {}) },
        actor,
      );
      // Facility scope needs a clinic member as actor; platform support has none.
      const facilities = context.membershipId
        ? (await this.facilities.list(context, { status: 'ACTIVE', limit: 100, offset: 0 })).items
        : [];
      for (const facility of facilities) {
        await this.scopes.assignFacility(context, profile.id, { facilityId: facility.id }, actor);
      }
    } catch {
      complete = false;
    }
    return { membershipId: membership._id, email: input.email, temporaryPassword: password, complete };
  }
}
