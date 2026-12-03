import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import { InMemoryAiTenantStore } from '../src/ai-platform/ai-tenant-store';
import { AiPlatformService } from '../src/ai-platform/ai-platform.service';
import type { AiAssistantType, AiInferenceRuntime } from '../src/ai-platform/ai-platform.types';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';

const cases: Array<{
  assistantType: AiAssistantType;
  query: string;
  fact: string;
}> = [
  {
    assistantType: 'ACCOUNT_MANAGER',
    query: 'renewal checklist',
    fact: 'renewal checklist: an authorized manager reviews the account steps',
  },
  {
    assistantType: 'TECH_SUPPORT',
    query: 'preview recovery',
    fact: 'preview recovery starts by clearing the local browser cache',
  },
  {
    assistantType: 'CLINIC',
    query: 'clinic opening',
    fact: 'clinic opening starts at nine in the morning',
  },
  {
    assistantType: 'PATIENT',
    query: 'appointment arrival',
    fact: 'appointment arrival begins with early check-in at reception',
  },
];

function context(tenantId: string): TrustedTenantContext {
  return {
    tenantId,
    membershipId: '33333333-3333-4333-8333-333333333333',
    platformUserId: '44444444-4444-4444-8444-444444444444',
  } as TrustedTenantContext;
}

describe('synthetic assistant acceptance and cost measurements', () => {
  it.each(cases)(
    'retrieves only $assistantType knowledge and records latency and token estimates',
    async ({ assistantType, query, fact }) => {
      const store = new InMemoryAiTenantStore();
      const clinic = context(TENANT_A);
      const otherClinic = context(TENANT_B);
      const agentId = randomUUID();
      const sourceId = randomUUID();
      const wrongAudienceId = randomUUID();
      const leakedSourceId = randomUUID();
      const runtime = {
        generate: vi.fn(async ({ prompt }: { prompt: string }) => ({
          text: prompt.includes(fact) ? fact : 'No matching approved fact',
          inputTokens: 14,
          outputTokens: 11,
        })),
      } satisfies AiInferenceRuntime;
      const authorization = {
        getEffectivePermissionCodes: vi
          .fn()
          .mockResolvedValue([
            'tenant.ai.run',
            'tenant.ai.assistant.clinic.run',
            'tenant.ai.assistant.account-manager.run',
            'tenant.ai.assistant.support.run',
            'tenant.ai.assistant.patient.run',
          ]),
        authorize: vi.fn(),
      };
      const service = new AiPlatformService(
        store,
        runtime,
        {
          aiOpenAiApiKey: '',
          aiExternalInferenceEnabled: false,
          aiOpenAiBaseUrl: 'https://api.openai.com/v1',
          aiOllamaEnabled: true,
        } as ConfigService,
        authorization as never,
      );
      const agent = await store.saveAgent(clinic, {
        id: agentId,
        assistantType,
        name: `Synthetic ${assistantType} assistant`,
        description: '',
        instructions: 'Use only the selected synthetic reference.',
        provider: 'ollama',
        model: 'synthetic-test-model',
        status: 'ACTIVE',
        allowedTools: ['knowledge.search'],
      });
      await store.createKnowledge(clinic, {
        id: sourceId,
        audience: assistantType,
        title: `Approved ${assistantType} reference`,
        kind: 'FAQ',
        content: fact,
        status: 'ACTIVE',
      });
      await store.createKnowledge(clinic, {
        id: wrongAudienceId,
        audience: assistantType === 'CLINIC' ? 'PATIENT' : 'CLINIC',
        title: 'Wrong-audience reference',
        kind: 'FAQ',
        content: `${query} must not cross assistant audiences`,
        status: 'ACTIVE',
      });
      await store.createKnowledge(otherClinic, {
        id: leakedSourceId,
        audience: assistantType,
        title: 'Other clinic private reference',
        kind: 'FAQ',
        content: `${query} other-clinic marker must never appear`,
        status: 'ACTIVE',
      });
      await store.saveBudget(clinic, {
        monthlyTokenLimit: 10_000,
        maxInputTokens: 2_000,
        maxOutputTokens: 100,
      });

      const startedAt = performance.now();
      const result = await service.runAgent(
        clinic,
        agent.id,
        { prompt: `[SYNTHETIC] ${query}` },
        clinic.platformUserId,
      );
      const elapsedMs = performance.now() - startedAt;
      const [usage] = await store.listUsage(clinic, 10);

      expect(result.text).toBe(fact);
      expect(result.sources).toEqual([
        { id: sourceId, title: `Approved ${assistantType} reference` },
      ]);
      expect(runtime.generate).toHaveBeenCalledTimes(1);
      const sentPrompt = runtime.generate.mock.calls[0]?.[0]?.prompt ?? '';
      expect(sentPrompt).toContain(fact);
      expect(sentPrompt).not.toContain('other-clinic marker');
      expect(sentPrompt).not.toContain('Wrong-audience reference');
      expect(usage?.status).toBe('SUCCEEDED');
      expect(usage?.assistantType).toBe(assistantType);
      expect(usage?.inputTokenEstimate).toBeGreaterThan(0);
      expect(usage?.outputTokenEstimate).toBe(11);
      expect(usage?.durationMs).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(elapsedMs)).toBe(true);
      expect(usage).not.toHaveProperty('prompt');
      expect(usage).not.toHaveProperty('completion');
    },
  );
});
