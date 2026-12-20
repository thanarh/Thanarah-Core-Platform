import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { PlatformSecurityModule } from '../platform-security/platform-security.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { TenantModule } from '../tenant/tenant.module';
import { HealthOsController } from './health-os.controller';
import { HealthOsService } from './health-os.service';

@Module({
  imports: [AuthModule, ConfigModule, PlatformMongoModule, PlatformSecurityModule, TenantModule],
  controllers: [HealthOsController],
  providers: [HealthOsService],
  exports: [HealthOsService],
})
export class HealthOsModule {}
