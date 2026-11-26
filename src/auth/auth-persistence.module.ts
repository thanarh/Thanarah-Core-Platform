import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import {
  PLATFORM_AUTHORIZATION_PERSISTENCE,
  PLATFORM_ADMIN_PERSISTENCE,
  PLATFORM_SESSION_PERSISTENCE,
  PLATFORM_USER_PERSISTENCE,
} from '../persistence/platform-persistence.ports';
import { MongoPlatformAuthorizationRepository } from '../platform-mongo/mongo-platform-authorization.repository';
import { MongoPlatformAdminRepository } from '../platform-mongo/mongo-platform-admin.repository';
import { MongoPlatformSessionRepository } from '../platform-mongo/mongo-platform-session.repository';
import { MongoPlatformUserRepository } from '../platform-mongo/mongo-platform-user.repository';

@Module({
  imports: [DatabaseModule],
  providers: [
    MongoPlatformAuthorizationRepository,
    MongoPlatformAdminRepository,
    MongoPlatformSessionRepository,
    MongoPlatformUserRepository,
    {
      provide: PLATFORM_AUTHORIZATION_PERSISTENCE,
      useExisting: MongoPlatformAuthorizationRepository,
    },
    { provide: PLATFORM_ADMIN_PERSISTENCE, useExisting: MongoPlatformAdminRepository },
    { provide: PLATFORM_SESSION_PERSISTENCE, useExisting: MongoPlatformSessionRepository },
    { provide: PLATFORM_USER_PERSISTENCE, useExisting: MongoPlatformUserRepository },
  ],
  exports: [
    MongoPlatformAuthorizationRepository,
    MongoPlatformAdminRepository,
    MongoPlatformSessionRepository,
    MongoPlatformUserRepository,
    PLATFORM_AUTHORIZATION_PERSISTENCE,
    PLATFORM_ADMIN_PERSISTENCE,
    PLATFORM_SESSION_PERSISTENCE,
    PLATFORM_USER_PERSISTENCE,
  ],
})
export class AuthPersistenceModule {}
