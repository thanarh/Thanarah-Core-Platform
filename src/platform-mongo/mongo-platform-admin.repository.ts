import { Injectable } from '@nestjs/common';
import type { ClientSession, Db, Document } from 'mongodb';
import {
  PLATFORM_PERMISSION_CODES,
  PLATFORM_ROLE_CODES,
  type PlatformPermissionCode,
  type PlatformRoleCode,
} from '../auth/platform-authorization.constants';
import type {
  PlatformAdminPersistencePort,
  PlatformAdminInvitationAcceptanceResult,
  PlatformAdminInvitationReissueResult,
  PlatformAdminRoleRecord,
  PlatformAdminUserRecord,
  PlatformAdminUserMutationResult,
} from '../persistence/platform-persistence.ports';
import { PlatformMongoClientManager } from './platform-mongo.client.manager';
import {
  PlatformDocumentConflictError,
  PlatformDocumentValidationError,
  PlatformMongoUnavailableError,
} from './platform-mongo.errors';
import {
  documentTimestamps,
  platformPermissionSchema,
  platformRolePermissionSchema,
  platformRoleSchema,
  platformUserInviteSchema,
  platformUserRoleSchema,
  platformUserSchema,
  stableAssignmentId,
} from './platform-mongo.models';
import type {
  PlatformPermissionDocument,
  PlatformRoleDocument,
  PlatformRolePermissionDocument,
  PlatformUserDocument,
  PlatformUserInviteDocument,
  PlatformUserRoleDocument,
} from './platform-mongo.models';

const ADMIN_MUTATION_LOCK_ID = 'platform-admin-access';

@Injectable()
export class MongoPlatformAdminRepository implements PlatformAdminPersistencePort {
  constructor(private readonly manager: PlatformMongoClientManager) {}

  async listUsers(input: {
    limit: number;
    offset: number;
    search?: string;
  }): Promise<{ items: PlatformAdminUserRecord[]; total: number }> {
    try {
      return await this.manager.withTransaction(
        async (session) => {
          const db = await this.manager.getDatabase();
          const search = input.search?.trim();
          const filter = search
            ? { $or: [{ email: this.safeSearch(search) }, { fullName: this.safeSearch(search) }] }
            : {};
          const collection = db.collection<PlatformUserDocument>('platform_users');
          const total = await collection.countDocuments(filter, { session });
          const documents = await collection
            .find(filter, { session })
            .sort({ createdAt: -1, _id: -1 })
            .skip(input.offset)
            .limit(input.limit)
            .toArray();
          const users = documents.map((document) => this.parse(platformUserSchema, document));
          const ids = users.map(({ _id }) => _id);
          if (!ids.length) return { items: [], total };
          const assignments = (
            await db
              .collection<PlatformUserRoleDocument>('platform_user_roles')
              .find({ userId: { $in: ids } }, { session })
              .toArray()
          ).map((document) => this.parse(platformUserRoleSchema, document));
          const roleIds = [...new Set(assignments.map(({ roleId }) => roleId))];
          const roles = roleIds.length
            ? (
                await db
                  .collection<PlatformRoleDocument>('platform_roles')
                  .find({ _id: { $in: roleIds } }, { session })
                  .toArray()
              ).map((document) => this.parse(platformRoleSchema, document))
            : [];
          this.assertReferencesResolved(
            roleIds,
            roles.map(({ _id }) => _id),
          );
          const rolesById = new Map(roles.map((role) => [role._id, this.roleCode(role.code)]));
          const roleCodesByUser = new Map<string, PlatformRoleCode[]>();
          for (const assignment of assignments) {
            const code = rolesById.get(assignment.roleId);
            if (!code) throw new PlatformDocumentValidationError();
            const list = roleCodesByUser.get(assignment.userId) ?? [];
            list.push(code);
            roleCodesByUser.set(assignment.userId, list);
          }
          return {
            total,
            items: users.map((user) =>
              this.toUserRecord(user, roleCodesByUser.get(user._id) ?? []),
            ),
          };
        },
        { readConcern: { level: 'snapshot' } },
      );
    } catch (error) {
      this.rethrow(error);
    }
  }

