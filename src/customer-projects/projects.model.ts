import { z } from 'zod';

export const projectIdSchema = z.string().uuid();
const operationIdSchema = z.string().uuid();
const text = z.string().trim();
const projectTemplateReferenceSchema = z
  .object({ id: z.string().min(1).max(80), version: z.string().min(1).max(30) })
  .strict();
const projectTeamMemberInputSchema = z
  .object({
    userId: projectIdSchema,
    role: z.enum(['PROJECT_OWNER', 'CONTRIBUTOR', 'REVIEWER']),
  })
  .strict();
const projectTeamMembersSchema = z
  .array(projectTeamMemberInputSchema)
  .max(31)
  .refine((members) => new Set(members.map((member) => member.userId)).size === members.length)
  .refine((members) => members.filter((member) => member.role === 'PROJECT_OWNER').length <= 1);

export const createProjectSchema = z
  .object({
    operationId: operationIdSchema,
    customerId: projectIdSchema,
    tenantId: projectIdSchema.nullable().default(null),
    name: text.min(2).max(120),
    summary: text.max(1000).default(''),
    mode: z.enum(['ISOLATED_SITE', 'SOFTWARE_PROJECT']),
    template: projectTemplateReferenceSchema.nullable().default(null),
    teamMembers: projectTeamMembersSchema.default([]),
  })
  .strict();

export const updateProjectTeamSchema = z
  .object({
    operationId: operationIdSchema,
    projectVersion: z.number().int().positive(),
    teamMembers: projectTeamMembersSchema,
  })
  .strict();

export const linkProjectRepositorySchema = z
  .object({
    operationId: operationIdSchema,
    projectVersion: z.number().int().positive(),
    repositoryId: z.number().int().positive(),
    fullName: z
      .string()
      .min(3)
      .max(140)
      .regex(/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/u),
  })
  .strict();

export const syncProjectChangeGitHubSchema = z
  .object({
    operationId: operationIdSchema,
    version: z.number().int().positive(),
    pullRequestNumber: z.number().int().positive().max(1_000_000),
  })
  .strict();

export const createChangeRequestSchema = z
  .object({
    operationId: operationIdSchema,
    title: text.min(3).max(160),
    description: text.min(10).max(2000),
    changeType: z.enum(['TEXT_CHANGE', 'FEATURE', 'BUG']),
  })
  .strict();

