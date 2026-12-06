import { Injectable } from '@nestjs/common';
import type { Db } from 'mongodb';
import { PlatformMongoClientManager } from './platform-mongo.client.manager';
import { verifyPlatformMongoIndexes } from './platform-mongo.indexes';

const INDEX_VERIFICATION_CACHE_MS = 30_000;

@Injectable()
export class MongoCentralReadinessService {
  private indexVerificationExpiresAt = 0;
  private indexVerificationPromise?: Promise<void>;

  constructor(private readonly manager: PlatformMongoClientManager) {}

  async isReady(): Promise<boolean> {
    if (!this.manager.configured) return false;
    try {
      const db = await this.manager.getDatabase();
      const hello = await db.command({ hello: 1 });
      if (
        (!hello.setName && hello.msg !== 'isdbgrid') ||
        typeof hello.logicalSessionTimeoutMinutes !== 'number'
      )
        return false;
      await this.verifyIndexes(db);
      return true;
    } catch {
      return false;
    }
  }

  private async verifyIndexes(db: Db): Promise<void> {
    if (Date.now() < this.indexVerificationExpiresAt) return;
    if (!this.indexVerificationPromise) {
      this.indexVerificationPromise = verifyPlatformMongoIndexes(db)
        .then(() => {
          this.indexVerificationExpiresAt = Date.now() + INDEX_VERIFICATION_CACHE_MS;
        })
        .finally(() => {
          this.indexVerificationPromise = undefined;
        });
    }
    await this.indexVerificationPromise;
  }
}
