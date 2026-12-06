import { describe, expect, it, vi } from 'vitest';
import type { Db } from 'mongodb';
import type { PlatformMongoClientManager } from '../src/platform-mongo/platform-mongo.client.manager';
import { MongoCentralReadinessService } from '../src/platform-mongo/mongo-central-readiness.service';
import { PLATFORM_MONGO_INDEXES } from '../src/platform-mongo/platform-mongo.indexes';

describe('Mongo central readiness', () => {
  it('reuses recent verified indexes while still checking the replica set', async () => {
    const collections = vi.fn((name: string) => ({
      listIndexes: () => ({
        toArray: async () =>
          PLATFORM_MONGO_INDEXES[name] as unknown as Array<Record<string, unknown>>,
      }),
    }));
    const db = {
      command: vi.fn().mockResolvedValue({
        setName: 'synthetic-replica-set',
        logicalSessionTimeoutMinutes: 30,
      }),
      collection: collections,
    } as unknown as Db;
    const manager = {
      configured: true,
      getDatabase: vi.fn().mockResolvedValue(db),
    } as unknown as PlatformMongoClientManager;
    const service = new MongoCentralReadinessService(manager);

    const results = await Promise.all([service.isReady(), service.isReady()]);
    const repeated = await service.isReady();

    expect(results).toEqual([true, true]);
    expect(repeated).toBe(true);
    expect(db.command).toHaveBeenCalledTimes(3);
    expect(collections).toHaveBeenCalledTimes(Object.keys(PLATFORM_MONGO_INDEXES).length);
  });
});
