import { describe, expect, it, vi } from 'vitest';
import type { Db } from 'mongodb';
import {
  PLATFORM_MONGO_INDEXES,
  verifyPlatformMongoIndexes,
} from '../src/platform-mongo/platform-mongo.indexes';
import { PlatformMongoUnavailableError } from '../src/platform-mongo/platform-mongo.errors';

function databaseFor(
  actualIndexes: (collectionName: string) => Array<Record<string, unknown>>,
  onList: () => Promise<void>,
) {
  const collection = vi.fn((collectionName: string) => ({
    listIndexes: () => ({
      toArray: async () => {
        await onList();
        return actualIndexes(collectionName);
      },
    }),
  }));
  return { db: { collection } as unknown as Db, collection };
}

describe('platform Mongo index readiness', () => {
  it('verifies every required collection with bounded parallel reads', async () => {
    let active = 0;
    let maxActive = 0;
    const { db, collection } = databaseFor(
      (name) => PLATFORM_MONGO_INDEXES[name] as unknown as Array<Record<string, unknown>>,
      () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            active -= 1;
            resolve();
          }, 2);
        });
      },
    );

    await verifyPlatformMongoIndexes(db);

    expect(collection).toHaveBeenCalledTimes(Object.keys(PLATFORM_MONGO_INDEXES).length);
    expect(maxActive).toBe(4);
  });

  it('still fails closed when any required index does not match', async () => {
    const { db } = databaseFor(
      (name) =>
        (PLATFORM_MONGO_INDEXES[name] as unknown as Array<Record<string, unknown>>).map(
          (index, position) =>
            name === Object.keys(PLATFORM_MONGO_INDEXES)[0] && position === 0
              ? { ...index, key: { unexpected: 1 } }
              : { ...index },
        ),
      async () => undefined,
    );

    await expect(verifyPlatformMongoIndexes(db)).rejects.toBeInstanceOf(
      PlatformMongoUnavailableError,
    );
  });
});