  async listRoles(): Promise<PlatformAdminRoleRecord[]> {
    try {
      return await this.manager.withTransaction(
        async (session) => {
          const db = await this.manager.getDatabase();
          const roles = (
            await db
              .collection<PlatformRoleDocument>('platform_roles')
              .find({}, { session })
              .toArray()
          ).map((document) => this.parse(platformRoleSchema, document));
          const roleIds = roles.map(({ _id }) => _id);
          if (!roleIds.length) return [];
          const assignments = (
            await db
              .collection<PlatformRolePermissionDocument>('platform_role_permissions')
              .find({ roleId: { $in: roleIds } }, { session })
              .toArray()
          ).map((document) => this.parse(platformRolePermissionSchema, document));
          const permissionIds = [...new Set(assignments.map(({ permissionId }) => permissionId))];
          const permissions = permissionIds.length
            ? (
                await db
                  .collection<PlatformPermissionDocument>('platform_permissions')
                  .find({ _id: { $in: permissionIds } }, { session })
                  .toArray()
              ).map((document) => this.parse(platformPermissionSchema, document))
            : [];
          this.assertReferencesResolved(
            permissionIds,
            permissions.map(({ _id }) => _id),
          );
          const permissionById = new Map(
            permissions.map((permission) => [permission._id, this.permissionCode(permission.code)]),
          );
          const codesByRole = new Map<string, PlatformPermissionCode[]>();
          for (const assignment of assignments) {
            const code = permissionById.get(assignment.permissionId);
            if (!code) throw new PlatformDocumentValidationError();
            const codes = codesByRole.get(assignment.roleId) ?? [];
            codes.push(code);
            codesByRole.set(assignment.roleId, codes);
          }
          return roles.map((role) => ({
            id: role._id,
            code: this.roleCode(role.code),
            permissionCodes: [...new Set(codesByRole.get(role._id) ?? [])].sort(),
          }));
        },
        { readConcern: { level: 'snapshot' } },
      );
    } catch (error) {
      this.rethrow(error);
    }
  }

  async getUserRoleCodes(userId: string): Promise<PlatformRoleCode[] | null> {
    try {
      return await this.manager.withTransaction(
        async (session) => {
          const db = await this.manager.getDatabase();
          const user = await db
            .collection<PlatformUserDocument>('platform_users')
            .findOne({ _id: userId }, { session, projection: { _id: 1 } });
          if (!user) return null;
          const map = await this.roleCodesForUsers(db, session, [userId]);
          return [...new Set(map.get(userId) ?? [])].sort();
        },
        { readConcern: { level: 'snapshot' } },
      );
    } catch (error) {
      this.rethrow(error);
    }
  }

  async createInvitation(input: {
    id: string;
    email: string;
    fullName: string;
    passwordHash: string;
    roleCodes: readonly PlatformRoleCode[];
    inviteId: string;
    tokenHash: string;
    expiresAt: Date;
    actorUserId: string;
    now: Date;
  }): Promise<PlatformAdminUserMutationResult> {
    try {
      return await this.manager.withTransaction(async (session) => {
        const db = await this.manager.getDatabase();
        const existing = await db
          .collection<PlatformUserDocument>('platform_users')
          .findOne({ email: input.email }, { session, collation: { locale: 'en', strength: 1 } });
        if (existing) return 'email-exists';
        const roles = await this.findRoles(db, session, input.roleCodes);
        if (roles.length !== new Set(input.roleCodes).size) return 'invalid-role';
        const user = this.parse(platformUserSchema, {
          _id: input.id,
          ...documentTimestamps(input.now),
          schemaVersion: 1,
          email: input.email,
          fullName: input.fullName,
          passwordHash: input.passwordHash,
          status: 'INACTIVE',
          tokenVersion: 0,
          failedLoginAttempts: 0,
          lockedUntil: null,
        });
        const invite = this.parse(platformUserInviteSchema, {
          _id: input.inviteId,
          schemaVersion: 1,
          userId: user._id,
          tokenHash: input.tokenHash,
          createdBy: input.actorUserId,
          createdAt: input.now,
          expiresAt: input.expiresAt,
          usedAt: null,
        });
        await db.collection<PlatformUserDocument>('platform_users').insertOne(user, { session });
        await db.collection<PlatformUserRoleDocument>('platform_user_roles').insertMany(
          roles.map((role) =>
            this.parse(platformUserRoleSchema, {
              _id: stableAssignmentId(user._id, role._id),
              userId: user._id,
              roleId: role._id,
            }),
          ),
          { session },
        );
        await db.collection<PlatformUserInviteDocument>('platform_user_invites').insertOne(invite, {
          session,
        });
        return 'updated';
      });
    } catch (error) {
      if (this.isDuplicateKey(error)) return 'email-exists';
      this.rethrow(error);
    }
  }

