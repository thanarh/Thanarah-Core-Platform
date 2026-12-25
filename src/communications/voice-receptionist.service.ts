import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { liveCall, phone } from './voice-gateway';
import { DAY, prepareLimits, requireBudget, take } from './channel-limits';
import { MongoCommunicationsStorage } from './communications.storage';
import { createTrustedPublicClinicWebsiteContext } from '../tenant/tenant-context.contract';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ConfigService } from '../config/config.service';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import { extractPhoneMatchSuffix } from './tenant-whatsapp-baileys.service';

export const VOICE_ALLOWED_ACTIONS = [
  'CLINIC_INFO',
  'HOURS_LOCATION',
  'SERVICES_PRICING',
  'BOOKING_INTAKE',
  'HUMAN_HANDOFF',
] as const;

export type VoiceAllowedAction = (typeof VOICE_ALLOWED_ACTIONS)[number];

export const VOICE_STYLES = ['SAUDI_CALM', 'FORMAL_ARABIC', 'ENGLISH_PROFESSIONAL'] as const;

export type VoiceStyle = (typeof VOICE_STYLES)[number];

export const saveVoiceReceptionistConfigSchema = z.object({
  enabled: z.boolean(),
  displayPhoneNumber: z.string().trim().max(32).default(''),
  language: z.enum(['ar-SA', 'ar', 'en']).default('ar-SA'),
  voiceStyle: z.enum(VOICE_STYLES).default('SAUDI_CALM'),
  greetingAr: z.string().trim().min(5).max(400),
  greetingEn: z.string().trim().max(400).default(''),
  clinicAddress: z.string().trim().max(300).default(''),
  servicesSummary: z.string().trim().max(600).default(''),
  businessHours: z.object({
    timezone: z.string().trim().min(2).max(64).default('Asia/Riyadh'),
    openDays: z.array(z.string().trim().min(2).max(16)).min(1).max(7),
    startTime: z.string().regex(/^\d{2}:\d{2}$/u),
    endTime: z.string().regex(/^\d{2}:\d{2}$/u),
    afterHoursMessage: z.string().trim().min(5).max(400),
  }),
  allowedActions: z.array(z.enum(VOICE_ALLOWED_ACTIONS)).min(1).max(5),
  handoffTargetPhone: z.string().trim().max(32).default(''),
  handoffMessage: z.string().trim().min(5).max(300),
});

export type SaveVoiceReceptionistConfigInput = z.infer<typeof saveVoiceReceptionistConfigSchema>;

export const simulateVoiceCallSchema = z.object({
  callerUtterance: z.string().trim().min(2).max(500),
  callerPhone: z.string().trim().max(32).optional().default(''),
  callerRef: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._:-]{3,64}$/u)
    .default('synthetic-caller-01'),
  simulateAfterHours: z.boolean().optional().default(false),
});

export type SimulateVoiceCallInput = z.infer<typeof simulateVoiceCallSchema>;

export interface VoiceReceptionistConfig extends SaveVoiceReceptionistConfigInput {
  tenantId: string;
  providerMode: 'SIMULATOR_ONLY';
  updatedBy: string | null;
  updatedAt: string | null;
}

export type VoiceDetectedIntent =
  | 'BOOKING_INTAKE'
  | 'HOURS_LOCATION'
  | 'SERVICES_PRICING'
  | 'CLINIC_INFO'
  | 'HUMAN_HANDOFF'
  | 'OUT_OF_SCOPE';

export interface VoiceCallLogRecord {
  id: string;
  tenantId: string;
  callSid: string;
  toPhone: string;
  fromPhone: string;
  matchedCallerName: string | null;
  detectedIntent: VoiceDetectedIntent;
  handoffTriggered: boolean;
  transcript: Array<{ speaker: 'RECEPTIONIST' | 'CALLER'; text: string }>;
  createdAt: string;
}

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&apos;');
}

export interface VoiceCallSimulationResult {
  callId: string;
  tenantId: string;
  mode: 'SIMULATOR_ONLY' | 'AI_ASSISTED_SIMULATOR';
  providerCostSar: 0;
  detectedIntent: VoiceDetectedIntent;
  matchedCallerName: string | null;
  actionAllowed: boolean;
  withinBusinessHours: boolean;
  handoffTriggered: boolean;
  handoffTarget: string | null;
  transcript: Array<{ speaker: 'RECEPTIONIST' | 'CALLER'; text: string }>;
  recordedAt: string;
}

