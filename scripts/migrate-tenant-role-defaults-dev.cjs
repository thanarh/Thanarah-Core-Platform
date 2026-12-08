const { MongoClient } = require('mongodb');
const { migrateTenantRoleDefaults } = require('../dist/platform-mongo/tenant-role-defaults.migration');
const {
  DEFAULT_TENANT_ROLES,
  TENANT_PERMISSION_DEFINITIONS,
} = require('../dist/tenant/tenant-authorization.constants');

const confirmationFlag = '--apply-tenant-role-defaults-v4';
const dryRunFlag = '--dry-run';
let completedTenantTransactions = 0;
let changedTenants = 0;
let createdRoles = 0;
let updatedRoles = 0;
let updatedPermissionSets = 0;

function isSafeDevelopmentDatabase(databaseName) {
  return (
    /^[A-Za-z0-9_-]{1,63}$/u.test(databaseName) &&
    !['admin', 'config', 'local'].includes(databaseName.toLowerCase()) &&
    /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu.test(databaseName)
  );
}

function isProductionLikeMongoHost(uri) {
  const match = /^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?([^/?#]+)/iu.exec(uri);
  if (!match) return true;
  return match[1]
    .split(',')
    .some((host) => /(?:^|[.-])(prod|production|live)(?:[.-]|$)/iu.test(host));
}

async function createDryRunReport(db, tenants) {
  const roleCodes = DEFAULT_TENANT_ROLES.map(({ code }) => code);
  const permissionCodes = TENANT_PERMISSION_DEFINITIONS.map(({ code }) => code);
  const tenantIds = tenants.map(({ _id }) => _id);
  const existingRoles = tenantIds.length
    ? await db
        .collection('tenant_roles')
        .find(
          { tenantId: { $in: tenantIds }, code: { $in: roleCodes } },
          { projection: { _id: 1, tenantId: 1, code: 1, name: 1, description: 1, isSystemRole: 1 } },
        )
        .toArray()
    : [];
  if (existingRoles.some((role) => !role.isSystemRole)) {
    throw new Error('Blocked: one or more custom roles use codes reserved by the new defaults.');
  }

  const permissions = await db
    .collection('tenant_permissions')
    .find({ code: { $in: permissionCodes } }, { projection: { _id: 1, code: 1 } })
    .toArray();
  if (permissions.length !== permissionCodes.length) {
    throw new Error('Blocked: the tenant permission catalog is incomplete; dry run made no changes.');
  }

  const roleIds = existingRoles.map(({ _id }) => _id);
  const links = roleIds.length
    ? await db
        .collection('tenant_role_permissions')
        .find({ tenantRoleId: { $in: roleIds } }, { projection: { tenantRoleId: 1, tenantPermissionId: 1 } })
        .toArray()
    : [];
  const permissionById = new Map(permissions.map(({ _id, code }) => [_id, code]));
  const linksByRole = new Map();
  for (const link of links) {
    const permissionCode = permissionById.get(link.tenantPermissionId);
    if (!permissionCode) {
      throw new Error('Blocked: a built-in role has a permission link outside the current catalog.');
    }
    const rolePermissions = linksByRole.get(link.tenantRoleId) || [];
    rolePermissions.push(permissionCode);
    linksByRole.set(link.tenantRoleId, rolePermissions);
  }

  const rolesByTenant = new Map();
  for (const role of existingRoles) {
    const tenantRoles = rolesByTenant.get(role.tenantId) || new Map();
    tenantRoles.set(role.code, role);
    rolesByTenant.set(role.tenantId, tenantRoles);
  }

  const tenantChanges = tenants.map((tenant, index) => {
    const roles = rolesByTenant.get(tenant._id) || new Map();
    const changes = [];
    for (const definition of DEFAULT_TENANT_ROLES) {
      const role = roles.get(definition.code);
      if (!role) {
        changes.push({ roleCode: definition.code, action: 'create' });
        continue;
      }
      const before = (linksByRole.get(role._id) || []).slice().sort();
      const after = [...definition.permissionCodes].sort();
      const addedPermissions = after.filter((code) => !before.includes(code));
      const removedPermissions = before.filter((code) => !after.includes(code));
      const nameUpdated =
        role.name !== definition.name || role.description !== definition.description;
      if (addedPermissions.length || removedPermissions.length || nameUpdated) {
        changes.push({
          roleCode: definition.code,
          action: 'update',
          addedPermissions,
          removedPermissions,
          nameUpdated,
        });
      }
    }
    return { tenant: index + 1, changes };
  });

  return {
    migration: 'tenant-role-defaults-v4',
    mode: 'dry-run',
    tenantsScanned: tenants.length,
    tenantsWithChanges: tenantChanges.filter(({ changes }) => changes.length).length,
    tenantChanges,
    aiRoleDefaults: {
      AI_ADMIN: DEFAULT_TENANT_ROLES.find(({ code }) => code === 'AI_ADMIN').permissionCodes,
      AI_OPERATOR: DEFAULT_TENANT_ROLES.find(({ code }) => code === 'AI_OPERATOR').permissionCodes,
    },
  };
}

async function main() {
  const databaseName = process.env.PLATFORM_MONGO_DATABASE || '';
  const configured = Boolean(process.env.PLATFORM_MONGO_URI && databaseName);
  const safeDatabase = isSafeDevelopmentDatabase(databaseName);
  const safeHost = !isProductionLikeMongoHost(process.env.PLATFORM_MONGO_URI || '');
  const dryRun = process.argv.includes(dryRunFlag);

  if (process.env.NODE_ENV !== 'development' || !configured || !safeDatabase || !safeHost) {
    throw new Error('Blocked: this migration accepts only an explicitly configured non-production development/test database.');
  }
  if (dryRun === process.argv.includes(confirmationFlag)) {
    throw new Error(`Blocked: choose exactly one mode: ${dryRunFlag} or ${confirmationFlag}.`);
  }
  if (!dryRun && !process.argv.includes(confirmationFlag)) {
    throw new Error(`Blocked: rerun with ${confirmationFlag} after reviewing the permission changes.`);
  }

  const client = new MongoClient(process.env.PLATFORM_MONGO_URI, {
    appName: 'thanarah-tenant-role-defaults-migration',
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    monitorCommands: false,
  });

  try {
    await client.connect();
    const db = client.db(databaseName);
    const tenants = await db.collection('tenants').find({}, { projection: { _id: 1 } }).toArray();
    if (dryRun) {
      console.log(JSON.stringify(await createDryRunReport(db, tenants)));
      return;
    }
    const tenantIds = tenants.map(({ _id }) => _id);
    const roleCodes = DEFAULT_TENANT_ROLES.map(({ code }) => code);
    const permissionCodes = TENANT_PERMISSION_DEFINITIONS.map(({ code }) => code);
    const conflictingRoles = tenantIds.length
      ? await db
          .collection('tenant_roles')
          .find(
            {
              tenantId: { $in: tenantIds },
              code: { $in: roleCodes },
              isSystemRole: false,
            },
            { projection: { _id: 1 } },
          )
          .toArray()
      : [];
    if (conflictingRoles.length) {
      throw new Error('Blocked: one or more custom roles use codes reserved by the new defaults.');
    }

    const permissions = await db
      .collection('tenant_permissions')
      .find({ code: { $in: permissionCodes } }, { projection: { _id: 1 } })
      .toArray();
    if (permissions.length !== permissionCodes.length) {
      throw new Error('Blocked: the tenant permission catalog is incomplete; no tenant roles were changed.');
    }

    for (const tenant of tenants) {
      const session = client.startSession();
      try {
        const result = await session.withTransaction(
          () => migrateTenantRoleDefaults(db, session, tenant._id),
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary',
          },
        );
        if (
          result.createdRoleCodes.length ||
          result.updatedRoleCodes.length ||
          result.updatedPermissionRoleCodes.length
        ) {
          changedTenants += 1;
        }
        createdRoles += result.createdRoleCodes.length;
        updatedRoles += result.updatedRoleCodes.length;
        updatedPermissionSets += result.updatedPermissionRoleCodes.length;
        completedTenantTransactions += 1;
      } finally {
        await session.endSession();
      }
    }

    console.log(
      JSON.stringify({
        migration: 'tenant-role-defaults-v4',
        tenantsScanned: tenants.length,
        tenantsChanged: changedTenants,
        rolesCreated: createdRoles,
        roleNamesUpdated: updatedRoles,
        permissionSetsUpdated: updatedPermissionSets,
      }),
    );
  } finally {
    await client.close();
  }
}

module.exports = { createDryRunReport, isProductionLikeMongoHost, isSafeDevelopmentDatabase };

if (require.main === module) {
  main().catch((error) => {
    const safeMessage =
      error instanceof Error && error.message.startsWith('Blocked:')
        ? error.message
        : 'Database operation failed; connection details were hidden.';
    console.error(
      JSON.stringify({
        error: safeMessage,
        tenantTransactionsCompleted: completedTenantTransactions,
        tenantsChanged: changedTenants,
        rolesCreated: createdRoles,
        roleNamesUpdated: updatedRoles,
        permissionSetsUpdated: updatedPermissionSets,
        rerunSafe: true,
      }),
    );
    process.exitCode = 1;
  });
}
