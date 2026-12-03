import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { ClientSession, Collection, Document } from 'mongodb';
import { OperationsService } from '../internal-operations/operations.service';
import { OperationsError } from '../internal-operations/operations.errors';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import {
  changeTransitionSchema,
  createChangeRequestSchema,
  createProjectSchema,
  linkProjectRepositorySchema,
  safeChangeRequest,
  safeDeployment,
  safeProject,
  syncProjectChangeGitHubSchema,
  updateProjectTeamSchema,
  type ChangeStatus,
  type CustomerProjectDocument,
  type ProjectDeploymentDocument,
  type ProjectChangeRequestDocument,
  type ProjectEventDocument,
} from './projects.model';
import { CUSTOMER_PROJECT_TEMPLATES, findCustomerProjectTemplate } from './projects.templates';
import { findProjectTemplateSource } from './projects.template-sources';
import { createProjectTemplateArchive } from './projects.template-archive';
import {
  GitHubRepositoriesService,
  type GitHubPullRequestSnapshot,
  type VerifiedGitHubRepository,
} from './github-repositories.service';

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
        | 'APPROVAL_REQUIRES_VERIFIED_TESTS'
        | 'APPROVAL_REQUIRES_REVIEW'
        | 'GITHUB_NOT_CONNECTED'
        | 'GITHUB_PULL_REQUEST_ALREADY_LINKED'
        | 'PROJECT_TEMPLATE_NOT_FOUND'
        | 'PROJECT_TEMPLATE_MODE_MISMATCH'
        | 'PROJECT_TEAM_MEMBER_UNAVAILABLE'
        | 'PROJECT_REVIEWER_REQUIRED'
        | 'REPOSITORY_ALREADY_LINKED'
        | 'REPOSITORY_ALREADY_ASSIGNED';
    };