function defaultVoiceConfig(tenantId: string): VoiceReceptionistConfig {
  return {
    tenantId,
    enabled: false,
    providerMode: 'SIMULATOR_ONLY',
    displayPhoneNumber: '',
    language: 'ar-SA',
    voiceStyle: 'SAUDI_CALM',
    greetingAr: 'حياك الله في عيادتنا عبر ثنارة كولينج، كيف أقدر أخدمك اليوم؟',
    greetingEn: 'Welcome to our clinic via Thanarah Calling. How may I help you today?',
    clinicAddress: 'الرياض — طريق الملك فهد',
    servicesSummary: 'عيادة الأسنان، الجلدية، الباطنية، والفحوصات الدورية.',
    businessHours: {
      timezone: 'Asia/Riyadh',
      openDays: ['SUN', 'MON', 'TUE', 'WED', 'THU'],
      startTime: '09:00',
      endTime: '21:00',
      afterHoursMessage:
        'نعتذر منك، العيادة خارج أوقات الدوام حالياً. تم تسجيل طلبك وسيتواصل معك فريق الاستقبال في أقرب وقت عمل.',
    },
    allowedActions: [
      'CLINIC_INFO',
      'HOURS_LOCATION',
      'SERVICES_PRICING',
      'BOOKING_INTAKE',
      'HUMAN_HANDOFF',
    ],
    handoffTargetPhone: '',
    handoffMessage: 'أبشر، جاري تحويل مكالمتك الآن إلى موظف الاستقبال لمساعدتك مباشرة.',
    updatedBy: null,
    updatedAt: null,
  };
}

export function classifyVoiceIntent(utterance: string): VoiceDetectedIntent {
  const norm = utterance
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[أإآ]/gu, 'ا')
    .replace(/ة/gu, 'ه')
    .replace(/ى/gu, 'ي');

  if (
    /(موظف|بشري|انسان|حولني|تحويل|مدير|شكوى|agent|human|representative|transfer|operator)/u.test(
      norm,
    )
  ) {
    return 'HUMAN_HANDOFF';
  }
  if (
    /(احجز|حجز|موعد|مواعيد|الغي|تاجيل|اعاده جدوله|book|appointment|schedule|reschedule|cancel)/u.test(
      norm,
    )
  ) {
    return 'BOOKING_INTAKE';
  }
  if (
    /(دوام|ساعات|مفتوح|تسكرون|تفتحون|موقع|عنوان|وينكم|فرع|hours|open|close|location|address|where)/u.test(
      norm,
    )
  ) {
    return 'HOURS_LOCATION';
  }
  if (
    /(سعر|اسعار|بكم|تكلفه|خدمات|تخصص|اسنان|جلديه|ليزر|price|cost|service|specialty)/u.test(norm)
  ) {
    return 'SERVICES_PRICING';
  }
  if (/(معلومات|عياده|مرحبا|السلام|اهلا|hello|hi|info|clinic)/u.test(norm)) {
    return 'CLINIC_INFO';
  }
  return 'OUT_OF_SCOPE';
}

@Injectable()
export class VoiceReceptionistService {
  private readonly memoryConfigs = new Map<string, VoiceReceptionistConfig>();

  constructor(
    @Optional()
    @Inject(PlatformMongoClientManager)
    private readonly mongo?: PlatformMongoClientManager,
    @Optional() private readonly appConfig?: ConfigService,
    @Optional() private readonly policies?: MongoCommunicationsStorage,
  ) {}

  private async collection() {
    if (!this.mongo) return null;
    const db = await this.mongo.getDatabase();
    return db.collection<VoiceReceptionistConfig & { _id: string }>(
      'tenant_voice_receptionist_configs',
    );
  }

  async getConfig(context: TrustedTenantContext): Promise<VoiceReceptionistConfig> {
    const col = await this.collection();
    if (col) {
      const doc = await col.findOne({ _id: context.tenantId }, { projection: { _id: 0 } });
      if (doc) {
        return {
          ...defaultVoiceConfig(context.tenantId),
          ...doc,
          tenantId: context.tenantId,
          providerMode: 'SIMULATOR_ONLY',
        };
      }
      return defaultVoiceConfig(context.tenantId);
    }
    return this.memoryConfigs.get(context.tenantId) || defaultVoiceConfig(context.tenantId);
  }

