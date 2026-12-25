import { SocketWorker } from '../platform-whatsapp/socket-worker';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { ClinicWebsiteService } from '../tenant/clinic-website.service';
import { DAY, HOUR, prepareLimits, take, requireBudget, duplicate } from './channel-limits';
import * as QRCode from 'qrcode';
import { z } from 'zod';
import { ConfigService } from '../config/config.service';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import type {
  BaileysBufferJson,
  BaileysProto,
} from '../platform-whatsapp/platform-whatsapp-baileys.auth-store';
import type { Collection, Db } from 'mongodb';

export const TENANT_WA_AUTH_COLLECTION = 'tenant_whatsapp_baileys_auth';
export const TENANT_WA_CONFIG_COLLECTION = 'tenant_whatsapp_baileys_configs';
export const TENANT_WA_CONVERSATIONS_COLLECTION = 'tenant_whatsapp_baileys_conversations';

export type TenantWhatsAppState =
  'DISABLED' | 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED';

export const saveTenantWhatsAppConfigSchema = z.object({
  enabled: z.boolean(),
  autoReplyEnabled: z.boolean().default(true),
  bookingAutoCreate: z.boolean().default(true),
  clinicDisplayName: z.string().trim().max(160).default(''),
  clinicSpecialty: z.string().trim().max(240).default(''),
  welcomeGreeting: z.string().trim().max(400).default(''),
});

export type SaveTenantWhatsAppConfigInput = z.infer<typeof saveTenantWhatsAppConfigSchema>;

export const testIncomingWhatsAppSchema = z.object({
  phone: z.string().trim().min(7).max(32).optional(),
  message: z.string().trim().min(1).max(1000),
});

export type TestIncomingWhatsAppInput = z.infer<typeof testIncomingWhatsAppSchema>;

export const sendTenantWhatsAppSchema = z.object({
  phone: z.string().trim().min(7).max(32),
  message: z.string().trim().min(1).max(2000),
});

export type SendTenantWhatsAppInput = z.infer<typeof sendTenantWhatsAppSchema>;

export interface TenantWhatsAppStatus {
  tenantId: string;
  enabled: boolean;
  autoReplyEnabled: boolean;
  bookingAutoCreate: boolean;
  clinicDisplayName: string;
  clinicSpecialty: string;
  welcomeGreeting: string;
  state: TenantWhatsAppState;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  lastError: string | null;
  aiEnabled: boolean;
  aiModel: string;
  updatedAt: string | null;
}

export interface TenantWhatsAppMessageItem {
  role: 'user' | 'assistant' | 'staff';
  text: string;
  at: string;
}

export interface TenantWhatsAppConversation {
  id: string;
  tenantId: string;
  phoneSuffix: string;
  phoneDisplay: string;
  remoteJid: string;
  patientId: string | null;
  patientName: string | null;
  patientNumber: string | null;
  messages: TenantWhatsAppMessageItem[];
  lastBookingId: string | null;
  updatedAt: string;
}

interface TenantWhatsAppAuthDoc {
  _id: string;
  tenantId: string;
  payload: string;
  updatedAt: Date;
}

interface TenantWhatsAppConfigDoc {
  _id: string;
  tenantId: string;
  enabled: boolean;
  autoReplyEnabled: boolean;
  bookingAutoCreate: boolean;
  clinicDisplayName: string;
  clinicSpecialty: string;
  welcomeGreeting: string;
  updatedBy: string | null;
  updatedAt: Date;
}

interface TenantWhatsAppConversationDoc {
  _id: string;
  tenantId: string;
  phoneSuffix: string;
  phoneDisplay: string;
  remoteJid: string;
  patientId: string | null;
  patientName: string | null;
  patientNumber: string | null;
  messages: TenantWhatsAppMessageItem[];
  lastBookingId: string | null;
  updatedAt: Date;
}

interface BaileysSocket {
  user?: { id?: string };
  ev: {
    on: (event: string, listener: (...args: unknown[]) => void) => void;
    removeAllListeners?: (event?: string) => void;
  };
  sendMessage: (jid: string, content: { text: string }) => Promise<unknown>;
  logout: () => Promise<void>;
  end: (error?: Error) => void;
}

interface BaileysModule {
  default?: (config: Record<string, unknown>) => BaileysSocket;
  makeWASocket?: (config: Record<string, unknown>) => BaileysSocket;
  DisconnectReason: { loggedOut: number };
  BufferJSON: BaileysBufferJson;
  initAuthCreds: () => Record<string, unknown>;
  fetchLatestBaileysVersion: () => Promise<{ version: [number, number, number] }>;
  proto: BaileysProto;
}

interface TenantSessionRuntime {
  tenantId: string;
  socket: BaileysSocket | null;
  state: TenantWhatsAppState;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  lastError: string | null;
  reconnectTimer: NodeJS.Timeout | null;
  reconnectAttempt: number;
  connecting: boolean;
}

export interface PatientLookupResult {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  patientNumber: string | null;
  phone: string | null;
  email: string | null;
}

interface ParsedAiAction {
  reply: string;
  booking?: {
    confirmed: boolean;
    date?: string;
    time?: string;
    doctorName?: string;
    serviceName?: string;
    visitorName?: string;
    notes?: string;
  };
}

interface SilentLogger {
  level: string;
  trace: () => void;
  debug: () => void;
  info: () => void;
  warn: () => void;
  error: () => void;
  fatal: () => void;
  child: () => SilentLogger;
}

function createSilentLogger(): SilentLogger {
  const noop = () => undefined;
  const logger: SilentLogger = {
    level: 'silent',
    trace: noop,
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
    fatal: noop,
    child: () => logger,
  };
  return logger;
}

export function normalizeArabicDigits(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - '٠'.charCodeAt(0)))
    .replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - '۰'.charCodeAt(0)));
}

export function extractPhoneDigits(raw: string): string {
  const cleaned = normalizeArabicDigits(raw).split('@')[0]?.split(':')[0] ?? '';
  return cleaned.replace(/\D/gu, '');
}

