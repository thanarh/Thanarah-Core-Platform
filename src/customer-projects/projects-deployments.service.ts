import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { ClientSession, Collection } from 'mongodb';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { OperationsService } from '../internal-operations/operations.service';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import {
  createDeploymentAttemptSchema,
  rollbackDeploymentSchema,
  safeDeployment,
  safeProject,
  safeProjectEvent,
  type CustomerProjectDocument,
  type ProjectChangeRequestDocument,
  type ProjectDeploymentDocument,
  type ProjectEventDocument,
} from './projects.model';
import { CustomerProjectsService } from './projects.service';

interface CustomerAccountReference {
  _id: string;
  userId: string;
}

interface ProjectEventInput {
  projectId: string;
  changeRequestId: string | null;
  actorUserId: string;
  operationId: string;
  operationFingerprint: string;
  eventType: ProjectEventDocument['eventType'];
  fromStatus: string | null;
  toStatus: string | null;
  note: string;
  createdAt: Date;
}

type DeploymentTransactionResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      code:
        'PROJECT_NOT_FOUND' | 'CHANGE_NOT_FOUND' | 'DEPLOYMENT_NOT_FOUND' | 'OPERATION_CONFLICT';
    };

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

@Injectable()
export class CustomerProjectDeploymentsService {
  constructor(
    private readonly mongo: PlatformMongoClientManager,
    private readonly operations: OperationsService,
    private readonly projects: CustomerProjectsService,
  ) {}