  async saveConfig(
    context: TrustedTenantContext,
    input: SaveVoiceReceptionistConfigInput,
    actorUserId: string,
  ): Promise<VoiceReceptionistConfig> {
    if (!input.enabled && this.mongo) input = { ...input, displayPhoneNumber: '' };
    if (this.mongo && input.enabled) {
      const number = input.displayPhoneNumber.replace(/ /gu, '');
      const db = await this.mongo.getDatabase();
      if (
        !phone.safeParse(number).success ||
        !(await db
          .collection<{ _id: string; tenantId: string }>('platform_verified_voice_numbers')
          .findOne({ _id: number, tenantId: context.tenantId }))
      )
        throw new ForbiddenException('يلزم اعتماد الرقم الدولي للعيادة من إدارة المنصة أولًا.');
      input = { ...input, displayPhoneNumber: number };
    }
    const config: VoiceReceptionistConfig = {
      ...input,
      tenantId: context.tenantId,
      providerMode: 'SIMULATOR_ONLY',
      updatedBy: actorUserId,
      updatedAt: new Date().toISOString(),
    };
    const col = await this.collection();
    if (col) {
      await col.replaceOne({ _id: context.tenantId }, config, { upsert: true });
    } else {
      this.memoryConfigs.set(context.tenantId, config);
    }
    return config;
  }