export function extractPhoneMatchSuffix(raw: string): string {
  const digits = extractPhoneDigits(raw);
  if (digits.length >= 9) return digits.slice(-9);
  return digits;
}

function formatDisplayPhone(raw: string): string {
  const digits = extractPhoneDigits(raw);
  if (!digits) return raw;
  if (digits.startsWith('05') && digits.length === 10) return `+966${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `+966${digits}`;
  if (digits.startsWith('966')) return `+${digits}`;
  return `+${digits}`;
}

function normalizePhoneToJid(phone: string): string {
  const digits = extractPhoneDigits(phone);
  if (digits.length === 9 && digits.startsWith('5')) return `966${digits}@s.whatsapp.net`;
  if (digits.length === 10 && digits.startsWith('05'))
    return `966${digits.slice(1)}@s.whatsapp.net`;
  if (digits.length < 8 || digits.length > 15) {
    throw new Error('رقم الجوال غير صالح.');
  }
  return `${digits}@s.whatsapp.net`;
}

function formatJidPhone(jid: string | undefined): string | null {
  if (!jid) return null;
  const digits = extractPhoneDigits(jid);
  return digits.length >= 8 ? `+${digits}` : null;
}

function extractIncomingText(msg: Record<string, unknown>): string {
  const message = msg.message as Record<string, unknown> | undefined;
  if (!message) return '';
  if (typeof message.conversation === 'string') return message.conversation.trim();
  const extended = message.extendedTextMessage as { text?: string } | undefined;
  if (typeof extended?.text === 'string') return extended.text.trim();
  const image = message.imageMessage as { caption?: string } | undefined;
  if (typeof image?.caption === 'string') return image.caption.trim();
  const buttons = message.buttonsResponseMessage as { selectedDisplayText?: string } | undefined;
  if (typeof buttons?.selectedDisplayText === 'string') return buttons.selectedDisplayText.trim();
  return '';
}

async function useTenantMongoAuthState(
  db: Db,
  tenantId: string,
  bufferJson: BaileysBufferJson,
  initAuthCreds: () => Record<string, unknown>,
  proto: BaileysProto,
  writable: () => boolean = () => true,
) {
  const col: Collection<TenantWhatsAppAuthDoc> =
    db.collection<TenantWhatsAppAuthDoc>(TENANT_WA_AUTH_COLLECTION);
  const keyPrefix = `${tenantId}:`;

  const readData = async (id: string): Promise<unknown> => {
    const doc = await col.findOne({ _id: `${keyPrefix}${id}` });
    if (!doc || typeof doc.payload !== 'string') return null;
    try {
      return JSON.parse(doc.payload, bufferJson.reviver);
    } catch {
      return null;
    }
  };

  const writeData = async (id: string, data: unknown): Promise<void> => {
    if (!writable()) throw new Error('Inactive WhatsApp socket');
    const payload = JSON.stringify(data, bufferJson.replacer);
    await col.updateOne(
      { _id: `${keyPrefix}${id}` },
      { $set: { tenantId, payload, updatedAt: new Date() } },
      { upsert: true },
    );
  };

  const removeData = async (id: string): Promise<void> => {
    if (!writable()) throw new Error('Inactive WhatsApp socket');
    await col.deleteOne({ _id: `${keyPrefix}${id}` });
  };

  const creds = ((await readData('creds')) as Record<string, unknown> | null) ?? initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type: string, ids: string[]): Promise<Record<string, unknown>> => {
          const result: Record<string, unknown> = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`key:${type}:${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              result[id] = value;
            }),
          );
          return result;
        },
        set: async (data: Record<string, Record<string, unknown>>): Promise<void> => {
          const ops: Promise<void>[] = [];
          for (const category of Object.keys(data)) {
            const entries = data[category];
            if (!entries) continue;
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              const keyId = `key:${category}:${id}`;
              ops.push(value ? writeData(keyId, value) : removeData(keyId));
            }
          }
          await Promise.all(ops);
        },
      },
    },
    saveCreds: async (): Promise<void> => {
      await writeData('creds', creds);
    },
  };
}

const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<unknown>;

