import { ConfigService } from '../config/config.service';
import { SocketWorker } from '../platform-whatsapp/socket-worker';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { autoReply, type IncomingMessage } from './platform-whatsapp-replies';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import {
  clearMongoAuthState,
  useMongoAuthState,
  WHATSAPP_BAILEYS_SETTINGS_COLLECTION,
  type BaileysBufferJson,
  type BaileysProto,
} from './platform-whatsapp-baileys.auth-store';

export type WhatsAppBaileysState =
  'DISABLED' | 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED';

export interface WhatsAppBaileysStatus {
  enabled: boolean;
  state: WhatsAppBaileysState;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

interface WhatsAppBaileysSettingsDoc {
  _id: 'default';
  enabled: boolean;
  updatedBy: string | null;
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

function formatJidPhone(jid: string | undefined): string | null {
  if (!jid) return null;
  const digits = jid.split('@')[0]?.split(':')[0]?.replace(/\D/gu, '') ?? '';
  return digits.length >= 8 ? `+${digits}` : null;
}

function normalizePhoneToJid(phone: string): string {
  const digits = phone.replace(/\D/gu, '');
  if (digits.length < 8 || digits.length > 15) {
    throw new Error('Invalid recipient phone number');
  }
  return `${digits}@s.whatsapp.net`;
}

// Keep native ESM dynamic import intact when compiled to CommonJS.
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<unknown>;

@Injectable()
export class PlatformWhatsAppBaileysService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlatformWhatsAppBaileysService.name);
  private socket: BaileysSocket | null = null;
  private enabled = false;
  private state: WhatsAppBaileysState = 'DISABLED';
  private qrDataUrl: string | null = null;
  private connectedPhone: string | null = null;
  private lastError: string | null = null;
  private updatedAt: Date | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private connecting = false;
  private destroyed = false;

  constructor(
    private readonly mongo: PlatformMongoClientManager,
    private readonly config?: ConfigService,
  ) {}

