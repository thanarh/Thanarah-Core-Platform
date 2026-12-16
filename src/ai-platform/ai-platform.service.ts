import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { TenantAuthorizationService } from '../tenant/tenant-authorization.service';
import {
  AiAgentNotFoundError,
  AiBudgetExceededError,
  AiBudgetNotConfiguredError,
  AiInputLimitExceededError,
  AiKnowledgeSafetyError,
  AiPatientPortalScopeError,
  AiPersonalDataBlockedError,
  AiProviderUnavailableError,
  AiSyntheticInputRequiredError,
} from './ai-platform.errors';
import type {
  AiAgent,
  AiAssistantType,
  AiAuditRecord,
  AiBudget,
  AiInferenceRuntime,
  AiKnowledgeSource,
  AiProviderId,
  AiProviderStatus,
  AiTenantContext,
  AiTenantStore,
  AiUsageRecord,
} from './ai-platform.types';
import {
  AI_ASSISTANT_TYPES,
  AI_ASSISTANT_RUN_PERMISSIONS,
  AI_INFERENCE_RUNTIME,
  AI_TENANT_STORE,
} from './ai-platform.types';
import type {
  CreateAiAgentInput,
  CreateAiKnowledgeInput,
  RunAiAgentInput,
  SaveAiBudgetInput,
  UpdateAiAgentInput,
} from './ai-platform.dto';
import type {
  TrustedPatientPortalContext,
  TrustedTenantContext,
} from '../tenant/tenant-context.contract';
import { isWellFormedTrustedPatientPortalContext } from '../tenant/tenant-context.contract';

const TOOL_REGISTRY = [
  { id: 'knowledge.search', label: 'Search tenant-approved knowledge' },
] as const;
const PATIENT_PORTAL_LOGISTICS_PATTERN =
  /\b(?:hours?|opening|open|close|location|address|directions?|contact|phone|appointment|book(?:ing)?|schedule|invoice|payment|transfer|insurance|reception)\b|ساعات|أوقات العمل|مواعيد الدوام|موقع|عنوان|اتجاهات|تواصل|اتصل|موعد|حجز|فاتورة|دفع|تحويل|استقبال/iu;
const PATIENT_CLINICAL_CONTENT_PATTERN =
  /\b(?:symptom|diagnos\w*|treat\w*|medicine|medication|drug|dose|prescription|pain|fever|surgery|clinical|medical advice|blood test|lab result)\b|ألم|اعراض|أعراض|تشخيص|علاج|دواء|جرعة|وصفة|جراحة|حرارة|نزيف|تحليل|نتيجة الفحص|سكري|ضغط/iu;
const PATIENT_PERSONAL_CONTEXT_PATTERN =
  /\b(?:my|mine|i have|for me|my appointment|my invoice|my record)\b|أنا|لدي|عندي|موعدي|فاتورتي|سجلي|اسمي|رقم هويتي|رقم ملفي/iu;
const PATIENT_ASSISTANT_INSTRUCTIONS =
  'You are a patient-portal assistant for general clinic logistics only. Answer only from the supplied patient-approved reference text. You have no access to patient records, appointments, invoices, or medical systems. Never provide medical advice, diagnosis, treatment, or personalized recommendations. If the references do not answer a logistics question, tell the patient to contact the clinic. Never infer missing facts.';