  async customerTimeline(actor: AuthenticatedPlatformUser, projectId: string) {
    const db = await this.mongo.getDatabase();
    const account = await db
      .collection<CustomerAccountReference>('customer_accounts')
      .findOne({ userId: actor.userId }, { projection: { _id: 1 } });
    if (!account) throw new NotFoundException({ code: 'CUSTOMER_ACCOUNT_NOT_FOUND' });
    const project = await db.collection<CustomerProjectDocument>('customer_projects').findOne({
      _id: projectId,
      customerId: account._id,
      status: { $ne: 'ARCHIVED' },
    });
    if (!project) throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
    const [events, deployments] = await Promise.all([
      db
        .collection<ProjectEventDocument>('project_events')
        .find({ projectId })
        .sort({ createdAt: -1 })
        .limit(200)
        .toArray(),
      db
        .collection<ProjectDeploymentDocument>('project_deployments')
        .find({ projectId, customerId: account._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray(),
    ]);
    return {
      project: safeProject(project),
      events: events.map((event) => safeProjectEvent(event)),
      deployments: deployments.map(safeDeployment),
    };
  }

  async internalTimeline(actor: AuthenticatedPlatformUser, projectId: string) {
    const session = await this.operations.session(actor.userId);
    const canViewBoard =
      session.isRoot ||
      session.permissions.some((permission) =>
        ['dashboard.cto', 'requests.manage', 'requests.approve'].includes(permission),
      );
    if (!canViewBoard) {
      throw new ForbiddenException({ code: 'PROJECT_DASHBOARD_FORBIDDEN' });
    }
    const db = await this.mongo.getDatabase();
    const project = await db.collection<CustomerProjectDocument>('customer_projects').findOne({
      _id: projectId,
      status: { $ne: 'ARCHIVED' },
    });
    if (!project) throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
    const [events, deployments] = await Promise.all([
      db
        .collection<ProjectEventDocument>('project_events')
        .find({ projectId })
        .sort({ createdAt: -1 })
        .limit(200)
        .toArray(),
      db
        .collection<ProjectDeploymentDocument>('project_deployments')
        .find({ projectId })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray(),
    ]);
    return {
      project: safeProject(project),
      events: events.map((event) => safeProjectEvent(event, true)),
      deployments: deployments.map(safeDeployment),
    };
  }

  async createDeploymentAttempt(
    actor: AuthenticatedPlatformUser,
    projectId: string,
    input: unknown,
  ) {
    const parsed = createDeploymentAttemptSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_DEPLOYMENT' });
    const session = await this.operations.session(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_DEPLOYMENT_FORBIDDEN' });
    }
    const operationFingerprint = fingerprint({
      projectId,
      changeRequestId: parsed.data.changeRequestId,
      environment: parsed.data.environment,
    });
    const db = await this.mongo.getDatabase();
    const deployments = db.collection<ProjectDeploymentDocument>('project_deployments');
    const existingAttempt = await deployments.findOne({
      actorUserId: actor.userId,
      operationId: parsed.data.operationId,
    });
    if (existingAttempt) {
      if (existingAttempt.operationFingerprint !== operationFingerprint) {
        throw new ConflictException({ code: 'PROJECT_CONFLICT' });
      }
      return { deployment: safeDeployment(existingAttempt) };
    }

    let liveChecksPassed: boolean | null = null;
    if (parsed.data.environment === 'STAGING') {
      const currentProject = await db
        .collection<CustomerProjectDocument>('customer_projects')
        .findOne({ _id: projectId, status: { $ne: 'ARCHIVED' } });
      const currentChange = await db
        .collection<ProjectChangeRequestDocument>('project_change_requests')
        .findOne({
          _id: parsed.data.changeRequestId,
          projectId,
          status: 'APPROVED',
        });
      if (
        currentProject?.repository.status === 'VERIFIED' &&
        currentProject.repository.id &&
        currentProject.repository.fullName &&
        currentChange?.pullRequest?.number
      ) {
        try {
          const refreshed = await this.projects.syncChangeGitHub(
            actor,
            projectId,
            currentChange._id,
            {
              operationId: randomUUID(),
              version: currentChange.version,
              pullRequestNumber: currentChange.pullRequest.number,
            },
          );
          liveChecksPassed =
            refreshed.changeRequest.status === 'APPROVED' &&
            refreshed.changeRequest.approval?.headSha ===
              refreshed.changeRequest.pullRequest?.headSha &&
            refreshed.changeRequest.checks?.status === 'PASSED' &&
            refreshed.changeRequest.checks.headSha ===
              refreshed.changeRequest.pullRequest?.headSha &&
            refreshed.changeRequest.checks.workflowRunCount > 0;
        } catch (error) {
          if (!(error instanceof HttpException)) throw error;
          liveChecksPassed = false;
        }
      }
    }

    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const previous = await deployments.findOne(
        { actorUserId: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (previous) {
        return previous.operationFingerprint === operationFingerprint
          ? { ok: true as const, value: previous }
          : { ok: false as const, code: 'OPERATION_CONFLICT' as const };
      }
      const project = await db
        .collection<CustomerProjectDocument>('customer_projects')
        .findOne({ _id: projectId, status: { $ne: 'ARCHIVED' } }, { session: mongoSession });
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      const change = await db
        .collection<ProjectChangeRequestDocument>('project_change_requests')
        .findOne(
          {
            _id: parsed.data.changeRequestId,
            projectId,
            customerId: project.customerId,
          },
          { session: mongoSession },
        );
      if (!change) return { ok: false as const, code: 'CHANGE_NOT_FOUND' as const };

      const approvalValid =
        change.status === 'APPROVED' &&
        Boolean(change.approval) &&
        Boolean(change.pullRequest?.headSha) &&
        change.approval?.headSha === change.pullRequest?.headSha &&
        change.checks?.status === 'PASSED' &&
        change.checks.headSha === change.pullRequest?.headSha;
      const reason: ProjectDeploymentDocument['reason'] =
        parsed.data.environment === 'PRODUCTION'
          ? 'PRODUCTION_REQUIRES_SEPARATE_APPROVAL'
          : !approvalValid || liveChecksPassed === false
            ? 'APPROVAL_OR_TESTS_MISSING'
            : change.approval?.approvedBy === actor.userId
              ? 'APPROVER_MUST_DIFFER_FROM_PUBLISHER'
              : project.repository.status !== 'VERIFIED' || !project.repository.fullName
                ? 'GITHUB_NOT_CONNECTED'
                : 'DEPLOYMENT_PROVIDER_NOT_CONFIGURED';
      const now = new Date();
      const deployment: ProjectDeploymentDocument = {
        _id: randomUUID(),
        projectId,
        customerId: project.customerId,
        changeRequestId: change._id,
        actorUserId: actor.userId,
        operationId: parsed.data.operationId,
        operationFingerprint,
        environment: parsed.data.environment,
        status: 'BLOCKED',
        sourceSha: change.pullRequest?.headSha || null,
        reason,
        rollbackOfId: null,
        createdAt: now,
        finishedAt: now,
      };
      await deployments.insertOne(deployment, { session: mongoSession });
      await this.insertEvent(
        db.collection<ProjectEventDocument>('project_events'),
        {
          projectId,
          changeRequestId: change._id,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType: 'DEPLOYMENT_BLOCKED',
          fromStatus: null,
          toStatus: deployment.status,
          note: reason,
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: deployment };
    });
    this.throwResultError(result);
    return { deployment: safeDeployment(result.value) };
  }

  async createRollbackAttempt(
    actor: AuthenticatedPlatformUser,
    projectId: string,
    deploymentId: string,
    input: unknown,
  ) {
    const parsed = rollbackDeploymentSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_ROLLBACK' });
    const session = await this.operations.session(actor.userId);
    if (
      !session.isRoot &&
      (!session.permissions.includes('requests.manage') ||
        !session.permissions.includes('requests.approve'))
    ) {
      throw new ForbiddenException({ code: 'PROJECT_ROLLBACK_FORBIDDEN' });
    }
    const operationFingerprint = fingerprint({ projectId, deploymentId, rollback: true });
    const db = await this.mongo.getDatabase();
    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const deployments = db.collection<ProjectDeploymentDocument>('project_deployments');
      const previous = await deployments.findOne(
        { actorUserId: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (previous) {
        return previous.operationFingerprint === operationFingerprint
          ? { ok: true as const, value: previous }
          : { ok: false as const, code: 'OPERATION_CONFLICT' as const };
      }
      const original = await deployments.findOne(
        { _id: deploymentId, projectId },
        { session: mongoSession },
      );
      if (!original) return { ok: false as const, code: 'DEPLOYMENT_NOT_FOUND' as const };
      const project = await db
        .collection<CustomerProjectDocument>('customer_projects')
        .findOne(
          { _id: projectId, customerId: original.customerId, status: { $ne: 'ARCHIVED' } },
          { session: mongoSession },
        );
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      const reason: ProjectDeploymentDocument['reason'] =
        original.status !== 'SUCCEEDED'
          ? 'DEPLOYMENT_NOT_SUCCESSFUL'
          : original.environment === 'PRODUCTION'
            ? 'PRODUCTION_REQUIRES_SEPARATE_APPROVAL'
            : 'ROLLBACK_PROVIDER_NOT_CONFIGURED';
      const now = new Date();
      const rollback: ProjectDeploymentDocument = {
        _id: randomUUID(),
        projectId,
        customerId: original.customerId,
        changeRequestId: original.changeRequestId,
        actorUserId: actor.userId,
        operationId: parsed.data.operationId,
        operationFingerprint,
        environment: original.environment,
        status: 'BLOCKED',
        sourceSha: original.sourceSha,
        reason,
        rollbackOfId: original._id,
        createdAt: now,
        finishedAt: now,
      };
      await deployments.insertOne(rollback, { session: mongoSession });
      await this.insertEvent(
        db.collection<ProjectEventDocument>('project_events'),
        {
          projectId,
          changeRequestId: original.changeRequestId,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType: 'ROLLBACK_BLOCKED',
          fromStatus: original.status,
          toStatus: rollback.status,
          note: reason,
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: rollback };
    });
    this.throwResultError(result);
    return { deployment: safeDeployment(result.value) };
  }

  private async insertEvent(
    events: Collection<ProjectEventDocument>,
    event: ProjectEventInput,
    session: ClientSession,
  ): Promise<void> {
    await events.insertOne({ _id: randomUUID(), ...event }, { session });
  }

  private throwResultError<T>(
    result: DeploymentTransactionResult<T>,
  ): asserts result is { ok: true; value: T } {
    if (result.ok) return;
    switch (result.code) {
      case 'PROJECT_NOT_FOUND':
        throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
      case 'CHANGE_NOT_FOUND':
        throw new NotFoundException({ code: 'PROJECT_CHANGE_NOT_FOUND' });
      case 'DEPLOYMENT_NOT_FOUND':
        throw new NotFoundException({ code: 'PROJECT_DEPLOYMENT_NOT_FOUND' });
      case 'OPERATION_CONFLICT':
        throw new ConflictException({ code: 'PROJECT_CONFLICT' });
    }
  }
}
