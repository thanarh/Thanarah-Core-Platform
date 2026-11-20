import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedPlatformUser } from './auth.types';
import { CurrentPlatformUser } from './decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from './guards/platform-auth.guard';
import { PlatformAuthorizationService } from './services/platform-authorization.service';
import { APP_CONSTANTS } from '../common/constants/app.constants';

@ApiTags('Platform permissions')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard)
@Controller(`${APP_CONSTANTS.apiVersion}/auth`)
export class PlatformPermissionsController {
  constructor(private readonly authorization: PlatformAuthorizationService) {}

  @Get('permissions')
  async currentUserPermissions(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): Promise<{ permissionCodes: string[] }> {
    const permissionCodes = await this.authorization.getPermissionCodes(actor.userId);
    return { permissionCodes };
  }
}