  async simulateCall(
    context: TrustedTenantContext,
    input: SimulateVoiceCallInput,
  ): Promise<VoiceCallSimulationResult> {
    const config = await this.getConfig(context);
    return this.respond(config, input);
  }
  private async respond(
    config: VoiceReceptionistConfig,
    input: SimulateVoiceCallInput,
    live = false,
  ): Promise<VoiceCallSimulationResult> {
    const checked = simulateVoiceCallSchema.safeParse(input);
    if (!checked.success) throw new BadRequestException();
    input = checked.data;

    const detectedIntent = classifyVoiceIntent(input.callerUtterance);
    const withinBusinessHours = !input.simulateAfterHours;
    const isEnglish = !/[\u0600-\u06FF]/u.test(input.callerUtterance);

    let matchedCallerName: string | null = null;
    if (!live && input.callerPhone && this.mongo) {
      try {
        const suffix = extractPhoneMatchSuffix(input.callerPhone);
        if (suffix.length >= 7) {
          const db = await this.mongo.getDatabase();
          const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
          const pat = await db
            .collection<{ firstName?: string; preferredName?: string; lastName?: string }>(
              'patients',
            )
            .findOne({
              _tenantId: config.tenantId,
              phone: { $regex: new RegExp(`${escaped}$`, 'u') },
            });
          if (pat) {
            matchedCallerName = (pat.preferredName || pat.firstName || '').trim() || null;
          }
        }
      } catch {
        // Ignore lookup error and continue gracefully.
      }
    }

    const baseGreeting = isEnglish && config.greetingEn ? config.greetingEn : config.greetingAr;
    const greeting = matchedCallerName
      ? isEnglish
        ? `Hello ${matchedCallerName}! ${baseGreeting}`
        : `هلا ${matchedCallerName}! ${baseGreeting}`
      : baseGreeting;

    const actionAllowed =
      detectedIntent !== 'OUT_OF_SCOPE' && config.allowedActions.includes(detectedIntent);

    let reply = '';
    let handoffTriggered = false;
    let handoffTarget: string | null = null;
    let mode: 'SIMULATOR_ONLY' | 'AI_ASSISTED_SIMULATOR' = 'SIMULATOR_ONLY';

    if (!withinBusinessHours) {
      reply = config.businessHours.afterHoursMessage;
    } else if (detectedIntent === 'HUMAN_HANDOFF' || !actionAllowed) {
      handoffTriggered = config.allowedActions.includes('HUMAN_HANDOFF');
      handoffTarget =
        handoffTriggered && config.handoffTargetPhone ? config.handoffTargetPhone : null;
      reply = handoffTriggered
        ? config.handoffMessage
        : isEnglish
          ? 'This request requires direct review by clinic staff. Please contact our reception desk.'
          : 'هذا الطلب يحتاج متابعة مباشرة من فريق الاستقبال في العيادة.';
    } else if (!live && this.appConfig?.openaiApiKey && this.mongo) {
      const db = await this.mongo.getDatabase();
      await prepareLimits(db);
      await requireBudget(db, ['voice-ai', config.tenantId], 200);
      try {
        const aiRes = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${this.appConfig.openaiApiKey}`,
          },
          body: JSON.stringify({
            model: this.appConfig.openaiModel,
            messages: [
              {
                role: 'system',
                content: `أنت موظف استقبال صوتي ذكي للعيادة. أجب في جملتين قصيرتين مناسبتين لمكالمة هاتفية بلهجة سعودية لطيفة (أو بالإنجليزية إن تكلم المتصل بالإنجليزية). ${matchedCallerName ? `اسم المتصل: ${matchedCallerName}.` : ''} خدمات العيادة: ${config.servicesSummary}. العنوان: ${config.clinicAddress}. الدوام: ${config.businessHours.startTime}-${config.businessHours.endTime}.`,
              },
              { role: 'user', content: input.callerUtterance },
            ],
            max_completion_tokens: 180,
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (aiRes.ok) {
          const data = (await aiRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) {
            reply = text;
            mode = 'AI_ASSISTED_SIMULATOR';
          }
        }
      } catch {
        // Fallback to deterministic local response below.
      }
    }

    if (!reply) {
      if (detectedIntent === 'HOURS_LOCATION') {
        const days = config.businessHours.openDays.join('، ');
        reply = isEnglish
          ? `Our clinic hours are ${config.businessHours.startTime} to ${config.businessHours.endTime} (${config.businessHours.timezone}). Address: ${config.clinicAddress || 'available via reception'}.`
          : `أوقات الدوام لدينا من ${config.businessHours.startTime} حتى ${config.businessHours.endTime} (${days}). العنوان: ${config.clinicAddress || 'متاح عبر الاستقبال'}.`;
      } else if (detectedIntent === 'SERVICES_PRICING') {
        reply = isEnglish
          ? `Available clinic services: ${config.servicesSummary || 'General and specialty care'}. Exact pricing is confirmed at booking.`
          : `الخدمات المتوفرة لدينا: ${config.servicesSummary || 'العيادات التخصصية والفحوصات'}. ولتأكيد السعر أو حجز موعد يمكنني تسجيل طلبك الآن.`;
      } else if (detectedIntent === 'BOOKING_INTAKE') {
        reply = isEnglish
          ? 'I can register your appointment request right away. Please share the preferred specialty, day, and time, and our reception team will confirm.'
          : 'أبشر، يسعدني تسجيل طلب موعدك الآن. اذكر لي التخصص واليوم والوقت المناسب لك وسيؤكد فريق الاستقبال الموعد فورًا عبر النظام.';
      } else {
        reply = isEnglish
          ? `Welcome! ${config.servicesSummary || 'We are happy to help with clinic hours, services, or booking requests.'}`
          : `أهلاً بك! ${config.servicesSummary || 'يسعدني مساعدتك في أوقات الدوام أو الخدمات أو تسجيل طلب موعد.'}`;
      }
    }

    return {
      callId: randomUUID(),
      tenantId: config.tenantId,
      mode,
      providerCostSar: 0,
      detectedIntent,
      matchedCallerName,
      actionAllowed,
      withinBusinessHours,
      handoffTriggered,
      handoffTarget,
      transcript: [
        { speaker: 'RECEPTIONIST', text: greeting },
        { speaker: 'CALLER', text: input.callerUtterance },
        { speaker: 'RECEPTIONIST', text: reply },
      ],
      recordedAt: new Date().toISOString(),
    };
  }

  async listCallLogs(context: TrustedTenantContext, limit = 30): Promise<VoiceCallLogRecord[]> {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<VoiceCallLogRecord & { _id: string }>('tenant_voice_call_logs')
      .find({ tenantId: context.tenantId, expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }) => rest);
  }

  async handleLiveTelephonyCall(input: {
    toPhone: string;
    fromPhone: string;
    callSid: string;
    speechResult?: string;
    actionUrl: string;
  }): Promise<{
    replyText: string;
    handoffTriggered: boolean;
    handoffTarget: string | null;
    twiml: string;
  }> {
    const checked = liveCall.safeParse(input);
    if (!checked.success) throw new BadRequestException();
    const { callSid, toPhone } = checked.data;
    if (!this.mongo) throw new ServiceUnavailableException();
    const db = await this.mongo.getDatabase();
    // Only operators may provision this collection. Mongo enforces unique E.164 _id.
    const owner = await db
      .collection<{ _id: string; tenantId: string }>('platform_verified_voice_numbers')
      .findOne({ _id: toPhone });
    const matched =
      owner && typeof owner.tenantId === 'string'
        ? await db
            .collection<VoiceReceptionistConfig & { _id: string }>(
              'tenant_voice_receptionist_configs',
            )
            .findOne({
              _id: owner.tenantId,
              tenantId: owner.tenantId,
              enabled: true,
              displayPhoneNumber: toPhone,
            })
        : null;

    if (!matched) {
      const msg = 'عذرًا، هذا الرقم غير مفعّل للاستقبال الصوتي في عيادات ثنارة حاليًا.';
      return {
        replyText: msg,
        handoffTriggered: false,
        handoffTarget: null,
        twiml: `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="ar-SA">${escapeXml(msg)}</Say><Hangup/></Response>`,
      };
    }

    const tenantId = matched._id;
    await prepareLimits(db);
    await requireBudget(db, ['voice', tenantId], 500);
    if (
      !(await take(
        db,
        ['voice-event', tenantId, callSid, input.speechResult ?? ''],
        1,
        DAY,
        undefined,
        true,
      ))
    ) {
      const lang = matched.language === 'en' ? 'en-US' : 'ar-SA';
      const replyText =
        lang === 'en-US'
          ? 'Please rephrase your request or ask for reception.'
          : 'فضلاً وضّح طلبك بصيغة أخرى أو اطلب التحويل لموظف الاستقبال.';
      return {
        replyText,
        handoffTriggered: false,
        handoffTarget: null,
        twiml: `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" language="${lang}" speechTimeout="auto" action="${escapeXml(input.actionUrl)}" method="POST"><Say language="${lang}">${escapeXml(replyText)}</Say></Gather></Response>`,
      };
    }
    const utterance = (input.speechResult || '').trim();
    const lang = matched.language === 'en' ? 'en-US' : 'ar-SA';

    if (!utterance) {
      const greeting =
        lang === 'en-US' ? matched.greetingEn || matched.greetingAr : matched.greetingAr;

      const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" language="${lang}" speechTimeout="auto" action="${escapeXml(input.actionUrl)}" method="POST"><Say language="${lang}">${escapeXml(greeting)}</Say></Gather><Say language="${lang}">${escapeXml('لم أسمع ردك، يسعدنا تواصلك معنا في أي وقت.')}</Say></Response>`;
      return {
        replyText: greeting,
        handoffTriggered: false,
        handoffTarget: null,
        twiml,
      };
    }

    const policyContext = createTrustedPublicClinicWebsiteContext(tenantId, 'voice');
    const retentionDays = (await this.policies?.getPolicy(policyContext).catch(() => null))
      ?.retentionDays;
    const sim = await this.respond(
      matched,
      {
        callerUtterance: utterance,
        callerPhone: '',
        callerRef: callSid.slice(0, 64),
        simulateAfterHours: false,
      },
      true,
    );

    const replyText = sim.transcript[sim.transcript.length - 1]?.text || matched.greetingAr;
    if (retentionDays && retentionDays > 0) {
      const logRecord: VoiceCallLogRecord & { _id: string; expiresAt: Date } = {
        expiresAt: new Date(Date.now() + retentionDays * DAY),
        _id: randomUUID(),
        id: sim.callId,
        tenantId,
        callSid,
        toPhone: input.toPhone,
        fromPhone: input.fromPhone,
        matchedCallerName: sim.matchedCallerName,
        detectedIntent: sim.detectedIntent,
        handoffTriggered: sim.handoffTriggered,
        transcript: sim.transcript,
        createdAt: new Date().toISOString(),
      };
      const logs = db.collection<typeof logRecord>('tenant_voice_call_logs');
      await logs.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await logs.createIndex({ tenantId: 1, createdAt: -1 });
      await logs.insertOne(logRecord);
    }

    const twiml =
      sim.handoffTriggered && sim.handoffTarget
        ? `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="${lang}">${escapeXml(replyText)}</Say><Dial>${escapeXml(sim.handoffTarget)}</Dial></Response>`
        : `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="speech" language="${lang}" speechTimeout="auto" action="${escapeXml(input.actionUrl)}" method="POST"><Say language="${lang}">${escapeXml(replyText)}</Say></Gather></Response>`;

    return {
      replyText,
      handoffTriggered: sim.handoffTriggered,
      handoffTarget: sim.handoffTarget,
      twiml,
    };
  }
}
