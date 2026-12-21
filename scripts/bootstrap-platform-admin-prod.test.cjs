'use strict';

const assert = require('node:assert/strict');
const {
  CONFIRM_PREFIX,
  EMAIL_PREFIX,
  assertProductionAdminGuards,
  generateTemporaryPassword,
  runProductionAdminBootstrap,
} = require('./bootstrap-platform-admin-prod.cjs');
const { PLATFORM_PERMISSION_CODES } = require('../dist/auth/platform-authorization.constants');

const email = 'admin@thanarah.com';
const validEnv = {
  NODE_ENV: 'production',
  PORT: '5000',
  AUTH_REFRESH_COOKIE_SECURE: 'true',
  JWT_ACCESS_SECRET: 'a'.repeat(48),
  PLATFORM_MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/?tls=true',
  PLATFORM_MONGO_DATABASE: 'thanarah_platform_prod',
  TENANT_STORAGE_PROVIDER: 'mongodb',
  TENANT_STORAGE_LAYOUT: 'shared',
};
const args = [`${EMAIL_PREFIX}${email}`, `${CONFIRM_PREFIX}${email}`];

function fakeDependencies(existingUser = null) {
  const inserted = [];
  const role = { _id: '00000000-0000-4000-8000-000000000001', code: 'SUPER_ADMIN' };
  const permissions = PLATFORM_PERMISSION_CODES.map((code) => ({
    _id: `permission-${code}`,
    code,
  }));
  const grants = permissions.map((permission) => ({
    roleId: role._id,
    permissionId: permission._id,
  }));
  const calls = [];
  const db = {
    collection(name) {
      return {
        findOne: async (filter) => {
          if (name === 'platform_users') return existingUser;
          if (name === 'platform_roles' && filter.code === 'SUPER_ADMIN') return role;
          return null;
        },
        find: (filter) => ({
          toArray: async () => {
            if (name === 'platform_permissions') {
              return permissions.filter((permission) => filter.code.$in.includes(permission.code));
            }
            if (name === 'platform_role_permissions') {
              return grants.filter(
                (grant) =>
                  grant.roleId === filter.roleId &&
                  filter.permissionId.$in.includes(grant.permissionId),
              );
            }
            return [];
          },
        }),
        insertOne: async (document) => {
          inserted.push({ collection: name, document });
        },
      };
    },
  };
  const session = {
    withTransaction: async (callback, options) => {
      calls.push(['transaction', options.readConcern.level, options.writeConcern.w]);
      await callback();
    },
    endSession: async () => calls.push(['endSession']),
  };
  const client = {
    connect: async () => calls.push(['connect']),
    db: (name) => {
      calls.push(['db', name]);
      return db;
    },
    startSession: () => session,
    close: async () => calls.push(['close']),
  };
  return {
    inserted,
    calls,
    dependencies: {
      createClient: () => client,
      generateTemporaryPassword: () => 'TempPass#123456789012345678',
      validatePassword: () => {},
      hashPassword: async () => 'argon2id-hash',
    },
  };
}

(async () => {
  assert.throws(
    () =>
      assertProductionAdminGuards(validEnv, [
        `${EMAIL_PREFIX}${email}`,
        `${CONFIRM_PREFIX}other@thanarah.com`,
      ]),
    /must exactly match/,
  );
  assert.throws(
    () =>
      assertProductionAdminGuards(
        { ...validEnv, NODE_ENV: 'development' },
        args,
      ),
    /NODE_ENV must be set to production/,
  );
  assert.throws(
    () =>
      assertProductionAdminGuards(
        { ...validEnv, PLATFORM_MONGO_DATABASE: 'thanarah_platform_dev' },
        args,
      ),
    /dev\/test database/,
  );
  assert.throws(
    () =>
      assertProductionAdminGuards(
        { ...validEnv, PLATFORM_MONGO_URI: 'mongodb://127.0.0.1:27017/' },
        args,
      ),
    /TLS/,
  );

  const generated = generateTemporaryPassword();
  assert.ok(generated.length >= 24);
  assert.match(generated, /[A-Z]/u);
  assert.match(generated, /[a-z]/u);
  assert.match(generated, /\d/u);
  assert.match(generated, /[^A-Za-z0-9]/u);

  const fake = fakeDependencies();
  const result = await runProductionAdminBootstrap(validEnv, args, fake.dependencies);
  assert.equal(result.ok, true);
  assert.equal(result.database, 'thanarah_platform_prod');
  assert.equal(result.temporaryPassword, 'TempPass#123456789012345678');
  const user = fake.inserted.find((item) => item.collection === 'platform_users').document;
  assert.equal(user.email, email);
  assert.equal(user.mustChangePassword, true);
  assert.equal(user.passwordHash, 'argon2id-hash');
  assert.notEqual(user.passwordHash, result.temporaryPassword);
  assert.equal(
    fake.inserted.find((item) => item.collection === 'platform_user_roles').document.roleId,
    '00000000-0000-4000-8000-000000000001',
  );
  assert.equal(fake.inserted.some((item) => item.collection === 'platform_audit_logs'), true);
  assert.deepEqual(fake.calls, [
    ['connect'],
    ['db', 'thanarah_platform_prod'],
    ['transaction', 'snapshot', 'majority'],
    ['endSession'],
    ['close'],
  ]);

  const existing = fakeDependencies({ _id: 'already-there' });
  await assert.rejects(
    runProductionAdminBootstrap(validEnv, args, existing.dependencies),
    /already exists/,
  );
  assert.equal(existing.inserted.length, 0);
  assert.deepEqual(existing.calls, [
    ['connect'],
    ['db', 'thanarah_platform_prod'],
    ['transaction', 'snapshot', 'majority'],
    ['endSession'],
    ['close'],
  ]);

  console.log('BOOTSTRAP_PLATFORM_ADMIN_PROD_TESTS_PASSED');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
