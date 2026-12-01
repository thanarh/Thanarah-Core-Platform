import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { ClientSession, Collection, Document } from 'mongodb';
import { OperationsService } from '../internal-operations/operations.service';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import {
  changeTransitionSchema,
  createChangeRequestSchema,
  createProjectSchema,
  safeChangeRequest,
  safeDeployment,
  safeProject,
  type ChangeStatus,
  type CustomerProjectDocument,
  type ProjectDeploymentDocument,
  type ProjectChangeRequestDocument,
  type ProjectEventDocument,
} from './projects.model';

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

type TransactionResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      code:
        | 'CUSTOMER_NOT_FOUND'
        | 'TENANT_NOT_LINKED'
        | 'PROJECT_NOT_FOUND'
        | 'CHANGE_NOT_FOUND'
        | 'VERSION_CONFLICT'
        | 'OPERATION_CONFLICT'
        | 'INVALID_TRANSITION'
        | 'APPROVAL_REQUIRES_VERIFIED_TESTS';
    };

const allowedTransitions: Readonly<Record<ChangeStatus, readonly ChangeStatus[]>> = {
  REQUESTED: ['TRIAGED', 'IN_PROGRESS', 'REJECTED', 'CANCELLED'],
  TRIAGED: ['IN_PROGRESS', 'REJECTED', 'CANCELLED'],
  IN_PROGRESS: ['IN_REVIEW', 'CHANGES_REQUESTED', 'REJECTED'],
  IN_REVIEW: ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
  CHANGES_REQUESTED: ['IN_PROGRESS', 'CANCELLED'],
  APPROVED: [],
  REJECTED: [],
  CANCELLED: [],
};

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

@Injectable()
export class CustomerProjectsService {
  constructor(
    private readonly mongo: PlatformMongoClientManager,
    private readonly operations: OperationsService,
  ) {}

  async listForCustomer(actor: AuthenticatedPlatformUser) {
    const db = await this.mongo.getDatabase();
    const account = await db
      .collection<CustomerAccountReference>('customer_accounts')
      .findOne({ userId: actor.userId }, { projection: { _id: 1, userId: 1 } });
    if (!account) throw new NotFoundException({ code: 'CUSTOMER_ACCOUNT_NOT_FOUND' });

    const projects = await db
      .collection<CustomerProjectDocument>('customer_projects')
      .find({ customerId: account._id, status: { $ne: 'ARCHIVED' } })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    return { projects: projects.map(safeProject), githubStatus: 'NOT_CONNECTED' as const };
  }

