import { SecondFactorService } from '../services/second-factor.service';
import { CanActivate, ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { IS_PUBLIC_KEY } from '../auth.constants';
import { AuthenticationError } from '../errors/auth.errors';
import { AccessTokenService } from '../services/access-token.service';
import { PlatformMongoClientManager } from '../../platform-mongo/platform-mongo.client.manager';
import {
  PLATFORM_SESSION_PERSISTENCE,
  PLATFORM_USER_PERSISTENCE,
  type PlatformSessionPersistencePort,
  type PlatformUserPersistencePort,
} from '../../persistence/platform-persistence.ports';

@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AccessTokenService) private readonly accessTokens: AccessTokenService,
    @Inject(PLATFORM_USER_PERSISTENCE)
    private readonly users: PlatformUserPersistencePort,
    @Inject(PLATFORM_SESSION_PERSISTENCE)
    private readonly sessions: PlatformSessionPersistencePort,
    @Optional()
    @Inject(PlatformMongoClientManager)
    private readonly mongo?: PlatformMongoClientManager,
    @Inject(SecondFactorService) private readonly factors?: SecondFactorService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = this.extractBearerToken(request.headers.authorization);
    const claims = await this.accessTokens.verify(token);
    const [user, session] = await Promise.all([
      this.users.findAuthRecordById(claims.sub),
      this.sessions.findById(claims.sessionId),
    ]);

    if (!user) throw new AuthenticationError('AUTH_USER_NOT_FOUND', 'User was not found');
    if (user.status !== 'ACTIVE') {
      throw new AuthenticationError('AUTH_ACCOUNT_INACTIVE', 'Account is not active');
    }
    if (user.tokenVersion !== claims.tokenVersion) {
      throw new AuthenticationError('AUTH_TOKEN_VERSION_MISMATCH', 'Token version is invalid');
    }

    if (!session) throw new AuthenticationError('AUTH_SESSION_NOT_FOUND', 'Session was not found');
    if (session.userId !== user.id) {
      throw new AuthenticationError(
        'AUTH_SESSION_USER_MISMATCH',
        'Session does not belong to user',
      );
    }
    if (session.status === 'REVOKED') {
      throw new AuthenticationError('AUTH_SESSION_REVOKED', 'Session has been revoked');
    }
    if (session.status === 'COMPROMISED') {
      throw new AuthenticationError('AUTH_SESSION_COMPROMISED', 'Session is compromised');
    }
    if (session.status === 'EXPIRED' || session.expiresAt <= new Date()) {
      throw new AuthenticationError('AUTH_SESSION_EXPIRED', 'Session has expired');
    }

    const path = String(request.url || '').split('?')[0];
    if (!this.factors)
      throw new AuthenticationError('AUTH_MFA_UNAVAILABLE', 'Second factor service unavailable');
    await this.factors.assert(
      user.id,
      session.id,
      user.tokenVersion,
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
        !['/api/v1/auth/step-up', '/api/v1/auth/logout'].includes(path),
    );
    let mustChangePassword = user.mustChangePassword === true;
    if (!mustChangePassword && this.mongo) {
      const db = await this.mongo.getDatabase();
      const forced = await db
        .collection<{ userId: string; mustChangePassword?: boolean }>(
          'clinic_standalone_credentials',
        )
        .findOne({ userId: user.id, mustChangePassword: true });
      mustChangePassword = forced?.mustChangePassword === true;
    }
    if (
      mustChangePassword &&
      path !== '/api/v1/auth/change-password' &&
      path !== '/api/v1/auth/step-up' &&
      path !== '/api/v1/auth/logout'
    ) {
      throw new AuthenticationError(
        'AUTH_PASSWORD_CHANGE_REQUIRED',
        'Change your temporary password before using the workspace',
      );
    }

    request.authenticatedPlatformUser = {
      userId: user.id,
      sessionId: session.id,
      tokenVersion: user.tokenVersion,
      platformRoleIds: claims.platformRoleIds,
    };
    return true;
  }

  private extractBearerToken(authorization: string | undefined): string {
    if (!authorization) {
      throw new AuthenticationError('AUTH_TOKEN_MISSING', 'Authorization token is required');
    }
    const match = /^Bearer\s+(\S+)$/.exec(authorization);
    if (!match?.[1]) {
      throw new AuthenticationError('AUTH_TOKEN_MALFORMED', 'Authorization header is malformed');
    }
    return match[1];
  }
}