  async acceptInvitation(input: {
    tokenHash: string;
    passwordHash: string;
    now: Date;
  }): Promise<PlatformAdminInvitationAcceptanceResult> {
    try {
      return await this.manager.withTransaction(async (session) => {
        const db = await this.manager.getDatabase();
        const invites = db.collection<PlatformUserInviteDocument>('platform_user_invites');
        const inviteDocument = await invites.findOne({ tokenHash: input.tokenHash }, { session });
        if (!inviteDocument) return { kind: 'invite-invalid' };
        const invite = this.parse(platformUserInviteSchema, inviteDocument);
        if (invite.usedAt || invite.expiresAt <= input.now) return { kind: 'invite-expired' };
        const users = db.collection<PlatformUserDocument>('platform_users');
        const userDocument = await users.findOne(
          { _id: invite.userId, status: 'INACTIVE' },
          { session },
        );
        if (!userDocument) return { kind: 'invite-invalid' };
        const user = this.parse(platformUserSchema, userDocument);
        const updated = await users.updateOne(
          { _id: user._id, status: 'INACTIVE', tokenVersion: user.tokenVersion },
          {
            $set: {
              passwordHash: input.passwordHash,
              status: 'ACTIVE',
              tokenVersion: user.tokenVersion + 1,
              failedLoginAttempts: 0,
              lockedUntil: null,
              updatedAt: input.now,
            },
          },
          { session },
        );
        if (updated.modifiedCount !== 1) return { kind: 'invite-invalid' };
        const consumed = await invites.updateOne(
          { _id: invite._id, usedAt: null, expiresAt: { $gt: input.now } },
          { $set: { usedAt: input.now } },
          { session },
        );
        if (consumed.modifiedCount !== 1) throw new PlatformDocumentConflictError();
        return { kind: 'accepted', userId: user._id };
      });
    } catch (error) {
      this.rethrow(error);
    }
  }

  async reissueInvitation(input: {
    userId: string;
    inviteId: string;
    tokenHash: string;
    expiresAt: Date;
    actorUserId: string;
    now: Date;
  }): Promise<PlatformAdminInvitationReissueResult> {
    try {
      return await this.manager.withTransaction(async (session) => {
        const db = await this.manager.getDatabase();
        const userDocument = await db
          .collection<PlatformUserDocument>('platform_users')
          .findOne({ _id: input.userId }, { session });
        if (!userDocument) return { kind: 'not-found' };
        const user = this.parse(platformUserSchema, userDocument);
        if (user.status !== 'INACTIVE') return { kind: 'not-pending' };
        await db
          .collection<PlatformUserInviteDocument>('platform_user_invites')
          .deleteMany({ userId: user._id }, { session });
        const invite = this.parse(platformUserInviteSchema, {
          _id: input.inviteId,
          schemaVersion: 1,
          userId: user._id,
          tokenHash: input.tokenHash,
          createdBy: input.actorUserId,
          createdAt: input.now,
          expiresAt: input.expiresAt,
          usedAt: null,
        });
        await db.collection<PlatformUserInviteDocument>('platform_user_invites').insertOne(invite, {
          session,
        });
        const roleCodes = await this.roleCodesForUsers(db, session, [user._id]);
        return {
          kind: 'reissued',
          user: this.toUserRecord(user, roleCodes.get(user._id) ?? []),
        };
      });
    } catch (error) {
      this.rethrow(error);
    }
  }

