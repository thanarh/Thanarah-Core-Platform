import { Controller, Get, Inject, Optional, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MongoCentralReadinessService } from './platform-mongo/mongo-central-readiness.service';
import { TenantStorageReadinessService } from './tenant/tenant-storage-readiness.service';
import { PlatformMongoClientManager } from './platform-mongo/platform-mongo.client.manager';

interface HealthResponse {
  status: string;
  timestamp: string;
}

interface ReadinessResponse extends HealthResponse {
  database: 'available';
  tenantStorage: 'available';
  platformMongo?: 'available';
}

@ApiTags('system')
@Controller()
export class AppController {
  constructor(
    @Inject(MongoCentralReadinessService) private readonly database: MongoCentralReadinessService,
    @Inject(TenantStorageReadinessService)
    private readonly tenantStorage: TenantStorageReadinessService,
    @Optional()
    @Inject(PlatformMongoClientManager)
    private readonly platformMongo?: PlatformMongoClientManager,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Application liveness check' })
  @ApiOkResponse({ description: 'The application process is running' })
  health(): HealthResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Application and required storage readiness check' })
  @ApiOkResponse({ description: 'The application and required storage are ready' })
  @ApiServiceUnavailableResponse({ description: 'A required storage dependency is unavailable' })
  async ready(): Promise<ReadinessResponse> {
    const [databaseReady, tenantStorageReady, platformMongoReady] = await Promise.all([
      this.database.isReady(),
      this.tenantStorage.checkReadiness(),
      this.platformMongo?.checkReadiness() ?? Promise.resolve(true),
    ]);
    if (!databaseReady) {
      throw new ServiceUnavailableException({
        code: 'DATABASE_UNAVAILABLE',
        message: 'Central database is unavailable',
      });
    }
    if (!tenantStorageReady) {
      throw new ServiceUnavailableException({
        code: 'TENANT_STORAGE_UNAVAILABLE',
        message: 'Required tenant storage is unavailable',
      });
    }
    if (!platformMongoReady) {
      throw new ServiceUnavailableException({
        code: 'PLATFORM_STORAGE_UNAVAILABLE',
        message: 'Platform storage is unavailable',
      });
    }

    return {
      status: 'ready',
      database: 'available',
      tenantStorage: 'available',
      ...(this.platformMongo?.configured ? { platformMongo: 'available' as const } : {}),
      timestamp: new Date().toISOString(),
    };
  }
}
