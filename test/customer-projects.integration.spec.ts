import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoClient, type Db } from 'mongodb';
import type { ConfigService } from '../src/config/config.service';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import { OperationsFinance } from '../src/internal-operations/operations.finance';
import { OperationsRecords } from '../src/internal-operations/operations.records';
import { OperationsService } from '../src/internal-operations/operations.service';
import { OperationsStore } from '../src/internal-operations/operations.store';
import { provisionOperationsIndexes } from '../src/internal-operations/operations.indexes';
import {
  OfficialPlatformMongoClientFactory,
  PlatformMongoClientManager,
} from '../src/platform-mongo/platform-mongo.client.manager';
import { provisionPlatformMongoIndexes } from '../src/platform-mongo/platform-mongo.indexes';
import {
  documentTimestamps,
  platformUserSchema,
} from '../src/platform-mongo/platform-mongo.models';
import { CustomerProjectDeploymentsService } from '../src/customer-projects/projects-deployments.service';
import { CustomerProjectsService } from '../src/customer-projects/projects.service';
import type {
  CreateChangeRequestInput,
  CreateProjectInput,
} from '../src/customer-projects/projects.model';

const uri = process.env.COMPANY_TEST_MONGO_URI;
const expectedUri =
  'mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true';
if (uri && uri !== expectedUri) {
  throw new Error(
    'Customer project tests require the isolated credential-free loopback replica set.',
  );
}
const suite = uri ? describe : describe.skip;
const database = `thanarah_customer_projects_${randomUUID().replaceAll('-', '')}`;
const adminId = randomUUID();
const customerAId = randomUUID();
const customerBId = randomUUID();
const ctoId = randomUUID();
const employeeId = randomUUID();
const ceoId = randomUUID();
const managerId = randomUUID();
const directorId = randomUUID();
const accountAId = randomUUID();
const accountBId = randomUUID();
const manager = new PlatformMongoClientManager(
  { platformMongoUri: expectedUri, platformMongoDatabase: database } as ConfigService,
  new OfficialPlatformMongoClientFactory(),
);
const operationsStore = new OperationsStore(manager);
const operationsRecords = new OperationsRecords(operationsStore);
const operationsFinance = new OperationsFinance(operationsStore, operationsRecords);
const operations = new OperationsService(operationsStore, operationsRecords, operationsFinance);
const projects = new CustomerProjectsService(manager, operations);
const deployments = new CustomerProjectDeploymentsService(manager, operations);
let client: MongoClient;
let db: Db;

function platformUser(_id: string) {
  return platformUserSchema.parse({
    _id,
    ...documentTimestamps(),
    schemaVersion: 1,
    status: 'ACTIVE',
    email: `${_id}@example.test`,
    fullName: 'Synthetic identity',
    passwordHash: 'Synthetic-unused-hash',
    tokenVersion: 0,
    failedLoginAttempts: 0,
    lockedUntil: null,
  });
}

async function createEmployee(userId: string, roleIds: string[]) {
  let unit = await db.collection('company_records').findOne({
    kind: 'units',
    'data.unitType': 'COMPANY',
  });
  if (!unit) {
    unit = (await operationsRecords.write(adminId, 'units', {
      operationId: randomUUID(),
      data: {
        name: 'Synthetic test company',
        unitType: 'COMPANY',
        parentId: null,
        status: 'ACTIVE',
      },
    })) as never;
  }
  return operationsRecords.write(adminId, 'employees', {
    operationId: randomUUID(),
    data: {
      name: 'Synthetic test employee',
      userId,
      unitId: String(unit._id),
      jobTitle: 'Test role',
      roleIds,
      status: 'ACTIVE',
    },
  });
}

const actor = (userId: string) => ({ userId }) as AuthenticatedPlatformUser;

async function createProject(
  customerId: string,
  operationId = randomUUID(),
  tenantId: string | null = null,
) {
  return projects.createProject(actor(ctoId), {
    operationId,
    customerId,
    tenantId,
    name: `Synthetic project ${randomUUID().slice(0, 8)}`,
    summary: 'Synthetic project used for access-control verification.',
    mode: 'ISOLATED_SITE',
  } satisfies CreateProjectInput);
}

