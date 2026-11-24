import { type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import { PlatformAuthorizationGuard } from '../src/auth/guards/platform-authorization.guard';
import type { PlatformAuthorizationService } from '../src/auth/services/platform-authorization.service';
import { JourneyPlatformCatalogController } from '../src/customer-journey/journey.platform-catalog.controller';
import { JourneyAdmin } from '../src/customer-journey/journey.admin';
import { AuthenticationError } from '../src/auth/errors/auth.errors';

const authenticatedUser: AuthenticatedPlatformUser = {
  userId: 'trusted-platform-admin',
  sessionId: 'trusted-session',
  tokenVersion: 1,
  platformRoleIds: ['untrusted-token-role'],
};

class TestAuthenticationGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      authenticatedPlatformUser?: AuthenticatedPlatformUser;
    }>();
    if (request.headers.authorization !== 'Bearer valid') {
      throw new AuthenticationError('AUTH_TOKEN_MISSING', 'Authorization token is required');
    }
    request.authenticatedPlatformUser = authenticatedUser;
    return true;
  }
}

describe('Platform customer catalog API', () => {
  let app: NestFastifyApplication;
  const authorization = { hasPermissions: vi.fn() };
  const admin = {
    platformCatalog: vi.fn().mockResolvedValue({ version: 0, live: null }),
    platformSaveCatalog: vi.fn().mockResolvedValue({ version: 1 }),
    platformPublishCatalog: vi.fn().mockResolvedValue({ version: 2 }),
  };

  beforeEach(async () => {
    authorization.hasPermissions.mockResolvedValue(false);
    const authorizationGuard = new PlatformAuthorizationGuard(
      new Reflector(),
      authorization as unknown as PlatformAuthorizationService,
    );
    const module = await Test.createTestingModule({
      controllers: [JourneyPlatformCatalogController],
      providers: [{ provide: JourneyAdmin, useValue: admin }, PlatformAuthorizationGuard],
    })
      .overrideGuard(PlatformAuthGuard)
      .useClass(TestAuthenticationGuard)
      .overrideGuard(PlatformAuthorizationGuard)
      .useValue(authorizationGuard)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
    vi.clearAllMocks();
  });

  it('requires authentication and platform.manage before reading the catalog', async () => {
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/v1/platform/customer-catalog',
    });
    expect(unauthenticated.statusCode).toBe(401);

    const denied = await app.inject({
      method: 'GET',
      url: '/v1/platform/customer-catalog',
      headers: { authorization: 'Bearer valid' },
    });
    expect(denied.statusCode).toBe(403);
    expect(admin.platformCatalog).not.toHaveBeenCalled();
    expect(authorization.hasPermissions).toHaveBeenCalledWith('trusted-platform-admin', [
      'platform.manage',
    ]);
  });

  it('routes catalog reads, draft updates, and publishes only for authorized admins', async () => {
    authorization.hasPermissions.mockResolvedValue(true);
    const headers = { authorization: 'Bearer valid' };

    const read = await app.inject({
      method: 'GET',
      url: '/v1/platform/customer-catalog',
      headers,
    });
    const save = await app.inject({
      method: 'PUT',
      url: '/v1/platform/customer-catalog',
      headers,
      payload: { operationId: 'save' },
    });
    const publish = await app.inject({
      method: 'POST',
      url: '/v1/platform/customer-catalog/publish',
      headers,
      payload: { operationId: 'publish' },
    });

    expect(read.statusCode).toBe(200);
    expect(save.statusCode).toBe(200);
    expect(publish.statusCode).toBe(200);
    expect(admin.platformCatalog).toHaveBeenCalledWith('trusted-platform-admin');
    expect(admin.platformSaveCatalog).toHaveBeenCalledWith('trusted-platform-admin', {
      operationId: 'save',
    });
    expect(admin.platformPublishCatalog).toHaveBeenCalledWith('trusted-platform-admin', {
      operationId: 'publish',
    });
  });
});