  private worker?: SocketWorker;
  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return;
    this.worker = new SocketWorker(
      this.mongo,
      'platform',
      this.config?.jwtAccessSecret ?? '',
      async () => {
        const settings = await this.readSettings();
        this.enabled = settings.enabled;
        this.updatedAt = settings.updatedAt;
        if (this.enabled) void this.startConnection();
      },
      () => {
        this.clearReconnectTimer();
        this.closeSocket();
        this.enabled = false;
        this.state = 'DISCONNECTED';
        this.qrDataUrl = null;
        this.connectedPhone = null;
      },
      new Map<string, (...args: never[]) => Promise<unknown>>([
        ['getStatus', this.getStatus.bind(this)],
        ['setEnabled', this.setEnabled.bind(this)],
        ['reconnect', this.reconnect.bind(this)],
        ['logout', this.logout.bind(this)],
        ['sendTextMessage', this.sendTextMessage.bind(this)],
      ]),
    );
    await this.worker.start();
  }
  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    this.worker?.stop();
  }

  isReadyToSend(): boolean | Promise<boolean> {
    if (this.worker && !this.worker.active)
      return this.getStatus().then(
        (s) => s.enabled && s.state === 'CONNECTED',
        () => false,
      );
    return this.enabled && this.state === 'CONNECTED' && this.socket !== null;
  }

  async getStatus(): Promise<WhatsAppBaileysStatus> {
    if (this.worker && !this.worker.active) return this.worker.request('getStatus');
    try {
      const settings = await this.readSettings();
      this.enabled = settings.enabled;
      this.updatedAt = settings.updatedAt;
      if (!this.enabled) {
        this.state = 'DISABLED';
        this.qrDataUrl = null;
      }
    } catch {
      // Keep current in-memory status if settings read fails transiently.
    }
    return this.snapshot();
  }

  async setEnabled(enabled: boolean, actorUserId: string): Promise<WhatsAppBaileysStatus> {
    if (this.worker && !this.worker.active)
      return this.worker.request('setEnabled', enabled, actorUserId);
    const now = new Date();
    const db = await this.mongo.getDatabase();
    await db
      .collection<WhatsAppBaileysSettingsDoc>(WHATSAPP_BAILEYS_SETTINGS_COLLECTION)
      .updateOne(
        { _id: 'default' },
        { $set: { enabled, updatedBy: actorUserId, updatedAt: now } },
        { upsert: true },
      );
    this.enabled = enabled;
    this.updatedAt = now;
    this.lastError = null;
    this.reconnectAttempt = 0;

    if (enabled) {
      await this.startConnection();
    } else {
      this.clearReconnectTimer();
      this.closeSocket();
      this.qrDataUrl = null;
      this.connectedPhone = null;
      this.state = 'DISABLED';
    }
    return this.snapshot();
  }

  async reconnect(actorUserId: string): Promise<WhatsAppBaileysStatus> {
    if (this.worker && !this.worker.active) return this.worker.request('reconnect', actorUserId);
    const settings = await this.readSettings();
    this.enabled = settings.enabled;
    this.updatedAt = settings.updatedAt;
    if (!this.enabled) {
      return this.setEnabled(true, actorUserId);
    }
    this.clearReconnectTimer();
    this.closeSocket();
    this.qrDataUrl = null;
    this.lastError = null;
    this.reconnectAttempt = 0;
    await this.startConnection();
    return this.snapshot();
  }

  async logout(actorUserId: string): Promise<WhatsAppBaileysStatus> {
    if (this.worker && !this.worker.active) return this.worker.request('logout', actorUserId);
    this.clearReconnectTimer();
    const active = this.socket;
    this.socket = null;
    if (active) {
      try {
        await active.logout();
      } catch {
        // Ignore remote logout errors; local session will still be cleared.
      }
      try {
        active.end();
      } catch {
        // Ignore socket teardown errors.
      }
    }
    const db = await this.mongo.getDatabase();
    await clearMongoAuthState(db);
    this.qrDataUrl = null;
    this.connectedPhone = null;
    this.lastError = null;
    this.reconnectAttempt = 0;
    this.updatedAt = new Date();
    await db
      .collection<WhatsAppBaileysSettingsDoc>(WHATSAPP_BAILEYS_SETTINGS_COLLECTION)
      .updateOne(
        { _id: 'default' },
        { $set: { updatedBy: actorUserId, updatedAt: this.updatedAt } },
        { upsert: true },
      );

    if (this.enabled) {
      this.state = 'DISCONNECTED';
      await this.startConnection();
    } else {
      this.state = 'DISABLED';
    }
    return this.snapshot();
  }

  async sendTextMessage(phoneE164: string, message: string): Promise<void> {
    if (this.worker && !this.worker.active)
      return this.worker.request('sendTextMessage', phoneE164, message);
    if (!this.enabled || this.state !== 'CONNECTED' || !this.socket) {
      throw new Error('WhatsApp Baileys channel is not connected');
    }
    const jid = normalizePhoneToJid(phoneE164);
    await Promise.race([
      this.socket.sendMessage(jid, { text: message }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('WhatsApp Baileys send timed out')), 10_000);
      }),
    ]);
  }

  private snapshot(): WhatsAppBaileysStatus {
    return {
      enabled: this.enabled,
      state: this.state,
      qrDataUrl: this.qrDataUrl,
      connectedPhone: this.connectedPhone,
      lastError: this.lastError,
      updatedAt: this.updatedAt ? this.updatedAt.toISOString() : null,
    };
  }

  private async readSettings(): Promise<{ enabled: boolean; updatedAt: Date | null }> {
    const db = await this.mongo.getDatabase();
    const doc = await db
      .collection<WhatsAppBaileysSettingsDoc>(WHATSAPP_BAILEYS_SETTINGS_COLLECTION)
      .findOne({ _id: 'default' });
    return {
      enabled: Boolean(doc?.enabled),
      updatedAt: doc?.updatedAt instanceof Date ? doc.updatedAt : null,
    };
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocket(): void {
    const active = this.socket;
    this.socket = null;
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

  private async startConnection(): Promise<void> {
    if (!this.worker?.active || this.destroyed || !this.enabled || this.connecting) return;
    this.connecting = true;
    this.state = 'CONNECTING';
    this.lastError = null;
    this.clearReconnectTimer();
    this.closeSocket();

    try {
      const baileys = (await dynamicImport('@whiskeysockets/baileys')) as BaileysModule;
      const makeSocket = baileys.makeWASocket ?? baileys.default;
      if (typeof makeSocket !== 'function') {
        throw new Error('Baileys socket factory unavailable');
      }

      const db = await this.mongo.getDatabase();
      let currentSocket: BaileysSocket | null = null;
      const { state, saveCreds } = await useMongoAuthState(
        db,
        baileys.BufferJSON,
        baileys.initAuthCreds,
        baileys.proto,
        () => Boolean(this.worker?.active && this.socket === currentSocket && currentSocket),
      );

      let version: [number, number, number] | undefined;
      try {
        const latest = await baileys.fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        // Fall back to Baileys default version when offline or throttled.
      }

      if (!this.worker.active || this.destroyed || !this.enabled) return;

      const sock = (currentSocket = makeSocket({
        auth: state,
        ...(version ? { version } : {}),
        logger: createSilentLogger(),
        browser: ['Thanarah', 'Chrome', '1.0.0'],
        markOnlineOnConnect: false,
        syncFullHistory: false,
      }));

      this.socket = sock;

      sock.ev.on('creds.update', () => {
        if (!(this.worker?.active && this.socket === sock)) return;
        void saveCreds().catch((err: unknown) => {
          this.logger.warn(
            `Failed to persist Baileys credentials: ${err instanceof Error ? err.message : 'unknown'}`,
          );
        });
      });

      sock.ev.on('messages.upsert', (rawEvent: unknown) => {
        if (!(this.worker?.active && this.socket === sock)) return;
        void this.answer(sock, rawEvent as { type?: string; messages?: IncomingMessage[] }).catch(
          () => this.logger.warn('WhatsApp auto reply failed'),
        );
      });

      sock.ev.on('connection.update', (rawUpdate: unknown) => {
        void this.handleConnectionUpdate(
          sock,
          baileys.DisconnectReason.loggedOut,
          rawUpdate as {
            connection?: string;
            qr?: string;
            lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } };
          },
        ).catch(() => this.logger.warn('WhatsApp event processing failed'));
      });
    } catch (err: unknown) {
      this.state = 'DISCONNECTED';
      this.lastError = err instanceof Error ? err.message : 'تعذر بدء اتصال واتساب (Baileys).';
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  private async answer(
    sock: BaileysSocket,
    event: { type?: string; messages?: IncomingMessage[] },
  ): Promise<void> {
    // The phone's own messages arrive as "append"; they pause replies to that person.
    if (!this.config || !Array.isArray(event.messages)) return;
    const db = await this.mongo.getDatabase();
    // thanarah.com does not serve this app, so it is never sent as a link.
    const url = this.config.thanarahPublicAppUrl;
    const siteUrl = url === 'https://thanarah.com' ? '' : url;
    for (const message of event.messages) {
      if (event.type !== 'notify' && !message.key?.fromMe) continue;
      await autoReply(db, message, siteUrl, (jid, text) => sock.sendMessage(jid, { text }));
    }
  }

  private async handleConnectionUpdate(
    sock: BaileysSocket,
    loggedOutCode: number,
    update: {
      connection?: string;
      qr?: string;
      lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } };
    },
  ): Promise<void> {
    if (this.socket !== sock || this.destroyed) return;

    if (update.qr) {
      try {
        this.qrDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 2 });
        this.state = 'QR_READY';
        this.lastError = null;
      } catch {
        this.lastError = 'تعذر توليد صورة رمز QR.';
      }
    }

    if (update.connection === 'open') {
      this.qrDataUrl = null;
      this.connectedPhone = formatJidPhone(sock.user?.id);
      this.state = 'CONNECTED';
      this.lastError = null;
      this.reconnectAttempt = 0;
      return;
    }

    if (update.connection === 'close') {
      const statusCode = update.lastDisconnect?.error?.output?.statusCode;
      this.socket = null;
      this.connectedPhone = null;

      if (!this.enabled) {
        this.qrDataUrl = null;
        this.state = 'DISABLED';
        return;
      }

      if (statusCode === 440) {
        this.clearReconnectTimer();
        this.enabled = false;
        this.state = 'DISCONNECTED';
        this.qrDataUrl = null;
        this.lastError = 'استُبدل اتصال واتساب. أعد الاتصال يدويًا.';
        await (
          await this.mongo.getDatabase()
        )
          .collection<WhatsAppBaileysSettingsDoc>(WHATSAPP_BAILEYS_SETTINGS_COLLECTION)
          .updateOne({ _id: 'default' }, { $set: { enabled: false } });
        return;
      }
      if (statusCode === loggedOutCode) {
        this.qrDataUrl = null;
        this.state = 'DISCONNECTED';
        this.lastError = 'تم تسجيل الخروج من واتساب. أعد الاتصال لمسح رمز QR جديد.';
        try {
          const db = await this.mongo.getDatabase();
          await clearMongoAuthState(db);
        } catch {
          // Ignore cleanup errors.
        }
        return;
      }

      this.state = 'DISCONNECTED';
      this.lastError = 'انقطع الاتصال بواتساب؛ جارٍ إعادة المحاولة تلقائياً.';
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || !this.enabled || this.reconnectTimer) return;
    const delayMs = Math.min(30_000, 3_000 * 2 ** Math.min(this.reconnectAttempt, 4));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.startConnection();
    }, delayMs);
  }
}
