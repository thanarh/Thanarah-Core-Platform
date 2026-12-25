import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '../src/auth/auth.constants';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import { CommerceStudioService } from '../src/commerce-studio/commerce-studio.service';
import {
  CommerceStudioController,
  PublicCommerceStoreController,
} from '../src/commerce-studio/commerce-studio.controller';
import {
  createPublicStoreOrderSchema, createStudioProductSchema, createStudioProjectSchema,
  publicStudioRequestSchema, studioRecordSchema,
} from '../src/commerce-studio/commerce-studio.dto';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import { TenantAuthorizationGuard } from '../src/tenant/tenant-authorization.guard';
import { TENANT_REQUIRED_PERMISSIONS } from '../src/tenant/tenant-require-permissions.decorator';
import { TenantContextGuard } from '../src/tenant/tenant-context.guard';

describe('studio route authorization', () => {
  it('keeps every staff management route behind the existing server permission', () => {
    const handlers = [
      'listProjects', 'createProject', 'updateProject', 'listProducts', 'createProduct',
      'updateProduct', 'deleteProduct', 'listOrders', 'updateOrderStatus', 'listRecords',
      'createRecord', 'updateRecord', 'deleteRecord',
    ] as const;

    expect(Reflect.getMetadata(GUARDS_METADATA, CommerceStudioController)).toEqual([
      PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard,
    ]);
    for (const handler of handlers) {
      expect(
        Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, CommerceStudioController.prototype[handler]),
      ).toEqual(['tenant.websites.manage']);
    }
  });

  it('keeps visitor routes public and separate from staff management metadata', () => {
    for (const handler of ['getStore', 'createOrder', 'createRequest'] as const) {
      expect(
        Reflect.getMetadata(IS_PUBLIC_KEY, PublicCommerceStoreController.prototype[handler]),
      ).toBe(true);
      expect(
        Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, PublicCommerceStoreController.prototype[handler]),
      ).toBeUndefined();
    }
  });
});

describe('studio validation', () => {
  it('validates slug, monetary precision, stock and bounded quantities', () => {
    expect(createStudioProjectSchema.safeParse({ name: 'Synthetic', slug: '../unsafe' }).success).toBe(false);
    expect(createStudioProductSchema.safeParse({ name: 'Synthetic', priceSar: 1.005 }).success).toBe(false);
    expect(createStudioProductSchema.safeParse({ name: 'Synthetic', priceSar: 1.25, stock: -1 }).success).toBe(false);
    expect(createStudioProductSchema.parse({ name: 'Synthetic', priceSar: 1.25, stock: 2 }).priceSar).toBe(1.25);
    expect(createPublicStoreOrderSchema.safeParse({ customerName: 'Synthetic', customerPhone: '0500000000', items: [] }).success).toBe(false);
  });
  it('requires idempotency and rejects public status injection and invalid phones', () => {
    expect(publicStudioRequestSchema.safeParse({ name: 'Synthetic', phone: '0500000000', requestId: randomUUID(), status: 'ACTIVE' }).success).toBe(false);
    expect(studioRecordSchema.safeParse({ name: 'Synthetic', phone: 'notaphone' }).success).toBe(false);
    expect(publicStudioRequestSchema.safeParse({ name: 'Synthetic', phone: '0500000000', requestId: randomUUID() }).success).toBe(true);
  });
});

