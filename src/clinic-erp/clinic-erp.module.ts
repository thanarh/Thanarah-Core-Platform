import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { TenantModule } from '../tenant/tenant.module';
import { ClinicConsentController, ClinicErpController } from './clinic-erp.controller';
import { ClinicErpService } from './clinic-erp.service';

@Module({
  imports: [AuthModule, PlatformMongoModule, TenantModule],
  controllers: [ClinicErpController, ClinicConsentController],
  providers: [ClinicErpService],
})
export class ClinicErpModule {}
