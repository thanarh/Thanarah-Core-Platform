import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { TenantModule } from '../tenant/tenant.module';
import { HealthOsController } from './health-os.controller';
import { HealthOsService } from './health-os.service';
import { ClinicLaunchService } from './clinic-launch.service';

@Module({
  imports: [AuthModule, ConfigModule, PlatformMongoModule, TenantModule],
  controllers: [HealthOsController],
  providers: [HealthOsService, ClinicLaunchService],
  exports: [HealthOsService, ClinicLaunchService],
})
export class HealthOsModule {}
