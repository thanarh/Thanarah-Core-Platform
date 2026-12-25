import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AiPlatformService } from '../src/ai-platform/ai-platform.service';
import { AiKnowledgeSafetyError } from '../src/ai-platform/ai-platform.errors';
import { InMemoryAiTenantStore } from '../src/ai-platform/ai-tenant-store';
import type { AiInferenceRuntime } from '../src/ai-platform/ai-platform.types';
import type {
  TrustedPatientPortalContext,
  TrustedTenantContext,
} from '../src/tenant/tenant-context.contract';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const PATIENT_A1 = '33333333-3333-4333-8333-333333333333';
const PATIENT_A2 = '44444444-4444-4444-8444-444444444444';
const PATIENT_B1 = '55555555-5555-4555-8555-555555555555';

function tenantContext(tenantId: string): TrustedTenantContext {
  return {
    tenantId,
    membershipId: '66666666-6666-4666-8666-666666666666',
    platformUserId: '77777777-7777-4777-8777-777777777777',
  } as TrustedTenantContext;
}

function patientContext(tenantId: string, platformUserId: string): TrustedPatientPortalContext {
  return { tenantId, platformUserId } as TrustedPatientPortalContext;
}

function makeService(privacyApproved: boolean) {
  const store = new InMemoryAiTenantStore();
  const runtime: AiInferenceRuntime = {
    generate: vi.fn(async ({ prompt }) => ({
      text: prompt.includes('Clinic A opens at nine')
        ? 'Clinic A opens at nine.'
        : 'Clinic B opens at ten.',
      inputTokens: 20,
      outputTokens: 8,
    })),
  };
  const authorization = {
    getEffectivePermissionCodes: vi.fn().mockResolvedValue([]),
    authorize: vi.fn(),
  };
  const service = new AiPlatformService(
    store,
    runtime,
    {
      aiOllamaEnabled: true,
      aiPatientPortalPrivacyApproved: privacyApproved,
    } as never,
    authorization as never,
  );
  return { service, store, runtime, authorization };
}

describe('patient portal AI boundary', () => {
  it('isolates two patient accounts and two clinics without loading patient records', async () => {
    const { service, store, runtime, authorization } = makeService(true);
    const clinicA = tenantContext(TENANT_A);
    const clinicB = tenantContext(TENANT_B);

    for (const [context, label] of [
      [clinicA, 'Clinic A'],
      [clinicB, 'Clinic B'],
    ] as const) {
      await store.saveAgent(context, {
        id: randomUUID(),
        assistantType: 'PATIENT',
        name: `${label} patient assistant`,
        description: '',
        instructions: 'This stored prompt is ignored by patient inference.',
        provider: 'ollama',
        model: 'synthetic-test-model',
        status: 'ACTIVE',
        allowedTools: ['knowledge.search'],
      });
      await store.createKnowledge(context, {
        id: randomUUID(),
        audience: 'PATIENT',
        title: `${label} opening hours`,
        kind: 'FAQ',
        content: `${label} opens at ${label === 'Clinic A' ? 'nine' : 'ten'}.`,
        status: 'ACTIVE',
      });
      await store.createKnowledge(context, {
        id: randomUUID(),
        audience: 'SHARED',
        title: 'Not approved for patients',
        kind: 'FAQ',
        content: `${label} private staff note`,
        status: 'ACTIVE',
      });
      await store.saveBudget(context, {
        monthlyTokenLimit: 10_000,
        maxInputTokens: 2_000,
        maxOutputTokens: 100,
      });
    }
    const findPatientAgent = vi.spyOn(store, 'findPatientAgent');
    const searchPatientKnowledge = vi.spyOn(store, 'searchPatientKnowledge');

    for (const [tenantId, patientId] of [
      [TENANT_A, PATIENT_A1],
      [TENANT_A, PATIENT_A2],
      [TENANT_B, PATIENT_B1],
    ]) {
      await expect(
        service.runPatientPortalAssistant(
          patientContext(tenantId, patientId),
          { prompt: 'What are the opening hours?' },
          patientId,
        ),
      ).rejects.toMatchObject({ response: { code: 'AI_PROVIDER_UNAVAILABLE' } });
    }
    expect(runtime.generate).not.toHaveBeenCalled();
    expect(findPatientAgent).not.toHaveBeenCalled();
    expect(searchPatientKnowledge).not.toHaveBeenCalled();
    expect(authorization.getEffectivePermissionCodes).not.toHaveBeenCalled();
    expect(authorization.authorize).not.toHaveBeenCalled();
    expect(await store.listUsage(tenantContext(TENANT_A), 10)).toEqual([]);
    expect(await store.listAudit(tenantContext(TENANT_A), 10)).toEqual([]);
  });

  it('rejects clinical content from knowledge assigned to the patient audience', async () => {
    const { service } = makeService(true);
    await expect(
      service.createKnowledge(
        tenantContext(TENANT_A),
        {
          audience: 'PATIENT',
          title: 'Medication information',
          kind: 'FAQ',
          content: 'Ask the clinic about medication instructions.',
        },
        '77777777-7777-4777-8777-777777777777',
      ),
    ).rejects.toBeInstanceOf(AiKnowledgeSafetyError);
  });

  it('keeps inference disabled regardless of the privacy flag or prompt contents', async () => {
    const closed = makeService(false);
    await expect(
      closed.service.runPatientPortalAssistant(
        patientContext(TENANT_A, PATIENT_A1),
        { prompt: 'What are your opening hours?' },
        PATIENT_A1,
      ),
    ).rejects.toMatchObject({ response: { code: 'AI_PROVIDER_UNAVAILABLE' } });
    expect(closed.runtime.generate).not.toHaveBeenCalled();

    const approved = makeService(true);
    for (const prompt of [
      'What medicine should I take for pain?',
      'What are the opening hours for 0501234567?',
      'ما ساعات العمل لموعدي؟',
      'ما ساعات العمل لهذا الرقم ٠٥٠١٢٣٤٥٦٧؟',
    ]) {
      await expect(
        approved.service.runPatientPortalAssistant(
          patientContext(TENANT_A, PATIENT_A1),
          { prompt },
          PATIENT_A1,
        ),
      ).rejects.toMatchObject({ response: { code: 'AI_PROVIDER_UNAVAILABLE' } });
    }
    expect(approved.runtime.generate).not.toHaveBeenCalled();
  });
});
