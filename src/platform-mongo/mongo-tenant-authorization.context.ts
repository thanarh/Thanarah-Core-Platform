import type { ClientSession, Db, Document, TransactionOptions } from 'mongodb';
import type { z } from 'zod';
import type { TenantRoleRecord } from '../persistence/platform-persistence.ports';
import type { PlatformMongoClientManager } from './platform-mongo.client.manager';
import {
  PlatformDocumentValidationError,
  PlatformMongoUnavailableError,
} from './platform-mongo.errors';
import {
  tenantMembershipSchema,
  tenantRoleSchema,
  tenantStaffSchema,
  tenantSchema,
  tenantPermissionSchema,
  tenantRolePermissionSchema,
  tenantMembershipRoleSchema,
  tenantStaffRoleSchema,
} from './platform-mongo.models';
import type {
  TenantMembershipDocument,
  TenantRoleDocument,
  TenantStaffDocument,
} from './platform-mongo.models';

const OPTIONS: TransactionOptions = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
  readPreference: 'primary',
};

export function parseMongoDocument<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new PlatformDocumentValidationError();
  return parsed.data;
}

/** Every read in an authorization decision shares this transaction/session. */
export class MongoTenantAuthorizationContext {
  constructor(
    readonly db: Db,
    readonly session: ClientSession,
  ) {}

  static async run<T>(
    manager: PlatformMongoClientManager,
    operation: (context: MongoTenantAuthorizationContext) => Promise<T>,
  ): Promise<T> {
    return manager.withTransaction(
      async (session) =>
        operation(new MongoTenantAuthorizationContext(await manager.getDatabase(), session)),
      OPTIONS,
    );
  }

  /**
   * Write the actual reference document, not an adapter-private lock. Any
   * concurrent status change/delete on that document must conflict or precede
   * this transaction. Never use an unchanged $set as a substitute for this write.
   */
  async touch(collection: string, id: string, filter: Document = {}): Promise<boolean> {
    const result = await this.db
      .collection<Document & { _id: string }>(collection)
      .updateOne(
        { ...filter, _id: id },
        { $inc: { referenceVersion: 1 } },
        { session: this.session },
      );
    return result.matchedCount === 1;
  }

  async activeTenant(tenantId: string, lock = false): Promise<boolean> {
    if (lock) return this.touch('tenants', tenantId, { status: 'ACTIVE' });
    return !!(await this.db
      .collection<Document & { _id: string }>('tenants')
      .findOne({ _id: tenantId, status: 'ACTIVE' }, { session: this.session }));
  }

  async membership(
    tenantId: string,
    id: string,
    userId?: string,
    lock = false,
  ): Promise<TenantMembershipDocument | null> {
    const filter = { tenantId, status: 'ACTIVE', ...(userId ? { platformUserId: userId } : {}) };
    if (lock && !(await this.touch('tenant_memberships', id, filter))) return null;
    const row = await this.db
      .collection<Document & { _id: string }>('tenant_memberships')
      .findOne({ _id: id, ...filter }, { session: this.session });
    return row ? parseMongoDocument(tenantMembershipSchema, row) : null;
  }

  /**
   * Platform support holds no clinic membership; its actor id is the user id itself.
   * The platform role is read from the database, never taken from that match alone.
   */
  async platformSupport(actorId: string, userId: string): Promise<boolean> {
    if (actorId.toLowerCase() !== userId.toLowerCase()) return false;
    const role = await this.db
      .collection<Document & { _id: string }>('platform_roles')
      .findOne({ code: 'SUPER_ADMIN' }, { session: this.session });
    return (
      !!role &&
      !!(await this.db
        .collection('platform_user_roles')
        .findOne({ userId, roleId: role._id }, { session: this.session })) &&
      !!(await this.db
        .collection<Document & { _id: string }>('platform_users')
        .findOne({ _id: userId, status: 'ACTIVE' }, { session: this.session }))
    );
  }

  /** The acting person may change clinic records: an active member, or platform support. */
  async eligibleActor(tenantId: string, actorId: string, userId: string): Promise<boolean> {
    return (
      !!(await this.membership(tenantId, actorId, userId, true)) ||
      this.platformSupport(actorId, userId)
    );
  }

