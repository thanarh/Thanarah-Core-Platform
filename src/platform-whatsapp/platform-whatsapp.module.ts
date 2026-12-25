import { ConfigModule } from '../config/config.module';
import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { PlatformWhatsAppBaileysController } from './platform-whatsapp-baileys.controller';
import { PlatformWhatsAppBaileysService } from './platform-whatsapp-baileys.service';

@Global()
@Module({
  imports: [ConfigModule, AuthModule, PlatformMongoModule],
  controllers: [PlatformWhatsAppBaileysController],
  providers: [PlatformWhatsAppBaileysService],
  exports: [PlatformWhatsAppBaileysService],
})
export class PlatformWhatsAppModule {}
