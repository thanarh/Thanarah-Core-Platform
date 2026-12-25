import { SecondFactorService, type FactorInput } from './second-factor.service';
import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '../../config/config.service';
import { PlatformMongoClientManager } from '../../platform-mongo/platform-mongo.client.manager';
import {
  PlatformAuditEventType,
  PlatformSecurityEventType,
  PlatformAuditService,
} from '../../platform-security/platform-audit.service';
import type { TrustedSecurityContext } from '../../platform-security/platform-security.types';
import {
  AuthenticationError,
  AccountInactiveError,
  AccountLockedError,
  InvalidCredentialsError,
  RefreshRotationFailedError,
} from '../errors/auth.errors';
import { AUTH_REVOCATION_REASONS } from '../auth.constants';
import { PlatformAuthorizationService } from './platform-authorization.service';
import { PlatformSessionService } from './platform-session.service';
import {
  PLATFORM_USER_PERSISTENCE,
  type PlatformLoginUserRecord,
  type PlatformUserPersistencePort,
} from '../../persistence/platform-persistence.ports';
import { PasswordHasherService } from '../security/password-hasher.service';
import { TokenGeneratorService } from '../security/token-generator.service';
import { RefreshTokenService } from './refresh-token.service';
import { AccessTokenService } from './access-token.service';
import {
  RefreshSessionCompromisedError,
  RefreshSessionRevokedError,
  RefreshTokenExpiredError,
  RefreshTokenInvalidError,
  RefreshTokenReusedError,
} from '../errors/auth.errors';

export interface AuthenticationRequestContext {
  ipAddress: string;
  userAgent: string | null;
  requestId?: string | null;
}

const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=1$kTFwsu7VK9B01289VInf6g$8hT6lPgFXBOUwWu44L1sX1DX9u8RcjRJG2zvRpjpj6Y';

@Injectable()
export class AuthenticationService {
  private readonly logger = new Logger(AuthenticationService.name);

  constructor(
    @Inject(PLATFORM_USER_PERSISTENCE)
    private readonly users: PlatformUserPersistencePort,
    @Inject(PasswordHasherService)
    private readonly passwords: PasswordHasherService,
    @Inject(ConfigService)
    private readonly config: ConfigService,
    @Inject(PlatformSessionService)
    private readonly sessions: PlatformSessionService,
    @Inject(RefreshTokenService)
    private readonly refreshTokens: RefreshTokenService,
    @Inject(AccessTokenService)
    private readonly access: AccessTokenService,
    @Inject(TokenGeneratorService)
    private readonly generator: TokenGeneratorService,
    @Inject(PlatformAuthorizationService)
    private readonly authorization: PlatformAuthorizationService,
    @Optional() @Inject(PlatformAuditService) private readonly audit?: PlatformAuditService,
    @Optional()
    @Inject(PlatformMongoClientManager)
    private readonly mongo?: PlatformMongoClientManager,
    @Inject(SecondFactorService) private readonly factors?: SecondFactorService,
  ) {}

  private normalizePhoneSuffix(raw: string): string {
    const digits = raw.replace(/\D/gu, '');
    return digits.length >= 9 ? digits.slice(-9) : digits;
  }

  private async resolveLoginEmail(identifierInput: string): Promise<string> {
    const trimmed = typeof identifierInput === 'string' ? identifierInput.trim() : '';
    if (!trimmed) return '';
    if (trimmed.includes('@')) return trimmed.toLowerCase();
    const suffix = this.normalizePhoneSuffix(trimmed);
    if (suffix.length < 7 || !this.mongo) return trimmed.toLowerCase();
    const db = await this.mongo.getDatabase();
    const cred = await db
      .collection<{ email?: string }>('clinic_standalone_credentials')
      .findOne({ phoneNormalized: suffix });
    if (cred?.email) return cred.email.toLowerCase();
    return trimmed.toLowerCase();
  }

