// Run interactively by the database operator, never as a workflow or HTTP endpoint.
// Only for initial enrollment of clinic IDs with no routable mailbox.
const { MongoClient } = require('mongodb');
const { randomBytes, createHash } = require('node:crypto');
async function main() {
  const userId = process.argv[2];
  if (
    !process.stdout.isTTY ||
    !/^[a-f0-9-]{36}$/i.test(userId || '') ||
    process.argv[3] !== '--identity-verified' ||
    !process.env.PLATFORM_MONGO_DATABASE
  ) {
    throw new Error();
  }
  const client = new MongoClient(process.env.PLATFORM_MONGO_URI);
  try {
    const db = client.db(process.env.PLATFORM_MONGO_DATABASE);
    const user = await db.collection('platform_users').findOne({ _id: userId, status: 'ACTIVE' });
    if (
      !user?.email.endsWith('@clinic.thanarah.sa') ||
      !(await db
        .collection('clinic_standalone_credentials')
        .findOne({ userId, email: user.email })) ||
      (await db.collection('auth_factors').findOne({ _id: userId }))
    )
      throw new Error();
    const grant = randomBytes(24).toString('base64url');
    await db
      .collection('factor_grants')
      .replaceOne(
        { _id: userId },
        {
          _id: userId,
          version: user.tokenVersion,
          hash: createHash('sha384').update(grant).digest('hex'),
          sentAt: Date.now(),
          expiresAt: new Date(Date.now() + 600000),
        },
        { upsert: true },
      );
    process.stdout.write(`Private enrollment code (10 minutes): ${grant}\n`);
  } finally {
    await client.close();
  }
}
main().catch(() => {
  console.error(
    'Enrollment refused. Check the account, database configuration and verified handoff requirements.',
  );
  process.exitCode = 1;
});
