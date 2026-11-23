const assert = require('node:assert/strict');
const { createApplication } = require('../dist/main');
const { verifySmartClinicPersistence } = require('./verify-smart-clinic-runtime.cjs');

const expectedMongoUri =
  /^mongodb:\/\/127\.0\.0\.1:45271,127\.0\.0\.1:45272,127\.0\.0\.1:45273\/\?replicaSet=rs0&retryWrites=true$/u;
const expectedDatabase =
  /^phase65_platform_[A-Za-z0-9_]+_runtime$/u;

async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function main() {
  assert.match(process.env.PLATFORM_MONGO_URI || '', expectedMongoUri);
  assert.match(process.env.PLATFORM_MONGO_DATABASE || '', expectedDatabase);
  const tenantMongoUri = process.env.TENANT_STORAGE_MONGO_URI || '';
  assert.ok(
    !tenantMongoUri || tenantMongoUri === process.env.PLATFORM_MONGO_URI,
    'The restart test must use only its disposable MongoDB replica set',
  );

  const input = await readInput();
  assert.ok(input?.prefix && input?.records && input?.actorHeaders);
  let app;
  try {
    app = await createApplication();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    const request = async (method, url, payload, expected, headers = {}) => {
      const response = await app.inject({
        method,
        url,
        ...(payload === undefined ? {} : { payload }),
        headers,
      });
      assert.equal(response.statusCode, expected, `${method} ${url} returned an unexpected status`);
      return response;
    };
    await request('GET', '/ready', undefined, 200);
    const actors = Object.fromEntries(
      Object.entries(input.actorHeaders).map(([role, headers]) => [
        role,
        { auth: () => headers },
      ]),
    );
    await verifySmartClinicPersistence({
      request,
      prefix: input.prefix,
      actors,
      records: input.records,
    });
    console.log('MONGO_PROCESS_RESTART_PASSED');
  } finally {
    if (app) await app.close();
  }
}

main().catch((error) => {
  console.error('Mongo persistence after a process restart failed.');
  console.error(error);
  process.exitCode = 1;
});
