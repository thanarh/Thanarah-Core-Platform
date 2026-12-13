const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongodb');

const FIXTURE_ID = 'company-invite-demo';
const EMPLOYEE = {
  name: 'موظف اختبار الدعوة',
  userId: null,
  jobTitle: 'DEMO_INVITATION',
  roleIds: ['CTO'],
  status: 'ACTIVE',
};
let currentStage = 'target validation';

function assertTarget(env, args) {
  assert.equal(env.NODE_ENV, 'development', 'Development mode is required');
  assert.match(env.PLATFORM_MONGO_DATABASE || '', /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu);
  assert.match(env.PLATFORM_MONGO_DATABASE || '', /^[A-Za-z0-9_-]{1,63}$/u);
  assert.equal(env.TENANT_STORAGE_PROVIDER, 'mongodb');
  assert.equal(env.TENANT_STORAGE_LAYOUT, 'shared');
  assert.ok(env.PLATFORM_MONGO_URI, 'MongoDB configuration is required');
  assert.ok(env.BOOTSTRAP_PASSWORD, 'The saved bootstrap password is required');
  assert.ok(args.includes('--apply'), 'Use --apply to create the synthetic development employee');
}

async function main() {
  assertTarget(process.env, process.argv);
  const { createApplication } = require('../dist/main');
  const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
  const { OperationsRecords } = require('../dist/internal-operations/operations.records');
  const { OperationsStore } = require('../dist/internal-operations/operations.store');
  const client = new MongoClient(process.env.PLATFORM_MONGO_URI, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  let app;
  let runId;
  let operationId;
  let marker;
  let fixtureCollection;
  try {
    currentStage = 'MongoDB preflight';
    await client.connect();
    const db = client.db(process.env.PLATFORM_MONGO_DATABASE);
    const topology = await db.admin().command({ hello: 1 });
    assert.ok(topology.setName || topology.msg === 'isdbgrid', 'Transactions are required');

    const admin = await db.collection('platform_users').findOne({
      email: 'admin@thanarah.com',
      status: 'ACTIVE',
    });
    assert.ok(admin, 'An existing active administrator is required');
    assert.ok(
      await new PasswordHasherService().verify(admin.passwordHash, process.env.BOOTSTRAP_PASSWORD),
      'Saved bootstrap password does not match the existing administrator; no changes made',
    );

    currentStage = 'demo company verification';
    const records = db.collection('company_records');
    const company = await records.findOne({
      kind: 'units',
      'data.unitType': 'COMPANY',
      'data.name': 'شركة ثنارة التجريبية',
      'data.status': 'ACTIVE',
    });
    assert.ok(company, 'The existing synthetic Thanarah company is required; no records were created');

    fixtureCollection = db.collection('development_demo_fixtures');
    marker = await fixtureCollection.findOne({ _id: FIXTURE_ID });
    if (marker?.employeeId && !marker.running) {
      const existing = await records.findOne({
        _id: marker.employeeId,
        kind: 'employees',
        'data.unitId': company._id,
        'data.name': EMPLOYEE.name,
        'data.jobTitle': EMPLOYEE.jobTitle,
        'data.roleIds': EMPLOYEE.roleIds,
        'data.status': EMPLOYEE.status,
        $or: [{ 'data.userId': { $exists: false } }, { 'data.userId': null }],
      });
      assert.ok(existing, 'The registered synthetic employee changed; no duplicate was created');
      console.log('Synthetic invite employee already exists in the development company.');
      return;
    }

    const matchingEmployees = await records.countDocuments({
      kind: 'employees',
      'data.unitId': company._id,
      'data.name': EMPLOYEE.name,
      'data.jobTitle': EMPLOYEE.jobTitle,
    });
    if (!marker) assert.equal(matchingEmployees, 0, 'A matching employee exists without its fixture record');
    if (marker?.running) {
      assert.ok(
        process.argv.includes('--resume-interrupted'),
        'A previous setup is marked active; verify it has stopped, then use --resume-interrupted',
      );
      assert.ok(marker.operationId, 'The interrupted setup has no safe operation reference');
      assert.ok(matchingEmployees <= 1, 'Multiple matching employees exist; no change was made');
      const priorCommand = await db.collection('company_commands').findOne(
        { _id: marker.operationId },
        { projection: { _id: 1 } },
      );
      if (!priorCommand)
        assert.equal(matchingEmployees, 0, 'Employee exists without a committed operation record');
    }

    currentStage = 'fixture lock';
    runId = randomUUID();
    operationId = marker?.operationId || randomUUID();
    if (marker?.running) {
      const lock = await fixtureCollection.updateOne(
        { _id: FIXTURE_ID, running: true, operationId: marker.operationId },
        { $set: { runId, updatedAt: new Date() } },
      );
      assert.equal(lock.modifiedCount, 1, 'Could not safely resume the previous setup');
    } else if (marker) {
      const lock = await fixtureCollection.updateOne(
        { _id: FIXTURE_ID, running: { $ne: true } },
        { $set: { running: true, runId, updatedAt: new Date() } },
      );
      assert.equal(lock.modifiedCount, 1, 'Another invitation demo setup is active');
    } else {
      await fixtureCollection.insertOne({
        _id: FIXTURE_ID,
        running: true,
        runId,
        operationId,
        employeeId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    currentStage = 'application initialization';
    app = await createApplication();
    app.useLogger(false);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    currentStage = 'employee creation';
    const result = await app.get(OperationsRecords).write(admin._id, 'employees', {
      operationId,
      data: { ...EMPLOYEE, unitId: company._id },
    });

    currentStage = 'fixture journal completion';
    const saved = await fixtureCollection.updateOne(
      { _id: FIXTURE_ID, runId, running: true, operationId },
      { $set: { employeeId: result._id, running: false, updatedAt: new Date() } },
    );
    assert.equal(saved.modifiedCount, 1, 'The employee was written but its fixture journal could not be saved');
    console.log('Created one active synthetic employee with the limited CTO role; no login account or invitation was created.');
  } finally {
    if (app) await app.close();
    await client.close();
  }
}

main().catch((error) => {
  const safeCode = typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/u.test(error.code)
    ? ` (${error.code})`
    : '';
  const safeName = typeof error?.name === 'string' && /^[A-Za-z0-9_]{1,60}$/u.test(error.name)
    ? error.name
    : 'Error';
  console.error(`Development employee setup stopped at ${currentStage}: ${safeName}${safeCode}.`);
  process.exitCode = 1;
});