interface CompanyEmployeeReference extends Document {
  _id: string;
  kind: 'employees';
  data: {
    name: string;
    userId: string | null;
    jobTitle: string;
    status: 'ACTIVE' | 'INACTIVE';
  };
}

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
    private readonly github: GitHubRepositoriesService,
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
    const session = await this.companySession(actor.userId);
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
    const assignedUserIds = [
      ...new Set(
        projects.flatMap((project) => (project.team || []).map((member) => member.userId)),
      ),
    ];
    const employeeRecords = assignedUserIds.length
      ? await db
          .collection<CompanyEmployeeReference>('company_records')
          .find(
            { kind: 'employees', 'data.userId': { $in: assignedUserIds } },
            { projection: { 'data.name': 1, 'data.userId': 1, 'data.status': 1 } },
          )
          .toArray()
      : [];
    const employeeByUserId = new Map(
      employeeRecords
        .filter((employee) => employee.data.userId)
        .map((employee) => [employee.data.userId!, employee]),
    );
    return {
      projects: projects.map((project) => ({
        ...safeProject(project),
        team: (project.team || []).map((member) => ({
          userId: member.userId,
          role: member.role,
          name: employeeByUserId.get(member.userId)?.data.name || 'موظف سابق',
          active: employeeByUserId.get(member.userId)?.data.status === 'ACTIVE',
        })),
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
    const session = await this.companySession(actor.userId);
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

  async projectTemplates(actor: AuthenticatedPlatformUser) {
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
    return {
      templates: CUSTOMER_PROJECT_TEMPLATES.map((template) => ({
        ...template,
        sourceStatus: findProjectTemplateSource(template.id, template.version)
          ? ('DOWNLOADABLE_SOURCE' as const)
          : ('CONFIGURATION_ONLY' as const),
      })),
    };
  }

  async assertProjectManagementAccess(actor: AuthenticatedPlatformUser): Promise<void> {
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
  }

  async syncChangeGitHub(
    actor: AuthenticatedPlatformUser,
    projectId: string,
    changeId: string,
    input: unknown,
  ): Promise<{ changeRequest: ReturnType<typeof safeChangeRequest> }> {
    const parsed = syncProjectChangeGitHubSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_GITHUB_SYNC' });
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }

    const db = await this.mongo.getDatabase();
    const operationFingerprint = fingerprint({
      projectId,
      changeId,
      version: parsed.data.version,
      pullRequestNumber: parsed.data.pullRequestNumber,
    });
    const requests = db.collection<ProjectChangeRequestDocument>('project_change_requests');
    const events = db.collection<ProjectEventDocument>('project_events');
    const priorEvent = await events.findOne({
      actorUserId: actor.userId,
      operationId: parsed.data.operationId,
    });
    if (priorEvent) {
      if (priorEvent.operationFingerprint !== operationFingerprint) {
        throw new ConflictException({ code: 'PROJECT_CONFLICT' });
      }
      const priorRequest = await requests.findOne({ _id: changeId, projectId });
      if (!priorRequest) throw new NotFoundException({ code: 'PROJECT_CHANGE_NOT_FOUND' });
      return { changeRequest: safeChangeRequest(priorRequest) };
    }

    const project = await db.collection<CustomerProjectDocument>('customer_projects').findOne({
      _id: projectId,
      status: { $ne: 'ARCHIVED' },
    });
    if (!project) throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
    const request = await requests.findOne({ _id: changeId, projectId });
    if (!request) throw new NotFoundException({ code: 'PROJECT_CHANGE_NOT_FOUND' });
    if (request.version !== parsed.data.version) {
      throw new ConflictException({ code: 'PROJECT_CONFLICT' });
    }
    if (!['IN_PROGRESS', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'].includes(request.status)) {
      throw new ConflictException({ code: 'PROJECT_GITHUB_SYNC_INVALID_STATE' });
    }
    if (
      !project.repository.id ||
      !project.repository.fullName ||
      !['PENDING_VERIFICATION', 'VERIFIED'].includes(project.repository.status)
    ) {
      throw new ConflictException({ code: 'PROJECT_GITHUB_NOT_CONNECTED' });
    }

    const snapshot = await this.github.readPullRequestAndActions(
      project.repository.id,
      project.repository.fullName,
      parsed.data.pullRequestNumber,
    );
    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const transactionProjects = db.collection<CustomerProjectDocument>('customer_projects');
      const transactionRequests =
        db.collection<ProjectChangeRequestDocument>('project_change_requests');
      const transactionEvents = db.collection<ProjectEventDocument>('project_events');
      const previousEvent = await transactionEvents.findOne(
        { actorUserId: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (previousEvent) {
        if (previousEvent.operationFingerprint !== operationFingerprint) {
          return { ok: false as const, code: 'OPERATION_CONFLICT' as const };
        }
        const previousRequest = await transactionRequests.findOne(
          { _id: changeId, projectId },
          { session: mongoSession },
        );
        return previousRequest
          ? { ok: true as const, value: previousRequest }
          : { ok: false as const, code: 'CHANGE_NOT_FOUND' as const };
      }
      const currentProject = await transactionProjects.findOne(
        { _id: projectId, status: { $ne: 'ARCHIVED' } },
        { session: mongoSession },
      );
      if (!currentProject) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      const currentRequest = await transactionRequests.findOne(
        { _id: changeId, projectId },
        { session: mongoSession },
      );
      if (!currentRequest) return { ok: false as const, code: 'CHANGE_NOT_FOUND' as const };
      if (currentRequest.version !== parsed.data.version) {
        return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      }
      if (
        !['IN_PROGRESS', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'].includes(
          currentRequest.status,
        )
      ) {
        return { ok: false as const, code: 'INVALID_TRANSITION' as const };
      }
      if (
        currentProject.repository.id !== project.repository.id ||
        currentProject.repository.fullName !== project.repository.fullName ||
        !['PENDING_VERIFICATION', 'VERIFIED'].includes(currentProject.repository.status)
      ) {
        return { ok: false as const, code: 'GITHUB_NOT_CONNECTED' as const };
      }
      const duplicatePullRequest = await transactionRequests.findOne(
        {
          projectId,
          _id: { $ne: changeId },
          'pullRequest.number': parsed.data.pullRequestNumber,
        },
        { session: mongoSession, projection: { _id: 1 } },
      );
      if (duplicatePullRequest) {
        return { ok: false as const, code: 'GITHUB_PULL_REQUEST_ALREADY_LINKED' as const };
      }

      const now = new Date();
      const approvalNoLongerCurrent =
        currentRequest.status === 'APPROVED' &&
        (currentRequest.approval?.headSha !== snapshot.pullRequest.headSha ||
          snapshot.checks.status !== 'PASSED' ||
          snapshot.checks.workflowRunCount < 1);
      const nextStatus = approvalNoLongerCurrent ? 'IN_REVIEW' : currentRequest.status;
      if (snapshot.repositoryVerified && currentProject.repository.status !== 'VERIFIED') {
        const verifiedProject = await transactionProjects.findOneAndUpdate(
          { _id: projectId, version: currentProject.version },
          {
            $set: {
              'repository.status': 'VERIFIED',
              'repository.verifiedAt': snapshot.checks.observedAt,
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { returnDocument: 'after', session: mongoSession },
        );
        if (!verifiedProject) return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      }
      const updated = await transactionRequests.findOneAndUpdate(
        { _id: changeId, projectId, version: currentRequest.version },
        {
          $set: {
            sourceBranch: snapshot.sourceBranch,
            pullRequest: snapshot.pullRequest,
            checks: snapshot.checks,
            status: nextStatus,
            ...(approvalNoLongerCurrent ? { approval: null } : {}),
            version: currentRequest.version + 1,
            updatedAt: now,
          },
        },
        { returnDocument: 'after', session: mongoSession },
      );
      if (!updated) throw new ConflictException({ code: 'PROJECT_CONFLICT' });
      await this.insertEvent(
        transactionEvents,
        {
          projectId,
          changeRequestId: changeId,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType: 'CHANGE_GITHUB_SYNCED',
          fromStatus: currentRequest.status,
          toStatus: nextStatus,
          note: approvalNoLongerCurrent
            ? `تغيرت النسخة المعتمدة أو لم تعد فحوص Actions ناجحة؛ عاد الطلب للمراجعة على ${snapshot.pullRequest.headSha}.`
            : `تمت قراءة PR #${snapshot.pullRequest.number} وGitHub Actions للنسخة ${snapshot.pullRequest.headSha}؛ الحالة ${snapshot.checks.status}.`,
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: updated };
    });
    this.throwResultError(result);
    return { changeRequest: safeChangeRequest(result.value) };
  }

  async linkProjectRepository(
    actor: AuthenticatedPlatformUser,
    projectId: string,
    input: unknown,
    repository: VerifiedGitHubRepository,
  ) {
    const parsed = linkProjectRepositorySchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_REPOSITORY' });
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
    if (
      repository.id !== parsed.data.repositoryId ||
      repository.fullName.toLowerCase() !== parsed.data.fullName.toLowerCase() ||
      !repository.private
    ) {
      throw new ForbiddenException({ code: 'GITHUB_REPOSITORY_NOT_AVAILABLE' });
    }

    const db = await this.mongo.getDatabase();
    const operationFingerprint = fingerprint({
      projectId,
      projectVersion: parsed.data.projectVersion,
      repositoryId: repository.id,
      fullName: repository.fullName,
    });
    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const projects = db.collection<CustomerProjectDocument>('customer_projects');
      const events = db.collection<ProjectEventDocument>('project_events');
      const priorEvent = await events.findOne(
        { actorUserId: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (priorEvent) {
        if (priorEvent.operationFingerprint !== operationFingerprint) {
          return { ok: false as const, code: 'OPERATION_CONFLICT' as const };
        }
        const priorProject = await projects.findOne({ _id: projectId }, { session: mongoSession });
        return priorProject
          ? { ok: true as const, value: priorProject }
          : { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      }

      const project = await projects.findOne(
        { _id: projectId, status: { $ne: 'ARCHIVED' } },
        { session: mongoSession },
      );
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      if (project.version !== parsed.data.projectVersion) {
        return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      }
      if (project.repository.id === repository.id) {
        return { ok: false as const, code: 'REPOSITORY_ALREADY_LINKED' as const };
      }
      const assignedProject = await projects.findOne(
        { 'repository.id': repository.id, _id: { $ne: projectId } },
        { session: mongoSession, projection: { _id: 1 } },
      );
      if (assignedProject) {
        return { ok: false as const, code: 'REPOSITORY_ALREADY_ASSIGNED' as const };
      }

      const now = new Date();
      const updated = await projects.findOneAndUpdate(
        { _id: projectId, version: project.version },
        {
          $set: {
            repository: {
              provider: 'GITHUB',
              status: 'PENDING_VERIFICATION',
              id: repository.id,
              fullName: repository.fullName,
              url: repository.url,
              defaultBranch: repository.defaultBranch,
              verifiedAt: null,
            },
            version: project.version + 1,
            updatedAt: now,
          },
        },
        { returnDocument: 'after', session: mongoSession },
      );
      if (!updated) return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      await this.insertEvent(
        events,
        {
          projectId,
          changeRequestId: null,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType: 'PROJECT_REPOSITORY_LINKED',
          fromStatus: 'NOT_CONNECTED',
          toStatus: 'PENDING_VERIFICATION',
          note: `تم ربط المستودع الخاص ${repository.fullName}؛ بانتظار إعداد CI والتحقق من نسخة المصدر.`,
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: updated };
    });
    this.throwResultError(result);
    return { project: safeProject(result.value) };
  }

  async downloadProjectTemplate(actor: AuthenticatedPlatformUser, id: string, version: string) {
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
    if (!findCustomerProjectTemplate(id, version)) {
      throw new NotFoundException({ code: 'PROJECT_TEMPLATE_NOT_FOUND' });
    }
    const files = findProjectTemplateSource(id, version);
    if (!files) throw new NotFoundException({ code: 'PROJECT_TEMPLATE_SOURCE_NOT_FOUND' });
    return {
      fileName: `${id}-${version}.tar.gz`,
      bytes: createProjectTemplateArchive(id, version, files),
    };
  }

  async projectTeamOptions(actor: AuthenticatedPlatformUser) {
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }
    const db = await this.mongo.getDatabase();
    const employees = await db
      .collection<CompanyEmployeeReference>('company_records')
      .find(
        { kind: 'employees', 'data.status': 'ACTIVE', 'data.userId': { $type: 'string' } },
        { projection: { 'data.name': 1, 'data.userId': 1, 'data.jobTitle': 1 } },
      )
      .sort({ 'data.name': 1 })
      .limit(200)
      .toArray();
    const userIds = [
      ...new Set(
        employees
          .map((employee) => employee.data.userId)
          .filter((userId): userId is string => Boolean(userId)),
      ),
    ];
    if (!userIds.length) return { staff: [] };
    const activeUsers = await db
      .collection<Document & { _id: string }>('platform_users')
      .find({ _id: { $in: userIds }, status: 'ACTIVE' }, { projection: { _id: 1 } })
      .toArray();
    const activeIds = new Set(activeUsers.map((user) => user._id));
    return {
      staff: employees
        .filter((employee) => employee.data.userId && activeIds.has(employee.data.userId))
        .map((employee) => ({
          userId: employee.data.userId!,
          name: employee.data.name,
          jobTitle: employee.data.jobTitle,
        })),
    };
  }

  async createProject(actor: AuthenticatedPlatformUser, input: unknown) {
    const parsed = createProjectSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT' });
    const template = parsed.data.template
      ? findCustomerProjectTemplate(parsed.data.template.id, parsed.data.template.version)
      : null;
    if (parsed.data.template && !template) {
      throw new ConflictException({ code: 'PROJECT_TEMPLATE_NOT_FOUND' });
    }
    if (template && template.mode !== parsed.data.mode) {
      throw new ConflictException({ code: 'PROJECT_TEMPLATE_MODE_MISMATCH' });
    }
    const session = await this.companySession(actor.userId);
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
        template: parsed.data.template,
        teamMembers: parsed.data.teamMembers,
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
      const availableTeamMemberIds = await this.activeTeamMemberIds(
        db,
        parsed.data.teamMembers.map((member) => member.userId),
        mongoSession,
      );
      if (availableTeamMemberIds.size !== parsed.data.teamMembers.length) {
        return { ok: false as const, code: 'PROJECT_TEAM_MEMBER_UNAVAILABLE' as const };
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
        template: parsed.data.template,
        team: parsed.data.teamMembers.map((member) => ({
          ...member,
          assignedBy: actor.userId,
          assignedAt: now,
        })),
        repository: {
          provider: 'GITHUB',
          status: 'NOT_CONNECTED',
          id: null,
          fullName: null,
          url: null,
          defaultBranch: null,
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

  async updateProjectTeam(actor: AuthenticatedPlatformUser, projectId: string, input: unknown) {
    const parsed = updateProjectTeamSchema.safeParse(input);
    if (!parsed.success) throw new ConflictException({ code: 'INVALID_PROJECT_TEAM' });
    const session = await this.companySession(actor.userId);
    if (!session.isRoot && !session.permissions.includes('requests.manage')) {
      throw new ForbiddenException({ code: 'PROJECT_MANAGEMENT_FORBIDDEN' });
    }

    const db = await this.mongo.getDatabase();
    const operationFingerprint = fingerprint({
      projectId,
      projectVersion: parsed.data.projectVersion,
      teamMembers: parsed.data.teamMembers,
    });
    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const projects = db.collection<CustomerProjectDocument>('customer_projects');
      const events = db.collection<ProjectEventDocument>('project_events');
      const priorEvent = await events.findOne(
        { actorUserId: actor.userId, operationId: parsed.data.operationId },
        { session: mongoSession },
      );
      if (priorEvent) {
        if (priorEvent.operationFingerprint !== operationFingerprint) {
          return { ok: false as const, code: 'OPERATION_CONFLICT' as const };
        }
        const priorProject = await projects.findOne({ _id: projectId }, { session: mongoSession });
        return priorProject
          ? { ok: true as const, value: priorProject }
          : { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      }
      const project = await projects.findOne(
        { _id: projectId, status: { $ne: 'ARCHIVED' } },
        { session: mongoSession },
      );
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      if (project.version !== parsed.data.projectVersion) {
        return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      }
      const availableTeamMemberIds = await this.activeTeamMemberIds(
        db,
        parsed.data.teamMembers.map((member) => member.userId),
        mongoSession,
      );
      if (availableTeamMemberIds.size !== parsed.data.teamMembers.length) {
        return { ok: false as const, code: 'PROJECT_TEAM_MEMBER_UNAVAILABLE' as const };
      }
      const now = new Date();
      const team = parsed.data.teamMembers.map((member) => ({
        ...member,
        assignedBy: actor.userId,
        assignedAt: now,
      }));
      const updated = await projects.findOneAndUpdate(
        { _id: projectId, version: project.version },
        { $set: { team, version: project.version + 1, updatedAt: now } },
        { returnDocument: 'after', session: mongoSession },
      );
      if (!updated) return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      await this.insertEvent(
        events,
        {
          projectId,
          changeRequestId: null,
          actorUserId: actor.userId,
          operationId: parsed.data.operationId,
          operationFingerprint,
          eventType: 'PROJECT_TEAM_UPDATED',
          fromStatus: null,
          toStatus: null,
          note: team.length
            ? `تم تحديث فريق المشروع: ${team.map((member) => `${member.role}:${member.userId}`).join(', ')}.`
            : 'تم إفراغ فريق المشروع.',
          createdAt: now,
        },
        mongoSession,
      );
      return { ok: true as const, value: updated };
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
    const session = await this.companySession(actor.userId);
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
    const priorEvent = await db.collection<ProjectEventDocument>('project_events').findOne({
      actorUserId: actor.userId,
      operationId: parsed.data.operationId,
    });
    if (priorEvent) {
      if (priorEvent.operationFingerprint !== operationFingerprint) {
        throw new ConflictException({ code: 'PROJECT_CONFLICT' });
      }
      const priorRequest = await db
        .collection<ProjectChangeRequestDocument>('project_change_requests')
        .findOne({ _id: changeId, projectId });
      if (!priorRequest) throw new NotFoundException({ code: 'PROJECT_CHANGE_NOT_FOUND' });
      return { changeRequest: safeChangeRequest(priorRequest) };
    }

    let approvalSnapshot: GitHubPullRequestSnapshot | null = null;
    let approvalRepositoryId: number | null = null;
    let approvalRepositoryFullName: string | null = null;
    if (parsed.data.status === 'APPROVED') {
      const approvalProject = await db
        .collection<CustomerProjectDocument>('customer_projects')
        .findOne({ _id: projectId, status: { $ne: 'ARCHIVED' } });
      if (!approvalProject) throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
      const approvalRequest = await db
        .collection<ProjectChangeRequestDocument>('project_change_requests')
        .findOne({ _id: changeId, projectId });
      if (!approvalRequest) throw new NotFoundException({ code: 'PROJECT_CHANGE_NOT_FOUND' });
      if (approvalRequest.version !== parsed.data.version) {
        throw new ConflictException({ code: 'PROJECT_CONFLICT' });
      }
      if (
        !allowedTransitions[approvalRequest.status].includes('APPROVED') ||
        !approvalRequest.pullRequest?.number
      ) {
        throw new ConflictException({
          code: 'PROJECT_APPROVAL_REQUIRES_MATCHING_PASSED_TESTS',
        });
      }
      const assignedReviewer = (approvalProject.team || []).some(
        (member) => member.userId === actor.userId && member.role === 'REVIEWER',
      );
      if (
        !assignedReviewer ||
        !(await this.activeTeamMemberIds(db, [actor.userId])).has(actor.userId)
      ) {
        throw new ForbiddenException({ code: 'PROJECT_REVIEWER_REQUIRED' });
      }
      if (
        approvalProject.repository.status !== 'VERIFIED' ||
        !approvalProject.repository.id ||
        !approvalProject.repository.fullName
      ) {
        throw new ConflictException({ code: 'PROJECT_GITHUB_NOT_VERIFIED' });
      }
      approvalRepositoryId = approvalProject.repository.id;
      approvalRepositoryFullName = approvalProject.repository.fullName;
      approvalSnapshot = await this.github.readPullRequestAndActions(
        approvalProject.repository.id,
        approvalProject.repository.fullName,
        approvalRequest.pullRequest.number,
      );
    }

    const result = await this.mongo.withTransaction(async (mongoSession) => {
      const projects = db.collection<CustomerProjectDocument>('customer_projects');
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
      const project = await projects.findOne(
        { _id: projectId, status: { $ne: 'ARCHIVED' } },
        { session: mongoSession },
      );
      if (!project) return { ok: false as const, code: 'PROJECT_NOT_FOUND' as const };
      if (
        parsed.data.status === 'APPROVED' &&
        (project.repository.id !== approvalRepositoryId ||
          project.repository.fullName !== approvalRepositoryFullName)
      ) {
        return { ok: false as const, code: 'GITHUB_NOT_CONNECTED' as const };
      }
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
      if (approvalDecision) {
        const assignedReviewer = (project.team || []).some(
          (member) => member.userId === actor.userId && member.role === 'REVIEWER',
        );
        const activeReviewerIds = await this.activeTeamMemberIds(
          db,
          assignedReviewer ? [actor.userId] : [],
          mongoSession,
        );
        if (!assignedReviewer || !activeReviewerIds.has(actor.userId)) {
          return { ok: false as const, code: 'PROJECT_REVIEWER_REQUIRED' as const };
        }
      }
      if (parsed.data.status === 'APPROVED' && !approvalSnapshot) {
        return { ok: false as const, code: 'APPROVAL_REQUIRES_VERIFIED_TESTS' as const };
      }
      const now = new Date();
      if (parsed.data.status === 'APPROVED' && approvalSnapshot) {
        const headChanged =
          request.pullRequest?.number !== approvalSnapshot.pullRequest.number ||
          request.pullRequest?.headSha !== approvalSnapshot.pullRequest.headSha;
        const checksPassed =
          approvalSnapshot.checks.status === 'PASSED' &&
          approvalSnapshot.checks.workflowRunCount > 0 &&
          approvalSnapshot.checks.headSha === approvalSnapshot.pullRequest.headSha;
        if (headChanged || !checksPassed) {
          const refreshed = await requests.findOneAndUpdate(
            { _id: changeId, projectId, version: request.version },
            {
              $set: {
                sourceBranch: approvalSnapshot.sourceBranch,
                pullRequest: approvalSnapshot.pullRequest,
                checks: approvalSnapshot.checks,
                version: request.version + 1,
                updatedAt: now,
              },
            },
            { returnDocument: 'after', session: mongoSession },
          );
          if (!refreshed) return { ok: false as const, code: 'VERSION_CONFLICT' as const };
          await this.insertEvent(
            events,
            {
              projectId,
              changeRequestId: changeId,
              actorUserId: actor.userId,
              operationId: randomUUID(),
              operationFingerprint: fingerprint({
                projectId,
                changeId,
                headSha: approvalSnapshot.pullRequest.headSha,
                checksStatus: approvalSnapshot.checks.status,
                observedAt: approvalSnapshot.checks.observedAt.toISOString(),
              }),
              eventType: 'CHANGE_GITHUB_SYNCED',
              fromStatus: request.status,
              toStatus: request.status,
              note: headChanged
                ? 'تغيرت بصمة طلب المراجعة؛ حُدّثت الحالة ويلزم أن يراجع المسؤول النسخة الجديدة.'
                : `لم تجتز GitHub Actions الفحص الحالي (${approvalSnapshot.checks.status})؛ لم يُعتمد التغيير.`,
              createdAt: now,
            },
            mongoSession,
          );
          return {
            ok: false as const,
            code: headChanged
              ? ('APPROVAL_REQUIRES_REVIEW' as const)
              : ('APPROVAL_REQUIRES_VERIFIED_TESTS' as const),
          };
        }
      }
      if (approvalDecision) {
        const lockedProject = await projects.findOneAndUpdate(
          { _id: projectId, version: project.version },
          { $inc: { version: 1 }, $set: { updatedAt: now } },
          { returnDocument: 'after', session: mongoSession },
        );
        if (!lockedProject) return { ok: false as const, code: 'VERSION_CONFLICT' as const };
      }
      const update: Partial<ProjectChangeRequestDocument> = {
        status: parsed.data.status,
        reviewNote: parsed.data.note,
        version: request.version + 1,
        updatedAt: now,
        ...(parsed.data.status === 'APPROVED'
          ? {
              sourceBranch: approvalSnapshot!.sourceBranch,
              pullRequest: approvalSnapshot!.pullRequest,
              checks: approvalSnapshot!.checks,
              approval: {
                headSha: approvalSnapshot!.pullRequest.headSha,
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

  private async activeTeamMemberIds(
    db: Awaited<ReturnType<PlatformMongoClientManager['getDatabase']>>,
    userIds: string[],
    session?: ClientSession,
  ): Promise<Set<string>> {
    if (!userIds.length) return new Set();
    const employeeRecords = await db
      .collection<CompanyEmployeeReference>('company_records')
      .find(
        {
          kind: 'employees',
          'data.status': 'ACTIVE',
          'data.userId': { $in: userIds },
        },
        { projection: { 'data.userId': 1 }, ...(session ? { session } : {}) },
      )
      .toArray();
    const employeeUserIds = [
      ...new Set(
        employeeRecords
          .map((employee) => employee.data.userId)
          .filter((userId): userId is string => Boolean(userId)),
      ),
    ];
    if (!employeeUserIds.length) return new Set();
    const activeUsers = await db
      .collection<Document & { _id: string }>('platform_users')
      .find(
        { _id: { $in: employeeUserIds }, status: 'ACTIVE' },
        { projection: { _id: 1 }, ...(session ? { session } : {}) },
      )
      .toArray();
    return new Set(activeUsers.map((user) => user._id));
  }

  private async companySession(userId: string) {
    try {
      return await this.operations.session(userId);
    } catch (error) {
      if (error instanceof OperationsError && error.status === 403) {
        throw new ForbiddenException({ code: 'PROJECT_STAFF_ACCESS_REQUIRED' });
      }
      throw error;
    }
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
      case 'APPROVAL_REQUIRES_REVIEW':
        throw new ConflictException({ code: 'PROJECT_APPROVAL_REQUIRES_REVIEW_OF_NEW_COMMIT' });
      case 'GITHUB_NOT_CONNECTED':
        throw new ConflictException({ code: 'PROJECT_GITHUB_NOT_VERIFIED' });
      case 'GITHUB_PULL_REQUEST_ALREADY_LINKED':
        throw new ConflictException({ code: 'PROJECT_GITHUB_PULL_REQUEST_ALREADY_LINKED' });
      case 'PROJECT_TEMPLATE_NOT_FOUND':
        throw new ConflictException({ code: 'PROJECT_TEMPLATE_NOT_FOUND' });
      case 'PROJECT_TEMPLATE_MODE_MISMATCH':
        throw new ConflictException({ code: 'PROJECT_TEMPLATE_MODE_MISMATCH' });
      case 'PROJECT_TEAM_MEMBER_UNAVAILABLE':
        throw new ConflictException({ code: 'PROJECT_TEAM_MEMBER_UNAVAILABLE' });
      case 'PROJECT_REVIEWER_REQUIRED':
        throw new ForbiddenException({ code: 'PROJECT_REVIEWER_REQUIRED' });
      case 'REPOSITORY_ALREADY_LINKED':
        throw new ConflictException({ code: 'PROJECT_REPOSITORY_ALREADY_LINKED' });
      case 'REPOSITORY_ALREADY_ASSIGNED':
        throw new ConflictException({ code: 'PROJECT_REPOSITORY_ALREADY_ASSIGNED' });
    }
  }
}
