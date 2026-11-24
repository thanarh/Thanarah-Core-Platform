import { Body, Controller, Get, HttpCode, Inject, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from '../auth/guards/platform-authorization.guard';
import { OperationsError } from '../internal-operations/operations.errors';
import { JourneyAdmin } from './journey.admin';

async function boundary<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OperationsError) throw error.toHttp();
    throw error;
  }
}

@ApiTags('Platform customer catalog')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)
@RequirePermissions('platform.manage')
@Controller('v1/platform/customer-catalog')
export class JourneyPlatformCatalogController {
  constructor(@Inject(JourneyAdmin) readonly admin: JourneyAdmin) {}

  @Get()
  catalog(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
  ): ReturnType<JourneyAdmin['platformCatalog']> {
    return boundary(() => this.admin.platformCatalog(actor.userId));
  }

  @Put()
  save(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body() body: unknown,
  ): ReturnType<JourneyAdmin['platformSaveCatalog']> {
    return boundary(() => this.admin.platformSaveCatalog(actor.userId, body));
  }

  @Post('publish')
  @HttpCode(200)
  publish(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Body() body: unknown,
  ): ReturnType<JourneyAdmin['platformPublishCatalog']> {
    return boundary(() => this.admin.platformPublishCatalog(actor.userId, body));
  }
}
