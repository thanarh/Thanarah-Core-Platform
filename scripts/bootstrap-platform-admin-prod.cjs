'use strict';

const { MongoClient } = require('mongodb');
const { randomInt, randomUUID } = require('node:crypto');
const { validateEnv } = require('../dist/config/env.schema');
const {
  documentTimestamps,
  platformAuditLogSchema,
  platformUserRoleSchema,
  platformUserSchema,
  stableAssignmentId,
} = require('../dist/platform-mongo/platform-mongo.models');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const { PasswordPolicyService } = require('../dist/auth/security/password-policy.service');
const { PLATFORM_PERMISSION_CODES } = require('../dist/auth/platform-authorization.constants');
const { PlatformAuditEventType } = require('../dist/common/domain-enums');

const EMAIL_PREFIX = '--email=';
const CONFIRM_PREFIX = '--confirm-production-admin=';
const DEV_OR_TEST_DB_PATTERN = /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu;

class BootstrapBlockedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BootstrapBlockedError';
    this.safeMessage = message;
  }
}

function optionValue(argv, prefix) {
  const matches = argv.filter((value) => value.startsWith(prefix));
  if (matches.length !== 1 || !matches[0].slice(prefix.length).trim()) {
    throw new BootstrapBlockedError(`Exactly one ${prefix.slice(0, -1)} value is required.`);
  }
  return matches[0].slice(prefix.length).trim();
}

function assertProductionAdminGuards(env, argv) {
  const email = optionValue(argv, EMAIL_PREFIX).toLowerCase();
  const confirmation = optionValue(argv, CONFIRM_PREFIX).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new BootstrapBlockedError('A valid administrator email is required.');
  }
  if (confirmation !== email) {
    throw new BootstrapBlockedError('The confirmation email must exactly match the target email.');
  }
  if (env.NODE_ENV !== 'production') {
    throw new BootstrapBlockedError('NODE_ENV must be set to production.');
  }
  const validated = validateEnv(env);
  if (!validated.PLATFORM_MONGO_URI || !validated.PLATFORM_MONGO_DATABASE) {
    throw new BootstrapBlockedError('PLATFORM_MONGO_URI and PLATFORM_MONGO_DATABASE are required.');
  }
  if (DEV_OR_TEST_DB_PATTERN.test(validated.PLATFORM_MONGO_DATABASE)) {
    throw new BootstrapBlockedError('Refusing to create a production administrator in a dev/test database.');
  }
  return {
    uri: validated.PLATFORM_MONGO_URI,
    database: validated.PLATFORM_MONGO_DATABASE,
    email,
  };
}

function generateTemporaryPassword() {
  const groups = [
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    'abcdefghijkmnopqrstuvwxyz',
    '23456789',
    '!@#$%_-+=',
  ];
  const alphabet = groups.join('');
  const chars = groups.map((group) => group[randomInt(group.length)]);
  while (chars.length < 28) chars.push(alphabet[randomInt(alphabet.length)]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [chars[index], chars[swapIndex]] = [chars[swapIndex], chars[index]];
  }
  return chars.join('');
}

