import type {
  TrustedPatientPortalContext,
  TrustedTenantContext,
} from '../tenant/tenant-context.contract';
import type { TenantPermissionCode } from '../tenant/tenant-authorization.constants';

export type AiProviderId = 'openai-compatible' | 'ollama';
export type AiAgentStatus = 'ACTIVE' | 'INACTIVE';
export type AiKnowledgeSourceStatus = 'ACTIVE' | 'ARCHIVED';
export type AiKnowledgeSourceKind = 'FAQ' | 'TEXT';
export type AiUsageStatus = 'SUCCEEDED' | 'FAILED' | 'REJECTED';
export type AiToolId = 'knowledge.search';
export const AI_ASSISTANT_TYPES = ['ACCOUNT_MANAGER', 'TECH_SUPPORT', 'CLINIC', 'PATIENT'] as const;
export type AiAssistantType = (typeof AI_ASSISTANT_TYPES)[number];
export const AI_KNOWLEDGE_AUDIENCES = [...AI_ASSISTANT_TYPES, 'SHARED'] as const;
export type AiKnowledgeAudience = (typeof AI_KNOWLEDGE_AUDIENCES)[number];
export type AiTenantContext = TrustedTenantContext | TrustedPatientPortalContext;

export const AI_ASSISTANT_RUN_PERMISSIONS: Record<AiAssistantType, TenantPermissionCode> = {
  ACCOUNT_MANAGER: 'tenant.ai.assistant.account-manager.run',
  TECH_SUPPORT: 'tenant.ai.assistant.support.run',
  CLINIC: 'tenant.ai.assistant.clinic.run',
  PATIENT: 'tenant.ai.assistant.patient.run',
};

export interface AiAgent {
  id: string;
  tenantId: string;
  assistantType: AiAssistantType;
  name: string;
  description: string;
  instructions: string;
  provider: AiProviderId;
  model: string;
  status: AiAgentStatus;
  allowedTools: AiToolId[];
  createdAt: string;
  updatedAt: string;
}

export interface AiKnowledgeSource {
  id: string;
  tenantId: string;
  audience: AiKnowledgeAudience;
  title: string;
  kind: AiKnowledgeSourceKind;
  content: string;
  status: AiKnowledgeSourceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AiBudget {
  tenantId: string;
  monthlyTokenLimit: number | null;
  maxInputTokens: number;
  maxOutputTokens: number;
  updatedAt: string;
}

export interface AiMonthlyUsage {
  month: string;
  usedTokens: number;
  reservedTokens: number;
  limit: number;
}

export interface AiUsageRecord {
  id: string;
  tenantId: string;
  agentId: string;
  assistantType?: AiAssistantType;
  provider: AiProviderId;
  model: string;
  inputTokenEstimate: number;
  outputTokenEstimate: number;
  durationMs?: number;
  status: AiUsageStatus;
  occurredAt: string;
}

export interface AiAuditRecord {
  id: string;
  tenantId: string;
  actorUserId: string;
  action:
    | 'AGENT_CREATED'
    | 'AGENT_UPDATED'
    | 'KNOWLEDGE_CREATED'
    | 'KNOWLEDGE_DELETED'
    | 'BUDGET_UPDATED'
    | 'INFERENCE_SUCCEEDED'
    | 'INFERENCE_FAILED'
    | 'INFERENCE_REJECTED';
  targetId: string;
  provider?: AiProviderId;
  model?: string;
  tokenEstimate?: number;
  occurredAt: string;
}

export interface AiProviderStatus {
  id: AiProviderId;
  label: string;
  configured: boolean;
  enabled: boolean;
}

export interface AiInferenceResult {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface AiTenantStore {
  listAgents(context: AiTenantContext): Promise<AiAgent[]>;
  findAgent(context: AiTenantContext, id: string): Promise<AiAgent | null>;
  saveAgent(
    context: AiTenantContext,
    input: Omit<AiAgent, 'tenantId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AiAgent>;
  listKnowledge(context: AiTenantContext): Promise<AiKnowledgeSource[]>;
  createKnowledge(
    context: AiTenantContext,
    input: Omit<AiKnowledgeSource, 'tenantId' | 'createdAt' | 'updatedAt'>,
  ): Promise<AiKnowledgeSource>;
  deleteKnowledge(context: AiTenantContext, id: string): Promise<boolean>;
  searchKnowledge(
    context: AiTenantContext,
    query: string,
    limit: number,
    audience?: AiKnowledgeAudience,
  ): Promise<AiKnowledgeSource[]>;
  getBudget(context: AiTenantContext): Promise<AiBudget>;
  saveBudget(
    context: AiTenantContext,
    input: Pick<AiBudget, 'monthlyTokenLimit' | 'maxInputTokens' | 'maxOutputTokens'>,
  ): Promise<AiBudget>;
  getMonthlyUsage(context: AiTenantContext, month: string, limit: number): Promise<AiMonthlyUsage>;
  reserveTokens(
    context: AiTenantContext,
    month: string,
    limit: number,
    amount: number,
  ): Promise<boolean>;
  settleTokens(
    context: AiTenantContext,
    month: string,
    reserved: number,
    actual: number,
  ): Promise<void>;
  recordUsage(context: AiTenantContext, record: Omit<AiUsageRecord, 'tenantId'>): Promise<void>;
  listUsage(context: AiTenantContext, limit: number): Promise<AiUsageRecord[]>;
  recordAudit(context: AiTenantContext, record: Omit<AiAuditRecord, 'tenantId'>): Promise<void>;
  listAudit(context: AiTenantContext, limit: number): Promise<AiAuditRecord[]>;
  findPatientAgent(context: TrustedPatientPortalContext): Promise<AiAgent | null>;
  searchPatientKnowledge(
    context: TrustedPatientPortalContext,
    query: string,
    limit: number,
  ): Promise<AiKnowledgeSource[]>;
}

export const AI_TENANT_STORE = Symbol('AI_TENANT_STORE');

export interface AiInferenceRuntime {
  generate(input: {
    provider: AiProviderId;
    model: string;
    instructions: string;
    prompt: string;
    maxOutputTokens: number;
  }): Promise<AiInferenceResult>;
}

export const AI_INFERENCE_RUNTIME = Symbol('AI_INFERENCE_RUNTIME');

export interface AiRequestContext {
  requestId?: string;
}
