import { randomUUID, createHmac } from 'node:crypto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { verifyIncoming } from '../src/communications/voice-gateway';
import { VoiceReceptionistService } from '../src/communications/voice-receptionist.service';
import { SocketWorker } from '../src/platform-whatsapp/socket-worker';
import { TenantWhatsAppBaileysService } from '../src/communications/tenant-whatsapp-baileys.service';
import { ClinicWebsiteService } from '../src/tenant/clinic-website.service';
import { take } from '../src/communications/channel-limits';

const number = '+966115551234',
  from = '+966500000001';
const counters = () => {
  const counts = new Map<string, number>();
  return {
    createIndex: vi.fn(),
    updateOne: vi.fn(async ({ _id, count }) => {
      const n = counts.get(_id) ?? 0;
      if (n >= count.$lt) throw { code: 11000 };
      counts.set(_id, n + 1);
    }),
  };
};
afterEach(() => vi.unstubAllEnvs());
describe('channel protections', () => {
  it('requires a signed fresh raw body and bounds provider fields', () => {
    const key = 'synthetic-voice-signature-test-key';
    const config = { voiceWebhookSecret: key } as never;
    const body = { from, to: number, callSid: 'call-1', utterance: 'hello' };
    const stamp = String(Math.floor(Date.now() / 1000));
    function request(value: object) {
      const rawBody = Buffer.from(JSON.stringify(value));
      return {
        url: '/api/v1/public/voice/webhook/incoming',
        headers: {
          'content-type': 'application/json',
          'x-voice-timestamp': stamp,
          'x-voice-signature': createHmac('sha384', key)
            .update(stamp + '.')
            .update(rawBody)
            .digest('hex'),
        },
        body: value,
        rawBody,
      };
    }
    const valid = request(body);
    expect(verifyIncoming(valid as never, 'webhook', config).toPhone).toBe(number);
    valid.headers['x-voice-signature'] = '';
    expect(() => verifyIncoming(valid as never, 'webhook', config)).toThrow();
    for (const change of [
      { utterance: 'x'.repeat(501) },
      { from: '1'.repeat(33) },
      { callSid: 123 },
      { extra: true },
    ])
      expect(() =>
        verifyIncoming(request({ ...body, ...change }) as never, 'webhook', config),
      ).toThrow();
  });
  it('uses the configured HTTPS Twilio URL and signed form values', () => {
    const key = 'synthetic-token',
      url = '/api/v1/public/voice/twilio/incoming',
      full = 'https://example.test' + url;
    const config = { twilioVoiceWebhookUrl: full, twilioAuthToken: key } as never;
    const body = { From: from, To: number, CallSid: 'CA123' };
    const signature = createHmac('sha1', key)
      .update(full + 'CallSidCA123From' + from + 'To' + number)
      .digest('base64');
    const request = {
      url,
      body,
      rawBody: Buffer.from(new URLSearchParams(body).toString()),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-twilio-signature': signature,
        'x-forwarded-host': 'other.test',
      },
    };
    expect(verifyIncoming(request as never, 'twilio', config).actionUrl).toBe(full);
    body.From = number;
    expect(() => verifyIncoming(request as never, 'twilio', config)).toThrow();
  });
  it('routes only to an operator-assigned exact number, budgets before logging and sets BSON expiry', async () => {
    const tenantId = randomUUID(),
      ctx = { tenantId } as never;
    const budget = counters(),
      logs = { createIndex: vi.fn(), insertOne: vi.fn() };
    const cfg = {
      ...(await new VoiceReceptionistService().getConfig(ctx)),
      enabled: true,
      displayPhoneNumber: number,
      _id: tenantId,
    };
    const tables = {
      platform_verified_voice_numbers: {
        findOne: async (q: { _id: string; tenantId?: string }) =>
          q._id === number && (!q.tenantId || q.tenantId === tenantId) ? { tenantId } : null,
      },
      tenant_voice_receptionist_configs: {
        findOne: async (q: Record<string, string>) => (q._id === tenantId ? cfg : null),
      },
      patients: { findOne: async () => null },
      communication_limits: budget,
      tenant_voice_call_logs: logs,
    };
    const service = new VoiceReceptionistService(
      { getDatabase: async () => ({ collection: (n: keyof typeof tables) => tables[n] }) } as never,
      undefined,
      { getPolicy: async () => ({ retentionDays: 2 }) } as never,
    );
    await expect(
      service.saveConfig({ tenantId: randomUUID() } as never, cfg, 'staff'),
    ).rejects.toMatchObject({ status: 403 });
    const input = {
      fromPhone: from,
      toPhone: number,
      callSid: 'call-2',
      speechResult: 'hello',
      actionUrl: '/voice',
    };
    expect(
      (await service.handleLiveTelephonyCall({ ...input, toPhone: '+44115551234' })).twiml,
    ).toContain('<Hangup');
    expect((await service.handleLiveTelephonyCall(input)).twiml).toContain('<Gather');
    const repeat = await service.handleLiveTelephonyCall(input);
    expect(repeat.twiml).toContain('<Gather');
    expect(repeat.twiml).not.toContain('Hangup');
    expect(logs.insertOne).toHaveBeenCalledTimes(1);
    const log = logs.insertOne.mock.calls[0][0];
    expect(log.tenantId).toBe(tenantId);
    expect(log.expiresAt.getTime() - Date.parse(log.createdAt)).toBeCloseTo(172800000, -2);
  });
  it('enforces one shared counter across concurrent reservations', async () => {
    const collection = counters(),
      db = { collection: () => collection } as never;
    const results = await Promise.all(
      Array.from({ length: 6 }, () => take(db, ['destination', number], 3)),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
  });
  it('rejects oversized WhatsApp messages and processes a redelivered ID only once', async () => {
    const counter = counters();
    const service = new TenantWhatsAppBaileysService(
      { getDatabase: async () => ({ collection: () => counter }) } as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.processIncomingMessage('tenant', from, 'x'.repeat(1001), { sendViaSocket: false }),
    ).rejects.toMatchObject({ status: 400 });
    const process = vi.spyOn(service, 'processIncomingMessage').mockResolvedValue({} as never);
    const runtime = Object.assign(service, {
      worker: { active: true },
      readConfig: async () => ({ enabled: true, autoReplyEnabled: true }),
    }) as unknown as { handleMessagesUpsert: (id: string, event: unknown) => Promise<void> };
    const event = {
      type: 'notify',
      messages: [
        {
          key: { id: 'message1', remoteJid: '966500000001@s.whatsapp.net' },
          message: { conversation: 'hello' },
        },
      ],
    };
    await runtime.handleMessagesUpsert('tenant', event);
    await runtime.handleMessagesUpsert('tenant', event);
    expect(process).toHaveBeenCalledTimes(1);
  });
  it('creates only a staff-review request for an available future slot', async () => {
    const create = vi.fn(),
      slots = vi.fn().mockResolvedValue({ slots: [] });
    const tenantId = randomUUID();
    const service = new ClinicWebsiteService(
      {} as never,
      {} as never,
      {} as never,
      { create } as never,
      {
        slots,
        editorLocations: async () => ({ facilities: [{ id: 'f' }], branches: [] }),
      } as never,
    );
    Object.assign(service, {
      loadCatalog: async () => ({
        doctors: [
          { id: 'doctor', title: 'Dr.', displayName: 'A' },
          { id: 'doctor2', displayName: 'B' },
        ],
        services: [{ id: 's', name: 'تنظيف الأسنان' }],
      }),
    });
    const input = {
      date: '2032-01-02',
      time: '12:00',
      phone: from,
      fullName: 'Synthetic',
      doctorName: 'Dr. A',
      serviceName: 'تنظيف',
    };
    expect(await service.requestWhatsAppSlot(tenantId, { ...input, doctorName: '' })).toEqual({
      needsDoctor: true,
    });
    await service.requestWhatsAppSlot(tenantId, input);
    expect(create).not.toHaveBeenCalled();
    slots.mockResolvedValue({
      timeZone: 'UTC',
      slots: [
        {
          localStart: '12:00',
          localEnd: '12:30',
          startsAt: '2032-01-02T12:00:00Z',
          endsAt: '2032-01-02T12:30:00Z',
        },
      ],
    });
    await service.requestWhatsAppSlot(tenantId, input);
    expect(create).toHaveBeenCalledWith(
      tenantId,
      'whatsapp',
      expect.objectContaining({
        source: 'WHATSAPP_AI',
        phone: from,
        doctorId: 'doctor',
        serviceId: null,
        serviceName: 'تنظيف',
      }),
    );
  });
  it('elects one host and forwards an encrypted command from a second replica once', async () => {
    let owner = '',
      job: Record<string, unknown> | undefined;
    const lease = {
      updateOne: async (_: unknown, update: { $set: { owner: string } }) => {
        if (owner && owner !== update.$set.owner) throw { code: 11000 };
        owner = update.$set.owner;
      },
      findOne: async () => ({ owner }),
    };
    const jobs = {
      createIndexes: vi.fn(),
      insertOne: async (row: Record<string, unknown>) => {
        job = row;
      },
      findOneAndUpdate: async () => {
        if (job?.state !== 'pending') return null;
        const before = { ...job };
        job.state = 'claimed';
        return before;
      },
      updateOne: async (_: unknown, change: { $set: object }) => Object.assign(job!, change.$set),
      findOne: async () => job,
    };
    const mongo = {
      getDatabase: async () => ({
        collection: (name: string) => (name === 'wa_worker_jobs' ? jobs : lease),
      }),
    } as never;
    const run = vi.fn(async () => true),
      acquired = vi.fn(),
      lost = vi.fn();
    const make = () =>
      new SocketWorker(mongo, 'platform', 'synthetic', acquired, lost, new Map([['send', run]]));
    const first = make(),
      second = make();
    try {
      await first.start();
      await second.start();
      expect(acquired).toHaveBeenCalledTimes(1);
      expect(second.active).toBe(false);
      expect(await second.request('send', 'synthetic-message')).toBe(true);
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith('synthetic-message');
      expect(job?.payload).not.toContain('synthetic-message');
    } finally {
      first.stop();
      second.stop();
    }
    expect(lost).toHaveBeenCalledTimes(1);
  });
});
