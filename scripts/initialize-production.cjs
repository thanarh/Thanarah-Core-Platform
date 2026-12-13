'use strict';

const { MongoClient } = require('mongodb');
const { validateEnv } = require('../dist/config/env.schema');
const { provisionPlatformMongoIndexes } = require('../dist/platform-mongo/platform-mongo.indexes');
const { provisionOperationsIndexes } = require('../dist/internal-operations/operations.indexes');
const { provisionJourneyIndexes } = require('../dist/customer-journey/journey.indexes');
const { initializeMongoReferenceData } = require('../dist/platform-mongo/platform-mongo.initialize');

const CONFIRM_FLAG = '--confirm-production-init';
const DEV_OR_TEST_DB_PATTERN = /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu;

function assertProductionInitGuards(env, argv) {
  if (!argv.includes(CONFIRM_FLAG)) {
    throw new Error(`Explicit confirmation flag ${CONFIRM_FLAG} is required.`);
  }
  if (env.NODE_ENV !== 'production') {
    throw new Error('NODE_ENV must be set to production.');
  }
  const validated = validateEnv(env);
  if (!validated.PLATFORM_MONGO_URI || !validated.PLATFORM_MONGO_DATABASE) {
    throw new Error('PLATFORM_MONGO_URI and PLATFORM_MONGO_DATABASE are required.');
  }
  if (DEV_OR_TEST_DB_PATTERN.test(validated.PLATFORM_MONGO_DATABASE)) {
    throw new Error('Refusing to run production initialization against a dev/test database.');
  }
  return {
    uri: validated.PLATFORM_MONGO_URI,
    database: validated.PLATFORM_MONGO_DATABASE,
  };
}

async function runProductionInitialization(
  env = process.env,
  argv = process.argv.slice(2),
  deps = {},
) {
  const { uri, database } = assertProductionInitGuards(env, argv);
  const createClient =
    deps.createClient ||
    ((u) => new MongoClient(u, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 }));
  const provisionPlatform = deps.provisionPlatformMongoIndexes || provisionPlatformMongoIndexes;
  const provisionOperations = deps.provisionOperationsIndexes || provisionOperationsIndexes;
  const provisionJourney = deps.provisionJourneyIndexes || provisionJourneyIndexes;
  const initializeReferences = deps.initializeMongoReferenceData || initializeMongoReferenceData;

  const client = createClient(uri);
  await client.connect();
  try {
    const db = client.db(database);
    await provisionPlatform(db);
    await provisionOperations(db);
    await provisionJourney(db);

    const session = client.startSession();
    try {
      await session.withTransaction(
        async () => {
          await initializeReferences(db, session);
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
        },
      );
    } finally {
      await session.endSession();
    }
    return { ok: true, database };
  } finally {
    await client.close();
  }
}

module.exports = {
  CONFIRM_FLAG,
  assertProductionInitGuards,
  runProductionInitialization,
};

if (require.main === module) {
  runProductionInitialization()
    .then(({ database }) => {
      console.log(
        `Initialized production indexes and baseline roles/permissions for ${database}; no demo data, users, or prices were created.`,
      );
    })
    .catch((err) => {
      console.error(
        `Production initialization blocked or failed: ${err && err.message ? err.message : 'unknown error'}. No credentials printed.`,
      );
      process.exitCode = 1;
    });
}
