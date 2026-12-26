import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { PlatformWhatsAppModule } from '../platform-whatsapp/platform-whatsapp.module';
import { ClinicCustomerController } from './clinic-customer.controller';
import { ClinicCustomerService } from './clinic-customer.service';

@Module({
  imports: [AuthModule, ConfigModule, PlatformMongoModule, PlatformWhatsAppModule],
  controllers: [ClinicCustomerController],
  providers: [ClinicCustomerService],
})
export class ClinicCustomerModule {}
