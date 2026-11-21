import { randomUUID } from 'node:crypto';
import { type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import multipart from '@fastify/multipart';
import type { ConfigService } from '@nestjs/config';
import { MongoClient, Binary, type Db, type Document } from 'mongodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import { AuthenticationError } from '../src/auth/errors/auth.errors';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import { APP_CONSTANTS } from '../src/common/constants/app.constants';
import { TenantPermissionDeniedError } from '../src/tenant/tenant-authorization.errors';
import { TenantAuthorizationGuard } from '../src/tenant/tenant-authorization.guard';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import { TenantContextGuard } from '../src/tenant/tenant-context.guard';
import { TenantSubscriptionPortalController } from '../src/tenant/tenant-subscription-portal.controller';
import { MongoSubscriptionPaymentService } from '../src/platform-mongo/mongo-subscription-payment.service';
import {
  OfficialPlatformMongoClientFactory,
  PlatformMongoClientManager,
} from '../src/platform-mongo/platform-mongo.client.manager';
import {
  documentTimestamps,
  platformPlanSchema,
  subscriptionSchema,
  tenantSchema,
} from '../src/platform-mongo/platform-mongo.models';
import { provisionPlatformMongoIndexes } from '../src/platform-mongo/platform-mongo.indexes';

const uri = process.env.PHASE65_PLATFORM_MONGO_URI;
const base = process.env.PHASE65_PLATFORM_MONGO_DATABASE;
const enabled = Boolean(uri && base);
const tenantA = randomUUID();
const tenantB = randomUUID();
const planA = randomUUID();
const planB = randomUUID();
const subscriptionA = randomUUID();
const subscriptionB = randomUUID();
const userId = randomUUID();
const sessionId = randomUUID();
const actor: AuthenticatedPlatformUser = {
  userId,
  sessionId,
  tokenVersion: 1,
  platformRoleIds: [],
};
const tenantPermissions = new Set<string>();
const authorization = {
  authorize: async (_context: TrustedTenantContext, permission: string) => {
    if (!tenantPermissions.has(permission)) throw new TenantPermissionDeniedError();
  },
};

class TestPlatformAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      authenticatedPlatformUser?: AuthenticatedPlatformUser;
    }>();
    if (request.headers.authorization !== 'Bearer valid') {
      throw new AuthenticationError('AUTH_TOKEN_MISSING', 'Authorization token is required');
    }
    request.authenticatedPlatformUser = actor;
    return true;
  }
}

class TestTenantContextGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      params?: Record<string, string>;
      authenticatedPlatformUser?: AuthenticatedPlatformUser;
      trustedTenantContext?: TrustedTenantContext;
    }>();
    if (request.params?.tenantId !== tenantA || !request.authenticatedPlatformUser) {
      throw new TenantPermissionDeniedError();
    }
    request.trustedTenantContext = {
      tenantId: tenantA,
      membershipId: randomUUID(),
      platformUserId: request.authenticatedPlatformUser.userId,
    } as TrustedTenantContext;
    return true;
  }
}