export const changeStatusSchema = z.enum([
  'REQUESTED',
  'TRIAGED',
  'IN_PROGRESS',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

export const changeTransitionSchema = z
  .object({
    operationId: operationIdSchema,
    version: z.number().int().positive(),
    status: changeStatusSchema,
    note: text.max(1000).default(''),
  })
  .strict();

export const createDeploymentAttemptSchema = z
  .object({
    operationId: operationIdSchema,
    changeRequestId: projectIdSchema,
    environment: z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION']),
  })
  .strict();

export const rollbackDeploymentSchema = z.object({ operationId: operationIdSchema }).strict();

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type ProjectTeamMemberInput = z.infer<typeof projectTeamMemberInputSchema>;
export type UpdateProjectTeamInput = z.infer<typeof updateProjectTeamSchema>;
export type CreateChangeRequestInput = z.infer<typeof createChangeRequestSchema>;
export type SyncProjectChangeGitHubInput = z.infer<typeof syncProjectChangeGitHubSchema>;
export type ChangeStatus = z.infer<typeof changeStatusSchema>;
export type ChangeTransitionInput = z.infer<typeof changeTransitionSchema>;
export type CreateDeploymentAttemptInput = z.infer<typeof createDeploymentAttemptSchema>;

export interface CustomerProjectDocument {
  _id: string;
  customerId: string;
  name: string;
  summary: string;
  mode: 'ISOLATED_SITE' | 'SOFTWARE_PROJECT';
  status: 'PLANNING' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  tenantId: string | null;
  environments: readonly ['DEVELOPMENT', 'STAGING'];
  template: { id: string; version: string } | null;
  team: Array<{
    userId: string;
    role: 'PROJECT_OWNER' | 'CONTRIBUTOR' | 'REVIEWER';
    assignedBy: string;
    assignedAt: Date;
  }>;
  repository: {
    id?: number | null;
    provider: 'GITHUB';
    status: 'NOT_CONNECTED' | 'PENDING_VERIFICATION' | 'VERIFIED';
    fullName: string | null;
    url: string | null;
    defaultBranch?: string | null;
    verifiedAt: Date | null;
  };
  operationId: string;
  operationFingerprint: string;
  version: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectChangeRequestDocument {
  _id: string;
  projectId: string;
  customerId: string;
  operationId: string;
  requestFingerprint: string;
  title: string;
  description: string;
  changeType: 'TEXT_CHANGE' | 'FEATURE' | 'BUG';
  status: ChangeStatus;
  requestedBy: string;
  sourceBranch: string | null;
  pullRequest: { number: number; url: string; headSha: string } | null;
  checks: {
    headSha: string;
    status: 'PASSED' | 'FAILED' | 'PENDING';
    completedAt: Date | null;
    observedAt: Date;
    detailsUrl: string | null;
    workflowRunCount: number;
  } | null;
  approval: { headSha: string; approvedBy: string; approvedAt: Date } | null;
  reviewNote: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectEventDocument {
  _id: string;
  projectId: string;
  changeRequestId: string | null;
  actorUserId: string;
  operationId: string;
  operationFingerprint: string;
  eventType:
    | 'PROJECT_CREATED'
    | 'PROJECT_TEAM_UPDATED'
    | 'PROJECT_REPOSITORY_LINKED'
    | 'CHANGE_REQUESTED'
    | 'CHANGE_GITHUB_SYNCED'
    | 'CHANGE_TRIAGED'
    | 'CHANGE_STARTED'
    | 'CHANGE_REVIEWED'
    | 'CHANGE_APPROVED'
    | 'CHANGE_REJECTED'
    | 'DEPLOYMENT_BLOCKED'
    | 'ROLLBACK_BLOCKED';
  fromStatus: string | null;
  toStatus: string | null;
  note: string;
  createdAt: Date;
}

export interface ProjectDeploymentDocument {
  _id: string;
  projectId: string;
  customerId: string;
  changeRequestId: string;
  actorUserId: string;
  operationId: string;
  operationFingerprint: string;
  environment: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  status: 'BLOCKED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'ROLLED_BACK';
  sourceSha: string | null;
  reason:
    | 'PRODUCTION_REQUIRES_SEPARATE_APPROVAL'
    | 'APPROVAL_OR_TESTS_MISSING'
    | 'APPROVER_MUST_DIFFER_FROM_PUBLISHER'
    | 'GITHUB_NOT_CONNECTED'
    | 'DEPLOYMENT_PROVIDER_NOT_CONFIGURED'
    | 'DEPLOYMENT_NOT_SUCCESSFUL'
    | 'ROLLBACK_PROVIDER_NOT_CONFIGURED';
  rollbackOfId: string | null;
  createdAt: Date;
  finishedAt: Date;
}

export function safeProject(document: CustomerProjectDocument) {
  return {
    id: document._id,
    customerId: document.customerId,
    name: document.name,
    summary: document.summary,
    mode: document.mode,
    status: document.status,
    tenantId: document.tenantId,
    environments: document.environments,
    template: document.template,
    repository: {
      provider: document.repository.provider,
      status: document.repository.status,
      id: document.repository.id ?? null,
      fullName: document.repository.fullName,
      url: document.repository.url,
      defaultBranch: document.repository.defaultBranch ?? null,
    },
    version: document.version,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export function safeChangeRequest(document: ProjectChangeRequestDocument) {
  return {
    id: document._id,
    projectId: document.projectId,
    customerId: document.customerId,
    title: document.title,
    description: document.description,
    changeType: document.changeType,
    status: document.status,
    sourceBranch: document.sourceBranch,
    pullRequest: document.pullRequest,
    checks: document.checks,
    approval: document.approval,
    reviewNote: document.reviewNote,
    version: document.version,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export function safeProjectEvent(document: ProjectEventDocument, includeNote = false) {
  return {
    id: document._id,
    projectId: document.projectId,
    changeRequestId: document.changeRequestId,
    eventType: document.eventType,
    fromStatus: document.fromStatus,
    toStatus: document.toStatus,
    ...(includeNote ? { note: document.note } : {}),
    createdAt: document.createdAt,
  };
}

export function safeDeployment(document: ProjectDeploymentDocument) {
  return {
    id: document._id,
    projectId: document.projectId,
    changeRequestId: document.changeRequestId,
    environment: document.environment,
    status: document.status,
    sourceSha: document.sourceSha,
    reason: document.reason,
    rollbackOfId: document.rollbackOfId,
    createdAt: document.createdAt,
    finishedAt: document.finishedAt,
  };
}