  private async passwordRecord(
    emailInput: string,
    password: string,
    context: AuthenticationRequestContext,
  ) {
    const email = await this.resolveLoginEmail(emailInput);
    const record = await this.users.findLoginRecordByEmail(email);
    let verified = false;
    try {
      verified = await this.passwords.verify(
        record?.passwordHash ?? DUMMY_HASH,
        typeof password === 'string' ? password : '',
      );
    } catch {
      verified = false;
    }
    if (!record || !verified) {
      const failure = record ? await this.recordFailure(record) : undefined;
      await this.audit?.recordSecurityEvent({
        eventType: PlatformSecurityEventType.AUTH_LOGIN_FAILED,
        subjectUserId: record?.id,
        ...context,
        metadata: { reason: 'INVALID_CREDENTIALS' },
      });
      if (failure?.lockApplied) {
        await this.audit?.recordSecurityEvent({
          eventType: PlatformSecurityEventType.AUTH_ACCOUNT_LOCKED,
          subjectUserId: record?.id,
          ...context,
          metadata: { reason: 'FAILED_LOGIN_THRESHOLD' },
        });
      }
      throw new InvalidCredentialsError();
    }
    if (record.lockedUntil && record.lockedUntil > new Date()) {
      await this.audit?.recordSecurityEvent({
        eventType: PlatformSecurityEventType.AUTH_LOGIN_FAILED,
        subjectUserId: record.id,
        ...context,
        metadata: { reason: 'ACCOUNT_LOCKED' },
      });
      throw new AccountLockedError();
    }
    if (record.status !== 'ACTIVE') {
      await this.audit?.recordSecurityEvent({
        eventType: PlatformSecurityEventType.AUTH_LOGIN_FAILED,
        subjectUserId: record.id,
        ...context,
        metadata: { reason: 'ACCOUNT_INACTIVE' },
      });
      throw new AccountInactiveError();
    }
    return record;
  }
  async stepUp(userId: string, sessionId: string, version: number, code: string) {
    if (!this.factors) throw new InvalidCredentialsError();
    return this.factors.stepUp(userId, sessionId, version, code);
  }
  async prepareFactor(
    identifier: string,
    password: string,
    context: AuthenticationRequestContext,
    grant: string,
  ) {
    const record = await this.passwordRecord(identifier, password, context);
    if (!this.factors) throw new InvalidCredentialsError();
    return this.factors.prepare(record, grant);
  }
  async login(
    emailInput: string,
    password: string,
    context: AuthenticationRequestContext,
    factor: FactorInput = {},
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    mustChangePassword?: boolean;
    clinicSlug?: string | null;
  }> {
    const record = await this.passwordRecord(emailInput, password, context);
    if (!this.factors) throw new InvalidCredentialsError();
    const proof = await this.factors.login(record, factor);
    let mustChangePassword = record.mustChangePassword === true;
    let clinicSlug: string | null = null;
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      const cred = await db
        .collection<{ mustChangePassword?: boolean; clinicSlug?: string }>(
          'clinic_standalone_credentials',
        )
        .findOne({ userId: record.id });
      if (cred?.mustChangePassword) {
        mustChangePassword = true;
        clinicSlug = cred.clinicSlug ?? null;
      }
    }
    await this.users.resetFailedLogins(record.id);
    const issued = this.refreshTokens.issue();
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlDays * 86400000);
    const session = await this.sessions.create({
      expectedTokenVersion: proof.version,
      userId: record.id,
      refreshTokenHash: issued.hash,
      tokenFamilyId: this.generator.generateTokenFamilyId(),
      expiresAt,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    await this.factors.bind(record.id, session.id, proof, expiresAt);
    const roleIds = await this.authorization.getRoleIdsByUserId(record.id);
    await this.audit?.recordAudit({
      eventType: PlatformAuditEventType.AUTH_LOGIN_SUCCEEDED,
      actorUserId: record.id,
      sessionId: session.id,
      ...context,
      metadata: { method: proof.at ? 'PASSWORD_TOTP' : 'PASSWORD' },
    });
    return {
      refreshToken: issued.token,
      accessToken: await this.access.sign({
        sub: record.id,
        sessionId: session.id,
        tokenVersion: proof.version,
        platformRoleIds: roleIds,
      }),
      ...(mustChangePassword ? { mustChangePassword: true, clinicSlug } : {}),
    };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<{ changed: true }> {
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      throw new BadRequestException('Current and new passwords are required');
    }
    const cleanNew = newPassword.trim();
    if (
      cleanNew.length < 12 ||
      cleanNew.length > 128 ||
      !/[a-z]/u.test(cleanNew) ||
      !/[A-Z]/u.test(cleanNew) ||
      !/\d/u.test(cleanNew) ||
      !/[^A-Za-z0-9]/u.test(cleanNew)
    ) {
      throw new BadRequestException(
        'New password must be 12–128 characters and contain uppercase, lowercase, a number, and a special character',
      );
    }
    if (!this.mongo) {
      throw new BadRequestException('Password store is unavailable');
    }
    const db = await this.mongo.getDatabase();
    const userDoc = await db
      .collection<{ _id: string; passwordHash?: string }>('platform_users')
      .findOne({ _id: userId });
    if (!userDoc?.passwordHash) {
      throw new InvalidCredentialsError();
    }
    const ok = await this.passwords.verify(userDoc.passwordHash, currentPassword);
    if (!ok) {
      throw new InvalidCredentialsError();
    }
    const nextHash = await this.passwords.hash(cleanNew);
    const changed = await db
      .collection<{ _id: string; passwordHash: string }>('platform_users')
      .updateOne(
        { _id: userId, passwordHash: userDoc.passwordHash },
        {
          $set: {
            passwordHash: nextHash,
            mustChangePassword: false,
            updatedAt: new Date(),
          },
          $inc: { tokenVersion: 1 },
        },
      );
    if (!changed.matchedCount) throw new InvalidCredentialsError();
    await this.sessions.revokeAllForUser(userId, userId, AUTH_REVOCATION_REASONS.PASSWORD_CHANGED);
    await db
      .collection('clinic_standalone_credentials')
      .updateMany(
        { userId },
        { $set: { mustChangePassword: false, passwordChangedAt: new Date().toISOString() } },
      );
    return { changed: true };
  }

  async refresh(
    presentedToken: string,
    context?: TrustedSecurityContext,
  ): Promise<{ accessToken: string; refreshToken: string; mustChangePassword?: boolean }> {
    const startedAt = performance.now();
    let rotationMs = 0;
    let identityAndRolesMs = 0;
    let signingMs = 0;
    try {
      const rotationStartedAt = performance.now();
      let rotated: Awaited<ReturnType<RefreshTokenService['rotate']>>;
      try {
        rotated = await this.refreshTokens.rotate(presentedToken, context);
      } finally {
        rotationMs = Math.round(performance.now() - rotationStartedAt);
      }

      const lookupStartedAt = performance.now();
      let user: Awaited<ReturnType<PlatformUserPersistencePort['findAuthRecordById']>>;
      let roles: Awaited<ReturnType<PlatformAuthorizationService['getRoleIdsByUserId']>>;
      let mustChangePassword = false;
      try {
        [user, roles] = await Promise.all([
          this.users.findAuthRecordById(rotated.session.userId),
          this.authorization.getRoleIdsByUserId(rotated.session.userId),
        ]);
        mustChangePassword = user?.mustChangePassword === true;
        if (user && this.mongo) {
          const db = await this.mongo.getDatabase();
          const credential = await db
            .collection<{ userId: string; mustChangePassword?: boolean }>(
              'clinic_standalone_credentials',
            )
            .findOne({ userId: user.id, mustChangePassword: true });
          mustChangePassword ||= credential?.mustChangePassword === true;
        }
      } catch {
        // Rotation has committed; return the replacement cookie with the 503 so a retry
        // does not present the now-reused previous token.
        throw new RefreshRotationFailedError(rotated.refreshToken);
      } finally {
        identityAndRolesMs = Math.round(performance.now() - lookupStartedAt);
      }
      if (!user || user.status !== 'ACTIVE') throw new AccountInactiveError();

      if (!this.factors) throw new InvalidCredentialsError();
      try {
        await this.factors.assert(user.id, rotated.session.id, user.tokenVersion, false);
      } catch (error) {
        if (error instanceof AuthenticationError) throw error;
        throw new RefreshRotationFailedError(rotated.refreshToken);
      }
      const signingStartedAt = performance.now();
      try {
        const accessToken = await this.access.sign({
          sub: user.id,
          sessionId: rotated.session.id,
          tokenVersion: user.tokenVersion,
          platformRoleIds: roles,
        });
        return {
          refreshToken: rotated.refreshToken,
          accessToken,
          ...(mustChangePassword ? { mustChangePassword: true } : {}),
        };
      } finally {
        signingMs = Math.round(performance.now() - signingStartedAt);
      }
    } finally {
      if (this.config.nodeEnv === 'development') {
        this.logger.log(
          `Refresh timings ${JSON.stringify({
            rotationMs,
            identityAndRolesMs,
            signingMs,
            totalMs: Math.round(performance.now() - startedAt),
          })}`,
        );
      }
    }
  }

  static isCredentialRefreshError(error: unknown): boolean {
    return (
      error instanceof AuthenticationError ||
      error instanceof RefreshTokenInvalidError ||
      error instanceof RefreshTokenExpiredError ||
      error instanceof RefreshSessionRevokedError ||
      error instanceof RefreshSessionCompromisedError ||
      error instanceof RefreshTokenReusedError ||
      error instanceof AccountInactiveError
    );
  }

  private async recordFailure(
    record: PlatformLoginUserRecord,
  ): Promise<{ lockApplied: boolean } | undefined> {
    return this.users.recordFailedLogin(
      record.id,
      this.config.maxFailedLoginAttempts,
      this.config.loginLockMinutes,
    );
  }
}
