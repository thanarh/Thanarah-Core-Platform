import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import type { FastifyReply } from 'fastify';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { TenantAuthorizationGuard } from '../tenant/tenant-authorization.guard';
import { TenantContextGuard } from '../tenant/tenant-context.guard';
import { CurrentTenantContext } from '../tenant/tenant-current-context.decorator';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import { RequireTenantPermissions } from '../tenant/tenant-require-permissions.decorator';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  communicationChannelSchema,
  communicationEventQuerySchema,
  communicationProviderSchema,
  communicationWebhookParamsSchema,
  consentSubjectRefSchema,
  saveCommunicationConsentSchema,
  saveCommunicationPolicySchema,
  simulateCommunicationSchema,
} from './communications.dto';
import type {
  SaveCommunicationConsentInput,
  SaveCommunicationPolicyInput,
  SimulateCommunicationInput,
} from './communications.dto';
import type {
  CommunicationConsent,
  CommunicationEvent,
  CommunicationEventView,
  CommunicationProviderStatus,
  CommunicationRetentionPolicy,
} from './communications.types';
import { CommunicationWebhookRejectedError } from './communications.errors';
import { CommunicationsService } from './communications.service';
import {
  VoiceReceptionistService,
  saveVoiceReceptionistConfigSchema,
  simulateVoiceCallSchema,
  type SaveVoiceReceptionistConfigInput,
  type SimulateVoiceCallInput,
} from './voice-receptionist.service';
import {
  TenantWhatsAppBaileysService,
  saveTenantWhatsAppConfigSchema,
  sendTenantWhatsAppSchema,
  testIncomingWhatsAppSchema,
  type SaveTenantWhatsAppConfigInput,
  type SendTenantWhatsAppInput,
  type TestIncomingWhatsAppInput,
} from './tenant-whatsapp-baileys.service';

