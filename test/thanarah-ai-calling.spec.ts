import { describe, expect, it, vi } from 'vitest';
import { AiPlatformService } from '../src/ai-platform/ai-platform.service';
import {
  VoiceReceptionistService,
  classifyVoiceIntent,
} from '../src/communications/voice-receptionist.service';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import type { AiTenantStore } from '../src/ai-platform/ai-platform.types';

describe('Thanarah AI free dry-run & Thanarah Calling voice receptionist', () => {
  const tenantA = {
    tenantId: 'tenant-a',
    membershipId: 'mem-a',
    platformUserId: 'user-a',
  } as unknown as TrustedTenantContext;

  const tenantB = {
    tenantId: 'tenant-b',
    membershipId: 'mem-b',
    platformUserId: 'user-b',
  } as unknown as TrustedTenantContext;

  it('grounds PATIENT assistant strictly in PATIENT/SHARED knowledge with zero cost and blocks PII', async () => {
    const searchKnowledge = vi.fn().mockResolvedValue([
      {
        id: 'k-1',
        tenantId: 'tenant-a',
        audience: 'PATIENT',
        title: 'أوقات دوام العيادة',
        kind: 'FAQ',
        content: 'العيادة مفتوحة من الأحد إلى الخميس من 9 صباحاً حتى 9 مساءً.',
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    const store = {
      findAgent: vi.fn().mockResolvedValue({
        id: 'agent-patient',
        tenantId: 'tenant-a',
        assistantType: 'PATIENT',
        name: 'مساعد المريض',
        description: 'معلومات العيادة العامة',
        instructions: 'أجب من معلومات العيادة العامة فقط.',
        provider: 'ollama',
        model: 'qwen2.5:1.5b',
        status: 'ACTIVE',
        allowedTools: ['knowledge.search'],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
      searchKnowledge,
      recordAudit: vi.fn().mockResolvedValue(undefined),
    } as unknown as AiTenantStore;

    const authz = {
      getEffectivePermissionCodes: vi
        .fn()
        .mockResolvedValue(['tenant.ai.run', 'tenant.ai.assistant.patient.run']),
    };
    const config = {
      aiOpenAiEnabled: false,
      aiOpenAiApiKey: undefined,
      aiOpenAiBaseUrl: undefined,
      aiOllamaEnabled: false,
    };
    const runtime = { generate: vi.fn() };

    const service = new AiPlatformService(
      store,
      runtime as never,
      config as never,
      authz as never,
    );

    const result = await service.dryRunAgentKnowledge(
      tenantA,
      'agent-patient',
      { prompt: 'ما أوقات دوام العيادة؟' },
      'user-a',
    );

    expect(result.mode).toBe('LOCAL_KNOWLEDGE_GROUNDED');
    expect(result.externalModelCalled).toBe(false);
    expect(result.estimatedCostSar).toBe(0);
    expect(result.boundaryChecks.clinicalRecordsAccessed).toBe(false);
    expect(result.boundaryChecks.audienceScoped).toBe(true);
    expect(searchKnowledge).toHaveBeenCalledWith(tenantA, 'ما أوقات دوام العيادة؟', 4, 'PATIENT');
    expect(result.text).toContain('أوقات دوام العيادة');
    expect(runtime.generate).not.toHaveBeenCalled();

    await expect(
      service.dryRunAgentKnowledge(
        tenantA,
        'agent-patient',
        { prompt: 'مريض بريده patient@example.com' },
        'user-a',
      ),
    ).rejects.toThrow();
  });

  it('classifies Saudi Arabic and English caller intents accurately for Thanarah Calling', () => {
    expect(classifyVoiceIntent('أبغى أحجز موعد أسنان بكرة الساعة 5')).toBe('BOOKING_INTAKE');
    expect(classifyVoiceIntent('وش أوقات الدوام ووين موقعكم؟')).toBe('HOURS_LOCATION');
    expect(classifyVoiceIntent('كم أسعار تنظيف الأسنان والليزر؟')).toBe('SERVICES_PRICING');
    expect(classifyVoiceIntent('حولني للموظف لو سمحت')).toBe('HUMAN_HANDOFF');
    expect(classifyVoiceIntent('What are your clinic opening hours?')).toBe('HOURS_LOCATION');
  });

  it('isolates voice receptionist config per tenant and simulates calls at 0 SAR cost', async () => {
    const voice = new VoiceReceptionistService(undefined);
    await voice.saveConfig(
      tenantA,
      {
        enabled: true,
        displayPhoneNumber: '+966 11 555 1234',
        language: 'ar-SA',
        voiceStyle: 'SAUDI_CALM',
        greetingAr: 'حياك الله في عيادة النور.',
        greetingEn: 'Welcome to Alnoor Clinic.',
        clinicAddress: 'الرياض — حي العليا',
        servicesSummary: 'الأسنان والجلدية.',
        businessHours: {
          timezone: 'Asia/Riyadh',
          openDays: ['SUN', 'MON', 'TUE', 'WED', 'THU'],
          startTime: '10:00',
          endTime: '22:00',
          afterHoursMessage: 'العيادة مغلقة حالياً، سنتواصل معك غداً.',
        },
        allowedActions: ['CLINIC_INFO', 'HOURS_LOCATION', 'BOOKING_INTAKE', 'HUMAN_HANDOFF'],
        handoffTargetPhone: '+966 50 555 9999',
        handoffMessage: 'جاري تحويلك إلى الاستقبال.',
      },
      'user-a',
    );

    const cfgB = await voice.getConfig(tenantB);
    expect(cfgB.clinicAddress).not.toBe('الرياض — حي العليا');

    const bookingSim = await voice.simulateCall(tenantA, {
      callerUtterance: 'أبغى أحجز موعد جلدية',
      callerRef: 'synthetic-caller-1',
      simulateAfterHours: false,
    });
    expect(bookingSim.detectedIntent).toBe('BOOKING_INTAKE');
    expect(bookingSim.providerCostSar).toBe(0);
    expect(bookingSim.handoffTriggered).toBe(false);
    expect(bookingSim.transcript).toHaveLength(3);

    const afterHoursSim = await voice.simulateCall(tenantA, {
      callerUtterance: 'أبغى أحجز موعد',
      callerRef: 'synthetic-caller-2',
      simulateAfterHours: true,
    });
    expect(afterHoursSim.withinBusinessHours).toBe(false);
    expect(afterHoursSim.transcript[2].text).toContain('العيادة مغلقة حالياً');

    const handoffSim = await voice.simulateCall(tenantA, {
      callerUtterance: 'حولني لموظف الاستقبال',
      callerRef: 'synthetic-caller-3',
      simulateAfterHours: false,
    });
    expect(handoffSim.detectedIntent).toBe('HUMAN_HANDOFF');
    expect(handoffSim.handoffTriggered).toBe(true);
    expect(handoffSim.handoffTarget).toBe('+966 50 555 9999');
  });
});
