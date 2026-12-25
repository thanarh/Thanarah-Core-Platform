import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceTelephonyGatewayController } from '../src/communications/communications.controller';
import { VoiceReceptionistService } from '../src/communications/voice-receptionist.service';
import { HealthOsService } from '../src/health-os/health-os.service';

const config = {
  twilioAuthToken: 'test-token',
  twilioVoiceWebhookUrl: 'https://voice.example.org/api/v1/public/voice/twilio/incoming',
  voiceWebhookSecret: 'x'.repeat(32),
  openaiApiKey: 'synthetic',
  aiPatientPortalPrivacyApproved: true,
};
const form = { CallSid: 'CA123', To: '+966500000001', From: '+966500000002' };
const rawBody = Buffer.from(JSON.stringify(form));
const reply = { type: vi.fn() } as never;
function twilioRequest(signature = '') {
  return {
    url: '/api/v1/public/voice/twilio/incoming',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': signature,
      'x-forwarded-host': 'other.example.org',
      'x-forwarded-proto': 'http',
    },
  } as never;
}
function jsonRequest(age = 0, bytes = rawBody) {
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  const signature = createHmac('sha384', config.voiceWebhookSecret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  return {
    rawBody: bytes,
    headers: {
      'content-type': 'application/json',
      'x-voice-timestamp': timestamp,
      'x-voice-signature': signature,
    },
  } as never;
}

afterEach(() => vi.unstubAllGlobals());
describe('Patient data boundaries', () => {
  it('rejects unconfigured gateways before any call handling', async () => {
    const handleLiveTelephonyCall = vi.fn();
    const api = new VoiceTelephonyGatewayController(
      { handleLiveTelephonyCall } as never,
      {} as never,
    );
    await expect(api.handleGenericIncoming(form, jsonRequest())).rejects.toMatchObject({
      status: 503,
    });
    await expect(api.handleTwilioIncoming(form, twilioRequest(), reply)).rejects.toMatchObject({
      status: 503,
    });
    expect(handleLiveTelephonyCall).not.toHaveBeenCalled();
  });
  it('binds Twilio signatures and callback actions to the configured HTTPS URL', async () => {
    const handleLiveTelephonyCall = vi.fn().mockResolvedValue({ twiml: '<Response/>' });
    const api = new VoiceTelephonyGatewayController(
      { handleLiveTelephonyCall } as never,
      config as never,
    );
    const signature = createHmac('sha1', config.twilioAuthToken)
      .update(`${config.twilioVoiceWebhookUrl}CallSid${form.CallSid}From${form.From}To${form.To}`)
      .digest('base64');
    await expect(api.handleTwilioIncoming(form, twilioRequest(), reply)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      api.handleTwilioIncoming({ ...form, SpeechResult: 'hours' }, twilioRequest(signature), reply),
    ).rejects.toMatchObject({ status: 401 });
    expect(handleLiveTelephonyCall).not.toHaveBeenCalled();
    await expect(api.handleTwilioIncoming(form, twilioRequest(signature), reply)).resolves.toBe(
      '<Response/>',
    );
    expect(handleLiveTelephonyCall).toHaveBeenCalledWith(
      expect.objectContaining({ actionUrl: config.twilioVoiceWebhookUrl }),
    );
  });
  it('requires a fresh signed raw JSON body and limits response fields', async () => {
    const handleLiveTelephonyCall = vi.fn().mockResolvedValue({
      matchedCallerName: 'Patient',
      matchedTenantId: 't',
      replyText: 'Welcome',
      handoffTriggered: false,
      handoffTarget: null,
    });
    const api = new VoiceTelephonyGatewayController(
      { handleLiveTelephonyCall } as never,
      config as never,
    );
    for (const req of [
      jsonRequest(301),
      jsonRequest(-400),
      jsonRequest(0, Buffer.concat([rawBody, Buffer.from(' ')])),
      { headers: {}, rawBody } as never,
    ]) {
      await expect(api.handleGenericIncoming(form, req)).rejects.toMatchObject({ status: 401 });
    }
    expect(handleLiveTelephonyCall).not.toHaveBeenCalled();
    await expect(api.handleGenericIncoming(form, jsonRequest())).resolves.toEqual({
      replyText: 'Welcome',
      handoffTriggered: false,
      handoffTarget: null,
    });
  });
  it('never matches caller ID to patients or exports live speech, including after greeting', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const clinic = {
      _id: '0cb421cb-f1b0-46ec-ab2e-b5b8e4e40000',
      tenantId: '0cb421cb-f1b0-46ec-ab2e-b5b8e4e40000',
      allowedActions: ['HOURS_LOCATION'],
      businessHours: {
        openDays: ['SUN'],
        timeZone: 'Asia/Riyadh',
        startTime: '09:00',
        endTime: '17:00',
      },
      enabled: true,
      displayPhoneNumber: form.To,
      language: 'en',
      greetingEn: 'Welcome',
    };
    const insertOne = vi.fn();
    const collection = vi.fn(() => ({
      createIndex: vi.fn(),
      updateOne: vi.fn(),
      findOne: async () => clinic,
      insertOne,
    }));
    const service = new VoiceReceptionistService(
      { getDatabase: async () => ({ collection }) } as never,
      config as never,
      { getPolicy: async () => ({ retentionDays: 1 }) } as never,
    );
    const call = {
      callSid: form.CallSid,
      fromPhone: form.From,
      toPhone: form.To,
      actionUrl: config.twilioVoiceWebhookUrl,
    };
    expect((await service.handleLiveTelephonyCall(call)).replyText).toBe('Welcome');
    await service.handleLiveTelephonyCall({ ...call, speechResult: 'opening hours' });
    expect(collection).not.toHaveBeenCalledWith('patients');
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({ matchedCallerName: null }));
    expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps summaries local even with provider credentials and portal approval', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const service = new HealthOsService(undefined, config as never);
    const timeline = vi.spyOn(service, 'getPatientTimeline');
    vi.spyOn(service, 'listAllergies').mockResolvedValue([
      { allergen: 'Example', severity: 'HIGH' },
    ] as never);
    const result = await service.generateCopilotSummary({ tenantId: 't' } as never, 'p');
    expect(result.mode).toBe('LOCAL_STRUCTURED');
    expect(result.summaryAr).toContain('Example');
    expect(timeline).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