suite('Customer projects on isolated MongoDB', () => {
  beforeAll(async () => {
    client = new MongoClient(expectedUri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    db = client.db(database);
    await provisionPlatformMongoIndexes(db);
    await provisionOperationsIndexes(db);
  }, 30000);

  beforeEach(async () => {
    for (const collection of [
      'platform_users',
      'platform_roles',
      'platform_user_roles',
      'company_records',
      'company_audit',
      'company_commands',
      'company_control',
      'customer_accounts',
      'customer_orders',
      'customer_projects',
      'project_change_requests',
      'project_events',
      'project_deployments',
    ]) {
      await db.collection(collection).deleteMany({});
    }
    await db
      .collection('platform_users')
      .insertMany(
        [adminId, customerAId, customerBId, ctoId, employeeId, ceoId, managerId, directorId].map(
          platformUser,
        ) as never,
      );
    const rootRoleId = randomUUID();
    await db.collection('platform_roles').insertOne({
      _id: rootRoleId,
      ...documentTimestamps(),
      schemaVersion: 1,
      code: 'SUPER_ADMIN',
    } as never);
    await db.collection('platform_user_roles').insertOne({
      _id: randomUUID(),
      userId: adminId,
      roleId: rootRoleId,
    } as never);
    await db.collection('customer_accounts').insertMany([
      { _id: accountAId, userId: customerAId },
      { _id: accountBId, userId: customerBId },
    ] as never);
    await createEmployee(ctoId, ['CTO']);
    await createEmployee(employeeId, ['CUSTOMER_SERVICE']);
    await createEmployee(ceoId, ['CEO']);
    await createEmployee(managerId, ['EMPLOYEE']);
    await createEmployee(directorId, ['GENERAL_DIRECTOR']);
  });

  afterAll(async () => {
    if (db && /^thanarah_customer_projects_[a-f0-9]{32}$/.test(db.databaseName)) {
      await db.dropDatabase();
    }
    await manager.onApplicationShutdown();
    await client?.close();
  });

  it('keeps customer project and change-request reads scoped to the owning account', async () => {
    const tenantId = randomUUID();
    await db.collection('customer_orders').insertOne({
      _id: randomUUID(),
      customerId: accountAId,
      tenantId,
      status: 'ACTIVE',
    });
    const projectA = await createProject(accountAId, randomUUID(), tenantId);
    await createProject(accountBId);
    const options = await projects.customerOptions(actor(ctoId));
    expect(
      options.customers.find((customer) => customer.id === accountAId)?.tenants,
    ).toContainEqual({ id: tenantId, label: 'منشأة 1' });
    await expect(
      projects.createProject(actor(ctoId), {
        operationId: randomUUID(),
        customerId: accountBId,
        tenantId,
        name: 'Invalid tenant association',
        summary: 'This tenant is not connected to this customer account.',
        mode: 'ISOLATED_SITE',
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(projects.customerOptions(actor(employeeId))).rejects.toMatchObject({
      status: 403,
    });

    expect(projectA.project.tenantId).toBe(tenantId);
    const customerProjects = await projects.listForCustomer(actor(customerAId));
    expect(customerProjects.projects.map((project) => project.id)).toEqual([projectA.project.id]);

    await expect(
      projects.listCustomerChanges(actor(customerBId), projectA.project.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      deployments.customerTimeline(actor(customerBId), projectA.project.id),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('uses versioned project setup templates and assigns only active company staff', async () => {
    await expect(projects.assertProjectManagementAccess(actor(ctoId))).resolves.toBeUndefined();
    await expect(projects.assertProjectManagementAccess(actor(employeeId))).rejects.toMatchObject({
      status: 403,
    });
    await expect(projects.assertProjectManagementAccess(actor(customerAId))).rejects.toMatchObject({
      status: 403,
    });
    const templates = await projects.projectTemplates(actor(ctoId));
    expect(templates.templates).toContainEqual(
      expect.objectContaining({
        id: 'clinic-site-basic',
        version: '1.0.0',
        sourceStatus: 'DOWNLOADABLE_SOURCE',
      }),
    );
    const options = await projects.projectTeamOptions(actor(ctoId));
    expect(options.staff.map((member) => member.userId)).toContain(managerId);
    await expect(projects.projectTeamOptions(actor(employeeId))).rejects.toMatchObject({
      status: 403,
    });
    const archive = await projects.downloadProjectTemplate(actor(ctoId), 'clinic-site-basic', '1.0.0');
    expect(archive.fileName).toBe('clinic-site-basic-1.0.0.tar.gz');
    expect(archive.bytes.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
    await expect(
      projects.downloadProjectTemplate(actor(employeeId), 'clinic-site-basic', '1.0.0'),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      projects.downloadProjectTemplate(actor(customerAId), 'clinic-site-basic', '1.0.0'),
    ).rejects.toMatchObject({ status: 403 });

    const project = await projects.createProject(actor(ctoId), {
      operationId: randomUUID(),
      customerId: accountAId,
      tenantId: null,
      name: `Versioned template project ${randomUUID().slice(0, 8)}`,
      summary: 'Synthetic template and team assignment acceptance test.',
      mode: 'ISOLATED_SITE',
      template: { id: 'clinic-site-basic', version: '1.0.0' },
      teamMembers: [],
    });
    expect(project.project.template).toEqual({ id: 'clinic-site-basic', version: '1.0.0' });
    await expect(
      projects.createProject(actor(ctoId), {
        operationId: randomUUID(),
        customerId: accountAId,
        tenantId: null,
        name: 'Template mode mismatch',
        summary: 'A website template cannot configure a software project.',
        mode: 'SOFTWARE_PROJECT',
        template: { id: 'clinic-site-basic', version: '1.0.0' },
      }),
    ).rejects.toMatchObject({ status: 409 });

    const input = {
      operationId: randomUUID(),
      projectVersion: 1,
      teamMembers: [
        { userId: ctoId, role: 'PROJECT_OWNER' },
        { userId: managerId, role: 'CONTRIBUTOR' },
        { userId: directorId, role: 'REVIEWER' },
      ],
    } as const;
    const updated = await projects.updateProjectTeam(actor(ctoId), project.project.id, input);
    expect(updated.project.version).toBe(2);
    const retry = await projects.updateProjectTeam(actor(ctoId), project.project.id, input);
    expect(retry.project.version).toBe(2);

    await expect(
      projects.updateProjectTeam(actor(employeeId), project.project.id, {
        ...input,
        operationId: randomUUID(),
        projectVersion: 2,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      projects.updateProjectTeam(actor(ctoId), project.project.id, {
        operationId: randomUUID(),
        projectVersion: 2,
        teamMembers: [{ userId: customerAId, role: 'CONTRIBUTOR' }],
      }),
    ).rejects.toMatchObject({ status: 409 });

    const board = await projects.ctoBoard(actor(ctoId));
    const assignedProject = board.projects.find((item) => item.id === project.project.id);
    expect(assignedProject?.team.map((member) => member.role)).toEqual([
      'PROJECT_OWNER',
      'CONTRIBUTOR',
      'REVIEWER',
    ]);
    const timeline = await deployments.internalTimeline(actor(ctoId), project.project.id);
    expect(timeline.events.map((event) => event.eventType)).toContain('PROJECT_TEAM_UPDATED');
  });

  it('links only a verified private GitHub repository and records the action', async () => {
    const first = await createProject(accountAId);
    const second = await createProject(accountAId);
    const repository = {
      id: 81001,
      name: 'synthetic-private-clinic',
      fullName: 'synthetic-owner/synthetic-private-clinic',
      url: 'https://github.com/synthetic-owner/synthetic-private-clinic',
      private: true,
      defaultBranch: 'main',
    };
    const input = {
      operationId: randomUUID(),
      projectVersion: first.project.version,
      repositoryId: repository.id,
      fullName: repository.fullName,
    };

    const linked = await projects.linkProjectRepository(
      actor(ctoId),
      first.project.id,
      input,
      repository,
    );
    expect(linked.project.repository).toMatchObject({
      id: repository.id,
      status: 'PENDING_VERIFICATION',
      fullName: repository.fullName,
      defaultBranch: 'main',
    });
    expect(linked.project.version).toBe(first.project.version + 1);
    await expect(
      projects.linkProjectRepository(actor(ctoId), second.project.id, {
        ...input,
        operationId: randomUUID(),
        projectVersion: second.project.version,
      }, repository),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      projects.linkProjectRepository(actor(employeeId), second.project.id, {
        ...input,
        operationId: randomUUID(),
        projectVersion: second.project.version,
      }, repository),
    ).rejects.toMatchObject({ status: 403 });

    const event = await db.collection('project_events').findOne({
      projectId: first.project.id,
      eventType: 'PROJECT_REPOSITORY_LINKED',
    });
    expect(event?.note).toContain(repository.fullName);
  });

  it('is idempotent for the same change request and rejects reused operation IDs', async () => {
    const project = await createProject(accountAId);
    const input: CreateChangeRequestInput = {
      operationId: randomUUID(),
      title: 'Update clinic opening hours',
      description: 'Change the opening-hours text on the clinic website.',
      changeType: 'TEXT_CHANGE',
    };
    const first = await projects.requestChange(actor(customerAId), project.project.id, input);
    const retry = await projects.requestChange(actor(customerAId), project.project.id, input);
    expect(retry.changeRequest.id).toBe(first.changeRequest.id);

    await expect(
      projects.requestChange(actor(customerAId), project.project.id, {
        ...input,
        title: 'Different request with reused operation ID',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('separates CTO triage from approval and binds approval to matching passed tests', async () => {
    const project = await createProject(accountAId);
    const requested = await projects.requestChange(actor(customerAId), project.project.id, {
      operationId: randomUUID(),
      title: 'Update clinic opening hours',
      description: 'Change the opening-hours text on the clinic website.',
      changeType: 'TEXT_CHANGE',
    });

    await expect(projects.ctoBoard(actor(employeeId))).rejects.toMatchObject({ status: 403 });
    expect((await projects.ctoBoard(actor(ctoId))).changes).toHaveLength(1);
    expect((await projects.ctoBoard(actor(managerId))).projects).toHaveLength(1);
    expect((await projects.ctoBoard(actor(directorId))).projects).toHaveLength(1);
    await expect(
      deployments.internalTimeline(actor(directorId), project.project.id),
    ).resolves.toMatchObject({ project: { id: project.project.id } });
    await expect(
      projects.transitionChange(actor(ctoId), project.project.id, requested.changeRequest.id, {
        operationId: randomUUID(),
        version: 1,
        status: 'APPROVED',
        note: '',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const inProgress = await projects.transitionChange(
      actor(ctoId),
      project.project.id,
      requested.changeRequest.id,
      { operationId: randomUUID(), version: 1, status: 'IN_PROGRESS', note: '' },
    );
    const inReview = await projects.transitionChange(
      actor(ctoId),
      project.project.id,
      requested.changeRequest.id,
      {
        operationId: randomUUID(),
        version: inProgress.changeRequest.version,
        status: 'IN_REVIEW',
        note: '',
      },
    );
    await expect(
      projects.transitionChange(actor(ceoId), project.project.id, requested.changeRequest.id, {
        operationId: randomUUID(),
        version: inReview.changeRequest.version,
        status: 'CHANGES_REQUESTED',
        note: 'Synthetic unassigned reviewer attempt.',
      }),
    ).rejects.toMatchObject({ status: 403, response: { code: 'PROJECT_REVIEWER_REQUIRED' } });
    await projects.updateProjectTeam(actor(ctoId), project.project.id, {
      operationId: randomUUID(),
      projectVersion: project.project.version,
      teamMembers: [{ userId: directorId, role: 'REVIEWER' }],
    });

    const sha = 'a'.repeat(40);
    await db.collection('project_change_requests').updateOne(
      { _id: requested.changeRequest.id, projectId: project.project.id },
      {
        $set: {
          pullRequest: {
            number: 1,
            url: 'https://github.com/example/test/pull/1',
            headSha: sha,
          },
          checks: { headSha: 'b'.repeat(40), status: 'PASSED', completedAt: new Date() },
        },
      },
    );
    await expect(
      projects.transitionChange(actor(directorId), project.project.id, requested.changeRequest.id, {
        operationId: randomUUID(),
        version: inReview.changeRequest.version,
        status: 'APPROVED',
        note: 'Synthetic approval attempt with mismatched test revision.',
      }),
    ).rejects.toMatchObject({ status: 409 });

    await db
      .collection('project_change_requests')
      .updateOne(
        { _id: requested.changeRequest.id, projectId: project.project.id },
        { $set: { checks: { headSha: sha, status: 'PASSED', completedAt: new Date() } } },
      );
    const approved = await projects.transitionChange(
      actor(directorId),
      project.project.id,
      requested.changeRequest.id,
      {
        operationId: randomUUID(),
        version: inReview.changeRequest.version,
        status: 'APPROVED',
        note: 'Synthetic approval after matching checks.',
      },
    );
    expect(approved.changeRequest.status).toBe('APPROVED');
    expect(approved.changeRequest.approval?.headSha).toBe(sha);
    const approvedProject = await db
      .collection('customer_projects')
      .findOne({ _id: project.project.id });
    expect(approvedProject?.version).toBe(3);
    await expect(
      projects.updateProjectTeam(actor(ctoId), project.project.id, {
        operationId: randomUUID(),
        projectVersion: 2,
        teamMembers: [],
      }),
    ).rejects.toMatchObject({ status: 409 });
    const deployment = await deployments.createDeploymentAttempt(actor(ctoId), project.project.id, {
      operationId: randomUUID(),
      changeRequestId: requested.changeRequest.id,
      environment: 'STAGING',
    });
    expect(deployment.deployment.status).toBe('BLOCKED');
    expect(deployment.deployment.reason).toBe('GITHUB_NOT_CONNECTED');
  });

  it('records blocked deployment and rollback attempts without claiming they ran', async () => {
    const project = await createProject(accountAId);
    const request = await projects.requestChange(actor(customerAId), project.project.id, {
      operationId: randomUUID(),
      title: 'Update clinic opening hours',
      description: 'Change the opening-hours text on the clinic website.',
      changeType: 'TEXT_CHANGE',
    });
    const deploymentInput = {
      operationId: randomUUID(),
      changeRequestId: request.changeRequest.id,
      environment: 'STAGING',
    } as const;
    const first = await deployments.createDeploymentAttempt(
      actor(ctoId),
      project.project.id,
      deploymentInput,
    );
    const retry = await deployments.createDeploymentAttempt(
      actor(ctoId),
      project.project.id,
      deploymentInput,
    );
    expect(first.deployment.status).toBe('BLOCKED');
    expect(first.deployment.reason).toBe('APPROVAL_OR_TESTS_MISSING');
    expect(retry.deployment.id).toBe(first.deployment.id);

    const rollback = await deployments.createRollbackAttempt(
      actor(ceoId),
      project.project.id,
      first.deployment.id,
      { operationId: randomUUID() },
    );
    expect(rollback.deployment.status).toBe('BLOCKED');
    expect(rollback.deployment.reason).toBe('DEPLOYMENT_NOT_SUCCESSFUL');

    const customerTimeline = await deployments.customerTimeline(
      actor(customerAId),
      project.project.id,
    );
    expect(customerTimeline.deployments).toHaveLength(2);
    expect(customerTimeline.events[0]).not.toHaveProperty('note');
    const internalTimeline = await deployments.internalTimeline(actor(ctoId), project.project.id);
    expect(internalTimeline.events.map((event) => event.eventType)).toContain('ROLLBACK_BLOCKED');
    expect(internalTimeline.events[0]).toHaveProperty('note');
  });
});