  async replaceUserRoles(input: {
    userId: string;
    roleCodes: readonly PlatformRoleCode[];
    actorUserId: string;
    now: Date;
  }): Promise<PlatformAdminUserMutationResult> {
    try {
      return await this.manager.withTransaction(async (session) => {
        const db = await this.manager.getDatabase();
        await this.lockAdminMutation(db, session, input.now);
        const users = db.collection<PlatformUserDocument>('platform_users');
        const rawUser = await users.findOne({ _id: input.userId }, { session });
        if (!rawUser) return 'not-found';
        const user = this.parse(platformUserSchema, rawUser);
        const roles = await this.findRoles(db, session, input.roleCodes);
        if (roles.length !== new Set(input.roleCodes).size) return 'invalid-role';
        const assignments = (
          await db
            .collection<PlatformUserRoleDocument>('platform_user_roles')
            .find({ userId: user._id }, { session })
            .toArray()
        ).map((document) => this.parse(platformUserRoleSchema, document));
        const currentRoleIds = assignments.map(({ roleId }) => roleId);
        const currentRoles = currentRoleIds.length
          ? (
              await db
                .collection<PlatformRoleDocument>('platform_roles')
                .find({ _id: { $in: currentRoleIds } }, { session })
                .toArray()
            ).map((document) => this.parse(platformRoleSchema, document))
          : [];
        this.assertReferencesResolved(
          currentRoleIds,
          currentRoles.map(({ _id }) => _id),
        );
        const currentCodes = currentRoles.map(({ code }) => this.roleCode(code));
        const nextCodes = [...new Set(input.roleCodes)];
        if (this.sameCodes(currentCodes, nextCodes)) return 'unchanged';
        if (
          user.status === 'ACTIVE' &&
          this.isPlatformAdministrator(currentCodes) &&
          !this.isPlatformAdministrator(nextCodes) &&
          !(await this.hasAnotherActivePlatformAdministrator(db, session, user._id))
        ) {
          return 'last-platform-admin';
        }
        await db
          .collection<PlatformUserRoleDocument>('platform_user_roles')
          .deleteMany({ userId: user._id }, { session });
        if (roles.length) {
          await db.collection<PlatformUserRoleDocument>('platform_user_roles').insertMany(
            roles.map((role) =>
              this.parse(platformUserRoleSchema, {
                _id: stableAssignmentId(user._id, role._id),
                userId: user._id,
                roleId: role._id,
              }),
            ),
            { session },
          );
        }
        await users.updateOne(
          { _id: user._id, tokenVersion: user.tokenVersion },
          { $set: { tokenVersion: user.tokenVersion + 1, updatedAt: input.now } },
          { session },
        );
        return 'updated';
      });
    } catch (error) {
      this.rethrow(error);
    }
  }

  async changeUserStatus(input: {
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    actorUserId: string;
    now: Date;
  }): Promise<PlatformAdminUserMutationResult> {
    try {
      return await this.manager.withTransaction(async (session) => {
        const db = await this.manager.getDatabase();
        await this.lockAdminMutation(db, session, input.now);
        const users = db.collection<PlatformUserDocument>('platform_users');
        const rawUser = await users.findOne({ _id: input.userId }, { session });
        if (!rawUser) return 'not-found';
        const user = this.parse(platformUserSchema, rawUser);
        if (user.status === input.status) return 'unchanged';
        if (
          (input.status === 'ACTIVE' && user.status !== 'SUSPENDED') ||
          (input.status === 'SUSPENDED' && user.status !== 'ACTIVE')
        ) {
          return 'invalid-status';
        }
        if (input.status !== 'ACTIVE' && user.status === 'ACTIVE') {
          const roleCodes = await this.roleCodesForUsers(db, session, [user._id]);
          if (
            this.isPlatformAdministrator(roleCodes.get(user._id) ?? []) &&
            !(await this.hasAnotherActivePlatformAdministrator(db, session, user._id))
          ) {
            return 'last-platform-admin';
          }
        }
        const updated = await users.updateOne(
          { _id: user._id, tokenVersion: user.tokenVersion },
          {
            $set: {
              status: input.status,
              tokenVersion: user.tokenVersion + 1,
              failedLoginAttempts: 0,
              lockedUntil: null,
              updatedAt: input.now,
            },
          },
          { session },
        );
        return updated.modifiedCount === 1 ? 'updated' : 'not-found';
      });
    } catch (error) {
      this.rethrow(error);
    }
  }

  private async findRoles(
    db: Db,
    session: ClientSession,
    codes: readonly PlatformRoleCode[],
  ): Promise<PlatformRoleDocument[]> {
    const uniqueCodes = [...new Set(codes)];
    const roles = (
      await db
        .collection<PlatformRoleDocument>('platform_roles')
        .find({ code: { $in: uniqueCodes } }, { session })
        .toArray()
    ).map((document) => this.parse(platformRoleSchema, document));
    for (const role of roles) this.roleCode(role.code);
    return roles;
  }