  async actorIsOwner(tenantId: string, actorId: string, userId: string): Promise<boolean> {
    return (
      (await this.hasRoleCode(tenantId, actorId, 'OWNER', true)) ||
      this.platformSupport(actorId, userId)
    );
  }

  async staff(tenantId: string, id: string, lock = false): Promise<TenantStaffDocument | null> {
    if (lock && !(await this.touch('tenant_staff', id, { tenantId }))) return null;
    const row = await this.db
      .collection<Document & { _id: string }>('tenant_staff')
      .findOne({ _id: id, tenantId }, { session: this.session });
    return row ? parseMongoDocument(tenantStaffSchema, row) : null;
  }

  async eligibleStaff(staff: TenantStaffDocument, lock = false): Promise<boolean> {
    if (
      staff.status !== 'ACTIVE' ||
      !(await this.membership(staff.tenantId, staff.membershipId, staff.userId, lock))
    )
      return false;
    if (lock) return this.touch('platform_users', staff.userId, { status: 'ACTIVE' });
    return !!(await this.db
      .collection<Document & { _id: string }>('platform_users')
      .findOne({ _id: staff.userId, status: 'ACTIVE' }, { session: this.session }));
  }

  async role(tenantId: string, id: string, lock = false): Promise<TenantRoleDocument | null> {
    if (lock && !(await this.touch('tenant_roles', id, { tenantId }))) return null;
    const row = await this.db
      .collection<Document & { _id: string }>('tenant_roles')
      .findOne({ _id: id, tenantId }, { session: this.session });
    return row ? parseMongoDocument(tenantRoleSchema, row) : null;
  }

  async roleRecord(role: TenantRoleDocument): Promise<TenantRoleRecord> {
    const joins = await this.db
      .collection('tenant_role_permissions')
      .find({ tenantRoleId: role._id }, { session: this.session })
      .toArray();
    const parsedJoins = joins.map((row) => parseMongoDocument(tenantRolePermissionSchema, row));
    // A clinic owner can hold almost a hundred permissions. Read the referenced
    // catalog in one round trip, while preserving the same snapshot/session and
    // strict validation of every assignment and referenced document.
    const permissionRows = parsedJoins.length
      ? await this.db
          .collection<Document & { _id: string }>('tenant_permissions')
          .find(
            { _id: { $in: [...new Set(parsedJoins.map((join) => join.tenantPermissionId))] } },
            { session: this.session },
          )
          .toArray()
      : [];
    const permissionById = new Map(
      permissionRows.map((row) => {
        const permission = parseMongoDocument(tenantPermissionSchema, row);
        return [permission._id, permission] as const;
      }),
    );
    const permissions: TenantRoleRecord['permissions'] = [];
    for (const join of parsedJoins) {
      const permission = permissionById.get(join.tenantPermissionId);
      if (!permission) throw new PlatformMongoUnavailableError();
      permissions.push({ permission: { code: permission.code } });
    }
    permissions.sort((a, b) => a.permission.code.localeCompare(b.permission.code));
    return {
      id: role._id,
      tenantId: role.tenantId,
      code: role.code,
      name: role.name,
      description: role.description,
      isSystemRole: role.isSystemRole,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
      permissions,
    };
  }

  async roleIds(tenantId: string, membershipId: string, userId?: string): Promise<string[]> {
    const membership = await this.membership(tenantId, membershipId, userId);
    if (!membership || !(await this.activeTenant(tenantId))) return [];
    const staffRow = await this.db
      .collection<Document & { _id: string }>('tenant_staff')
      .findOne({ tenantId, membershipId }, { session: this.session });
    const staff = staffRow ? parseMongoDocument(tenantStaffSchema, staffRow) : null;
    if (staff && staff.userId !== membership.platformUserId) {
      throw new PlatformMongoUnavailableError();
    }
    if (staff && staff.status !== 'ACTIVE') return [];
    const roleIds: string[] = [];
    const membershipRoles = await this.db
      .collection('tenant_membership_roles')
      .find({ tenantId, membershipId }, { session: this.session })
      .toArray();
    for (const row of membershipRoles)
      roleIds.push(parseMongoDocument(tenantMembershipRoleSchema, row).tenantRoleId);
    if (staff) {
      const staffRoles = await this.db
        .collection('tenant_staff_roles')
        .find({ tenantId, staffId: staff._id }, { session: this.session })
        .toArray();
      for (const row of staffRoles)
        roleIds.push(parseMongoDocument(tenantStaffRoleSchema, row).tenantRoleId);
    }
    return [...new Set(roleIds)];
  }