@Injectable()
export class TenantWhatsAppBaileysService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TenantWhatsAppBaileysService.name);
  private readonly sessions = new Map<string, TenantSessionRuntime>();
  private destroyed = false;
  private readonly inbound = new Map<string, number>();

  constructor(
    private readonly mongo: PlatformMongoClientManager,
    private readonly config: ConfigService,
    private readonly websites: ClinicWebsiteService,
  ) {}

  private worker?: SocketWorker;
  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return;
    this.worker = new SocketWorker(
      this.mongo,
      'tenant',
      this.config?.jwtAccessSecret ?? '',
      async () => {
        const db = await this.mongo.getDatabase();
        const enabled = await db
          .collection<TenantWhatsAppConfigDoc>(TENANT_WA_CONFIG_COLLECTION)
          .find({ enabled: true })
          .toArray();
        for (const cfg of enabled)
          void this.startConnection(cfg.tenantId).catch(() => this.scheduleReconnect(cfg.tenantId));
      },
      () => {
        for (const runtime of this.sessions.values()) {
          this.clearReconnectTimer(runtime);
          this.closeSocket(runtime);
        }
        this.sessions.clear();
      },
      new Map<string, (...args: never[]) => Promise<unknown>>([
        ['getStatus', this.getStatus.bind(this)],
        ['saveConfig', this.saveConfig.bind(this)],
        ['reconnect', this.reconnect.bind(this)],
        ['logout', this.logout.bind(this)],
        ['sendManualMessage', this.sendManualMessage.bind(this)],
      ]),
    );
    await this.worker.start();
  }
  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    this.worker?.stop();
  }

  private getOrCreateRuntime(tenantId: string): TenantSessionRuntime {
    let runtime = this.sessions.get(tenantId);
    if (!runtime) {
      runtime = {
        tenantId,
        socket: null,
        state: 'DISABLED',
        qrDataUrl: null,
        connectedPhone: null,
        lastError: null,
        reconnectTimer: null,
        reconnectAttempt: 0,
        connecting: false,
      };
      this.sessions.set(tenantId, runtime);
    }
    return runtime;
  }

  private async readConfig(tenantId: string): Promise<TenantWhatsAppConfigDoc> {
    const db = await this.mongo.getDatabase();
    const doc = await db
      .collection<TenantWhatsAppConfigDoc>(TENANT_WA_CONFIG_COLLECTION)
      .findOne({ _id: tenantId });
    if (doc) return doc;
    return {
      _id: tenantId,
      tenantId,
      enabled: false,
      autoReplyEnabled: true,
      bookingAutoCreate: true,
      clinicDisplayName: '',
      clinicSpecialty: '',
      welcomeGreeting: '',
      updatedBy: null,
      updatedAt: new Date(0),
    };
  }

  async getStatus(context: TrustedTenantContext): Promise<TenantWhatsAppStatus> {
    if (this.worker && !this.worker.active) return this.worker.request('getStatus', context);
    const cfg = await this.readConfig(context.tenantId);
    const runtime = this.getOrCreateRuntime(context.tenantId);
    if (!cfg.enabled) {
      runtime.state = 'DISABLED';
      runtime.qrDataUrl = null;
    }
    return this.buildStatusSnapshot(cfg, runtime);
  }

  async saveConfig(
    context: TrustedTenantContext,
    input: SaveTenantWhatsAppConfigInput,
    actorUserId: string,
  ): Promise<TenantWhatsAppStatus> {
    if (this.worker && !this.worker.active)
      return this.worker.request('saveConfig', context, input, actorUserId);
    const now = new Date();
    const db = await this.mongo.getDatabase();
    const doc: TenantWhatsAppConfigDoc = {
      _id: context.tenantId,
      tenantId: context.tenantId,
      enabled: input.enabled,
      autoReplyEnabled: input.autoReplyEnabled,
      bookingAutoCreate: input.bookingAutoCreate,
      clinicDisplayName: input.clinicDisplayName,
      clinicSpecialty: input.clinicSpecialty,
      welcomeGreeting: input.welcomeGreeting,
      updatedBy: actorUserId,
      updatedAt: now,
    };
    await db
      .collection<TenantWhatsAppConfigDoc>(TENANT_WA_CONFIG_COLLECTION)
      .replaceOne({ _id: context.tenantId }, doc, { upsert: true });

    const runtime = this.getOrCreateRuntime(context.tenantId);
    runtime.lastError = null;
    runtime.reconnectAttempt = 0;

    if (input.enabled) {
      if (runtime.state !== 'CONNECTED' && runtime.state !== 'QR_READY') {
        await this.startConnection(context.tenantId);
      }
    } else {
      this.clearReconnectTimer(runtime);
      this.closeSocket(runtime);
      runtime.qrDataUrl = null;
      runtime.connectedPhone = null;
      runtime.state = 'DISABLED';
    }

    return this.buildStatusSnapshot(doc, runtime);
  }

  async reconnect(
    context: TrustedTenantContext,
    actorUserId: string,
  ): Promise<TenantWhatsAppStatus> {
    if (this.worker && !this.worker.active)
      return this.worker.request('reconnect', context, actorUserId);
    const cfg = await this.readConfig(context.tenantId);
    if (!cfg.enabled) {
      return this.saveConfig(
        context,
        {
          enabled: true,
          autoReplyEnabled: cfg.autoReplyEnabled,
          bookingAutoCreate: cfg.bookingAutoCreate,
          clinicDisplayName: cfg.clinicDisplayName,
          clinicSpecialty: cfg.clinicSpecialty,
          welcomeGreeting: cfg.welcomeGreeting,
        },
        actorUserId,
      );
    }
    const runtime = this.getOrCreateRuntime(context.tenantId);
    this.clearReconnectTimer(runtime);
    this.closeSocket(runtime);
    runtime.qrDataUrl = null;
    runtime.lastError = null;
    runtime.reconnectAttempt = 0;
    await this.startConnection(context.tenantId);
    return this.buildStatusSnapshot(cfg, runtime);
  }

  async logout(context: TrustedTenantContext, actorUserId: string): Promise<TenantWhatsAppStatus> {
    if (this.worker && !this.worker.active)
      return this.worker.request('logout', context, actorUserId);
    const runtime = this.getOrCreateRuntime(context.tenantId);
    this.clearReconnectTimer(runtime);
    const active = runtime.socket;
    runtime.socket = null;
    if (active) {
      try {
        await active.logout();
      } catch {
        // Ignore remote logout errors; local tenant session is still cleared.
      }
      try {
        active.end();
      } catch {
        // Ignore teardown errors.
      }
    }
    const db = await this.mongo.getDatabase();
    await db
      .collection<TenantWhatsAppAuthDoc>(TENANT_WA_AUTH_COLLECTION)
      .deleteMany({ tenantId: context.tenantId });

    runtime.qrDataUrl = null;
    runtime.connectedPhone = null;
    runtime.lastError = null;
    runtime.reconnectAttempt = 0;

    const cfg = await this.readConfig(context.tenantId);
    cfg.updatedBy = actorUserId;
    cfg.updatedAt = new Date();
    await db
      .collection<TenantWhatsAppConfigDoc>(TENANT_WA_CONFIG_COLLECTION)
      .replaceOne({ _id: context.tenantId }, cfg, { upsert: true });

    if (cfg.enabled) {
      runtime.state = 'DISCONNECTED';
      await this.startConnection(context.tenantId);
    } else {
      runtime.state = 'DISABLED';
    }
    return this.buildStatusSnapshot(cfg, runtime);
  }

  async listConversations(
    context: TrustedTenantContext,
    limit = 30,
  ): Promise<TenantWhatsAppConversation[]> {
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<TenantWhatsAppConversationDoc>(TENANT_WA_CONVERSATIONS_COLLECTION)
      .find({ tenantId: context.tenantId })
      .sort({ updatedAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .toArray();
    return docs.map((doc) => ({
      id: doc._id,
      tenantId: doc.tenantId,
      phoneSuffix: doc.phoneSuffix,
      phoneDisplay: doc.phoneDisplay,
      remoteJid: doc.remoteJid,
      patientId: doc.patientId,
      patientName: doc.patientName,
      patientNumber: doc.patientNumber,
      messages: doc.messages.slice(-20),
      lastBookingId: doc.lastBookingId ?? null,
      updatedAt: doc.updatedAt.toISOString(),
    }));
  }

  private async conversationId(db: Db, tenantId: string, phone: string, suffix: string) {
    // Keep a legacy thread only if the full stored number matches the sender.
    const legacy = `${tenantId}:${suffix}`;
    const existing = await db
      .collection<TenantWhatsAppConversationDoc>(TENANT_WA_CONVERSATIONS_COLLECTION)
      .findOne({ _id: legacy, tenantId, phoneDisplay: phone }, { projection: { _id: 1 } });
    return existing ? legacy : `${tenantId}:${phone}`;
  }

  async sendManualMessage(
    context: TrustedTenantContext,
    input: SendTenantWhatsAppInput,
  ): Promise<{ sent: boolean; phoneDisplay: string }> {
    if (this.worker && !this.worker.active)
      return this.worker.request('sendManualMessage', context, input);
    const runtime = this.getOrCreateRuntime(context.tenantId);
    if (runtime.state !== 'CONNECTED' || !runtime.socket) {
      throw new Error('واتساب العيادة غير متصل حاليًا. امسح رمز QR أولًا.');
    }
    const jid = normalizePhoneToJid(input.phone);
    await runtime.socket.sendMessage(jid, { text: input.message });
    const phoneSuffix = extractPhoneMatchSuffix(input.phone);
    const phoneDisplay = formatDisplayPhone(input.phone);
    const db = await this.mongo.getDatabase();
    const now = new Date();
    const convId = await this.conversationId(db, context.tenantId, phoneDisplay, phoneSuffix);
    await db
      .collection<TenantWhatsAppConversationDoc>(TENANT_WA_CONVERSATIONS_COLLECTION)
      .updateOne(
        { _id: convId },
        {
          $setOnInsert: {
            tenantId: context.tenantId,
            phoneSuffix,
            phoneDisplay,
            remoteJid: jid,
            patientId: null,
            patientName: null,
            patientNumber: null,
            lastBookingId: null,
          },
          $push: {
            messages: {
              $each: [{ role: 'staff', text: input.message, at: now.toISOString() }],
              $slice: -30,
            },
          },
          $set: { updatedAt: now },
        },
        { upsert: true },
      );
    return { sent: true, phoneDisplay };
  }

  simulateIncomingMessage(userMessage: string) {
    const { reply } = this.localFallbackReply({
      clinicName: 'عيادة تجريبية', clinicSpecialty: 'طب عام', patient: null, userMessage,
    });
    return {
      reply, matchedPatient: null, bookingCreated: null, aiPowered: false,
      model: 'local-simulation', deliveredViaWhatsApp: false,
    };
  }

  async processIncomingMessage(
    tenantId: string,
    rawPhoneOrJid: string,
    messageText: string,
    options: { sendViaSocket: boolean },
  ): Promise<{
    reply: string;
    matchedPatient: PatientLookupResult | null;
    bookingCreated: {
      kind: 'APPOINTMENT' | 'BOOKING_REQUEST';
      id: string;
      summary: string;
    } | null;
    aiPowered: boolean;
    model: string;
    deliveredViaWhatsApp: boolean;
  }> {
    if (!messageText.trim() || messageText.length > 1000 || rawPhoneOrJid.length > 64)
      throw new BadRequestException();
    const db = await this.mongo.getDatabase();
    await prepareLimits(db);
    const phoneSuffix = extractPhoneMatchSuffix(rawPhoneOrJid);
    await requireBudget(db, ['wa-sender', tenantId, formatDisplayPhone(rawPhoneOrJid)], 12, HOUR);
    await requireBudget(db, ['wa-tenant', tenantId], 60, 60000);
    await requireBudget(db, ['wa-ai', tenantId], 300);
    const phoneDisplay = formatDisplayPhone(rawPhoneOrJid);
    const remoteJid = rawPhoneOrJid.includes('@')
      ? rawPhoneOrJid
      : normalizePhoneToJid(rawPhoneOrJid);
    const convId = await this.conversationId(db, tenantId, phoneDisplay, phoneSuffix);

    const [
      waConfig,
      tenantDoc,
      websiteDoc,
      voiceDoc,
      patient,
      catalog,
      knowledgeDocs,
      existingConv,
    ] = await Promise.all([
      this.readConfig(tenantId),
      db
        .collection<{ _id: string; displayName?: string; legalName?: string }>('tenants')
        .findOne({ _id: tenantId }),
      db
        .collection<{
          tenantId?: string;
          _id?: string;
          published?: {
            clinicName?: string;
            tagline?: string;
            address?: string;
            services?: Array<{ name?: string; title?: string }>;
          };
          draft?: {
            clinicName?: string;
            tagline?: string;
            address?: string;
            services?: Array<{ name?: string; title?: string }>;
          };
        }>('clinic_website_sites')
        .findOne({ $or: [{ tenantId }, { _id: tenantId }] }),
      db
        .collection<{
          _id: string;
          clinicAddress?: string;
          servicesSummary?: string;
          businessHours?: { openDays?: string[]; startTime?: string; endTime?: string };
        }>('tenant_voice_receptionist_configs')
        .findOne({ _id: tenantId }),
      this.findPatientByPhone(db, tenantId, phoneSuffix),
      this.websites.whatsAppCatalog(tenantId).catch(() => ({ doctorNames: [], serviceNames: [] })),
      db
        .collection<{ title?: string; content?: string; status?: string }>('tenant_ai_knowledge')
        .find({ tenantId, status: 'ACTIVE' })
        .limit(8)
        .toArray(),
      db
        .collection<TenantWhatsAppConversationDoc>(TENANT_WA_CONVERSATIONS_COLLECTION)
        .findOne({ _id: convId }),
    ]);

    const upcomingAppointments = patient
      ? await db
          .collection<{
            _id: string;
            startsAt: Date | string;
            endsAt: Date | string;
            status: string;
            reason?: string;
          }>('appointments')
          .find({
            _tenantId: tenantId,
            patientId: patient.id,
            status: { $in: ['SCHEDULED', 'CONFIRMED'] },
          })
          .sort({ startsAt: 1 })
          .limit(3)
          .toArray()
      : [];

    const siteData = websiteDoc?.published ?? websiteDoc?.draft;
    const clinicName =
      waConfig.clinicDisplayName ||
      siteData?.clinicName ||
      tenantDoc?.displayName ||
      tenantDoc?.legalName ||
      'عيادة ثنارة';
    const clinicSpecialty =
      waConfig.clinicSpecialty ||
      siteData?.tagline ||
      voiceDoc?.servicesSummary ||
      'عيادة طبية متكاملة';
    const clinicAddress = siteData?.address || voiceDoc?.clinicAddress || 'الرياض';
    const businessHoursText = voiceDoc?.businessHours
      ? `${voiceDoc.businessHours.startTime || '09:00'} - ${voiceDoc.businessHours.endTime || '21:00'}`
      : '09:00 - 21:00 (الأحد إلى الخميس)';

    const history = (existingConv?.messages ?? []).slice(-10);
    const aiResult = await this.generateConciergeReply({
      clinicName,
      clinicSpecialty,
      clinicAddress,
      businessHoursText,
      welcomeGreeting: waConfig.welcomeGreeting,
      ...catalog,
      knowledgeSnippets: knowledgeDocs
        .map((k) => `${k.title || ''}: ${(k.content || '').slice(0, 260)}`.trim())
        .filter(Boolean),
      patient,
      upcomingAppointments: upcomingAppointments.map((a) => ({
        startsAt: a.startsAt instanceof Date ? a.startsAt.toISOString() : String(a.startsAt),
        status: a.status,
        reason: a.reason || '',
      })),
      history,
      userMessage: messageText,
    });

    let finalReply = aiResult.parsed.reply;
    let bookingCreated: {
      kind: 'APPOINTMENT' | 'BOOKING_REQUEST';
      id: string;
      summary: string;
    } | null = null;

    if (aiResult.parsed.booking?.confirmed) {
      finalReply = 'لم يتم حجز موعد. يرجى التواصل مع الاستقبال لمراجعة الوقت وتأكيد التوافر.';
      const parsed = z
        .object({
          confirmed: z.literal(true),
          date: z.string().date(),
          time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u),
          doctorName: z.string().max(120).optional(),
          serviceName: z.string().max(120).optional(),
          visitorName: z.string().max(100).optional(),
        })
        .safeParse(aiResult.parsed.booking);
      if (
        this.worker?.active &&
        waConfig.bookingAutoCreate &&
        options.sendViaSocket &&
        parsed.success &&
        /^\+[1-9]\d{7,14}$/u.test(phoneDisplay)
      ) {
        try {
          const request = await this.websites.requestWhatsAppSlot(tenantId, {
            ...parsed.data,
            phone: phoneDisplay,
            fullName: patient?.fullName || parsed.data.visitorName || 'عميل واتساب',
          });
          if (request && 'needsDoctor' in request) {
            finalReply = 'من الطبيب الذي تود الحجز معه؟ يرجى تحديد اسمه الكامل حتى نراجع التوافر.';
          } else if (request) {
            finalReply = `تم تسجيل طلبك ليوم ${parsed.data.date} الساعة ${parsed.data.time}. الموعد غير مؤكد حتى يراجعه موظف الاستقبال.`;
            bookingCreated = {
              kind: 'BOOKING_REQUEST',
              id: request.reference,
              summary: finalReply,
            };
          }
        } catch (error) {
          if (duplicate(error)) finalReply = 'لديك طلب مفتوح بالفعل. يرجى انتظار تأكيد الاستقبال.';
          else this.logger.warn('WhatsApp slot unavailable or intake rejected');
        }
      }
    }

    const now = new Date();
    const newEntries: TenantWhatsAppMessageItem[] = [
      { role: 'user', text: messageText, at: now.toISOString() },
      { role: 'assistant', text: finalReply, at: new Date(now.getTime() + 1).toISOString() },
    ];

    await db
      .collection<TenantWhatsAppConversationDoc>(TENANT_WA_CONVERSATIONS_COLLECTION)
      .updateOne(
        { _id: convId },
        {
          $set: {
            tenantId,
            phoneSuffix,
            phoneDisplay,
            remoteJid,
            patientId: patient?.id ?? null,
            patientName: patient?.fullName ?? null,
            patientNumber: patient?.patientNumber ?? null,
            ...(bookingCreated ? { lastBookingId: bookingCreated.id } : {}),
            updatedAt: now,
          },
          $push: {
            messages: {
              $each: newEntries,
              $slice: -30,
            },
          },
        },
        { upsert: true },
      );

    let deliveredViaWhatsApp = false;
    if (options.sendViaSocket) {
      const runtime = this.sessions.get(tenantId);
      if (this.worker?.active && runtime?.state === 'CONNECTED' && runtime.socket) {
        try {
          await runtime.socket.sendMessage(remoteJid, { text: finalReply });
          deliveredViaWhatsApp = true;
        } catch (err: unknown) {
          this.logger.warn(
            `Failed to send WhatsApp auto-reply for tenant ${tenantId}: ${err instanceof Error ? err.message : 'unknown'}`,
          );
        }
      }
    }

    return {
      reply: finalReply,
      matchedPatient: patient,
      bookingCreated,
      aiPowered: aiResult.aiPowered,
      model: aiResult.model,
      deliveredViaWhatsApp,
    };
  }

  async findPatientByPhone(
    db: Db,
    tenantId: string,
    phoneSuffix: string,
  ): Promise<PatientLookupResult | null> {
    if (!phoneSuffix || phoneSuffix.length < 7) return null;
    const escaped = phoneSuffix.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const regex = new RegExp(`${escaped}$`, 'u');
    const doc = await db
      .collection<{
        _id: string;
        firstName?: string;
        middleName?: string;
        lastName?: string;
        preferredName?: string;
        patientNumber?: string;
        phone?: string;
        email?: string;
        status?: string;
      }>('patients')
      .findOne({
        _tenantId: tenantId,
        phone: { $regex: regex },
      });
    if (!doc) return null;
    const firstName = (doc.preferredName || doc.firstName || '').trim();
    const lastName = (doc.lastName || '').trim();
    const fullName = [doc.firstName, doc.middleName, doc.lastName].filter(Boolean).join(' ').trim();
    return {
      id: String(doc._id),
      firstName: firstName || fullName,
      lastName,
      fullName: fullName || firstName || 'عميلنا الكريم',
      patientNumber: doc.patientNumber ?? null,
      phone: doc.phone ?? null,
      email: doc.email ?? null,
    };
  }

  private async generateConciergeReply(input: {
    clinicName: string;
    clinicSpecialty: string;
    clinicAddress: string;
    businessHoursText: string;
    welcomeGreeting: string;
    doctorNames: string[];
    serviceNames: string[];
    knowledgeSnippets: string[];
    patient: PatientLookupResult | null;
    upcomingAppointments: Array<{ startsAt: string; status: string; reason: string }>;
    history: TenantWhatsAppMessageItem[];
    userMessage: string;
  }): Promise<{ parsed: ParsedAiAction; aiPowered: boolean; model: string }> {
    const apiKey = this.config.openaiApiKey;
    const model = this.config.openaiModel;
    const nowRiyadh = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());

    if (!apiKey) {
      return {
        parsed: this.localFallbackReply(input),
        aiPowered: false,
        model: 'local-fallback',
      };
    }

    const systemPrompt = [
      `أنت موظف استقبال ومساعد ذكي رسمي لـ «${input.clinicName}» (${input.clinicSpecialty}) عبر واتساب.`,
      `تحدّث بلهجة سعودية لطيفة ومختصرة وواضحة إذا كتب العميل بالعربية، أو بالإنجليزية إذا كتب بالإنجليزية.`,
      `الوقت والتاريخ الحالي في الرياض: ${nowRiyadh}.`,
      `معلومات العيادة: العنوان: ${input.clinicAddress} | أوقات الدوام: ${input.businessHoursText} | الأطباء المتاحون: ${input.doctorNames.join('، ') || 'أطباء العيادة'}.`,
      `خدمات الدليل: ${input.serviceNames.join('، ')}. استخدم الأسماء كما هي من الدليل في doctorName و serviceName. إذا تعدد الأطباء ولم يتضح الطبيب فاسأل العميل عن اسمه. احتفظ بوصف الخدمة عند عدم وجود تطابق.`,
      input.welcomeGreeting ? `رسالة ترحيب العيادة: ${input.welcomeGreeting}` : '',
      input.knowledgeSnippets.length
        ? `قاعدة المعرفة المعتمدة للعيادة:\n${input.knowledgeSnippets.join('\n')}`
        : '',
      input.patient
        ? `بيانات العميل المتصل (تم التعرف عليه تلقائيًا من رقم جواله في سجلات العيادة): الاسم الأول: ${input.patient.firstName} | الاسم الكامل: ${input.patient.fullName} | رقم الملف: ${input.patient.patientNumber || 'مسجّل'}. رحّب به باسمه الأول بشكل طبيعي مثل «هلا ${input.patient.firstName}!».`
        : `العميل غير مسجل بعد في قاعدة مرضى العيادة؛ رحّب به بلطف وإذا أراد الحجز اطلب اسمه واليوم والوقت المناسب.`,
      input.upcomingAppointments.length
        ? `مواعيد العميل القادمة: ${JSON.stringify(input.upcomingAppointments)}`
        : '',
      `مهم جداً: لا تقدم تشخيصًا طبيًا أو وصف أدوية. ساعد في التعريف بالعيادة والخدمات والأطباء وأوقات الدوام وحجز المواعيد.`,
      `أعد الإجابة بصيغة JSON صالحة فقط بهذا الشكل دون أي نص خارج JSON:`,
      `{"reply":"نص الرد الطبيعي للعميل","booking":{"confirmed":false,"date":"YYYY-MM-DD","time":"HH:MM","doctorName":"","serviceName":"","visitorName":"","notes":""}}`,
      `لا تؤكد حجزًا أبدًا؛ الطلب للمراجعة من الاستقبال فقط.`,
      `ضع booking.confirmed=true فقط عندما يحدد العميل بوضوح اليوم والساعة المطلوبة للحجز (وحوّل أي تعبير مثل «بكرا الساعة 5 العصر» إلى YYYY-MM-DD و HH:MM بتوقيت 24 ساعة مثل 17:00). غير ذلك ضع confirmed=false واسأله بلطف عن اليوم والوقت المناسب.`,
    ]
      .filter(Boolean)
      .join('\n');

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt.slice(0, 8000) },
      ...input.history.map((item) => ({
        role: (item.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: item.text.slice(0, 1000),
      })),
      { role: 'user', content: input.userMessage },
    ];

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          response_format: { type: 'json_object' },
          max_completion_tokens: 450,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) {
        this.logger.warn(`OpenAI WhatsApp concierge returned HTTP ${response.status}`);
        return {
          parsed: this.localFallbackReply(input),
          aiPowered: false,
          model: 'local-fallback',
        };
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = payload.choices?.[0]?.message?.content?.trim();
      if (!raw) {
        return {
          parsed: this.localFallbackReply(input),
          aiPowered: false,
          model: 'local-fallback',
        };
      }
      const parsed = JSON.parse(raw) as ParsedAiAction;
      if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
        return { parsed, aiPowered: true, model };
      }
      return { parsed: this.localFallbackReply(input), aiPowered: false, model: 'local-fallback' };
    } catch (err: unknown) {
      this.logger.warn(
        `OpenAI WhatsApp concierge failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return { parsed: this.localFallbackReply(input), aiPowered: false, model: 'local-fallback' };
    }
  }

  private localFallbackReply(input: {
    clinicName: string;
    clinicSpecialty: string;
    patient: PatientLookupResult | null;
    userMessage: string;
  }): ParsedAiAction {
    const greet = input.patient ? `هلا ${input.patient.firstName}!` : 'يا هلا ومرحبا!';
    const text = normalizeArabicDigits(input.userMessage).toLowerCase();
    if (/(من انتم|من أنتم|مين انتم|وش عيادتكم|who are you)/u.test(text)) {
      return {
        reply: `${greet} حنا ${input.clinicName} (${input.clinicSpecialty}). كيف أقدر أساعدك اليوم؟`,
      };
    }
    if (/(حجز|احجز|موعد|book|appointment)/u.test(text)) {
      return {
        reply: `${greet} أبشر! متى يناسبك اليوم والوقت لحجز موعدك في ${input.clinicName}؟`,
      };
    }
    return {
      reply: `${greet} تفضل كيف أقدر أساعدك اليوم في ${input.clinicName}؟`,
    };
  }

  private buildStatusSnapshot(
    cfg: TenantWhatsAppConfigDoc,
    runtime: TenantSessionRuntime,
  ): TenantWhatsAppStatus {
    return {
      tenantId: cfg.tenantId,
      enabled: cfg.enabled,
      autoReplyEnabled: cfg.autoReplyEnabled,
      bookingAutoCreate: cfg.bookingAutoCreate,
      clinicDisplayName: cfg.clinicDisplayName,
      clinicSpecialty: cfg.clinicSpecialty,
      welcomeGreeting: cfg.welcomeGreeting,
      state: runtime.state,
      qrDataUrl: runtime.qrDataUrl,
      connectedPhone: runtime.connectedPhone,
      lastError: runtime.lastError,
      aiEnabled: Boolean(this.config.openaiApiKey),
      aiModel: this.config.openaiModel,
      updatedAt: cfg.updatedAt.getTime() > 0 ? cfg.updatedAt.toISOString() : null,
    };
  }

  private clearReconnectTimer(runtime: TenantSessionRuntime): void {
    if (runtime.reconnectTimer) {
      clearTimeout(runtime.reconnectTimer);
      runtime.reconnectTimer = null;
    }
  }

  private closeSocket(runtime: TenantSessionRuntime): void {
    const active = runtime.socket;
    runtime.socket = null;
    if (!active) return;
    try {
      active.ev.removeAllListeners?.('connection.update');
      active.ev.removeAllListeners?.('creds.update');
      active.ev.removeAllListeners?.('messages.upsert');
      active.end();
    } catch {
      // Ignore close errors.
    }
  }

  private async startConnection(tenantId: string): Promise<void> {
    const runtime = this.getOrCreateRuntime(tenantId);
    if (!this.worker?.active || this.destroyed || runtime.connecting) return;
    const cfg = await this.readConfig(tenantId);
    if (!cfg.enabled) {
      runtime.state = 'DISABLED';
      return;
    }

    if (runtime.connecting || !this.worker.active || runtime !== this.sessions.get(tenantId))
      return;
    runtime.connecting = true;
    runtime.state = 'CONNECTING';
    runtime.lastError = null;
    this.clearReconnectTimer(runtime);
    this.closeSocket(runtime);

    try {
      const baileys = (await dynamicImport('@whiskeysockets/baileys')) as BaileysModule;
      const makeSocket = baileys.makeWASocket ?? baileys.default;
      if (typeof makeSocket !== 'function') {
        throw new Error('Baileys socket factory unavailable');
      }

      const db = await this.mongo.getDatabase();
      let currentSocket: BaileysSocket | null = null;
      const { state, saveCreds } = await useTenantMongoAuthState(
        db,
        tenantId,
        baileys.BufferJSON,
        baileys.initAuthCreds,
        baileys.proto,
        () => Boolean(this.worker?.active && runtime.socket === currentSocket && currentSocket),
      );

      let version: [number, number, number] | undefined;
      try {
        const latest = await baileys.fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        // Fallback to bundled Baileys version.
      }

      if (
        !(await this.readConfig(tenantId)).enabled ||
        !this.worker.active ||
        this.destroyed ||
        this.sessions.get(tenantId) !== runtime
      )
        return;

      const sock = (currentSocket = makeSocket({
        auth: state,
        ...(version ? { version } : {}),
        logger: createSilentLogger(),
        browser: ['Thanarah Clinic', 'Chrome', '1.0.0'],
        markOnlineOnConnect: false,
        syncFullHistory: false,
      }));

      runtime.socket = sock;

      sock.ev.on('creds.update', () => {
        if (!(this.worker?.active && runtime.socket === sock)) return;
        void saveCreds().catch((err: unknown) => {
          this.logger.warn(
            `Failed to persist tenant Baileys creds (${tenantId}): ${err instanceof Error ? err.message : 'unknown'}`,
          );
        });
      });

      sock.ev.on('connection.update', (rawUpdate: unknown) => {
        void this.handleConnectionUpdate(
          tenantId,
          sock,
          baileys.DisconnectReason.loggedOut,
          rawUpdate as {
            connection?: string;
            qr?: string;
            lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } };
          },
        ).catch(() => this.logger.warn('WhatsApp event processing failed'));
      });

      sock.ev.on('messages.upsert', (rawEvent: unknown) => {
        if (!(this.worker?.active && runtime.socket === sock)) return;
        void this.handleMessagesUpsert(
          tenantId,
          rawEvent as { type?: string; messages?: Array<Record<string, unknown>> },
        ).catch(() => this.logger.warn('WhatsApp event processing failed'));
      });
    } catch (err: unknown) {
      runtime.state = 'DISCONNECTED';
      runtime.lastError = err instanceof Error ? err.message : 'تعذر بدء اتصال واتساب العيادة.';
      this.scheduleReconnect(tenantId);
    } finally {
      runtime.connecting = false;
    }
  }

  private async handleMessagesUpsert(
    tenantId: string,
    event: { type?: string; messages?: Array<Record<string, unknown>> },
  ): Promise<void> {
    if (event.type !== 'notify' || !this.worker?.active) return;
    const count = this.inbound.get(tenantId) ?? 0;
    if (count >= 4) return;
    this.inbound.set(tenantId, count + 1);
    try {
      const items = Array.isArray(event.messages) ? event.messages : [];
      if (!items.length) return;
      const cfg = await this.readConfig(tenantId);
      if (!cfg.enabled || !cfg.autoReplyEnabled) return;

      for (const msg of items) {
        if (!this.worker?.active) return;
        const key = msg.key as
          { id?: string; remoteJidAlt?: string; remoteJid?: string; fromMe?: boolean } | undefined;
        const remoteJid =
          (key?.remoteJid?.endsWith('@lid') ? key.remoteJidAlt : key?.remoteJid) ?? '';
        if (!remoteJid || key?.fromMe) continue;
        if (remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast') continue;
        const text = extractIncomingText(msg);
        if (
          !text ||
          text.length > 1000 ||
          typeof key?.id !== 'string' ||
          !key.id ||
          key.id.length > 128 ||
          !/^\d{8,15}@s\.whatsapp\.net$/u.test(remoteJid)
        )
          continue;

        try {
          const db = await this.mongo.getDatabase();
          await prepareLimits(db);
          if (!(await take(db, ['wa-inbound', tenantId], 1000, DAY))) return;
          if (
            !(await take(
              db,
              ['wa-message', tenantId, remoteJid, key.id],
              1,
              7 * DAY,
              undefined,
              true,
            ))
          )
            continue;
          await this.processIncomingMessage(tenantId, remoteJid, text, { sendViaSocket: true });
        } catch (err: unknown) {
          this.logger.warn(
            `Incoming WhatsApp processing error for tenant ${tenantId}: ${err instanceof Error ? err.message : 'unknown'}`,
          );
        }
      }
    } finally {
      const remaining = (this.inbound.get(tenantId) ?? 1) - 1;
      if (remaining) this.inbound.set(tenantId, remaining);
      else this.inbound.delete(tenantId);
    }
  }

  private async handleConnectionUpdate(
    tenantId: string,
    sock: BaileysSocket,
    loggedOutCode: number,
    update: {
      connection?: string;
      qr?: string;
      lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } };
    },
  ): Promise<void> {
    const runtime = this.sessions.get(tenantId);
    if (!runtime || runtime.socket !== sock || this.destroyed) return;

    if (update.qr) {
      try {
        runtime.qrDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 2 });
        runtime.state = 'QR_READY';
        runtime.lastError = null;
      } catch {
        runtime.lastError = 'تعذر توليد رمز QR لواتساب العيادة.';
      }
    }

    if (update.connection === 'open') {
      runtime.qrDataUrl = null;
      runtime.connectedPhone = formatJidPhone(sock.user?.id);
      runtime.state = 'CONNECTED';
      runtime.lastError = null;
      runtime.reconnectAttempt = 0;
      return;
    }

    if (update.connection === 'close') {
      const statusCode = update.lastDisconnect?.error?.output?.statusCode;
      runtime.socket = null;
      runtime.connectedPhone = null;

      const cfg = await this.readConfig(tenantId).catch(() => null);
      if (!cfg?.enabled) {
        runtime.qrDataUrl = null;
        runtime.state = 'DISABLED';
        return;
      }

      if (statusCode === 440) {
        this.clearReconnectTimer(runtime);
        runtime.state = 'DISCONNECTED';
        runtime.qrDataUrl = null;
        runtime.lastError = 'استُبدل اتصال واتساب. أعد الاتصال يدويًا.';
        await (
          await this.mongo.getDatabase()
        )
          .collection<TenantWhatsAppConfigDoc>(TENANT_WA_CONFIG_COLLECTION)
          .updateOne({ _id: tenantId }, { $set: { enabled: false } });
        return;
      }
      if (statusCode === loggedOutCode) {
        runtime.qrDataUrl = null;
        runtime.state = 'DISCONNECTED';
        runtime.lastError = 'تم تسجيل الخروج من واتساب العيادة. اضغط إعادة الاتصال لمسح QR جديد.';
        try {
          const db = await this.mongo.getDatabase();
          await db
            .collection<TenantWhatsAppAuthDoc>(TENANT_WA_AUTH_COLLECTION)
            .deleteMany({ tenantId });
        } catch {
          // Ignore cleanup failure.
        }
        return;
      }

      runtime.state = 'DISCONNECTED';
      runtime.lastError = 'انقطع اتصال واتساب العيادة مؤقتًا؛ جارٍ إعادة الاتصال تلقائيًا.';
      this.scheduleReconnect(tenantId);
    }
  }

  private scheduleReconnect(tenantId: string): void {
    const runtime = this.sessions.get(tenantId);
    if (!runtime || this.destroyed || runtime.reconnectTimer) return;
    const delayMs = Math.min(30_000, 3_000 * 2 ** Math.min(runtime.reconnectAttempt, 4));
    runtime.reconnectAttempt += 1;
    runtime.reconnectTimer = setTimeout(() => {
      runtime.reconnectTimer = null;
      void this.startConnection(tenantId).catch(() => this.scheduleReconnect(tenantId));
    }, delayMs);
  }
}
