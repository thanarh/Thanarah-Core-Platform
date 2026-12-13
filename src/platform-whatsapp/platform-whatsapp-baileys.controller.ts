import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from '../auth/guards/platform-authorization.guard';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  PlatformWhatsAppBaileysService,
  type WhatsAppBaileysStatus,
} from './platform-whatsapp-baileys.service';

const toggleWhatsAppBaileysSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

type ToggleWhatsAppBaileysInput = z.infer<typeof toggleWhatsAppBaileysSchema>;

@ApiTags('Platform WhatsApp (Baileys)')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
@RequirePermissions('platform.manage')
@Controller(`${APP_CONSTANTS.apiVersion}/platform/whatsapp-baileys`)
export class PlatformWhatsAppBaileysController {
  constructor(
    @Inject(PlatformWhatsAppBaileysService)
    private readonly whatsapp: PlatformWhatsAppBaileysService,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Read platform WhatsApp (Baileys) connection status and QR code' })
  @ApiOkResponse({ description: 'Current WhatsApp Baileys status returned' })
  getStatus(): Promise<WhatsAppBaileysStatus> {
    return this.whatsapp.getStatus();
  }

  @Put('toggle')
  @ApiOperation({ summary: 'Enable or disable platform WhatsApp (Baileys) delivery' })
  @ApiOkResponse({ description: 'WhatsApp Baileys enabled state updated' })
  toggle(
    @Body(new ZodValidationPipe(toggleWhatsAppBaileysSchema)) body: ToggleWhatsAppBaileysInput,
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): Promise<WhatsAppBaileysStatus> {
    return this.whatsapp.setEnabled(body.enabled, actor.userId);
  }

  @Post('reconnect')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restart WhatsApp (Baileys) session and request a fresh QR if needed' })
  @ApiOkResponse({ description: 'Reconnect triggered' })
  reconnect(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): Promise<WhatsAppBaileysStatus> {
    return this.whatsapp.reconnect(actor.userId);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log out WhatsApp (Baileys) and clear stored MongoDB session state' })
  @ApiOkResponse({ description: 'Session cleared' })
  logout(@CurrentPlatformUser() actor: AuthenticatedPlatformUser): Promise<WhatsAppBaileysStatus> {
    return this.whatsapp.logout(actor.userId);
  }
}