async function runProductionAdminBootstrap(env = process.env, argv = process.argv.slice(2), deps = {}) {
  const { uri, database, email } = assertProductionAdminGuards(env, argv);
  const temporaryPassword = (deps.generateTemporaryPassword || generateTemporaryPassword)();
  const policy = deps.passwordPolicy || new PasswordPolicyService();
  policy.validate(temporaryPassword);
  const passwordHash = await (deps.hashPassword || ((password) => new PasswordHasherService().hash(password)))(
    temporaryPassword,
  );
  const createClient =
    deps.createClient ||
    ((connectionString) =>
      new MongoClient(connectionString, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        monitorCommands: false,
      }));
  const client = createClient(uri);
  let stage = 'connect';
  try {
    await client.connect();
    const db = client.db(database);
    const session = client.startSession();
    try {
      let createdUserId = '';
      await session.withTransaction(
        async () => {
          stage = 'verify-existing-account';
          const existing = await db.collection('platform_users').findOne(
            { email },
            { session, collation: { locale: 'en', strength: 1 } },
          );
          if (existing) {
            throw new BootstrapBlockedError(
              'An account with this email already exists. No account or password was changed.',
            );
          }

          stage = 'verify-platform-role';
          const role = await db.collection('platform_roles').findOne(
            { code: 'SUPER_ADMIN' },
            { session },
          );
          if (!role?._id) {
            throw new BootstrapBlockedError(
              'The SUPER_ADMIN role is missing. Run the approved production initializer first.',
            );
          }
          const permissions = await db
            .collection('platform_permissions')
            .find({ code: { $in: PLATFORM_PERMISSION_CODES } }, { session })
            .toArray();
          const permissionCodes = new Set(permissions.map((permission) => permission.code));
          const permissionIds = new Set(
            permissions.map((permission) => permission._id),
          );
          if (
            permissionCodes.size !== PLATFORM_PERMISSION_CODES.length ||
            PLATFORM_PERMISSION_CODES.some((code) => !permissionCodes.has(code)) ||
            permissionIds.size !== PLATFORM_PERMISSION_CODES.length
          ) {
            throw new BootstrapBlockedError(
              'The platform permission catalog is incomplete. No account was created.',
            );
          }
          const grants = await db
            .collection('platform_role_permissions')
            .find(
              { roleId: role._id, permissionId: { $in: [...permissionIds] } },
              { session },
            )
            .toArray();
          const grantedIds = new Set(grants.map((grant) => grant.permissionId));
          if ([...permissionIds].some((permissionId) => !grantedIds.has(permissionId))) {
            throw new BootstrapBlockedError(
              'SUPER_ADMIN is missing baseline platform permissions. No account was created.',
            );
          }

          stage = 'create-administrator';
          const now = new Date();
          const user = platformUserSchema.parse({
            _id: randomUUID(),
            ...documentTimestamps(now),
            schemaVersion: 1,
            email,
            fullName: 'Platform Administrator',
            passwordHash,
            status: 'ACTIVE',
            tokenVersion: 0,
            mustChangePassword: true,
            failedLoginAttempts: 0,
            lockedUntil: null,
          });
          await db.collection('platform_users').insertOne(user, { session });
          await db.collection('platform_user_roles').insertOne(
            platformUserRoleSchema.parse({
              _id: stableAssignmentId(user._id, role._id),
              userId: user._id,
              roleId: role._id,
            }),
            { session },
          );
          await db.collection('platform_audit_logs').insertOne(
            platformAuditLogSchema.parse({
              _id: randomUUID(),
              eventType: PlatformAuditEventType.PLATFORM_USER_ACTIVATED,
              actorUserId: null,
              subjectUserId: user._id,
              subjectTenantId: null,
              sessionId: null,
              requestId: null,
              ipAddress: null,
              userAgent: null,
              occurredAt: now,
              metadata: { source: 'production-bootstrap', roleCode: 'SUPER_ADMIN' },
            }),
            { session },
          );
          createdUserId = user._id;
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        },
      );
      return { ok: true, database, userId: createdUserId, temporaryPassword };
    } finally {
      await session.endSession();
    }
  } catch (error) {
    if (error && typeof error === 'object' && !('safeMessage' in error)) {
      error.stage = stage;
    }
    throw error;
  } finally {
    await client.close();
  }
}

module.exports = {
  CONFIRM_PREFIX,
  EMAIL_PREFIX,
  assertProductionAdminGuards,
  generateTemporaryPassword,
  runProductionAdminBootstrap,
};

if (require.main === module) {
  runProductionAdminBootstrap()
    .then(({ temporaryPassword }) => {
      console.log('Created one active SUPER_ADMIN account. It must change its temporary password at first login.');
      console.log(`Temporary password (copy now; it will not be printed again): ${temporaryPassword}`);
    })
    .catch((error) => {
      const safe = error && typeof error === 'object' ? error : {};
      if (safe.safeMessage) {
        console.error(`Production administrator setup blocked: ${safe.safeMessage}`);
      } else {
        console.error('Production administrator setup failed; no password was printed.', {
          stage: typeof safe.stage === 'string' ? safe.stage : 'unknown',
          name: typeof safe.name === 'string' ? safe.name : 'UnknownError',
          code:
            typeof safe.code === 'string' || typeof safe.code === 'number'
              ? safe.code
              : undefined,
          codeName: typeof safe.codeName === 'string' ? safe.codeName : undefined,
        });
      }
      process.exitCode = 1;
    });
}
