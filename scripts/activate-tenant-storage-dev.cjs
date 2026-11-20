const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

const CONFIRMATION = 'ACTIVATE DEV TENANT STORAGE';

function isSafeDevelopmentDatabaseName(value) {
  return (
    typeof value === 'string' &&
    /^[A-Za-z0-9_-]{1,63}$/u.test(value) &&
    !['admin', 'config', 'local'].includes(value.toLowerCase()) &&
    /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu.test(value)
  );
}

function parseArguments(args) {
  if (args.includes('--help') || args.includes('-h')) return { help: true };
  if (args.length !== 2) {
    throw new Error('Expected a tenant UUID and a development database name.');
  }

  const [tenantId, databaseName] = args;
  if (
    typeof tenantId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
      tenantId,
    )
  ) {
    throw new Error('Tenant identifier must be a UUID.');
  }
  if (!isSafeDevelopmentDatabaseName(databaseName)) {
    throw new Error('Database name must be a safe dev/test name.');
  }

  return { help: false, tenantId, databaseName };
}

async function confirmActivation() {
  const terminal = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = await terminal.question(`Type ${CONFIRMATION} to continue: `);
    if (answer !== CONFIRMATION) throw new Error('Activation cancelled.');
  } finally {
    terminal.close();
  }
}

async function main(args = process.argv.slice(2)) {
  let parsed;
  try {
    parsed = parseArguments(args);
  } catch (error) {
    console.error(error.message);
    console.error(
      'Usage: npm run tenant-storage:activate:dev -- <tenant-uuid> <clinic_database_dev>',
    );
    process.exitCode = 1;
    return;
  }
  if (parsed.help) {
    console.log(
      `Usage: npm run tenant-storage:activate:dev -- <tenant-uuid> <clinic_database_dev>\n` +
        `Development only. Requires the exact confirmation: ${CONFIRMATION}`,
    );
    return;
  }

  const platformDatabase = process.env.PLATFORM_MONGO_DATABASE || '';
  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.TENANT_STORAGE_PROVIDER !== 'mongodb' ||
    !isSafeDevelopmentDatabaseName(platformDatabase) ||
    parsed.databaseName === platformDatabase
  ) {
    console.error(
      'Blocked: development mode, MongoDB tenant storage, and separate dev/test database names are required.',
    );
    process.exitCode = 1;
    return;
  }

  try {
    await confirmActivation();
  } catch {
    console.log('Cancelled; no tenant storage target was changed.');
    process.exitCode = 1;
    return;
  }

  let app;
  try {
    const { createApplication } = require('../dist/main');
    const {
      PlatformMongoClientManager,
    } = require('../dist/platform-mongo/platform-mongo.client.manager');
    const {
      MongoTenantStorageRegistryService,
    } = require('../dist/platform-mongo/mongo-tenant-storage-registry.service');
    const {
      MongoTenantStorageActivationService,
    } = require('../dist/platform-mongo/mongo-tenant-storage-activation.service');

    app = await createApplication();
    await app.init();
    const platformMongo = app.get(PlatformMongoClientManager);
    const database = await platformMongo.getDatabase();
    const targets = database.collection('tenant_storage_targets');
    const currentPrimary = await targets.findOne({
      tenantId: parsed.tenantId,
      provider: 'MONGODB',
      status: 'ACTIVE',
      isPrimary: true,
    });
    if (currentPrimary && currentPrimary.databaseName !== parsed.databaseName) {
      throw new Error('A different active primary already exists for this clinic.');
    }

    const registry = app.get(MongoTenantStorageRegistryService);
    const activation = app.get(MongoTenantStorageActivationService);
    let target = await targets.findOne({
      tenantId: parsed.tenantId,
      provider: 'MONGODB',
      connectionReference: 'primary',
      databaseName: parsed.databaseName,
    });
    if (!target) {
      target = await registry.registerTarget(parsed.tenantId, parsed.databaseName);
    } else {
      target = { ...target, id: target._id };
    }

    if (target.status !== 'ACTIVE') {
      const activated = await activation.setTargetStatus(
        parsed.tenantId,
        target.id,
        'ACTIVE',
      );
      if (!activated) throw new Error('Could not activate the registered storage target.');
    }

    const primary = await activation.setPrimaryTarget(parsed.tenantId, target.id);
    if (!primary) throw new Error('Could not select the clinic storage target.');
    console.log(
      process.env.TENANT_STORAGE_LAYOUT === 'shared'
        ? 'Tenant storage is active in the shared platform development database. No existing records were copied or deleted.'
        : `Tenant storage is active for database "${parsed.databaseName}". No existing records were copied or deleted.`,
    );
  } catch {
    console.error(
      'Tenant storage setup failed or was blocked. No database was dropped; check that the tenant exists, the database is dedicated to this clinic, and the MongoDB account can create the required indexes.',
    );
    process.exitCode = 1;
  } finally {
    if (app) await app.close().catch(() => undefined);
  }
}

if (require.main === module) {
  void main();
}

module.exports = { isSafeDevelopmentDatabaseName, parseArguments };
