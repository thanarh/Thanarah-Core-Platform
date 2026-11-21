const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { PlatformAuditEventType } = require('../dist/common/domain-enums');
const {
  PlatformMongoClientManager,
} = require('../dist/platform-mongo/platform-mongo.client.manager');
const {
  MongoTenantRoleRepository,
} = require('../dist/platform-mongo/mongo-tenant-role.repository');
const { PlatformAuditService } = require('../dist/platform-security/platform-audit.service');
const { AppModule } = require('../dist/app.module');

function assertDevelopmentTarget() {
  const databaseName = process.env.PLATFORM_MONGO_DATABASE || '';
  if (
    process.env.NODE_ENV !== 'development' ||
    !/(^|[_-])(dev|development|test)([_-]|$)/i.test(databaseName)
  ) {
    throw new Error('Refusing to grant clinic ownership outside development.');
  }
}

async function main() {
  assertDevelopmentTarget();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const manager = app.get(PlatformMongoClientManager, { strict: false });
    const database = await manager.getDatabase();
    const targets = await database
      .collection('tenant_storage_targets')
      .find(
        { provider: 'MONGODB', status: 'ACTIVE', isPrimary: true },
        { projection: { tenantId: 1 } },
      )
      .toArray();
    if (targets.length !== 1) throw new Error('Expected exactly one active development clinic.');

    const tenantId = targets[0].tenantId;
    const tenant = await database
      .collection('tenants')
      .findOne({ _id: tenantId, status: 'ACTIVE' }, { projection: { _id: 1 } });
    if (!tenant) throw new Error('The development clinic is not active.');

    const superAdminRole = await database
      .collection('platform_roles')
      .findOne({ code: 'SUPER_ADMIN' }, { projection: { _id: 1 } });
    if (!superAdminRole) throw new Error('The development administrator role is unavailable.');
    const superAdminUserIds = await database
      .collection('platform_user_roles')
      .distinct('userId', { roleId: superAdminRole._id });
    if (superAdminUserIds.length !== 1) {
      throw new Error('Expected exactly one platform administrator account.');
    }

    const platformUserId = superAdminUserIds[0];
    const platformUser = await database
      .collection('platform_users')
      .findOne({ _id: platformUserId, status: 'ACTIVE' }, { projection: { _id: 1 } });
    if (!platformUser) throw new Error('The platform administrator account is not active.');
    if ((await database.collection('tenant_memberships').countDocuments({ tenantId })) !== 0) {
      throw new Error('The clinic already has members; no ownership was changed.');
    }

    const result = await app
      .get(MongoTenantRoleRepository, { strict: false })
      .bootstrapInitialOwner({
        tenantId,
        platformUserId,
        createMembershipIfTenantEmpty: true,
      });
    const audit = app.get(PlatformAuditService, { strict: false });
    for (const roleCode of result.createdRoleCodes) {
      const role = result.roles.find((candidate) => candidate.code === roleCode);
      if (!role) throw new Error('A created clinic role could not be verified.');
      const saved = await audit.recordAudit({
        eventId: randomUUID(),
        eventType: PlatformAuditEventType.TENANT_ROLE_CREATED,
        actorUserId: platformUserId,
        sessionId: null,
        subjectTenantId: tenantId,
        requestId: 'dev-first-clinic-owner-bootstrap',
        metadata: { roleId: role.id, roleCode, isSystemRole: true },
      });
      if (!saved) throw new Error('Could not record the clinic role audit event.');
    }
    for (const roleCode of result.updatedPermissionRoleCodes) {
      const role = result.roles.find((candidate) => candidate.code === roleCode);
      if (!role) throw new Error('An updated clinic role could not be verified.');
      const saved = await audit.recordAudit({
        eventId: randomUUID(),
        eventType: PlatformAuditEventType.TENANT_ROLE_PERMISSIONS_UPDATED,
        actorUserId: platformUserId,
        sessionId: null,
        subjectTenantId: tenantId,
        requestId: 'dev-first-clinic-owner-bootstrap',
        metadata: {
          roleId: role.id,
          roleCode,
          permissionCodes: role.permissions.map(({ permission }) => permission.code).join(','),
        },
      });
      if (!saved) throw new Error('Could not record the clinic permission audit event.');
    }

    const owner = result.roles.find((role) => role.code === 'OWNER');
    if (!owner) throw new Error('The owner role could not be verified.');
    const ownerAuditSaved = await audit.recordAudit({
      eventId: randomUUID(),
      eventType: PlatformAuditEventType.TENANT_OWNER_ASSIGNED,
      actorUserId: platformUserId,
      sessionId: null,
      subjectUserId: platformUserId,
      subjectTenantId: tenantId,
      requestId: 'dev-first-clinic-owner-bootstrap',
      metadata: {
        membershipId: result.ownerMembershipId,
        roleCode: 'OWNER',
        bootstrap: true,
        membershipCreated: true,
      },
    });
    if (!ownerAuditSaved) throw new Error('Could not record the clinic ownership audit event.');

    const membership = await database.collection('tenant_memberships').findOne({
      _id: result.ownerMembershipId,
      tenantId,
      platformUserId,
      status: 'ACTIVE',
    });
    const ownerAssignment = await database.collection('tenant_membership_roles').findOne({
      tenantId,
      membershipId: result.ownerMembershipId,
      tenantRoleId: owner.id,
    });
    if (!membership || !ownerAssignment) {
      throw new Error('The clinic owner membership could not be verified.');
    }
    console.log(
      JSON.stringify({
        developmentOwnerAssigned: true,
        membershipActive: true,
        auditRecorded: true,
      }),
    );
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  const safeMessage =
    error instanceof Error && error.message.startsWith('Refusing to grant')
      ? error.message
      : 'Development clinic owner bootstrap failed; no configuration values were printed.';
  console.error(safeMessage);
  process.exitCode = 1;
});