  private async roleCodesForUsers(
    db: Db,
    session: ClientSession,
    userIds: readonly string[],
  ): Promise<Map<string, PlatformRoleCode[]>> {
    const assignments = (
      await db
        .collection<PlatformUserRoleDocument>('platform_user_roles')
        .find({ userId: { $in: [...userIds] } }, { session })
        .toArray()
    ).map((document) => this.parse(platformUserRoleSchema, document));
    const roleIds = [...new Set(assignments.map(({ roleId }) => roleId))];
    const roles = roleIds.length
      ? (
          await db
            .collection<PlatformRoleDocument>('platform_roles')
            .find({ _id: { $in: roleIds } }, { session })
            .toArray()
        ).map((document) => this.parse(platformRoleSchema, document))
      : [];
    this.assertReferencesResolved(
      roleIds,
      roles.map(({ _id }) => _id),
    );
    const codeById = new Map(roles.map((role) => [role._id, this.roleCode(role.code)]));
    const result = new Map<string, PlatformRoleCode[]>();
    for (const assignment of assignments) {
      const code = codeById.get(assignment.roleId);
      if (!code) throw new PlatformDocumentValidationError();
      const userCodes = result.get(assignment.userId) ?? [];
      userCodes.push(code);
      result.set(assignment.userId, userCodes);
    }
    return result;
  }

  private async hasAnotherActivePlatformAdministrator(
    db: Db,
    session: ClientSession,
    excludedUserId: string,
  ): Promise<boolean> {
    const roleDocs = await db
      .collection<PlatformRoleDocument>('platform_roles')
      .find({ code: { $in: ['OWNER', 'SUPER_ADMIN', 'PLATFORM_ADMIN'] } }, { session })
      .toArray();
    const roles = roleDocs.map((document) => this.parse(platformRoleSchema, document));
    const roleIds = roles.map(({ _id }) => _id);
    if (!roleIds.length) return false;
    const assignments = await db
      .collection<PlatformUserRoleDocument>('platform_user_roles')
      .find(
        { userId: { $ne: excludedUserId }, roleId: { $in: roleIds } },
        { session, projection: { userId: 1 } },
      )
      .toArray();
    const otherUserIds = [...new Set(assignments.map(({ userId }) => userId))];
    if (!otherUserIds.length) return false;
    return (
      (await db
        .collection<PlatformUserDocument>('platform_users')
        .countDocuments({ _id: { $in: otherUserIds }, status: 'ACTIVE' }, { session })) > 0
    );
  }

  private async lockAdminMutation(db: Db, session: ClientSession, now: Date): Promise<void> {
    await db.collection<Document & { _id: string }>('platform_admin_mutation_locks').updateOne(
      { _id: ADMIN_MUTATION_LOCK_ID },
      {
        $set: { updatedAt: now },
        $setOnInsert: { createdAt: now, schemaVersion: 1 },
        $inc: { revision: 1 },
      },
      { upsert: true, session },
    );
  }

  private toUserRecord(
    user: PlatformUserDocument,
    roleCodes: PlatformRoleCode[],
  ): PlatformAdminUserRecord {
    return {
      id: user._id,
      email: user.email,
      fullName: user.fullName,
      status: user.status,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      roleCodes: [...new Set(roleCodes)].sort(),
    };
  }

  private safeSearch(search: string): RegExp {
    return new RegExp(search.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu');
  }

  private sameCodes(left: readonly string[], right: readonly string[]): boolean {
    const a = [...new Set(left)].sort();
    const b = [...new Set(right)].sort();
    return a.length === b.length && a.every((code, index) => code === b[index]);
  }

  private isPlatformAdministrator(codes: readonly string[]): boolean {
    return (
      codes.includes('OWNER') || codes.includes('SUPER_ADMIN') || codes.includes('PLATFORM_ADMIN')
    );
  }

  private roleCode(value: string): PlatformRoleCode {
    if (!(PLATFORM_ROLE_CODES as readonly string[]).includes(value)) {
      throw new PlatformDocumentValidationError();
    }
    return value as PlatformRoleCode;
  }

  private permissionCode(value: string): PlatformPermissionCode {
    if (!(PLATFORM_PERMISSION_CODES as readonly string[]).includes(value)) {
      throw new PlatformDocumentValidationError();
    }
    return value as PlatformPermissionCode;
  }

  private parse<T>(
    schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
    value: unknown,
  ): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new PlatformDocumentValidationError();
    return parsed.data;
  }

  private assertReferencesResolved(references: readonly string[], found: readonly string[]): void {
    const foundIds = new Set(found);
    if (new Set(references).size !== foundIds.size || references.some((id) => !foundIds.has(id))) {
      throw new PlatformDocumentValidationError();
    }
  }

  private isDuplicateKey(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 11000
    );
  }

  private rethrow(error: unknown): never {
    if (
      error instanceof PlatformDocumentValidationError ||
      error instanceof PlatformDocumentConflictError
    ) {
      throw error;
    }
    throw new PlatformMongoUnavailableError();
  }
}
