import { SecondFactorService } from './services/second-factor.service';
import { SmtpEmailService } from '../email/smtp-email.service';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { AuthController } from './auth.controller';
import { PlatformPermissionsController } from './platform-permissions.controller';
import { PlatformAdminController } from './platform-admin.controller';
import { PlatformAuthGuard } from './guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from './guards/platform-authorization.guard';
import { AuthPersistenceModule } from './auth-persistence.module';
import { PasswordHasherService } from './security/password-hasher.service';
import { PasswordPolicyService } from './security/password-policy.service';
import { TokenGeneratorService } from './security/token-generator.service';
import { TokenHasherService } from './security/token-hasher.service';
import { AccessTokenService } from './services/access-token.service';
import { AuthCookieService } from './services/auth-cookie.service';
import { PlatformSessionService } from './services/platform-session.service';
import { PlatformRolePolicyService } from './services/platform-role-policy.service';
import { RefreshTokenService } from './services/refresh-token.service';
import { AuthenticationService } from './services/authentication.service';
import { PlatformSecurityModule } from '../platform-security/platform-security.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { PlatformAuthorizationModule } from './platform-authorization.module';
import { PlatformAdminService } from './services/platform-admin.service';

const providers = [
  SecondFactorService,
  SmtpEmailService,
  AccessTokenService,
  AuthCookieService,
  PasswordHasherService,
  PasswordPolicyService,
  PlatformAuthGuard,
  PlatformAuthorizationGuard,
  PlatformAdminService,
  PlatformRolePolicyService,
  PlatformSessionService,
  RefreshTokenService,
  AuthenticationService,
  TokenGeneratorService,
  TokenHasherService,
];

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuthPersistenceModule,
    PlatformAuthorizationModule,
    PlatformSecurityModule,
    PlatformMongoModule,
    JwtModule.register({}),
  ],
  controllers: [AuthController, PlatformPermissionsController, PlatformAdminController],
  providers,
  exports: [...providers, AuthPersistenceModule, PlatformAuthorizationModule],
})
export class AuthModule {}
