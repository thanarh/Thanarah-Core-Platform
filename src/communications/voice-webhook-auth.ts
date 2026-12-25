import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import type { ConfigService } from '../config/config.service';

function verify(expected: string, supplied: unknown): void {
  const bytes = typeof supplied === 'string' ? Buffer.from(supplied) : Buffer.alloc(0);
  const signature = Buffer.from(expected);
  if (bytes.length !== signature.length || !timingSafeEqual(bytes, signature)) {
    throw new UnauthorizedException('Invalid voice webhook signature');
  }
}

export function verifyTwilio(
  config: ConfigService,
  request: FastifyRequest,
  body: Record<string, unknown>,
): string {
  const url = config.twilioVoiceWebhookUrl;
  const token = config.twilioAuthToken;
  const path = `/${APP_CONSTANTS.apiPrefix}/${APP_CONSTANTS.apiVersion}/public/voice/twilio/incoming`;
  if (
    !token ||
    !url ||
    !URL.canParse(url) ||
    new URL(url).protocol !== 'https:' ||
    new URL(url).origin + path !== url
  ) {
    throw new ServiceUnavailableException('Twilio voice webhook is not configured');
  }
  if (
    !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers['content-type'] ?? '') ||
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    request.url.includes('?')
  ) {
    throw new UnauthorizedException('Expected a signed Twilio form');
  }
  // Twilio's form protocol signs the exact public URL and sorted decoded fields.
  const mac = createHmac('sha1', token).update(url);
  for (const key of Object.keys(body).sort()) {
    const value = body[key];
    if (typeof value !== 'string') throw new UnauthorizedException('Invalid Twilio form');
    mac.update(key).update(value);
  }
  verify(mac.digest('base64'), request.headers['x-twilio-signature']);
  return url;
}

export function verifyVoiceJson(
  config: ConfigService,
  request: RawBodyRequest<FastifyRequest>,
): void {
  const secret = config.voiceWebhookSecret;
  if (!secret || secret.length < 32) {
    throw new ServiceUnavailableException('JSON voice webhook is not configured');
  }
  const timestamp = request.headers['x-voice-timestamp'];
  if (
    !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '') ||
    !request.rawBody ||
    typeof timestamp !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  ) {
    throw new UnauthorizedException('Expected a fresh signed voice request');
  }
  const mac = createHmac('sha384', secret).update(`${timestamp}.`).update(request.rawBody);
  verify(mac.digest('hex'), request.headers['x-voice-signature']);
}