describe.skipIf(!enabled)('Mongo-backed tenant subscription portal HTTP integration', () => {
  if (!enabled) return;

  let client: MongoClient;
  let db: Db;
  let manager: PlatformMongoClientManager;
  let payments: MongoSubscriptionPaymentService;
  let app: NestFastifyApplication;

  const settings = (): Parameters<MongoSubscriptionPaymentService['updateSettings']>[0] => ({
    expectedVersion: 0,
    enabled: true,
    bankName: 'Synthetic Test Bank',
    accountHolder: 'Thanarah Test Account',
    iban: 'SA0000000000000000000000',
    currencyCode: 'SAR',
  });

  beforeAll(async () => {
    if (
      !uri ||
      !base ||
      !/^mongodb:\/\/127\.0\.0\.1:45271,127\.0\.0\.1:45272,127\.0\.0\.1:45273\/\?replicaSet=rs0&retryWrites=true$/u.test(
        uri,
      ) ||
      !/^phase65_platform_[a-zA-Z0-9_]+$/u.test(base)
    ) {
      throw new Error('Only the disposable loopback MongoDB replica set is allowed');
    }

    client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    db = client.db(`${base}_portal_${randomUUID().replaceAll('-', '')}`);
    await provisionPlatformMongoIndexes(db);
    manager = new PlatformMongoClientManager(
      { platformMongoUri: uri, platformMongoDatabase: db.databaseName } as ConfigService,
      new OfficialPlatformMongoClientFactory(),
    );
    payments = new MongoSubscriptionPaymentService(manager);

    const testModule = await Test.createTestingModule({
      controllers: [TenantSubscriptionPortalController],
      providers: [
        MongoSubscriptionPaymentService,
        TenantAuthorizationGuard,
        { provide: PlatformMongoClientManager, useValue: manager },
      ],
    })
      .overrideGuard(PlatformAuthGuard)
      .useClass(TestPlatformAuthGuard)
      .overrideGuard(TenantContextGuard)
      .useClass(TestTenantContextGuard)
      .overrideGuard(TenantAuthorizationGuard)
      .useValue(new TenantAuthorizationGuard(new Reflector(), authorization as never))
      .overrideProvider(MongoSubscriptionPaymentService)
      .useValue(payments)
      .compile();

    app = testModule.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix(APP_CONSTANTS.apiPrefix);
    await app.register(multipart, {
      limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 4 },
    });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  }, 30_000);

  beforeEach(async () => {
    tenantPermissions.clear();
    tenantPermissions.add('tenant.subscriptions.read');
    tenantPermissions.add('tenant.subscriptions.payments.submit');
    for (const name of [
      'tenants',
      'platform_plans',
      'subscriptions',
      'subscription_payment_settings',
      'subscription_transfers',
      'customer_orders',
    ]) {
      await db.collection(name).deleteMany({});
    }

    const now = new Date();
    const common = { ...documentTimestamps(now), schemaVersion: 1 };
    for (const [id, slug] of [
      [tenantA, `portal-a-${tenantA.slice(0, 8)}`],
      [tenantB, `portal-b-${tenantB.slice(0, 8)}`],
    ]) {
      await db.collection('tenants').insertOne(
        tenantSchema.parse({
          _id: id,
          ...common,
          slug,
          legalName: 'Synthetic clinic',
          displayName: 'Synthetic clinic',
          status: 'ACTIVE',
          statusChangedAt: now,
          suspendedAt: null,
          deactivatedAt: null,
        }) as never,
      );
    }
    for (const [id, key, name] of [
      [planA, 'synthetic-plan-a', 'Synthetic Plan A'],
      [planB, 'synthetic-plan-b', 'Synthetic Plan B'],
    ]) {
      await db.collection('platform_plans').insertOne(
        platformPlanSchema.parse({
          _id: id,
          ...common,
          key,
          name,
          description: null,
          status: 'ACTIVE',
          statusChangedAt: now,
        }) as never,
      );
    }
    for (const [id, tenantId, planId] of [
      [subscriptionA, tenantA, planA],
      [subscriptionB, tenantB, planB],
    ]) {
      await db.collection('subscriptions').insertOne(
        subscriptionSchema.parse({
          _id: id,
          ...common,
          tenantId,
          planId,
          status: 'ACTIVE',
          startsAt: new Date(now.getTime() - 60_000),
          endsAt: new Date(now.getTime() + 86_400_000),
          cancelledAt: null,
        }) as never,
      );
    }
    await payments.updateSettings(settings(), actor);
  });

  afterAll(async () => {
    await app?.close();
    await manager?.onApplicationShutdown();
    if (
      db &&
      base &&
      /^phase65_platform_[a-zA-Z0-9_]+_portal_[a-f0-9]{32}$/u.test(db.databaseName)
    ) {
      await db.dropDatabase();
    }
    await client?.close();
  });

  it('serves the tenant subscription and bank instructions from Mongo without receipt bytes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/tenants/${tenantA}/subscription-portal`,
      headers: { authorization: 'Bearer valid' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      subscription: { id: subscriptionA, planName: 'Synthetic Plan A' },
      bankTransfer: {
        enabled: true,
        bankName: 'Synthetic Test Bank',
        currencyCode: 'SAR',
      },
      transfers: [],
    });
    expect(JSON.stringify(response.json())).not.toContain('receiptBytes');
  });

  it('rejects missing authentication and cross-tenant reads before database access', async () => {
    const unauthenticated = await app.inject({
      method: 'GET',
      url: `/api/v1/tenants/${tenantA}/subscription-portal`,
    });
    const crossTenant = await app.inject({
      method: 'GET',
      url: `/api/v1/tenants/${tenantB}/subscription-portal`,
      headers: { authorization: 'Bearer valid' },
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(crossTenant.statusCode).toBe(403);
    expect(
      await db.collection('subscription_transfers').countDocuments({ tenantId: tenantB }),
    ).toBe(0);
  });

  it('does not accept platform subscription permissions as tenant portal permissions', async () => {
    tenantPermissions.clear();
    tenantPermissions.add('subscriptions.read');
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/tenants/${tenantA}/subscription-portal`,
      headers: { authorization: 'Bearer valid' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('stores uploaded receipts in Mongo and shows the rejected review reason', async () => {
    const startsAt = new Date(Date.now() - 60_000);
    const endsAt = new Date(startsAt);
    const day = endsAt.getUTCDate();
    endsAt.setUTCDate(1);
    endsAt.setUTCMonth(endsAt.getUTCMonth() + 1);
    const lastDay = new Date(
      Date.UTC(endsAt.getUTCFullYear(), endsAt.getUTCMonth() + 1, 0),
    ).getUTCDate();
    endsAt.setUTCDate(Math.min(day, lastDay));
    await db
      .collection('subscriptions')
      .updateOne({ _id: subscriptionA }, { $set: { startsAt, endsAt } });
    await db.collection('customer_orders').insertOne(monthlyOrder(startsAt));

    const boundary = 'thanarah-mongo-test-boundary';
    const pdf = '%PDF-1.4\nSynthetic receipt';
    const payload = [
      `--${boundary}\r\n`,
      'Content-Disposition: form-data; name="receipt"; filename="receipt.pdf"\r\n',
      'Content-Type: application/pdf\r\n\r\n',
      `${pdf}\r\n`,
      `--${boundary}--\r\n`,
    ].join('');
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/tenants/${tenantA}/subscription-portal/transfers`,
      headers: {
        authorization: 'Bearer valid',
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'idempotency-key': 'tenant-portal-mongo-integration-1',
      },
      payload,
    });
    expect(response.statusCode).toBe(201);
    const submitted = response.json();
    expect(submitted).toMatchObject({
      subscriptionId: subscriptionA,
      status: 'PENDING_REVIEW',
      amountMinor: '19900',
      currencyCode: 'SAR',
    });
    expect(submitted).not.toHaveProperty('tenantId');
    expect(submitted).not.toHaveProperty('receiptBytes');

    const stored = await db.collection('subscription_transfers').findOne({ _id: submitted.id });
    expect(stored?.tenantId).toBe(tenantA);
    expect(stored?.subscriptionId).toBe(subscriptionA);
    expect(stored?.receiptBytes).toBeInstanceOf(Binary);
    expect((stored?.receiptBytes as Binary).value()).toEqual(Buffer.from(pdf));
    expect(
      await db.collection('subscription_transfers').countDocuments({ tenantId: tenantB }),
    ).toBe(0);

    await payments.reviewTransfer(
      submitted.id,
      { expectedVersion: 1, reason: 'Synthetic review rejection' },
      'REJECTED',
      actor,
    );
    const portal = await app.inject({
      method: 'GET',
      url: `/api/v1/tenants/${tenantA}/subscription-portal`,
      headers: { authorization: 'Bearer valid' },
    });
    expect(portal.json().transfers).toEqual([
      expect.objectContaining({
        id: submitted.id,
        status: 'REJECTED',
        reviewReason: 'Synthetic review rejection',
      }),
    ]);
  });

  it('blocks receipt submission without tenant payment permission and creates no transfer', async () => {
    tenantPermissions.delete('tenant.subscriptions.payments.submit');
    const before = await db
      .collection('subscription_transfers')
      .countDocuments({ tenantId: tenantA });
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/tenants/${tenantA}/subscription-portal/transfers`,
      headers: { authorization: 'Bearer valid' },
    });
    expect(response.statusCode).toBe(403);
    expect(
      await db.collection('subscription_transfers').countDocuments({ tenantId: tenantA }),
    ).toBe(before);
  });
});

function monthlyOrder(now: Date): Document & { _id: string } {
  return {
    _id: randomUUID(),
    customerId: randomUUID(),
    version: 1,
    purpose: 'NEW',
    packageCode: 'Lite',
    packageSnapshot: {
      code: 'Lite',
      description: 'Synthetic monthly package',
      features: ['Synthetic feature'],
      planId: planA,
      priceMinor: '19900',
      published: true,
    },
    requirements: [],
    termsVersion: 1,
    termsText: 'Synthetic terms for monthly clinic subscriptions.',
    profile: {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC-1',
      city: 'Riyadh',
      address: 'Synthetic address for integration tests',
      contactName: 'Synthetic Owner',
      phoneE164: '+966500000000',
    },
    status: 'DELIVERED',
    open: false,
    managerId: userId,
    clientId: null,
    tenantId: tenantA,
    subscriptionId: subscriptionA,
    parentOrderId: null,
    reason: null,
    createdAt: now,
    updatedAt: now,
    approvedBy: userId,
    activatedBy: userId,
    deliveredAt: now,
  };
}