  /**
   * Resolve the full effective permission graph in one aggregate command. The
   * surrounding snapshot transaction remains mandatory: using one DB round trip
   * must not turn a role revoke into a partially observed authorization decision.
   */
  async permissionCodes(tenantId: string, membershipId: string, userId: string): Promise<string[]> {
    return (await this.permissionResolution(tenantId, membershipId, userId)).permissionCodes;
  }

  async permissionResolution(
    tenantId: string,
    membershipId: string,
    userId: string,
  ): Promise<{ active: boolean; permissionCodes: string[] }> {
    const rows = await this.db
      .collection<Document & { _id: string }>('tenant_memberships')
      .aggregate<Document & Record<string, unknown>>(
        [
          {
            $match: {
              _id: membershipId,
              tenantId,
              platformUserId: userId,
              status: 'ACTIVE',
            },
          },
          { $set: { membership: '$$ROOT' } },
          {
            $lookup: {
              from: 'tenants',
              let: { tenant: '$tenantId' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [{ $eq: ['$_id', '$$tenant'] }, { $eq: ['$status', 'ACTIVE'] }],
                    },
                  },
                },
              ],
              as: 'activeTenants',
            },
          },
          { $unwind: '$activeTenants' },
          {
            $lookup: {
              from: 'tenant_staff',
              let: { tenant: '$tenantId', membership: '$_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$tenantId', '$$tenant'] },
                        { $eq: ['$membershipId', '$$membership'] },
                      ],
                    },
                  },
                },
              ],
              as: 'staff',
            },
          },
          {
            $lookup: {
              from: 'tenant_membership_roles',
              let: { tenant: '$tenantId', membership: '$_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$tenantId', '$$tenant'] },
                        { $eq: ['$membershipId', '$$membership'] },
                      ],
                    },
                  },
                },
              ],
              as: 'membershipRoles',
            },
          },
          {
            $lookup: {
              from: 'tenant_staff_roles',
              let: {
                tenant: '$tenantId',
                activeStaff: {
                  $map: {
                    input: {
                      $filter: {
                        input: '$staff',
                        as: 'staffRow',
                        cond: { $eq: ['$$staffRow.status', 'ACTIVE'] },
                      },
                    },
                    as: 'staffRow',
                    in: '$$staffRow._id',
                  },
                },
              },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$tenantId', '$$tenant'] },
                        { $in: ['$staffId', '$$activeStaff'] },
                      ],
                    },
                  },
                },
              ],
              as: 'staffRoles',
            },
          },
          {
            $set: {
              effectiveRoleIds: {
                $setUnion: [
                  {
                    $map: {
                      input: '$membershipRoles',
                      as: 'assignment',
                      in: '$$assignment.tenantRoleId',
                    },
                  },
                  {
                    $map: {
                      input: '$staffRoles',
                      as: 'assignment',
                      in: '$$assignment.tenantRoleId',
                    },
                  },
                ],
              },
            },
          },
          {
            $lookup: {
              from: 'tenant_roles',
              let: { tenant: '$tenantId', roleIds: '$effectiveRoleIds' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [{ $eq: ['$tenantId', '$$tenant'] }, { $in: ['$_id', '$$roleIds'] }],
                    },
                  },
                },
              ],
              as: 'roles',
            },
          },
          {
            $lookup: {
              from: 'tenant_role_permissions',
              let: {
                roleIds: {
                  $map: { input: '$roles', as: 'role', in: '$$role._id' },
                },
              },
              pipeline: [{ $match: { $expr: { $in: ['$tenantRoleId', '$$roleIds'] } } }],
              as: 'rolePermissionAssignments',
            },
          },
          {
            $lookup: {
              from: 'tenant_permissions',
              localField: 'rolePermissionAssignments.tenantPermissionId',
              foreignField: '_id',
              as: 'permissionDocuments',
            },
          },
          {
            $project: {
              membership: '$membership',
              tenant: '$activeTenants',
              staff: 1,
              membershipRoles: 1,
              staffRoles: 1,
              effectiveRoleIds: 1,
              roles: 1,
              rolePermissionAssignments: 1,
              permissionDocuments: 1,
            },
          },
        ],
        { session: this.session },
      )
      .toArray();
    const row = rows[0];
    if (!row) return { active: false, permissionCodes: [] };

    const membership = parseMongoDocument(tenantMembershipSchema, row.membership);
    parseMongoDocument(tenantSchema, row.tenant);
    const staffRows = Array.isArray(row.staff) ? row.staff : [];
    if (staffRows.length > 1) throw new PlatformMongoUnavailableError();
    const staff = staffRows[0] ? parseMongoDocument(tenantStaffSchema, staffRows[0]) : null;
    if (membership.platformUserId !== userId) throw new PlatformMongoUnavailableError();
    if (staff && staff.userId !== membership.platformUserId) {
      throw new PlatformMongoUnavailableError();
    }
    if (staff && staff.status !== 'ACTIVE') return { active: true, permissionCodes: [] };

    const membershipRoleRows = Array.isArray(row.membershipRoles) ? row.membershipRoles : [];
    const staffRoleRows = Array.isArray(row.staffRoles) ? row.staffRoles : [];
    const roleIds = [
      ...new Set([
        ...membershipRoleRows.map(
          (value) => parseMongoDocument(tenantMembershipRoleSchema, value).tenantRoleId,
        ),
        ...staffRoleRows.map(
          (value) => parseMongoDocument(tenantStaffRoleSchema, value).tenantRoleId,
        ),
      ]),
    ];
    const roles = (Array.isArray(row.roles) ? row.roles : []).map((value) =>
      parseMongoDocument(tenantRoleSchema, value),
    );
    const rolesById = new Map(roles.map((role) => [role._id, role]));
    if (roleIds.some((id) => !rolesById.has(id))) {
      throw new PlatformMongoUnavailableError();
    }
    const rolePermissionRows = Array.isArray(row.rolePermissionAssignments)
      ? row.rolePermissionAssignments
      : [];
    const rolePermissions = rolePermissionRows.map((value) =>
      parseMongoDocument(tenantRolePermissionSchema, value),
    );
    const permissionRows = Array.isArray(row.permissionDocuments) ? row.permissionDocuments : [];
    const permissionById = new Map(
      permissionRows.map((value) => {
        const permission = parseMongoDocument(tenantPermissionSchema, value);
        return [permission._id, permission] as const;
      }),
    );
    const codes = new Set<string>();
    for (const assignment of rolePermissions) {
      if (!rolesById.has(assignment.tenantRoleId)) {
        throw new PlatformMongoUnavailableError();
      }
      const permission = permissionById.get(assignment.tenantPermissionId);
      if (!permission) throw new PlatformMongoUnavailableError();
      codes.add(permission.code);
    }
    return { active: true, permissionCodes: [...codes].sort() };
  }

  async hasRoleCode(
    tenantId: string,
    membershipId: string,
    code: string,
    lock = false,
  ): Promise<boolean> {
    // OWNER eligibility checks use both membership and active staff assignments.
    // Unlike permission resolution, an inactive staff profile does not remove
    // an independently held membership role.
    const membership = await this.membership(tenantId, membershipId);
    if (!(await this.activeTenant(tenantId)) || !membership) return false;
    const roles = await this.db
      .collection<Document & { _id: string }>('tenant_roles')
      .find({ tenantId, code }, { session: this.session })
      .toArray();
    for (const role of roles) {
      if (
        await this.db
          .collection('tenant_membership_roles')
          .findOne({ tenantId, membershipId, tenantRoleId: role._id }, { session: this.session })
      )
        return true;
      const staff = await this.db
        .collection<Document & { _id: string }>('tenant_staff')
        .findOne(
          { tenantId, membershipId, userId: membership.platformUserId, status: 'ACTIVE' },
          { session: this.session },
        );
      if (
        staff &&
        lock &&
        !(await this.touch('tenant_staff', staff._id, { tenantId, status: 'ACTIVE' }))
      )
        continue;
      if (
        staff &&
        (await this.db
          .collection('tenant_staff_roles')
          .findOne(
            { tenantId, staffId: staff._id, tenantRoleId: role._id },
            { session: this.session },
          ))
      )
        return true;
    }
    return false;
  }
}