@ApiTags('Tenant Communications')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/communications`)
export class CommunicationsController {
  constructor(
    private readonly communications: CommunicationsService,
    private readonly voiceReceptionist: VoiceReceptionistService,
    private readonly tenantWhatsApp: TenantWhatsAppBaileysService,
  ) {}

  @Get('providers')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOperation({ summary: 'Show provider readiness without enabling live delivery' })
  @ApiOkResponse()
  listProviders(): readonly CommunicationProviderStatus[] {
    return this.communications.listProviders();
  }

  @Get('policy')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOkResponse()
  getPolicy(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): Promise<CommunicationRetentionPolicy> {
    return this.communications.getPolicy(context);
  }

  @Put('policy')
  @RequireTenantPermissions('tenant.communications.manage')
  @ApiBody({ schema: { type: 'object', required: ['retentionDays', 'maxRetryAttempts'] } })
  @ApiOkResponse()
  savePolicy(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(saveCommunicationPolicySchema)) body: SaveCommunicationPolicyInput,
  ): Promise<CommunicationRetentionPolicy> {
    return this.communications.savePolicy(context, body, actor.userId);
  }

  @Get('consents/:subjectRef/:channel')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOkResponse()
  getConsent(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('subjectRef', new ZodValidationPipe(consentSubjectRefSchema)) subjectRef: string,
    @Param('channel', new ZodValidationPipe(communicationChannelSchema))
    channel: 'WHATSAPP' | 'VOICE',
  ): Promise<CommunicationConsent | null> {
    return this.communications.getConsent(context, subjectRef, channel);
  }

  @Put('consents')
  @RequireTenantPermissions('tenant.communications.consent.manage')
  @ApiBody({ schema: { type: 'object', required: ['subjectRef', 'channel', 'status', 'source'] } })
  @ApiOkResponse()
  saveConsent(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(saveCommunicationConsentSchema))
    body: SaveCommunicationConsentInput,
  ): Promise<CommunicationConsent> {
    return this.communications.saveConsent(context, body, actor.userId);
  }

  @Get('events')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOkResponse()
  listEvents(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(communicationEventQuerySchema))
    query: { limit: number },
  ): Promise<CommunicationEventView[]> {
    return this.communications.listEvents(context, query.limit);
  }

  @Post('simulate')
  @RequireTenantPermissions('tenant.communications.simulate')
  @ApiBody({ schema: { type: 'object', required: ['subjectRef', 'channel', 'template'] } })
  @ApiOkResponse()
  simulate(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(simulateCommunicationSchema)) body: SimulateCommunicationInput,
  ): Promise<{
    status: CommunicationEvent['status'];
    liveSent: false;
    recorded: boolean;
  }> {
    return this.communications.simulate(context, body, actor.userId);
  }

  @Get('voice-config')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOperation({ summary: 'Get tenant Thanarah Calling voice receptionist settings' })
  getVoiceConfig(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): ReturnType<VoiceReceptionistService['getConfig']> {
    return this.voiceReceptionist.getConfig(context);
  }

  @Put('voice-config')
  @RequireTenantPermissions('tenant.communications.manage')
  @ApiOperation({ summary: 'Save tenant Thanarah Calling voice receptionist settings' })
  saveVoiceConfig(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(saveVoiceReceptionistConfigSchema))
    body: SaveVoiceReceptionistConfigInput,
  ): ReturnType<VoiceReceptionistService['saveConfig']> {
    return this.voiceReceptionist.saveConfig(context, body, actor.userId);
  }

  @Post('voice-simulate')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.communications.simulate')
  @ApiOperation({ summary: 'Run free local Thanarah Calling voice receptionist call simulation' })
  simulateVoiceCall(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(simulateVoiceCallSchema)) body: SimulateVoiceCallInput,
  ): ReturnType<VoiceReceptionistService['simulateCall']> {
    return this.voiceReceptionist.simulateCall(context, body);
  }

  @Get('voice-calls')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOperation({ summary: 'List per-clinic live telephony voice call logs' })
  listVoiceCalls(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): ReturnType<VoiceReceptionistService['listCallLogs']> {
    return this.voiceReceptionist.listCallLogs(context, 30);
  }

  @Get('whatsapp/status')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOperation({ summary: 'Get per-clinic Baileys WhatsApp connection & QR status' })
  getTenantWhatsAppStatus(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): ReturnType<TenantWhatsAppBaileysService['getStatus']> {
    return this.tenantWhatsApp.getStatus(context);
  }

  @Put('whatsapp/config')
  @RequireTenantPermissions('tenant.communications.manage')
  @ApiOperation({ summary: 'Save per-clinic Baileys WhatsApp & AI auto-reply settings' })
  saveTenantWhatsAppConfig(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body(new ZodValidationPipe(saveTenantWhatsAppConfigSchema))
    body: SaveTenantWhatsAppConfigInput,
  ): ReturnType<TenantWhatsAppBaileysService['saveConfig']> {
    return this.tenantWhatsApp.saveConfig(context, body, actor.userId);
  }

  @Post('whatsapp/reconnect')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.communications.manage')
  @ApiOperation({ summary: 'Reconnect per-clinic Baileys WhatsApp session or generate fresh QR' })
  reconnectTenantWhatsApp(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): ReturnType<TenantWhatsAppBaileysService['reconnect']> {
    return this.tenantWhatsApp.reconnect(context, actor.userId);
  }

  @Post('whatsapp/logout')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.communications.manage')
  @ApiOperation({ summary: 'Disconnect and wipe per-clinic Baileys WhatsApp session from MongoDB' })
  logoutTenantWhatsApp(
    @CurrentTenantContext() context: TrustedTenantContext,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): ReturnType<TenantWhatsAppBaileysService['logout']> {
    return this.tenantWhatsApp.logout(context, actor.userId);
  }

  @Get('whatsapp/conversations')
  @RequireTenantPermissions('tenant.communications.read')
  @ApiOperation({ summary: 'List per-clinic WhatsApp AI conversations with matched patients' })
  listTenantWhatsAppConversations(
    @CurrentTenantContext() context: TrustedTenantContext,
  ): ReturnType<TenantWhatsAppBaileysService['listConversations']> {
    return this.tenantWhatsApp.listConversations(context, 30);
  }

  @Post('whatsapp/test-incoming')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.communications.simulate')
  @ApiOperation({
    summary:
      'Test incoming customer WhatsApp message with real patient lookup, OpenAI concierge, and auto-booking',
  })
  testIncomingTenantWhatsApp(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(testIncomingWhatsAppSchema)) body: TestIncomingWhatsAppInput,
  ) {
    return this.tenantWhatsApp.processIncomingMessage(context.tenantId, body.phone, body.message, {
      sendViaSocket: false,
    });
  }

  @Post('whatsapp/send')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.communications.manage')
  @ApiOperation({ summary: 'Send a manual WhatsApp message from this clinic connected number' })
  sendTenantWhatsApp(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(sendTenantWhatsAppSchema)) body: SendTenantWhatsAppInput,
  ) {
    return this.tenantWhatsApp.sendManualMessage(context, body);
  }
}

@Controller(`${APP_CONSTANTS.apiVersion}/communication-webhooks`)
export class CommunicationsWebhookController {
  constructor(private readonly communications: CommunicationsService) {}

  @Get(':provider/:tenantId')
  @ApiOperation({ summary: 'Validate a provider subscription challenge when approved' })
  @ApiOkResponse({ type: String })
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async verifyChallenge(
    @Param('provider', new ZodValidationPipe(communicationProviderSchema))
    provider: 'whatsapp' | 'voice',
    @Param('tenantId', new ZodValidationPipe(communicationWebhookParamsSchema.shape.tenantId))
    tenantId: string,
    @Query() query: Record<string, string | string[] | undefined>,
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Res({ passthrough: true }) response: FastifyReply,
  ): Promise<string> {
    response.type('text/plain; charset=utf-8');
    return this.communications.verifyWebhookChallenge({
      provider,
      tenantIdCandidate: tenantId,
      query,
      headers: request.headers,
    });
  }

  @Post(':provider/:tenantId')
  @ApiOperation({ summary: 'Receive authenticated provider webhooks when an adapter is approved' })
  @ApiOkResponse()
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  receive(
    @Param('provider', new ZodValidationPipe(communicationProviderSchema))
    provider: 'whatsapp' | 'voice',
    @Param('tenantId', new ZodValidationPipe(communicationWebhookParamsSchema.shape.tenantId))
    tenantId: string,
    @Req() request: RawBodyRequest<FastifyRequest>,
  ): Promise<{ accepted: number; duplicates: number }> {
    if (!request.rawBody) throw new CommunicationWebhookRejectedError();
    return this.communications.ingestWebhook({
      provider,
      tenantIdCandidate: tenantId,
      rawBody: request.rawBody,
      headers: request.headers,
    });
  }
}

@ApiTags('Public Per-Clinic Voice Telephony Gateway')
@Controller(`${APP_CONSTANTS.apiVersion}/public/voice`)
export class VoiceTelephonyGatewayController {
  constructor(private readonly voiceReceptionist: VoiceReceptionistService) {}

  @Post('twilio/incoming')
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Twilio TwiML webhook routing each incoming phone call by dialed clinic number to its tenant AI receptionist',
  })
  async handleTwilioIncoming(
    @Body() body: Record<string, unknown>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) response: FastifyReply,
  ): Promise<string> {
    const proto = String(request.headers['x-forwarded-proto'] || 'https');
    const host = String(request.headers['x-forwarded-host'] || request.headers.host || '');
    const actionUrl = host
      ? `${proto}://${host}/api/${APP_CONSTANTS.apiVersion}/public/voice/twilio/incoming`
      : `/api/${APP_CONSTANTS.apiVersion}/public/voice/twilio/incoming`;
    const result = await this.voiceReceptionist.handleLiveTelephonyCall({
      toPhone: String(body?.To ?? body?.to ?? ''),
      fromPhone: String(body?.From ?? body?.from ?? ''),
      callSid: String(body?.CallSid ?? body?.callSid ?? ''),
      speechResult: String(body?.SpeechResult ?? body?.speechResult ?? body?.utterance ?? ''),
      actionUrl,
    });
    response.type('application/xml; charset=utf-8');
    return result.twiml;
  }

  @Post('webhook/incoming')
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Provider-neutral JSON webhook for Unifonic / SIP / custom telephony gateways routing by per-clinic phone number',
  })
  async handleGenericIncoming(@Body() body: Record<string, unknown>) {
    const result = await this.voiceReceptionist.handleLiveTelephonyCall({
      toPhone: String(body?.to ?? body?.To ?? ''),
      fromPhone: String(body?.from ?? body?.From ?? ''),
      callSid: String(body?.callSid ?? body?.CallSid ?? ''),
      speechResult: String(body?.utterance ?? body?.SpeechResult ?? body?.speechResult ?? ''),
      actionUrl: `/api/${APP_CONSTANTS.apiVersion}/public/voice/webhook/incoming`,
    });
    return {
      matchedTenantId: result.matchedTenantId,
      matchedCallerName: result.matchedCallerName,
      replyText: result.replyText,
      handoffTriggered: result.handoffTriggered,
      handoffTarget: result.handoffTarget,
    };
  }
}
