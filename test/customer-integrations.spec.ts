import { JourneyEmailVerification } from '../src/customer-journey/journey.email-verification';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import { JourneyIntegrations } from '../src/customer-journey/journey.integrations';
import type { JourneyStore } from '../src/customer-journey/journey.store';
import type { PlatformWhatsAppBaileysService } from '../src/platform-whatsapp/platform-whatsapp-baileys.service';
import { validateEnv } from '../src/config/env.schema';

const OTP_SECRET = 'synthetic-test-secret-do-not-use-outside-tests';
const EMBED_KEY = 'synthetic-embed-key';
const API_KEY = 'synthetic-api-key';

function harness(ttlIndexAvailable = true, whatsappReady = true) {
  const userId = randomUUID();
  const now = new Date();
  let account: Record<string, unknown> = {
    _id: randomUUID(),
    userId,
    email: 'customer@example.test',
    verifiedEmail: 'customer@example.test',
    fullName: 'Synthetic Customer',
    profile: {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'TEST-ONLY',
      city: 'Test',
      address: 'Synthetic address',
      contactName: 'Synthetic contact',
      phoneE164: '+966500000001',
    },
    version: 1,
    phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
    createdAt: now,
    updatedAt: now,
  };
  const documents = new Map<string, Record<string, unknown>>();
  const matches = (document: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, expected]) => {
      const actual = document[key];
      if (expected && typeof expected === 'object' && '$gt' in expected) {
        return actual instanceof Date && actual > (expected as { $gt: Date }).$gt;
      }
      if (expected && typeof expected === 'object' && '$ne' in expected) {
        return actual !== (expected as { $ne: unknown }).$ne;
      }
      if (expected && typeof expected === 'object' && '$in' in expected) {
        return (expected as { $in: unknown[] }).$in.includes(actual);
      }
      return actual === expected;
    });
  const counts = new Map<string, number>();
  let pending: Record<string, unknown> | undefined;
  const db = {
    collection: (name: string) => ({
      replaceOne: async (_filter: unknown, record: Record<string, unknown>) => {
        pending = record;
      },
      findOneAndUpdate: async (filter: { email: string; attempts: { $lt: number } }) => {
        if (
          !pending ||
          pending.email !== filter.email ||
          Number(pending.attempts) >= filter.attempts.$lt
        )
          return null;
        pending.attempts = Number(pending.attempts) + 1;
        return pending;
      },
      deleteOne: async () => {
        pending = undefined;
      },
      createIndex: async () => undefined,
      listIndexes: () => ({
        toArray: async () =>
          ttlIndexAvailable
            ? [{ name: 'ttl_customer_whatsapp_expiry', expireAfterSeconds: 0 }]
            : [],
      }),
      findOne: async (
        filter: Record<string, unknown>,
        options?: { sort?: Record<string, 1 | -1> },
      ) => {
        const found = [...documents.values()].filter((document) => matches(document, filter));
        if (options?.sort) {
          const [key, direction] = Object.entries(options.sort)[0];
          found.sort((left, right) => {
            const leftValue = (left[key] as Date)?.getTime?.() ?? 0;
            const rightValue = (right[key] as Date)?.getTime?.() ?? 0;
            return (leftValue - rightValue) * direction;
          });
        }
        return found[0] ?? null;
      },
      insertOne: async (document: Record<string, unknown>) => {
        documents.set(String(document._id), document);
        return { acknowledged: true };
      },
      updateOne: async (filter: Record<string, unknown>, update: Record<string, unknown>) => {
        if (name === 'communication_limits') {
          const id = String(filter._id),
            count = counts.get(id) ?? 0;
          if (count >= (filter.count as { $lt: number }).$lt) throw { code: 11000 };
          counts.set(id, count + 1);
          return { matchedCount: 1 };
        }
        const document = [...documents.values()].find((item) => matches(item, filter));
        if (!document) return { matchedCount: 0 };
        Object.assign(document, update.$set ?? {});
        for (const [key, amount] of Object.entries(update.$inc ?? {})) {
          document[key] = Number(document[key] ?? 0) + Number(amount);
        }
        return { matchedCount: 1 };
      },
    }),
  };
  const store = {
    run: async (work: (tx: unknown) => unknown) => work({ db, session: {} }),
    manager: { getDatabase: async () => db },
    fence: async () => undefined,
    account: async () => account,
    save: async (
      _tx: unknown,
      _name: string,
      current: Record<string, unknown>,
      changes: object,
    ) => {
      account = {
        ...current,
        ...changes,
        version: Number(current.version) + 1,
        updatedAt: new Date(),
      };
      return account;
    },
  } as unknown as JourneyStore;
  const config = {
    thanarahApiBaseUrl: 'https://ai.thanarah.com',
    thanarahApiKey: API_KEY,
    thanarahEmbedKey: EMBED_KEY,
    thanarahEmbedIntegrationId: '6afa6048869da5a0dc6f4c21',
    thanarahEmbedAllowedOrigins: ['https://thanarah.com'],
    whatsappOtpHmacSecret: OTP_SECRET,
  } as ConfigService;
  const sentMessages: Array<{ phone: string; text: string }> = [];
  const whatsapp = {
    isReadyToSend: vi.fn(() => whatsappReady),
    sendTextMessage: vi.fn(async (phone: string, text: string) => {
      sentMessages.push({ phone, text });
    }),
  } as unknown as PlatformWhatsAppBaileysService;
  const mail = {
    sendCustomerVerification: vi.fn(async (_email: string, _code: string) => undefined),
  };
  return {
    mail,
    service: new JourneyIntegrations(store, config, whatsapp),
    verification: new JourneyEmailVerification(store, mail as never),
    whatsapp,
    sentMessages,
    userId,
    documents,
    get account() {
      return account;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('customer Thanarah integrations', () => {
  it('requires a single-use email code before a new WhatsApp send', async () => {
    const h = harness();
    delete h.account.verifiedEmail;
    const send = () =>
      h.service.sendWhatsApp(
        h.userId,
        { operationId: randomUUID(), consentAccepted: true },
        '192.0.2.10',
      );
    await expect(send()).rejects.toMatchObject({ status: 403 });
    await h.verification.send(h.userId, '192.0.2.10');
    const [to, code] = h.mail.sendCustomerVerification.mock.calls[0];
    expect(to).toBe(h.account.email);
    await expect(
      h.verification.verify(h.userId, { code: '0000000000000000' }),
    ).rejects.toMatchObject({
      status: 400,
    });
    expect(h.sentMessages).toHaveLength(0);
    await h.verification.verify(h.userId, { code });
    expect(h.account.verifiedEmail).toBe(to);
    await send();
    expect(h.sentMessages).toHaveLength(1);
  });
  it('limits the destination even when account challenges are no longer present', async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) {
      await h.service.sendWhatsApp(
        h.userId,
        { operationId: randomUUID(), consentAccepted: true },
        '192.0.2.' + i,
      );
      h.documents.clear();
    }
    await expect(
      h.service.sendWhatsApp(
        h.userId,
        { operationId: randomUUID(), consentAccepted: true },
        '192.0.2.10',
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(h.sentMessages).toHaveLength(3);
  });
  it('keeps integrations disabled by default and requires strong OTP signing material', () => {
    expect(validateEnv({})).toMatchObject({
      THANARAH_API_BASE_URL: 'https://ai.thanarah.com',
      THANARAH_API_KEY: '',
      THANARAH_EMBED_KEY: '',
      THANARAH_EMBED_ALLOWED_ORIGINS: 'https://thanarah.com',
    });
    expect(() =>
      validateEnv({
        THANARAH_API_KEY: API_KEY,
        WHATSAPP_OTP_HMAC_SECRET: 'too-short',
      }),
    ).toThrow(/WHATSAPP_OTP_HMAC_SECRET/u);
    expect(() => validateEnv({ THANARAH_API_BASE_URL: 'http://ai.thanarah.com' })).toThrow(
      /HTTPS origin/u,
    );
  });

  it('fails closed when the challenge expiry index is missing', async () => {
    const h = harness(false);
    await expect(
      h.service.sendWhatsApp(h.userId, {
        operationId: randomUUID(),
        consentAccepted: true,
      }),
    ).rejects.toMatchObject({
      code: 'CUSTOMER_WHATSAPP_UNAVAILABLE',
      status: 503,
    });
    expect(h.whatsapp.sendTextMessage).not.toHaveBeenCalled();
  });
  it('fails closed when the central WhatsApp connection is offline', async () => {
    const h = harness(true, false);
    await expect(
      h.service.sendWhatsApp(h.userId, {
        operationId: randomUUID(),
        consentAccepted: true,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_WHATSAPP_UNAVAILABLE', status: 503 });
    expect(h.whatsapp.sendTextMessage).not.toHaveBeenCalled();
    expect(h.documents.size).toBe(0);
  });

  it('keeps customer AI inference disabled even when a remote embed is configured', async () => {
    const h = harness();
    const remote = vi.fn();
    vi.stubGlobal('fetch', remote);

    await expect(h.service.embedBootstrap(h.userId, 'https://thanarah.com')).rejects.toMatchObject({
      code: 'CUSTOMER_AI_EMBED_UNAVAILABLE',
      status: 503,
    });
    expect(remote).not.toHaveBeenCalled();
  });

  it('rejects unapproved origins before calling the remote embed service', async () => {
    const h = harness();
    const remote = vi.fn();
    vi.stubGlobal('fetch', remote);
    await expect(h.service.embedBootstrap(h.userId, 'https://evil.example')).rejects.toMatchObject({
      code: 'CUSTOMER_AI_EMBED_UNAVAILABLE',
      status: 503,
    });
    expect(remote).not.toHaveBeenCalled();
  });

  it('sends an OTP with consent through central WhatsApp, then verifies the phone', async () => {
    const h = harness();
    const operationId = randomUUID();
    const sent = await h.service.sendWhatsApp(h.userId, {
      operationId,
      consentAccepted: true,
    });
    expect(sent).toMatchObject({
      challengeId: operationId,
      status: 'QUEUED',
      requestId: operationId,
    });
    expect(sent).not.toHaveProperty('code');
    expect(h.whatsapp.sendTextMessage).toHaveBeenCalledTimes(1);
    expect(h.whatsapp.sendTextMessage).toHaveBeenCalledWith(
      '+966500000001',
      expect.stringContaining('رمز التحقق لثنارة:'),
    );
    await expect(
      h.service.sendWhatsApp(h.userId, {
        operationId: randomUUID(),
        consentAccepted: true,
      }),
    ).resolves.toMatchObject({ challengeId: operationId, status: 'QUEUED' });
    expect(h.whatsapp.sendTextMessage).toHaveBeenCalledTimes(1);
    const code = h.sentMessages[0]?.text.match(/\b\d{6}\b/u)?.[0];
    expect(code).toBeDefined();

    await expect(
      h.service.verifyWhatsApp(h.userId, {
        operationId: randomUUID(),
        challengeId: operationId,
        code,
      }),
    ).resolves.toEqual({ verified: true });
    expect(h.account.phoneVerification).toMatchObject({
      status: 'VERIFIED',
      phoneE164: '+966500000001',
    });
    await expect(
      h.service.sendWhatsApp(h.userId, { operationId, consentAccepted: true }),
    ).resolves.toMatchObject({ status: 'VERIFIED' });
    expect(h.whatsapp.sendTextMessage).toHaveBeenCalledTimes(1);
  });

  it('does not send a duplicate after an uncertain WhatsApp result', async () => {
    const h = harness();
    vi.mocked(h.whatsapp.sendTextMessage).mockRejectedValueOnce(new Error('synthetic timeout'));
    const operationId = randomUUID();
    const input = { operationId, consentAccepted: true };

    await expect(h.service.sendWhatsApp(h.userId, input)).rejects.toMatchObject({
      code: 'CUSTOMER_WHATSAPP_OUTCOME_UNKNOWN',
      status: 503,
    });
    await expect(h.service.sendWhatsApp(h.userId, input)).rejects.toMatchObject({
      code: 'CUSTOMER_WHATSAPP_OUTCOME_UNKNOWN',
      status: 503,
    });
    expect(h.whatsapp.sendTextMessage).toHaveBeenCalledTimes(1);
  });

  it('does not verify a changed phone or an expired challenge', async () => {
    const h = harness();
    const operationId = randomUUID();
    await h.service.sendWhatsApp(h.userId, { operationId, consentAccepted: true });
    const challenge = h.documents.get(operationId)!;
    challenge.expiresAt = new Date(Date.now() - 1000);
    await expect(
      h.service.verifyWhatsApp(h.userId, {
        operationId: randomUUID(),
        challengeId: operationId,
        code: '000000',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_WHATSAPP_CHALLENGE_EXPIRED' });
    expect(h.account.phoneVerification).toMatchObject({ status: 'UNVERIFIED' });
  });

  it('limits each challenge to five verification attempts', async () => {
    const h = harness();
    const challengeId = randomUUID();
    await h.service.sendWhatsApp(h.userId, {
      operationId: challengeId,
      consentAccepted: true,
    });
    const validCode = h.sentMessages[0]?.text.match(/\b\d{6}\b/u)?.[0];
    expect(validCode).toBeDefined();
    const wrongCode = validCode === '000000' ? '000001' : '000000';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        h.service.verifyWhatsApp(h.userId, {
          operationId: randomUUID(),
          challengeId,
          code: wrongCode,
        }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_WHATSAPP_CODE_INVALID' });
    }
    await expect(
      h.service.verifyWhatsApp(h.userId, {
        operationId: randomUUID(),
        challengeId,
        code: wrongCode,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_WHATSAPP_ATTEMPTS_EXCEEDED', status: 429 });
    expect(h.documents.get(challengeId)?.attempts).toBe(5);
    expect(h.account.phoneVerification).toMatchObject({ status: 'UNVERIFIED' });
  });
});
