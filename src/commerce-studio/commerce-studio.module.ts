import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { TenantModule } from '../tenant/tenant.module';
import {
  CommerceStudioController,
  PublicCommerceStoreController,
} from './commerce-studio.controller';
import { CommerceStudioService } from './commerce-studio.service';

@Module({
  imports: [AuthModule, PlatformMongoModule, TenantModule],
  controllers: [CommerceStudioController, PublicCommerceStoreController],
  providers: [CommerceStudioService],
})
export class CommerceStudioModule {}
