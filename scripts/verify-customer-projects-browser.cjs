const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { MongoClient } = require('mongodb');

const expectedUri =
  'mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true';
const uri = process.env.COMPANY_TEST_MONGO_URI;
if (uri !== expectedUri) {
  throw new Error('Customer project browser checks require the isolated loopback replica set.');
}

const database = `thanarah_project_browser_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
const port = 5017;
const password = `Synthetic-Project-Browser!-${randomUUID()}`;
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: String(port),
  PLATFORM_MONGO_URI: uri,
  PLATFORM_MONGO_DATABASE: database,
  TENANT_STORAGE_PROVIDER: 'mongodb',
  TENANT_STORAGE_LAYOUT: 'shared',
  TENANT_STORAGE_MONGO_URI: uri,
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
});

const { createApplication } = require('../dist/main');
const { provisionPlatformMongoIndexes } = require('../dist/platform-mongo/platform-mongo.indexes');
const { provisionOperationsIndexes } = require('../dist/internal-operations/operations.indexes');
const { provisionJourneyIndexes } = require('../dist/customer-journey/journey.indexes');
const { initializeMongoReferenceData } = require('../dist/platform-mongo/platform-mongo.initialize');
const {
  documentTimestamps,
  platformUserSchema,
  stableAssignmentId,
} = require('../dist/platform-mongo/platform-mongo.models');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const { OperationsRecords } = require('../dist/internal-operations/operations.records');
const { CustomerProjectsService } = require('../dist/customer-projects/projects.service');
const { CustomerProjectDeploymentsService } = require('../dist/customer-projects/projects-deployments.service');
const { GitHubRepositoriesService } = require('../dist/customer-projects/github-repositories.service');
const { accountSchema } = require('../dist/customer-journey/journey.model');

async function main() {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  let app;
  try {
    await client.connect();
    const db = client.db(database);
    await provisionPlatformMongoIndexes(db);
    await provisionOperationsIndexes(db);
    await provisionJourneyIndexes(db);
    const initSession = client.startSession();
    try {
      await initSession.withTransaction(() => initializeMongoReferenceData(db, initSession));
    } finally {
      await initSession.endSession();
    }

    const passwordHash = await new PasswordHasherService().hash(password);
    const users = {};
    for (const code of ['admin', 'customer', 'cto', 'manager', 'reviewer', 'customerService']) {
      const userId = randomUUID();
      const email = `synthetic-${code}-${userId}@example.test`;
      const user = platformUserSchema.parse({
        _id: userId,
        ...documentTimestamps(),
        schemaVersion: 1,
        email,
        fullName: `Synthetic project ${code}`,
        passwordHash,
        status: 'ACTIVE',
        tokenVersion: 0,
        failedLoginAttempts: 0,
        lockedUntil: null,
      });
      await db.collection('platform_users').insertOne(user);
      users[code] = { userId, email };
    }

    const rootRole = await db.collection('platform_roles').findOne({ code: 'SUPER_ADMIN' });
    assert.ok(rootRole?._id, 'The synthetic root role must be initialized');
    await db.collection('platform_user_roles').insertOne({
      _id: stableAssignmentId(users.admin.userId, rootRole._id),
      userId: users.admin.userId,
      roleId: rootRole._id,
    });

    const accounts = await db.collection('customer_accounts');
    const now = new Date();
    const accountId = randomUUID();
    await accounts.insertOne(
      accountSchema.parse({
        _id: accountId,
        userId: users.customer.userId,
        email: users.customer.email,
        fullName: 'Synthetic project customer',
        profile: null,
        version: 1,
        phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
        createdAt: now,
        updatedAt: now,
      }),
    );

    app = await createApplication();
    const operationsRecords = app.get(OperationsRecords);
    const createRecord = (kind, data) =>
      operationsRecords.write(users.admin.userId, kind, { operationId: randomUUID(), data });
    const company = await createRecord('units', {
      name: 'Synthetic project browser company',
      unitType: 'COMPANY',
      parentId: null,
      status: 'ACTIVE',
    });
    for (const [userKey, roleId] of [
      ['cto', 'CTO'],
      ['manager', 'EMPLOYEE'],
      ['reviewer', 'GENERAL_DIRECTOR'],
      ['customerService', 'CUSTOMER_SERVICE'],
    ]) {
      await createRecord('employees', {
        name: `Synthetic ${roleId}`,
        userId: users[userKey].userId,
        unitId: company._id,
        jobTitle: 'Browser test role',
        roleIds: [roleId],
        status: 'ACTIVE',
      });
    }

    const projects = app.get(CustomerProjectsService);
    const deployments = app.get(CustomerProjectDeploymentsService);
    const actor = (userKey) => ({ userId: users[userKey].userId });
    const projectName = 'Synthetic customer project';
    const projectResult = await projects.createProject(actor('admin'), {
      operationId: randomUUID(),
      customerId: accountId,
      tenantId: null,
      name: projectName,
      summary: 'Synthetic browser acceptance only.',
      mode: 'ISOLATED_SITE',
      template: { id: 'clinic-site-basic', version: '1.0.0' },
      teamMembers: [
        { userId: users.cto.userId, role: 'PROJECT_OWNER' },
        { userId: users.manager.userId, role: 'CONTRIBUTOR' },
        { userId: users.reviewer.userId, role: 'REVIEWER' },
      ],
    });
    const changeTitle = 'Synthetic change for browser review';
    const changeResult = await projects.requestChange(actor('customer'), projectResult.project.id, {
      operationId: randomUUID(),
      title: changeTitle,
      description: 'Synthetic browser test request with no customer or clinical data.',
      changeType: 'TEXT_CHANGE',
    });
    const inProgress = await projects.transitionChange(
      actor('manager'),
      projectResult.project.id,
      changeResult.changeRequest.id,
      {
        operationId: randomUUID(),
        version: changeResult.changeRequest.version,
        status: 'IN_PROGRESS',
        note: '',
      },
    );
    const inReview = await projects.transitionChange(
      actor('manager'),
      projectResult.project.id,
      changeResult.changeRequest.id,
      {
        operationId: randomUUID(),
        version: inProgress.changeRequest.version,
        status: 'IN_REVIEW',
        note: '',
      },
    );
    const deployment = await deployments.createDeploymentAttempt(
      actor('manager'),
      projectResult.project.id,
      {
        operationId: randomUUID(),
        changeRequestId: inReview.changeRequest.id,
        environment: 'STAGING',
      },
    );
    assert.equal(deployment.deployment.status, 'BLOCKED');

    await app.listen(port, '127.0.0.1');
    async function browserActor(userKey) {
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: users[userKey].email, password },
      });
      assert.equal(login.statusCode, 200, `Synthetic ${userKey} must sign in`);
      const refreshCookie = [].concat(login.headers['set-cookie'] || [])[0];
      assert.ok(refreshCookie, `Synthetic ${userKey} must receive a refresh cookie`);
      return {
        email: users[userKey].email,
        userId: users[userKey].userId,
        refreshCookie,
        accessToken: login.json().accessToken,
      };
    }
    const projectBrowserActors = {};
    for (const userKey of ['customer', 'cto', 'manager', 'reviewer', 'customerService']) {
      projectBrowserActors[userKey] = await browserActor(userKey);
    }
    const sourceArchive = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/projects/templates/clinic-site-basic/1.0.0/archive',
      headers: { authorization: `Bearer ${projectBrowserActors.cto.accessToken}` },
    });
    assert.equal(sourceArchive.statusCode, 200, 'Project manager can download a template archive');
    assert.equal(sourceArchive.headers['content-type'], 'application/gzip');
    assert.match(sourceArchive.headers['content-disposition'], /clinic-site-basic-1\.0\.0\.tar\.gz/u);
    assert.deepEqual(sourceArchive.rawPayload.subarray(0, 2), Buffer.from([0x1f, 0x8b]));
    const customerArchive = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/projects/templates/clinic-site-basic/1.0.0/archive',
      headers: { authorization: `Bearer ${projectBrowserActors.customer.accessToken}` },
    });
    assert.equal(customerArchive.statusCode, 403, 'Customers cannot access staff template archives');

    const githubRepositories = app.get(GitHubRepositoriesService);
    githubRepositories.listWritableRepositories = async (page) => ({
      repositories: page === 1
        ? [{
            id: 77,
            name: 'synthetic-private-test',
            fullName: 'synthetic-owner/synthetic-private-test',
            url: 'https://github.com/synthetic-owner/synthetic-private-test',
            private: true,
            defaultBranch: 'main',
          }]
        : [],
      page,
      hasMore: false,
    });
    const ctoRepositories = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/projects/github/repositories?page=1',
      headers: { authorization: `Bearer ${projectBrowserActors.cto.accessToken}` },
    });
    assert.equal(ctoRepositories.statusCode, 200, 'Project managers can list writable repositories');
    assert.deepEqual(ctoRepositories.json().repositories.map((repo) => repo.fullName), [
      'synthetic-owner/synthetic-private-test',
    ]);
    const customerRepositories = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/projects/github/repositories?page=1',
      headers: { authorization: `Bearer ${projectBrowserActors.customer.accessToken}` },
    });
    assert.equal(customerRepositories.statusCode, 403, 'Customers cannot list staff repositories');
    const invalidGithubPage = await app.inject({
      method: 'GET',
      url: '/api/v1/internal/projects/github/repositories?page=21',
      headers: { authorization: `Bearer ${projectBrowserActors.cto.accessToken}` },
    });
    assert.equal(invalidGithubPage.statusCode, 400, 'GitHub pagination is bounded');

    await require('./verify-mongo-browser.cjs')({
      origin: `http://127.0.0.1:${port}`,
      mode: 'customer-projects',
      projectBrowserActors,
      projectBrowserRecords: {
        projectId: projectResult.project.id,
        projectName,
        templateName: 'موقع عيادة أساسي',
        assignedOwnerName: 'Synthetic CTO',
        reassignedOwnerName: 'Synthetic EMPLOYEE',
        ctoUserId: users.cto.userId,
        managerUserId: users.manager.userId,
        reviewerUserId: users.reviewer.userId,
        changeTitle,
      },
    });
    const repositoryProject = await projects.createProject(actor('admin'), {
      operationId: randomUUID(),
      customerId: accountId,
      tenantId: null,
      name: 'Synthetic repository link project',
      summary: 'Synthetic project for read-only GitHub link verification.',
      mode: 'SOFTWARE_PROJECT',
      template: { id: 'clinic-software-foundation', version: '1.0.0' },
    });
    const verifiedRepository = {
      id: 88001,
      name: 'synthetic-private-project',
      fullName: 'synthetic-owner/synthetic-private-project',
      url: 'https://github.com/synthetic-owner/synthetic-private-project',
      private: true,
      defaultBranch: 'main',
    };
    githubRepositories.verifyPrivateWritableRepository = async (id, fullName) => {
      assert.equal(id, verifiedRepository.id);
      assert.equal(fullName, verifiedRepository.fullName);
      return verifiedRepository;
    };
    const linkInput = {
      operationId: randomUUID(),
      projectVersion: repositoryProject.project.version,
      repositoryId: verifiedRepository.id,
      fullName: verifiedRepository.fullName,
    };
    const linkedRepository = await app.inject({
      method: 'PATCH',
      url: `/api/v1/internal/projects/${repositoryProject.project.id}/repository`,
      headers: { authorization: `Bearer ${projectBrowserActors.cto.accessToken}` },
      payload: linkInput,
    });
    assert.equal(linkedRepository.statusCode, 200, 'Project managers can link a verified private repository');
    assert.equal(linkedRepository.json().project.repository.status, 'PENDING_VERIFICATION');
    assert.equal(linkedRepository.json().project.repository.id, verifiedRepository.id);
    const customerRepositoryLink = await app.inject({
      method: 'PATCH',
      url: `/api/v1/internal/projects/${repositoryProject.project.id}/repository`,
      headers: { authorization: `Bearer ${projectBrowserActors.customer.accessToken}` },
      payload: { ...linkInput, operationId: randomUUID() },
    });
    assert.equal(customerRepositoryLink.statusCode, 403, 'Customers cannot link staff repositories');
    const persistedProject = (await projects.ctoBoard(actor('cto'))).projects.find(
      (project) => project.id === projectResult.project.id,
    );
    assert.equal(
      persistedProject.team.find((member) => member.role === 'PROJECT_OWNER')?.userId,
      users.manager.userId,
    );
    console.log('CUSTOMER_PROJECTS_AUTHENTICATED_BROWSER_PASSED');
  } finally {
    if (app) await app.close();
    if (/^thanarah_project_browser_[a-f0-9]{16}$/u.test(database)) {
      await client.db(database).dropDatabase();
    }
    await client.close();
  }
}

main().catch((error) => {
  console.error('Customer project browser verification failed.');
  console.error(error);
  process.exitCode = 1;
});
