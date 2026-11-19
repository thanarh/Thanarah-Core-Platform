const { MongoClient } = require('mongodb');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const { PasswordPolicyService } = require('../dist/auth/security/password-policy.service');

const ADMIN_EMAIL = 'admin@thanarah.com';

async function main() {
  const databaseName = process.env.PLATFORM_MONGO_DATABASE || '';
  const safeDatabaseName =
    /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu.test(databaseName) &&
    /^[A-Za-z0-9_-]{1,63}$/u.test(databaseName);
  if (
    process.env.NODE_ENV !== 'development' ||
    !safeDatabaseName ||
    !process.env.PLATFORM_MONGO_URI
  ) {
    throw new Error('Development MongoDB configuration is required.');
  }

  let password = process.env.BOOTSTRAP_PASSWORD || '';
  if (password.length < 14 || password.length > 128) {
    throw new Error('Password length is outside the allowed range.');
  }
  try {
    new PasswordPolicyService().validate(password);
  } catch {
    throw new Error('Password must include lowercase, uppercase, numeric, and special characters.');
  }

  let passwordHash;
  try {
    passwordHash = await new PasswordHasherService().hash(password);
  } finally {
    password = '';
    process.env.BOOTSTRAP_PASSWORD = '';
  }

  const client = new MongoClient(process.env.PLATFORM_MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    monitorCommands: false,
  });
  try {
    await client.connect();
    const db = client.db(databaseName);
    const session = client.startSession();
    try {
      await session.withTransaction(
        async () => {
          const users = db.collection('platform_users');
          const user = await users.findOne(
            { email: ADMIN_EMAIL },
            { session, collation: { locale: 'en', strength: 1 } },
          );
          if (!user || user.status !== 'ACTIVE') {
            throw new Error('An active development administrator was not found.');
          }

          const role = await db
            .collection('platform_roles')
            .findOne({ code: 'SUPER_ADMIN' }, { session });
          if (
            !role ||
            !(await db
              .collection('platform_user_roles')
              .findOne({ userId: user._id, roleId: role._id }, { session }))
          ) {
            throw new Error('The development administrator role assignment is missing.');
          }

          const now = new Date();
          const update = await users.updateOne(
            { _id: user._id, status: 'ACTIVE' },
            {
              $set: {
                passwordHash,
                tokenVersion: user.tokenVersion + 1,
                failedLoginAttempts: 0,
                lockedUntil: null,
                updatedAt: now,
              },
            },
            { session },
          );
          if (update.modifiedCount !== 1) {
            throw new Error('The development administrator could not be updated.');
          }

          await db.collection('platform_sessions').updateMany(
            { userId: user._id, status: 'ACTIVE' },
            {
              $set: {
                status: 'REVOKED',
                revokedAt: now,
                revokedBy: user._id,
                revocationReason: 'DEVELOPMENT_ADMIN_PASSWORD_ROTATED',
              },
            },
            { session },
          );
        },
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
      );
    } finally {
      await session.endSession();
    }
    console.log('Development administrator password updated; previous sessions were revoked.');
  } finally {
    passwordHash = '';
    process.env.BOOTSTRAP_PASSWORD = '';
    await client.close();
  }
}

main().catch((error) => {
  process.env.BOOTSTRAP_PASSWORD = '';
  const message =
    error?.message === 'Password must include lowercase, uppercase, numeric, and special characters.'
      ? error.message
      : error?.message === 'Password length is outside the allowed range.'
        ? error.message
        : 'Password reset failed or was blocked. No credential values were printed.';
  console.error(message);
  process.exitCode = 1;
});