const KNOWLEDGE_PERSONAL_DATA_PATTERNS = [
  /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/iu,
  /\b(?:patient|mrn|medical\s*record|national\s*id|iqama|diagnosis|date\s*of\s*birth)\s*[:#-]/iu,
  /(?:\+?\d[\d\s().-]{7,}\d)/u,
  /\b\d{9,}\b/u,
] as const;

@Injectable()
export class AiPlatformService {
  constructor(
    @Inject(AI_TENANT_STORE) private readonly store: AiTenantStore,
    @Inject(AI_INFERENCE_RUNTIME) private readonly runtime: AiInferenceRuntime,
    private readonly config: ConfigService,
    private readonly authorization: TenantAuthorizationService,
  ) {}

  listProviders(): AiProviderStatus[] {
    const openAiReady = Boolean(this.config.openaiApiKey);
    return [
      {
        id: 'openai-compatible',
        label: openAiReady
          ? `OpenAI (${this.config.openaiModel})`
          : 'OpenAI-compatible hosted model (not approved)',
        configured: openAiReady,
        enabled: openAiReady,
      },
      {
        id: 'ollama',
        label: 'Ollama on this server',
        configured: this.config.aiOllamaEnabled,
        enabled: this.config.aiOllamaEnabled,
      },
    ];
  }

  listTools(): typeof TOOL_REGISTRY {
    return TOOL_REGISTRY;
  }

  async listAgents(context: TrustedTenantContext): Promise<AiAgent[]> {
    const [agents, permissions] = await Promise.all([
      this.store.listAgents(context),
      this.authorization.getEffectivePermissionCodes(context),
    ]);
    if (permissions.includes('tenant.ai.manage')) return agents;
    const allowedTypes = new Set(
      AI_ASSISTANT_TYPES.filter((assistantType) =>
        this.hasAssistantRunPermission(permissions, assistantType),
      ),
    );
    return agents.filter((agent) => allowedTypes.has(agent.assistantType));
  }

  async createAgent(
    context: TrustedTenantContext,
    input: CreateAiAgentInput,
    actorUserId: string,
  ): Promise<AiAgent> {
    if (containsPotentialPersonalInformation(`${input.description}\n${input.instructions}`)) {
      throw new AiPersonalDataBlockedError();
    }
    const saved = await this.store.saveAgent(context, {
      id: randomUUID(),
      ...input,
      assistantType: input.assistantType ?? 'CLINIC',
      description: input.description ?? '',
      status: input.status ?? 'INACTIVE',
      allowedTools: input.allowedTools ?? ['knowledge.search'],
    });
    await this.audit(context, actorUserId, 'AGENT_CREATED', saved.id, {
      provider: saved.provider,
      model: saved.model,
    });
    return saved;
  }

  async updateAgent(
    context: TrustedTenantContext,
    id: string,
    input: UpdateAiAgentInput,
    actorUserId: string,
  ): Promise<AiAgent> {
    const existing = await this.store.findAgent(context, id);
    if (!existing) throw new AiAgentNotFoundError();
    const instructions = input.instructions ?? existing.instructions;
    const description = input.description ?? existing.description;
    if (containsPotentialPersonalInformation(`${description}\n${instructions}`)) {
      throw new AiPersonalDataBlockedError();
    }
    const saved = await this.store.saveAgent(context, {
      id: existing.id,
      assistantType: input.assistantType ?? existing.assistantType,
      name: input.name ?? existing.name,
      description,
      instructions,
      provider: input.provider ?? existing.provider,
      model: input.model ?? existing.model,
      status: input.status ?? existing.status,
      allowedTools: input.allowedTools ?? existing.allowedTools,
    });
    await this.audit(context, actorUserId, 'AGENT_UPDATED', saved.id, {
      provider: saved.provider,
      model: saved.model,
    });
    return saved;
  }

  async listKnowledge(context: TrustedTenantContext): Promise<AiKnowledgeSource[]> {
    const [sources, permissions] = await Promise.all([
      this.store.listKnowledge(context),
      this.authorization.getEffectivePermissionCodes(context),
    ]);
    if (permissions.includes('tenant.ai.knowledge.manage')) return sources;
    const allowedTypes = AI_ASSISTANT_TYPES.filter((assistantType) =>
      this.hasAssistantRunPermission(permissions, assistantType),
    );
    return sources.filter(
      (source) =>
        (source.audience === 'SHARED' && allowedTypes.length > 0) ||
        allowedTypes.includes(source.audience as AiAssistantType),
    );
  }

  async createKnowledge(
    context: TrustedTenantContext,
    input: CreateAiKnowledgeInput,
    actorUserId: string,
  ): Promise<AiKnowledgeSource> {
    if (
      containsPotentialPersonalInformation(input.content) ||
      (input.audience === 'PATIENT' &&
        PATIENT_CLINICAL_CONTENT_PATTERN.test(`${input.title}\n${input.content}`))
    ) {
      throw new AiKnowledgeSafetyError();
    }
    const source = await this.store.createKnowledge(context, {
      id: randomUUID(),
      audience: input.audience ?? 'CLINIC',
      title: input.title,
      kind: input.kind,
      content: input.content,
      status: 'ACTIVE',
    });
    await this.audit(context, actorUserId, 'KNOWLEDGE_CREATED', source.id);
    return source;
  }

  async deleteKnowledge(
    context: Parameters<AiTenantStore['listAgents']>[0],
    id: string,
    actorUserId: string,
  ): Promise<boolean> {
    const removed = await this.store.deleteKnowledge(context, id);
    if (removed) await this.audit(context, actorUserId, 'KNOWLEDGE_DELETED', id);
    return removed;
  }

  getBudget(context: TrustedTenantContext): Promise<AiBudget> {
    return this.store.getBudget(context);
  }

  async saveBudget(
    context: TrustedTenantContext,
    input: SaveAiBudgetInput,
    actorUserId: string,
  ): Promise<AiBudget> {
    const budget = await this.store.saveBudget(context, input);
    await this.audit(context, actorUserId, 'BUDGET_UPDATED', context.tenantId, {
      tokenEstimate: input.monthlyTokenLimit,
    });
    return budget;
  }

  async getUsage(context: TrustedTenantContext): Promise<{
    monthly: Awaited<ReturnType<AiTenantStore['getMonthlyUsage']>>;
    items: AiUsageRecord[];
  }> {
    const budget = await this.store.getBudget(context);
    const month = currentMonth();
    const [monthly, items, permissions] = await Promise.all([
      this.store.getMonthlyUsage(context, month, budget.monthlyTokenLimit ?? 0),
      this.store.listUsage(context, 100),
      this.authorization.getEffectivePermissionCodes(context),
    ]);
    if (permissions.includes('tenant.ai.manage')) return { monthly, items };
    const allowedTypes = new Set(
      AI_ASSISTANT_TYPES.filter((assistantType) =>
        this.hasAssistantRunPermission(permissions, assistantType),
      ),
    );
    return {
      monthly,
      items: items.filter(
        (item) => item.assistantType !== undefined && allowedTypes.has(item.assistantType),
      ),
    };
  }

  listAudit(context: TrustedTenantContext): Promise<AiAuditRecord[]> {
    return this.store.listAudit(context, 100);
  }

  async dryRunAgentKnowledge(
    context: TrustedTenantContext,
    id: string,
    input: RunAiAgentInput,
    actorUserId: string,
  ): Promise<{
    mode: 'LOCAL_KNOWLEDGE_GROUNDED';
    externalModelCalled: false;
    estimatedCostSar: 0;
    agentId: string;
    assistantType: AiAssistantType;
    durationMs: number;
    text: string;
    sources: Array<{ id: string; title: string; audience: string; excerpt: string }>;
    boundaryChecks: {
      tenantIsolated: true;
      audienceScoped: true;
      clinicalRecordsAccessed: false;
    };
  }> {
    if (containsPotentialPersonalInformation(input.prompt)) throw new AiPersonalDataBlockedError();
    const agent = await this.store.findAgent(context, id);
    if (!agent) throw new AiAgentNotFoundError();
    await this.assertAssistantRunPermission(context, agent.assistantType);
    if (agent.status !== 'ACTIVE') throw new AiProviderUnavailableError();

    const startedAt = performance.now();
    const query = input.prompt.replace(/^\[SYNTHETIC\]\s*/iu, '').trim();
    const sources = agent.allowedTools.includes('knowledge.search')
      ? await this.store.searchKnowledge(context, query, 4, agent.assistantType)
      : [];

    const isEnglish = !/[\u0600-\u06FF]/u.test(query);
    let text: string;
    if (sources.length) {
      const top = sources[0];
      const summary = sources
        .map((s, idx) => `${idx + 1}. ${s.title}: ${s.content.slice(0, 260).trim()}`)
        .join('\n');
      text = isEnglish
        ? `Based on your clinic's approved ${agent.assistantType} knowledge base (${top.title}):\n${summary}`
        : `استنادًا إلى قاعدة معرفة العيادة المعتمدة لمساعد (${agent.name}):\n${summary}`;
    } else {
      text = isEnglish
        ? 'No approved clinic knowledge entry matches this question within this assistant’s authorized scope. Add a knowledge article or transfer to clinic staff.'
        : 'لا توجد معلومة معتمدة في قاعدة معرفة العيادة تطابق هذا السؤال ضمن صلاحيات هذا المساعد. يمكنك إضافة مصدر معرفة جديد أو التحويل إلى فريق العيادة.';
    }

    const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
    await this.audit(context, actorUserId, 'INFERENCE_SUCCEEDED', agent.id, {
      provider: agent.provider,
      model: 'local-knowledge-grounded',
      tokenEstimate: 0,
    });

    return {
      mode: 'LOCAL_KNOWLEDGE_GROUNDED',
      externalModelCalled: false,
      estimatedCostSar: 0,
      agentId: agent.id,
      assistantType: agent.assistantType,
      durationMs,
      text,
      sources: sources.map((source) => ({
        id: source.id,
        title: source.title,
        audience: source.audience,
        excerpt: source.content.slice(0, 180).trim(),
      })),
      boundaryChecks: {
        tenantIsolated: true,
        audienceScoped: true,
        clinicalRecordsAccessed: false,
      },
    };
  }

  async runAgent(
    context: TrustedTenantContext,
    id: string,
    input: RunAiAgentInput,
    actorUserId: string,
  ): Promise<{ text: string; sources: Array<{ id: string; title: string }> }> {
    if (!input.prompt.startsWith('[SYNTHETIC]')) {
      await this.audit(context, actorUserId, 'INFERENCE_REJECTED', id);
      throw new AiSyntheticInputRequiredError();
    }
    if (containsPotentialPersonalInformation(input.prompt)) throw new AiPersonalDataBlockedError();
    const agent = await this.store.findAgent(context, id);
    if (!agent) throw new AiAgentNotFoundError();
    await this.assertAssistantRunPermission(context, agent.assistantType);
    if (agent.status !== 'ACTIVE') throw new AiProviderUnavailableError();
    const provider = this.listProviders().find((candidate) => candidate.id === agent.provider);
    if (!provider?.enabled) {
      await this.audit(context, actorUserId, 'INFERENCE_REJECTED', agent.id, {
        provider: agent.provider,
        model: agent.model,
      });
      throw new AiProviderUnavailableError();
    }

    const budget = await this.store.getBudget(context);
    if (!budget.monthlyTokenLimit) throw new AiBudgetNotConfiguredError();
    const sources = agent.allowedTools.includes('knowledge.search')
      ? await this.store.searchKnowledge(context, input.prompt, 4, agent.assistantType)
      : [];
    const prompt = buildPrompt(input.prompt, sources);
    const inputEstimate = estimateTokens(`${agent.instructions}\n${prompt}`);
    if (inputEstimate > budget.maxInputTokens) throw new AiInputLimitExceededError();

    const maxOutputTokens = budget.maxOutputTokens;
    const reservation = inputEstimate + maxOutputTokens;
    const month = currentMonth();
    if (!(await this.store.reserveTokens(context, month, budget.monthlyTokenLimit, reservation))) {
      await this.audit(context, actorUserId, 'INFERENCE_REJECTED', agent.id, {
        provider: agent.provider,
        model: agent.model,
        tokenEstimate: reservation,
      });
      throw new AiBudgetExceededError();
    }

    let result;
    const inferenceStartedAt = performance.now();
    try {
      result = await this.runtime.generate({
        provider: agent.provider,
        model: agent.model,
        instructions: agent.instructions,
        prompt,
        maxOutputTokens,
      });
    } catch (error) {
      await this.store.settleTokens(context, month, reservation, 0);
      await this.store.recordUsage(context, {
        id: randomUUID(),
        agentId: agent.id,
        assistantType: agent.assistantType,
        provider: agent.provider,
        model: agent.model,
        inputTokenEstimate: inputEstimate,
        outputTokenEstimate: 0,
        durationMs: elapsedMilliseconds(inferenceStartedAt),
        status: 'FAILED',
        occurredAt: new Date().toISOString(),
      });
      await this.audit(context, actorUserId, 'INFERENCE_FAILED', agent.id, {
        provider: agent.provider,
        model: agent.model,
        tokenEstimate: inputEstimate,
      });
      if (error instanceof AiProviderUnavailableError) throw error;
      throw new AiProviderUnavailableError();
    }

    const outputEstimate = Math.min(
      maxOutputTokens,
      result.outputTokens ?? estimateTokens(result.text),
    );
    const actualUsage = Math.min(reservation, inputEstimate + outputEstimate);
    await this.store.settleTokens(context, month, reservation, actualUsage);
    await this.store.recordUsage(context, {
      id: randomUUID(),
      agentId: agent.id,
      assistantType: agent.assistantType,
      provider: agent.provider,
      model: agent.model,
      inputTokenEstimate: Math.min(inputEstimate, result.inputTokens ?? inputEstimate),
      outputTokenEstimate: outputEstimate,
      durationMs: elapsedMilliseconds(inferenceStartedAt),
      status: 'SUCCEEDED',
      occurredAt: new Date().toISOString(),
    });
    await this.audit(context, actorUserId, 'INFERENCE_SUCCEEDED', agent.id, {
      provider: agent.provider,
      model: agent.model,
      tokenEstimate: actualUsage,
    });
    return {
      text: result.text,
      sources: sources.map(({ id: sourceId, title }) => ({ id: sourceId, title })),
    };
  }

  async runPatientPortalAssistant(
    context: TrustedPatientPortalContext,
    input: { prompt: string },
    actorUserId: string,
  ): Promise<{ text: string; sources: Array<{ id: string; title: string }> }> {
    if (
      !isWellFormedTrustedPatientPortalContext(context) ||
      context.platformUserId !== actorUserId
    ) {
      throw new AiProviderUnavailableError();
    }
    if (!this.config.aiPatientPortalPrivacyApproved) throw new AiProviderUnavailableError();
    if (
      containsPotentialPersonalInformation(input.prompt) ||
      PATIENT_PERSONAL_CONTEXT_PATTERN.test(input.prompt)
    ) {
      throw new AiPersonalDataBlockedError();
    }
    if (
      input.prompt.length < 3 ||
      input.prompt.length > 1000 ||
      PATIENT_CLINICAL_CONTENT_PATTERN.test(input.prompt) ||
      !PATIENT_PORTAL_LOGISTICS_PATTERN.test(input.prompt)
    ) {
      throw new AiPatientPortalScopeError();
    }

    const agent = await this.store.findPatientAgent(context);
    if (!agent || agent.status !== 'ACTIVE' || !agent.allowedTools.includes('knowledge.search')) {
      throw new AiProviderUnavailableError();
    }
    const provider = this.listProviders().find((candidate) => candidate.id === agent.provider);
    if (!provider?.enabled) throw new AiProviderUnavailableError();

    const sources = (await this.store.searchPatientKnowledge(context, input.prompt, 4)).filter(
      (source) =>
        source.audience === 'PATIENT' &&
        !containsPotentialPersonalInformation(`${source.title}\n${source.content}`) &&
        !PATIENT_CLINICAL_CONTENT_PATTERN.test(`${source.title}\n${source.content}`),
    );
    if (sources.length === 0) {
      return {
        text: 'لم أجد معلومة عامة معتمدة لهذا السؤال. يرجى التواصل مباشرة مع العيادة.',
        sources: [],
      };
    }

    const prompt = buildPrompt(input.prompt, sources);
    const budget = await this.store.getBudget(context);
    if (!budget.monthlyTokenLimit) throw new AiBudgetNotConfiguredError();
    const inputEstimate = estimateTokens(`${PATIENT_ASSISTANT_INSTRUCTIONS}\n${prompt}`);
    if (inputEstimate > budget.maxInputTokens) throw new AiInputLimitExceededError();
    const reservation = inputEstimate + budget.maxOutputTokens;
    const month = currentMonth();
    if (!(await this.store.reserveTokens(context, month, budget.monthlyTokenLimit, reservation))) {
      throw new AiBudgetExceededError();
    }

    const startedAt = performance.now();
    let result;
    try {
      result = await this.runtime.generate({
        provider: agent.provider,
        model: agent.model,
        instructions: PATIENT_ASSISTANT_INSTRUCTIONS,
        prompt,
        maxOutputTokens: budget.maxOutputTokens,
      });
    } catch {
      await this.store.settleTokens(context, month, reservation, 0);
      await this.store.recordUsage(context, {
        id: randomUUID(),
        agentId: agent.id,
        assistantType: 'PATIENT',
        provider: agent.provider,
        model: agent.model,
        inputTokenEstimate: inputEstimate,
        outputTokenEstimate: 0,
        durationMs: elapsedMilliseconds(startedAt),
        status: 'FAILED',
        occurredAt: new Date().toISOString(),
      });
      await this.audit(context, actorUserId, 'INFERENCE_FAILED', agent.id, {
        provider: agent.provider,
        model: agent.model,
        tokenEstimate: inputEstimate,
      });
      throw new AiProviderUnavailableError();
    }

    const outputEstimate = Math.min(
      budget.maxOutputTokens,
      result.outputTokens ?? estimateTokens(result.text),
    );
    const actualUsage = Math.min(reservation, inputEstimate + outputEstimate);
    await this.store.settleTokens(context, month, reservation, actualUsage);
    await this.store.recordUsage(context, {
      id: randomUUID(),
      agentId: agent.id,
      assistantType: 'PATIENT',
      provider: agent.provider,
      model: agent.model,
      inputTokenEstimate: inputEstimate,
      outputTokenEstimate: outputEstimate,
      durationMs: elapsedMilliseconds(startedAt),
      status: 'SUCCEEDED',
      occurredAt: new Date().toISOString(),
    });
    await this.audit(context, actorUserId, 'INFERENCE_SUCCEEDED', agent.id, {
      provider: agent.provider,
      model: agent.model,
      tokenEstimate: actualUsage,
    });

    return {
      text: PATIENT_CLINICAL_CONTENT_PATTERN.test(result.text)
        ? 'لا أستطيع تقديم معلومات طبية. يرجى التواصل مباشرة مع العيادة.'
        : result.text,
      sources: sources.map(({ id: sourceId, title }) => ({ id: sourceId, title })),
    };
  }

  private async assertAssistantRunPermission(
    context: TrustedTenantContext,
    assistantType: AiAssistantType,
  ): Promise<void> {
    const permissions = await this.authorization.getEffectivePermissionCodes(context);
    if (this.hasAssistantRunPermission(permissions, assistantType)) return;
    await this.authorization.authorize(context, AI_ASSISTANT_RUN_PERMISSIONS[assistantType]);
  }

  private hasAssistantRunPermission(
    permissions: readonly string[],
    assistantType: AiAssistantType,
  ): boolean {
    const hasGeneralRun = permissions.includes('tenant.ai.run');
    return (
      permissions.includes(AI_ASSISTANT_RUN_PERMISSIONS[assistantType]) ||
      (hasGeneralRun && permissions.includes('tenant.ai.manage')) ||
      (assistantType === 'CLINIC' && hasGeneralRun)
    );
  }

  private audit(
    context: AiTenantContext,
    actorUserId: string,
    action: AiAuditRecord['action'],
    targetId: string,
    metadata: { provider?: AiProviderId; model?: string; tokenEstimate?: number } = {},
  ): Promise<void> {
    return this.store.recordAudit(context, {
      id: randomUUID(),
      actorUserId,
      action,
      targetId,
      ...metadata,
      occurredAt: new Date().toISOString(),
    });
  }
}

function elapsedMilliseconds(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function estimateTokens(value: string): number {
  return Math.max(1, Math.ceil(Buffer.byteLength(value, 'utf8') / 4));
}

function containsPotentialPersonalInformation(value: string): boolean {
  const normalized = value
    .normalize('NFKC')
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - '٠'.charCodeAt(0)))
    .replace(/[۰-۹]/gu, (digit) => String(digit.charCodeAt(0) - '۰'.charCodeAt(0)));
  return KNOWLEDGE_PERSONAL_DATA_PATTERNS.some((pattern) => pattern.test(normalized));
}

function buildPrompt(prompt: string, sources: AiKnowledgeSource[]): string {
  if (sources.length === 0) return prompt;
  const references = sources
    .map((source, index) => `[${index + 1}] ${source.title}\n${source.content}`)
    .join('\n\n');
  return `${prompt}\n\nTenant-approved reference text:\n${references}`;
}