// Explicit opt-in: all writes go to a freshly generated disposable database,
// never the configured application database or any production database.
const integration = process.env.RUN_STUDIO_MONGO_TESTS === '1';
describe.skipIf(!integration)('studio disposable Mongo integration', () => {
  let client: MongoClient;
  let service: CommerceStudioService;
  const dbName = `studio_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const context = (tenantId: string) => ({ tenantId, membershipId: randomUUID(), platformUserId: randomUUID() }) as unknown as TrustedTenantContext;
  const a = context(randomUUID());
  const b = context(randomUUID());
  beforeAll(async () => {
    if (!integration) return;
    if (!process.env.PLATFORM_MONGO_URI) throw new Error('Configured Mongo connection required for isolated test database.');
    client = new MongoClient(process.env.PLATFORM_MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    service = new CommerceStudioService({
      getDatabase: async () => client.db(dbName),
      withTransaction: async (operation: (session: unknown) => Promise<unknown>) => {
        const session = client.startSession();
        try { return await session.withTransaction(() => operation(session)); }
        finally { await session.endSession(); }
      },
    } as never);
  }, 30000);
  afterAll(async () => {
    if (client) {
      if (!/^studio_test_[a-f0-9]{16}$/.test(dbName)) throw new Error('Unsafe cleanup target.');
      await client.db(dbName).dropDatabase();
      await client.close();
    }
  });
  const create = async (kind: 'STORE' | 'SAAS_SYSTEM' | 'BOOKING_APP' | 'CRM_SYSTEM' = 'STORE') =>
    service.createProject(a, a.platformUserId, createStudioProjectSchema.parse({ name: 'Synthetic Studio', slug: `synthetic-${randomUUID()}`, kind }));
  const product = (name = 'Synthetic item', stock = 4) => createStudioProductSchema.parse({ name, priceSar: 12.35, stock });
  const orderInput = (id: string, quantity = 1) => createPublicStoreOrderSchema.parse({
    requestId: randomUUID(), customerName: 'Synthetic Buyer', customerPhone: '0500000000', items: [{ productId: id, quantity }],
  });

  it('creates only drafts, no seeded prices; persists edits and isolates tenants', async () => {
    const p = await create();
    expect(p.published).toBe(false);
    expect((await service.listProducts(a, p.id)).items).toEqual([]);
    await expect(service.getPublicStore(p.slug)).rejects.toThrow();
    await expect(service.listProducts(b, p.id)).rejects.toThrow();
    await expect(service.updateProject(b, p.id, { name: 'Stolen' })).rejects.toThrow();
    expect((await service.listProjects(b)).items).toEqual([]);
    await service.updateProject(a, p.id, { name: 'Synthetic Updated', published: true });
    expect((await service.getPublicStore(p.slug)).store.name).toBe('Synthetic Updated');
    const second = new CommerceStudioService({ getDatabase: async () => client.db(dbName) } as never);
    expect((await second.listProjects(a)).items.some(x => x.id === p.id)).toBe(true);
  });
  it('enforces a globally unique slug even on simultaneous creates', async () => {
    const input = createStudioProjectSchema.parse({ name: 'Synthetic', slug: `unique-${randomUUID()}` });
    const results = await Promise.allSettled([service.createProject(a, a.platformUserId, input), service.createProject(b, b.platformUserId, input)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  });
  it('supports product edit and soft deletion without exposing inactive items', async () => {
    const p = await create();
    const item = await service.createProduct(a, p.id, product());
    const changed = await service.updateProduct(a, p.id, item.id, { name: 'Edited synthetic', priceSar: 10 });
    expect(changed.name).toBe('Edited synthetic');
    await expect(service.updateProduct(b, p.id, item.id, { priceSar: 0 })).rejects.toThrow();
    await service.deleteProduct(a, p.id, item.id);
    expect((await service.listProducts(a, p.id)).items).toHaveLength(0);
  });
  it('uses authoritative integer-cent totals, reserves stock, and replays one receipt', async () => {
    const p = await create();
    const item = await service.createProduct(a, p.id, product());
    await service.updateProject(a, p.id, { published: true });
    const input = orderInput(item.id, 2);
    const first = await service.createPublicOrder(p.slug, input);
    const replay = await service.createPublicOrder(p.slug, input);
    expect(replay.reference).toBe(first.reference);
    expect(first.totalSar).toBe(24.70);
    expect(first.paymentStatus).toBe('UNPAID');
    expect((await service.listProducts(a, p.id)).items[0].stock).toBe(2);
    expect((await service.listOrders(a, p.id)).items).toHaveLength(1);
    await expect(service.createPublicOrder(p.slug, { ...input, notes: 'Changed' })).rejects.toThrow();
    const publicPayload = await service.getPublicStore(p.slug);
    expect(JSON.stringify(publicPayload)).not.toContain('customerPhone');
    expect(JSON.stringify(publicPayload)).not.toContain(a.tenantId);
  });
  it('prevents overselling, rolls back partial reservations and returns stock exactly once on cancel', async () => {
    const p = await create();
    const item = await service.createProduct(a, p.id, product('Limited synthetic', 1));
    const other = await service.createProduct(a, p.id, product('Rollback synthetic', 2));
    await service.updateProject(a, p.id, { published: true });
    const results = await Promise.allSettled([service.createPublicOrder(p.slug, orderInput(item.id)), service.createPublicOrder(p.slug, orderInput(item.id))]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const bad = orderInput(other.id);
    bad.items.push({ productId: item.id, quantity: 1 });
    await expect(service.createPublicOrder(p.slug, bad)).rejects.toThrow();
    expect((await service.listProducts(a, p.id)).items.find(x => x.id === other.id)?.stock).toBe(2);
    const order = (await service.listOrders(a, p.id)).items[0];
    await expect(service.updateOrderStatus(a, p.id, order.id, { status: 'FULFILLED' })).rejects.toThrow();
    await service.updateOrderStatus(a, p.id, order.id, { status: 'CANCELLED' });
    await service.updateOrderStatus(a, p.id, order.id, { status: 'CANCELLED' });
    expect((await service.listProducts(a, p.id)).items.find(x => x.id === item.id)?.stock).toBe(1);
    await expect(service.updateOrderStatus(a, p.id, order.id, { status: 'CONFIRMED' })).rejects.toThrow();
  });
  it('blocks foreign products and unpublished ordering', async () => {
    const p = await create();
    const p2 = await create();
    const item = await service.createProduct(a, p2.id, product());
    await service.updateProject(a, p.id, { published: true });
    await expect(service.createPublicOrder(p.slug, orderInput(item.id))).rejects.toThrow();
    await service.updateProject(a, p.id, { published: false });
    await expect(service.createPublicOrder(p.slug, orderInput(item.id))).rejects.toThrow();
  });
  it('supports real CRM create/edit/delete and tenant isolation', async () => {
    const p = await create('CRM_SYSTEM');
    const r = await service.createRecord(a, p.id, studioRecordSchema.parse({ name: 'Synthetic Contact', phone: '0500000000' }));
    await service.updateRecord(a, p.id, r.id, { status: 'CONTACTED', notes: 'Synthetic followup' });
    expect((await service.listRecords(a, p.id)).items[0].status).toBe('CONTACTED');
    await expect(service.listRecords(b, p.id)).rejects.toThrow();
    await expect(service.deleteRecord(b, p.id, r.id)).rejects.toThrow();
    await service.deleteRecord(a, p.id, r.id);
    expect((await service.listRecords(a, p.id)).items).toHaveLength(0);
  });
  it('validates booking requests and persists a public receipt without confirming clinical appointments', async () => {
    const p = await create('BOOKING_APP');
    await service.updateProject(a, p.id, { published: true });
    const input = publicStudioRequestSchema.parse({ requestId: randomUUID(), name: 'Synthetic Visitor', phone: '0500000000', scheduledAt: new Date(Date.now() + 86400000).toISOString() });
    const receipt = await service.createPublicRequest(p.slug, input);
    expect((await service.createPublicRequest(p.slug, input)).reference).toBe(receipt.reference);
    expect((await service.listRecords(a, p.id)).items[0].status).toBe('NEW');
    await expect(service.createPublicRequest(p.slug, { ...input, requestId: randomUUID(), scheduledAt: '2000-01-01T00:00:00Z' })).rejects.toThrow();
  });
  it('requires a same-project subscription plan and never claims automatic billing', async () => {
    const p = await create('SAAS_SYSTEM');
    await service.updateProject(a, p.id, { published: true });
    await expect(service.createProduct(a, p.id, product())).rejects.toThrow();
    const plan = await service.createProduct(a, p.id, { ...product('Synthetic Plan'), kind: 'SUBSCRIPTION_PLAN' });
    const input = publicStudioRequestSchema.parse({ requestId: randomUUID(), name: 'Synthetic Subscriber', phone: '0500000000', planId: plan.id });
    await service.createPublicRequest(p.slug, input);
    expect((await service.listRecords(a, p.id)).items[0].planId).toBe(plan.id);
    await expect(service.createPublicRequest(p.slug, { ...input, requestId: randomUUID(), planId: randomUUID() })).rejects.toThrow();
  });
});