  async listCustomerChanges(actor: AuthenticatedPlatformUser, projectId: string) {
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
    const changes = await db
      .collection<ProjectChangeRequestDocument>('project_change_requests')
      .find({ projectId, customerId: account._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    return { project: safeProject(project), changes: changes.map(safeChangeRequest) };
  }

  async requestChange(actor: AuthenticatedPlatformUser, projectId: string, input: unknown) {
    const parsed = createChangeRequestSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_CHANGE_REQUEST' });
    const db = await this.mongo.getDatabase();
    const account = await db
      .collection<CustomerAccountReference>('customer_accounts')
      .findOne({ userId: actor.userId }, { projection: { _id: 1 } });
    if (!account) throw new NotFoundException({ code: 'CUSTOMER_ACCOUNT_NOT_FOUND' });

    const requestFingerprint = fingerprint({
      projectId,
      title: parsed.data.title,
      description: parsed.data.description,
      changeType: parsed.data.changeType,
    });
    const result = await this.mongo.withTransaction(async (session) => {
      const projects = db.collection<CustomerProjectDocument>('customer_projects');
      const requests = db.collection<ProjectChangeRequestDocument>('project_change_requests');
      const project = await projects.findOne(
        { _id: projectId, customerId: account._id, status: { $ne: 'ARCHIVED' } },
        { session },
      );
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };

      const existing = await requests.findOne(
        { customerId: account._id, operationId: parsed.data.operationId },
        { session },
      );
      if (existing) {
        return existing.requestFingerprint === requestFingerprint
          ? { ok: true as const, value: existing }
          : { ok: false as const, code: 'OPERATION_CONFLICT' as const };
      }

      const now = new Date();
      const request: ProjectChangeRequestDocument = {
        _id: randomUUID(),
        projectId,
        customerId: account._id,
        operationId: parsed.data.operationId,
        requestFingerprint,
        title: parsed.data.title,
        description: parsed.data.description,
        changeType: parsed.data.changeType,
        status: 'REQUESTED',
        requestedBy: actor.userId,
        sourceBranch: null,
        pullRequest: null,
        checks: null,
        approval: null,
        reviewNote: '',
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      await requests.insertOne(request, { session });
      await this.insertEvent(
        db.collection<ProjectEventDocument>('project_events'),
        {
          projectId,
          changeRequestId: request._id,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint: requestFingerprint,
          eventType: 'CHANGE_REQUESTED',
          fromStatus: null,
          toStatus: request.status,
          note: '',
          createdAt: now,
        },
        session,
      );
      return { ok: true as const, value: request };
    });
    this.throwResultError(result);
    return {
      changeRequest: safeChangeRequest(result.value),
      githubStatus: 'NOT_CONNECTED' as const,
    };
  }

  async ctoBoard(actor: AuthenticatedPlatformUser) {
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
    const [projects, requests, deployments] = await Promise.all([
      db
        .collection<CustomerProjectDocument>('customer_projects')
        .find({ status: { $ne: 'ARCHIVED' } })
        .sort({ updatedAt: -1 })
        .limit(100)
        .toArray(),
      db
        .collection<ProjectChangeRequestDocument>('project_change_requests')
        .find({
          status: {
            $in: ['REQUESTED', 'TRIAGED', 'IN_PROGRESS', 'IN_REVIEW', 'CHANGES_REQUESTED'],
          },
        })
        .sort({ createdAt: -1 })
        .limit(200)
        .toArray(),
      db
        .collection<ProjectDeploymentDocument>('project_deployments')
        .find({})
        .sort({ createdAt: -1 })
        .limit(200)
        .toArray(),
    ]);
    const customerIds = [...new Set(projects.map((project) => project.customerId))];
    const accounts = await db
      .collection<CustomerAccountReference & Document>('customer_accounts')
      .find({ _id: { $in: customerIds } }, { projection: { _id: 1, fullName: 1 } })
      .toArray();
    const customerNames = new Map(
      accounts.map((account) => [account._id, account.fullName || 'عميل']),
    );
    return {
      projects: projects.map((project) => ({
        ...safeProject(project),
        customerName: customerNames.get(project.customerId) || 'عميل',
        pendingChanges: requests.filter((request) => request.projectId === project._id).length,
        deploymentProviderStatus: 'NOT_CONFIGURED' as const,
      })),
      changes: requests.map(safeChangeRequest),
      deployments: deployments.map(safeDeployment),
      githubStatus: 'NOT_CONNECTED' as const,
      deploymentProviderStatus: 'NOT_CONFIGURED' as const,
    };
  }

  async customerOptions(actor: AuthenticatedPlatformUser) {
    const session = await this.operations.session(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
    const db = await this.mongo.getDatabase();
    const accounts = await db
      .collection<CustomerAccountReference & Document>('customer_accounts')
      .find({}, { projection: { _id: 1, createdAt: 1 } })
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray();
    const customerIds = accounts.map((account) => account._id);
    const linkedOrders = await db
      .collection<Document & { customerId: string; tenantId: string; status: string }>(
        'customer_orders',
      )
      .find(
        {
          customerId: { $in: customerIds },
          tenantId: { $type: 'string' },
          status: { $in: ['ACTIVE', 'DELIVERED'] },
        },
        { projection: { customerId: 1, tenantId: 1 } },
      )
      .toArray();
    const tenantsByCustomer = new Map<string, Set<string>>();
    for (const order of linkedOrders) {
      const tenants = tenantsByCustomer.get(order.customerId) || new Set<string>();
      tenants.add(order.tenantId);
      tenantsByCustomer.set(order.customerId, tenants);
    }
    return {
      customers: accounts.map((account, index) => ({
        id: account._id,
        label: `حساب عميل ${accounts.length - index}`,
        tenants: [...(tenantsByCustomer.get(account._id) || [])].map((id, tenantIndex) => ({
          id,
          label: `منشأة ${tenantIndex + 1}`,
        })),
      })),
    };
  }

  async createProject(actor: AuthenticatedPlatformUser, input: unknown) {
    const parsed = createProjectSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT' });
    const session = await this.operations.session(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
    const db = await this.mongo.getDatabase();
    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const accounts = db.collection<CustomerAccountReference>('customer_accounts');
      const account = await accounts.findOne(
        { _id: parsed.data.customerId },
        { session: mongoSession },
      );
      if (!account) return { ok: false as const, code: 'CUSTOMER_NOT_FOUND' as const };
      const projects = db.collection<CustomerProjectDocument>('customer_projects');
      const operationFingerprint = fingerprint({
        customerId: parsed.data.customerId,
        tenantId: parsed.data.tenantId,
        name: parsed.data.name,
        summary: parsed.data.summary,
        mode: parsed.data.mode,
      });
      const previousOperation = await projects.findOne(
        { createdBy: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (previousOperation) {
        return previousOperation.operationFingerprint === operationFingerprint
          ? { ok: true as const, value: previousOperation }
          : { ok: false as const, code: 'OPERATION_CONFLICT' as const };
      }
      const duplicate = await projects.findOne(
        { customerId: parsed.data.customerId, name: parsed.data.name },
        { session: mongoSession },
      );
      if (duplicate) return { ok: false as const, code: 'OPERATION_CONFLICT' as const };
      if (parsed.data.tenantId) {
        const linkedOrder = await db
          .collection<Document & { customerId: string; tenantId: string; status: string }>(
            'customer_orders',
          )
          .findOne(
            {
              customerId: parsed.data.customerId,
              tenantId: parsed.data.tenantId,
              status: { $in: ['ACTIVE', 'DELIVERED'] },
            },
            { session: mongoSession },
          );
        if (!linkedOrder) return { ok: false as const, code: 'TENANT_NOT_LINKED' as const };
      }
      const now = new Date();
      const project: CustomerProjectDocument = {
        _id: randomUUID(),
        customerId: parsed.data.customerId,
        tenantId: parsed.data.tenantId,
        name: parsed.data.name,
        summary: parsed.data.summary,
        mode: parsed.data.mode,
        status: 'PLANNING',
        environments: ['DEVELOPMENT', 'STAGING'] as const,
        template: null,
        repository: {
          provider: 'GITHUB',
          status: 'NOT_CONNECTED',
          fullName: null,
          url: null,
          verifiedAt: null,
        },
        operationId: parsed.data.operationId,
        operationFingerprint,
        version: 1,
        createdBy: actor.userId,
        createdAt: now,
        updatedAt: now,
      };
      await projects.insertOne(project, { session: mongoSession });
      await this.insertEvent(
        db.collection<ProjectEventDocument>('project_events'),
        {
          projectId: project._id,
          changeRequestId: null,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType: 'PROJECT_CREATED',
          fromStatus: null,
          toStatus: project.status,
          note: '',
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: project };
    });
    this.throwResultError(result);
    return { project: safeProject(result.value) };
  }

  async transitionChange(
    actor: AuthenticatedPlatformUser,
    projectId: string,
    changeId: string,
    input: unknown,
  ) {
    const parsed = changeTransitionSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_CHANGE_TRANSITION' });
    const session = await this.operations.session(actor.userId);
    const mayManage = session.isRoot || session.permissions.includes('requests.manage');
    const mayApprove = session.isRoot || session.permissions.includes('requests.approve');
    if (!mayManage && !mayApprove) {
      throw new ForbiddenException({ code: 'PROJECT_REVIEW_FORBIDDEN' });
    }

    const approvalDecision = ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED'].includes(
      parsed.data.status,
    );
    if (approvalDecision && !mayApprove) {
      throw new ForbiddenException({ code: 'PROJECT_APPROVAL_FORBIDDEN' });
    }
    if (!approvalDecision && !mayManage) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }

    const db = await this.mongo.getDatabase();
    const operationFingerprint = fingerprint({
      projectId,
      changeId,
      version: parsed.data.version,
      status: parsed.data.status,
      note: parsed.data.note,
    });
    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const requests = db.collection<ProjectChangeRequestDocument>('project_change_requests');
      const events = db.collection<ProjectEventDocument>('project_events');
      const previousEvent = await events.findOne(
        { actorUserId: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (previousEvent) {
        if (previousEvent.operationFingerprint !== operationFingerprint) {
          return { ok: false as const, code: 'OPERATION_CONFLICT' as const };
        }
        const previousRequest = await requests.findOne(
          { _id: changeId, projectId },
          { session: mongoSession },
        );
        return previousRequest
          ? { ok: true as const, value: previousRequest }
          : { ok: false as const, code: 'CHANGE_NOT_FOUND' as const };
      }
      const project = await db
        .collection<CustomerProjectDocument>('customer_projects')
        .findOne({ _id: projectId, status: { $ne: 'ARCHIVED' } }, { session: mongoSession });
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      const request = await requests.findOne(
        { _id: changeId, projectId },
        { session: mongoSession },
      );
      if (!request) return { ok: false as const, code: 'CHANGE_NOT_FOUND' as const };
      if (request.version !== parsed.data.version) {
        return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      }
      if (!allowedTransitions[request.status].includes(parsed.data.status)) {
        return { ok: false as const, code: 'INVALID_TRANSITION' as const };
      }
      if (
        parsed.data.status === 'APPROVED' &&
        (!request.pullRequest?.headSha ||
          !request.checks ||
          request.checks.status !== 'PASSED' ||
          request.checks.headSha !== request.pullRequest.headSha)
      ) {
        return { ok: false as const, code: 'APPROVAL_REQUIRES_VERIFIED_TESTS' as const };
      }
      const now = new Date();
      const update: Partial<ProjectChangeRequestDocument> = {
        status: parsed.data.status,
        reviewNote: parsed.data.note,
        version: request.version + 1,
        updatedAt: now,
        ...(parsed.data.status === 'APPROVED'
          ? {
              approval: {
                headSha: request.pullRequest!.headSha,
                approvedBy: actor.userId,
                approvedAt: now,
              },
            }
          : {}),
      };
      const updated = await requests.findOneAndUpdate(
        { _id: changeId, projectId, version: request.version },
        { $set: update },
        { returnDocument: 'after', session: mongoSession },
      );
      if (!updated) return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      await this.insertEvent(
        db.collection<ProjectEventDocument>('project_events'),
        {
          projectId,
          changeRequestId: changeId,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType:
            parsed.data.status === 'APPROVED'
              ? 'CHANGE_APPROVED'
              : parsed.data.status === 'REJECTED'
                ? 'CHANGE_REJECTED'
                : 'CHANGE_REVIEWED',
          fromStatus: request.status,
          toStatus: parsed.data.status,
          note: parsed.data.note,
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: updated };
    });
    this.throwResultError(result);
    return { changeRequest: safeChangeRequest(result.value) };
  }

  private async insertEvent(
    events: Collection<ProjectEventDocument>,
    event: ProjectEventInput,
    session: ClientSession,
  ): Promise<void> {
    await events.insertOne({ _id: randomUUID(), ...event }, { session });
  }

  private throwResultError<T>(
    result: TransactionResult<T>,
  ): asserts result is { ok: true; value: T } {
    if (result.ok) return;
    switch (result.code) {
      case 'CUSTOMER_NOT_FOUND':
        throw new NotFoundException({ code: 'CUSTOMER_ACCOUNT_NOT_FOUND' });
      case 'TENANT_NOT_LINKED':
        throw new ConflictException({ code: 'PROJECT_TENANT_NOT_LINKED_TO_CUSTOMER' });
      case 'PROJECT_NOT_FOUND':
        throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
      case 'CHANGE_NOT_FOUND':
        throw new NotFoundException({ code: 'PROJECT_CHANGE_NOT_FOUND' });
      case 'VERSION_CONFLICT':
      case 'OPERATION_CONFLICT':
        throw new ConflictException({ code: 'PROJECT_CONFLICT' });
      case 'INVALID_TRANSITION':
        throw new ConflictException({ code: 'PROJECT_CHANGE_TRANSITION_INVALID' });
      case 'APPROVAL_REQUIRES_VERIFIED_TESTS':
        throw new ConflictException({ code: 'PROJECT_APPROVAL_REQUIRES_MATCHING_PASSED_TESTS' });
    }
  }
}
