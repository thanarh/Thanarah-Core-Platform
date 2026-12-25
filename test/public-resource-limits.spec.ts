import { describe, expect, it, vi } from 'vitest';
import { MongoServerError, type Db } from 'mongodb';
import { reserveAssistant } from '../src/tenant/website-assistant-budget';
import { readWebsite, ClinicMigrationService } from '../src/tenant/clinic-migration.service';
import { MongoTenantClinicFinanceStorage } from '../src/tenant/mongo-tenant-clinic-finance.storage';

describe('bounded public work', () => {
  it('stops at the decompressed byte limit and cancels the reader', async () => {
    const cancel = vi.fn();
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(1_000_000));
          controller.enqueue(new Uint8Array(1));
        },
        cancel,
      }),
    );
    await expect(readWebsite(response)).rejects.toMatchObject({
      response: { code: 'MIGRATION_PAGE_TOO_LARGE' },
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect((await readWebsite(new Response('a'.repeat(1_000_000)))).length).toBe(1_000_000);
  });
  it('limits import requests by tenant before fetching', async () => {
    const service = new ClinicMigrationService({} as never);
    const input = { url: 'http://localhost', ownerConsentConfirmed: true as const };
    for (let i = 0; i < 3; i++)
      await expect(service.previewWebsiteImport(input, 'one')).rejects.toThrow();
    await expect(service.previewWebsiteImport(input, 'one')).rejects.toMatchObject({ status: 429 });
    await expect(service.previewWebsiteImport(input, 'two')).rejects.not.toMatchObject({
      status: 429,
    });
  });
  it('reserves IP, proof, clinic and global token limits before paid requests', async () => {
    const usage = new Map<string, number>();
    const updateOne = vi.fn(async (filter, update) => {
      const current = usage.get(filter._id) ?? 0;
      if (current > filter.used.$lte)
        throw new MongoServerError({ code: 11000, message: 'duplicate key' });
      usage.set(filter._id, current + update.$inc.used);
      return { modifiedCount: 1, upsertedCount: 0, acknowledged: true };
    });
    const db = {
      collection: () => ({ createIndex: async () => 'ttl', updateOne }),
    } as unknown as Db;
    const run = (ip: string, tenant: string, proof: string, bytes = 8192) =>
      reserveAssistant(db, ip, tenant, 'slug', 'question', proof, bytes);
    expect(await run('a', 'clinic', 'proof', 8193)).toBe(false);
    expect(updateOne).not.toHaveBeenCalled();
    expect(await run('a', 'clinic', 'proof')).toBe(true);
    expect(await run('b', 'clinic', 'proof')).toBe(false);
    expect(usage.size).toBe(5);
    expect([...usage.values()]).toContain(8192 + 256 + 280);
    for (let i = 1; i < 12; i++) expect(await run('a', 'clinic', String(i))).toBe(true);
    expect(await run('a', 'other', 'new')).toBe(false);
    for (let i = 12; i < 57; i++) expect(await run(String(i), 'clinic', String(i))).toBe(true);
    expect(await run('another', 'another', 'global')).toBe(false);
    usage.clear();
    for (let i = 0; i < 60; i++) expect(await run(String(i), 'clinic', String(i), 50)).toBe(true);
    expect(await run('new', 'clinic', 'new', 50)).toBe(false);
  });
  it('projects file bytes away before list joins, ordinary reads and reviews', async () => {
    const cursor = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: async () => [],
    };
    const collection = {
      find: vi.fn(() => cursor),
      aggregate: vi.fn(() => cursor),
      findOne: vi.fn(async () => null),
      updateOne: async () => ({ matchedCount: 1 }),
    };
    const storage = Object.assign(Object.create(MongoTenantClinicFinanceStorage.prototype), {
      getTransferCollection: async () => collection,
      assertTransferIndexes: async () => undefined,
    });
    const context = { tenantId: 'tenant' };
    await storage.listTransfers(context, {}, {});
    await storage.listTransfers(context, {}, {}, { facilityIds: ['f'], branchIds: [] });
    expect(collection.find).toHaveBeenCalledWith(expect.any(Object), {
      projection: { receiptBytes: 0 },
    });
    expect(collection.aggregate.mock.calls[0][0][1]).toEqual({ $project: { receiptBytes: 0 } });
    await storage.findTransfer(context, {}, 'transfer');
    await storage.reviewTransfer(
      context,
      {},
      'transfer',
      1,
      'REJECTED',
      'actor',
      'reason',
      new Date(),
    );
    expect(collection.findOne).toHaveBeenCalledTimes(2);
    for (const call of collection.findOne.mock.calls)
      expect(call[1]).toEqual({ projection: { receiptBytes: 0 } });
  });
});
