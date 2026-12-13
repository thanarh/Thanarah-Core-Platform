'use strict';

const assert = require('node:assert/strict');
const {
  CONFIRM_FLAG,
  assertProductionInitGuards,
  runProductionInitialization,
} = require('./initialize-production.cjs');

const VALID_PROD_ENV = {
  NODE_ENV: 'production',
  PORT: '5000',
  AUTH_REFRESH_COOKIE_SECURE: 'true',
  JWT_ACCESS_SECRET: 'a'.repeat(48),
  PLATFORM_MONGO_URI: 'mongodb+srv://user:pass@cluster.example.net/?tls=true',
  PLATFORM_MONGO_DATABASE: 'thanarah_platform_prod',
  TENANT_STORAGE_PROVIDER: 'mongodb',
  TENANT_STORAGE_LAYOUT: 'shared',
};

(async () => {
  assert.throws(
    () => assertProductionInitGuards(VALID_PROD_ENV, []),
    /Explicit confirmation flag/,
  );
  assert.throws(
    () =>
      assertProductionInitGuards(
        { ...VALID_PROD_ENV, NODE_ENV: 'development' },
        [CONFIRM_FLAG],
      ),
    /NODE_ENV must be set to production/,
  );
  assert.throws(
    () =>
      assertProductionInitGuards(
        { ...VALID_PROD_ENV, PLATFORM_MONGO_DATABASE: 'thanarah_platform_dev_probe' },
        [CONFIRM_FLAG],
      ),
    /dev\/test database/,
  );
  assert.throws(
    () =>
      assertProductionInitGuards(
        { ...VALID_PROD_ENV, PLATFORM_MONGO_URI: 'mongodb://127.0.0.1:27017/' },
        [CONFIRM_FLAG],
      ),
    /TLS/,
  );

  const calls = [];
  const fakeDb = { name: 'thanarah_platform_prod' };
  const fakeSession = {
    withTransaction: async (fn, opts) => {
      calls.push(['withTransaction', opts.readConcern.level, opts.writeConcern.w]);
      await fn();
    },
    endSession: async () => {
      calls.push(['endSession']);
    },
  };
  const fakeClient = {
    connect: async () => calls.push(['connect']),
    db: (name) => {
      calls.push(['db', name]);
      return fakeDb;
    },
    startSession: () => fakeSession,
    close: async () => calls.push(['close']),
  };

  const result = await runProductionInitialization(VALID_PROD_ENV, [CONFIRM_FLAG], {
    createClient: () => fakeClient,
    provisionPlatformMongoIndexes: async () => calls.push(['platformIndexes']),
    provisionOperationsIndexes: async () => calls.push(['operationsIndexes']),
    provisionJourneyIndexes: async () => calls.push(['journeyIndexes']),
    initializeMongoReferenceData: async () => calls.push(['referenceData']),
  });

  assert.deepEqual(result, { ok: true, database: 'thanarah_platform_prod' });
  assert.deepEqual(calls, [
    ['connect'],
    ['db', 'thanarah_platform_prod'],
    ['platformIndexes'],
    ['operationsIndexes'],
    ['journeyIndexes'],
    ['withTransaction', 'snapshot', 'majority'],
    ['referenceData'],
    ['endSession'],
    ['close'],
  ]);

  console.log('INITIALIZE_PRODUCTION_TESTS_PASSED');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
