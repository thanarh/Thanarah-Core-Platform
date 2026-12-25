import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '../config/config.service';
import { verifyTwilio, verifyVoiceJson } from './voice-webhook-auth';
import type { RawBodyRequest } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

export const phone = z
  .string()
  .max(32)
  .regex(/^\+[1-9]\d{7,14}$/u);
const sid = z.string().regex(/^[a-zA-Z0-9._:-]{3,64}$/u);
const speech = z.string().max(500).optional();
export const liveCall = z
  .object({
    toPhone: phone,
    fromPhone: phone,
    callSid: sid,
    speechResult: speech,
    actionUrl: z.string().max(512),
  })
  .strict();
const generic = z
  .object({ to: phone, from: phone, callSid: sid, utterance: speech, speechResult: speech })
  .strict()
  .refine((x) => x.utterance === undefined || x.speechResult === undefined);
// Twilio also signs provider metadata. Never forward those fields to the service.
const twilio = z
  .object({ To: phone, From: phone, CallSid: sid, SpeechResult: speech })
  .catchall(z.string().max(512));
export function verifyIncoming(
  request: RawBodyRequest<FastifyRequest>,
  provider: 'twilio' | 'webhook',
  config: ConfigService,
  body: Record<string, unknown> = request.body as Record<string, unknown>,
): z.infer<typeof liveCall> {
  if ((request.rawBody?.length ?? 0) > 8192) throw new BadRequestException();
  if (provider === 'twilio') {
    const actionUrl = verifyTwilio(config, request, body);
    const parsed = twilio.safeParse(body);
    if (!parsed.success) throw new BadRequestException();
    return {
      toPhone: parsed.data.To,
      fromPhone: parsed.data.From,
      callSid: parsed.data.CallSid,
      speechResult: parsed.data.SpeechResult,
      actionUrl,
    };
  }
  verifyVoiceJson(config, request);
  const parsed = generic
    .or(z.object({ To: phone, From: phone, CallSid: sid, SpeechResult: speech }).strict())
    .safeParse(body);
  if (!parsed.success) throw new BadRequestException();
  const actionUrl = '/api/v1/public/voice/webhook/incoming';
  const data = parsed.data;
  if ('To' in data)
    return {
      toPhone: data.To,
      fromPhone: data.From,
      callSid: data.CallSid,
      speechResult: data.SpeechResult,
      actionUrl,
    };
  return {
    toPhone: data.to,
    fromPhone: data.from,
    callSid: data.callSid,
    speechResult: data.utterance ?? data.speechResult,
    actionUrl,
  };
}
