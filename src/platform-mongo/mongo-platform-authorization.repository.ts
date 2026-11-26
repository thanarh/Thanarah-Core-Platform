import { Injectable } from '@nestjs/common';
import type { Document } from 'mongodb';
import type { ZodType } from 'zod';
import {
  PLATFORM_PERMISSION_CODES,
  PLATFORM_ROLE_CODES,
  type PlatformPermissionCode,
  type PlatformRoleCode,
} from '../auth/platform-authorization.constants';
import type { PlatformAuthorizationPersistencePort } from '../persistence/platform-persistence.ports';
import { PlatformMongoClientManager } from './platform-mongo.client.manager';
import {
  PlatformDocumentValidationError,
  PlatformMongoUnavailableError,
} from './platform-mongo.errors';
import {
  platformPermissionSchema,
  platformRolePermissionSchema,
  platformRoleSchema,
  platformUserRoleSchema,
} from './platform-mongo.models';
import type {
  PlatformPermissionDocument,
  PlatformRoleDocument,
  PlatformRolePermissionDocument,
  PlatformUserRoleDocument,
} from './platform-mongo.models';

const AUTHORIZATION_READ_TRANSACTION_OPTIONS = {
  readConcern: { level: 'snapshot' as const },
};

interface PlatformAuthorizationGraph extends Document {
  assignments: PlatformUserRoleDocument[];
  roles: PlatformRoleDocument[];
  rolePermissions: PlatformRolePermissionDocument[];
  permissions: PlatformPermissionDocument[];
}

interface PlatformAuthorizationAccess {
  roleIds: string[];
  roleCodes: PlatformRoleCode[];
  permissionCodes: PlatformPermissionCode[];
}

@Injectable()
export class MongoPlatformAuthorizationRepository implements PlatformAuthorizationPersistencePort {
  constructor(private readonly manager: PlatformMongoClientManager) {}

  findRoleCodesByUserId(userId: string): Promise<PlatformRoleCode[]> {
    return this.findAccessGraph(userId).then(({ roleCodes }) => roleCodes);
  }

  findRoleIdsByUserId(userId: string): Promise<string[]> {
    return this.findAccessGraph(userId).then(({ roleIds }) => roleIds);
  }

  findPermissionCodesByUserId(userId: string): Promise<PlatformPermissionCode[]> {
    return this.findAccessGraph(userId).then(({ permissionCodes }) => permissionCodes);
  }

  findAccessByUserId(userId: string): Promise<{
    roleCodes: PlatformRoleCode[];
    permissionCodes: PlatformPermissionCode[];
  }> {
    return this.findAccessGraph(userId).then(({ roleCodes, permissionCodes }) => ({
      roleCodes,
      permissionCodes,
    }));
  }

  private findAccessGraph(userId: string): Promise<PlatformAuthorizationAccess> {
    return this.read(() =>
      this.manager.withTransaction(async (session) => {
        const db = await this.manager.getDatabase();
        const [graph] = await db
          .collection<PlatformUserRoleDocument>('platform_user_roles')
          .aggregate<PlatformAuthorizationGraph>(
            [
              { $match: { userId } },
              {
                $group: {
                  _id: null,
                  assignments: { $push: '$$ROOT' },
                  roleIds: { $addToSet: '$roleId' },
                },
              },
              {
                $lookup: {
                  from: 'platform_roles',
                  localField: 'roleIds',
                  foreignField: '_id',
                  as: 'roles',
                },
              },
              {
                $lookup: {
                  from: 'platform_role_permissions',
                  localField: 'roleIds',
                  foreignField: 'roleId',
                  as: 'rolePermissions',
                },
              },
              {
                $lookup: {
                  from: 'platform_permissions',
                  localField: 'rolePermissions.permissionId',
                  foreignField: '_id',
                  as: 'permissions',
                },
              },
              {
                $project: {
                  _id: 0,
                  assignments: 1,
                  roles: 1,
                  rolePermissions: 1,
                  permissions: 1,
                },
              },
            ],
            { session },
          )
          .toArray();
        if (!graph) return { roleIds: [], roleCodes: [], permissionCodes: [] };

        const assignments = graph.assignments.map((document) =>
          this.parse(platformUserRoleSchema, document),
        );
        const roleIds = assignments.map(({ roleId }) => roleId);
        const uniqueRoleIds = [...new Set(roleIds)];
        const roles = graph.roles.map((document) => this.parse(platformRoleSchema, document));
        const rolePermissions = graph.rolePermissions.map((document) =>
          this.parse(platformRolePermissionSchema, document),
        );
        const permissionIds = [...new Set(rolePermissions.map(({ permissionId }) => permissionId))];
        const permissions = graph.permissions.map((document) =>
          this.parse(platformPermissionSchema, document),
        );
        this.assertReferencesResolved(
          uniqueRoleIds,
          roles.map(({ _id }) => _id),
        );
        this.assertReferencesResolved(
          permissionIds,
          permissions.map(({ _id }) => _id),
        );
        const roleCodes = [...new Set(roles.map(({ code }) => this.roleCode(code)))];
        const permissionCodes = [
          ...new Set(permissions.map(({ code }) => this.permissionCode(code))),
        ];
        return {
          roleIds,
          roleCodes,
          permissionCodes,
        };
      }, AUTHORIZATION_READ_TRANSACTION_OPTIONS),
    );
  }

  private async read<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof PlatformDocumentValidationError) throw error;
      throw new PlatformMongoUnavailableError();
    }
  }

  private parse<T>(schema: ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new PlatformDocumentValidationError();
    return parsed.data;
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

  private assertReferencesResolved(references: readonly string[], found: readonly string[]): void {
    const foundIds = new Set(found);
    if (new Set(references).size !== foundIds.size || references.some((id) => !foundIds.has(id))) {
      throw new PlatformDocumentValidationError();
    }
  }
}
