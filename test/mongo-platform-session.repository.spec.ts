import type { ClientSession, Db } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import type { PlatformMongoClientManager } from '../src/platform-mongo/platform-mongo.client.manager';
import { MongoPlatformSessionRepository } from '../src/platform-mongo/mongo-platform-session.repository';

const now = new Date('2026-11-27T00:00:00.000Z');
const sessionId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const tokenFamilyId = '33333333-3333-4333-8333-333333333333';
const oldHash = 'a'.repeat(64);
const newHash = 'b'.repeat(64);

describe('MongoPlatformSessionRepository refresh rotation', () => {
  it('rotates the active session with one atomic lookup and records the old token', async () => {
    const events: string[] = [];
    const sessionDocument = {
      _id: sessionId,
      schemaVersion: 1,
      createdAt: now,
      userId,
      refreshTokenHash: oldHash,
      tokenFamilyId,
      status: 'ACTIVE',
      ipAddress: null,
      userAgent: null,
      deviceName: null,
      deviceType: null,
      browser: null,
      operatingSystem: null,
      countryCode: null,
      lastActivityAt: now,
      expiresAt: new Date('2100-01-01T00:00:00.000Z'),
      revokedAt: null,
      revokedBy: null,
      revocationReason: null,
    };
    const sessions = {
      findOne: vi.fn(async () => {
        events.push('read-session-by-token');
        return sessionDocument;
      }),
      findOneAndUpdate: vi.fn(async () => {
        events.push('update-session-token');
        return sessionDocument;
      }),
    };
    const history = {
      findOne: vi.fn(),
      insertOne: vi.fn(async () => {
        events.push('insert-token-history');
      }),
    };
    const db = {
      collection: (name: string) => {
        if (name === 'platform_sessions') return sessions;
        if (name === 'platform_refresh_token_history') return history;
        throw new Error(`Unexpected collection: ${name}`);
      },
    } as unknown as Db;
    const transactionSession = {} as ClientSession;
    const manager = {
      getDatabase: vi.fn().mockResolvedValue(db),
      withTransaction: vi.fn(async (operation: (session: ClientSession) => Promise<unknown>) =>
        operation(transactionSession),
      ),
    } as unknown as PlatformMongoClientManager;

    const repository = new MongoPlatformSessionRepository(manager);
    await expect(repository.rotateByRefreshTokenHash(oldHash, newHash, now)).resolves.toMatchObject(
      {
        kind: 'rotated',
        session: { id: sessionId, userId, refreshTokenHash: newHash, status: 'ACTIVE' },
      },
    );

    expect(events).toEqual([
      'update-session-token',
      'insert-token-history',
    ]);
    expect(sessions.findOne).not.toHaveBeenCalled();
    expect(history.insertOne).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId, tokenHash: oldHash, tokenFamilyId }),
      { session: transactionSession },
    );
    expect(sessions.findOneAndUpdate).toHaveBeenCalledWith(
      {
        refreshTokenHash: oldHash,
        status: 'ACTIVE',
        expiresAt: { $gt: now },
      },
      { $set: { refreshTokenHash: newHash, lastActivityAt: now } },
      { returnDocument: 'before', session: transactionSession },
    );
  });

  it('marks the session compromised when a token from rotation history is reused', async () => {
    const currentSession = {
      _id: sessionId,
      schemaVersion: 1,
      createdAt: now,
      userId,
      refreshTokenHash: newHash,
      tokenFamilyId,
      status: 'ACTIVE',
      ipAddress: null,
      userAgent: null,
      deviceName: null,
      deviceType: null,
      browser: null,
      operatingSystem: null,
      countryCode: null,
      lastActivityAt: now,
      expiresAt: new Date('2100-01-01T00:00:00.000Z'),
      revokedAt: null,
      revokedBy: null,
      revocationReason: null,
    };
    const historyDocument = {
      _id: '44444444-4444-4444-8444-444444444444',
      schemaVersion: 1,
      sessionId,
      tokenFamilyId,
      tokenHash: oldHash,
      rotatedAt: now,
      expiresAt: currentSession.expiresAt,
      reuseDetectedAt: null,
    };
    const sessions = {
      findOne: vi.fn(async (filter: Record<string, unknown>) =>
        '_id' in filter ? currentSession : null,
      ),
      findOneAndUpdate: vi.fn().mockResolvedValue(null),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const history = {
      findOne: vi.fn().mockResolvedValue(historyDocument),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const db = {
      collection: (name: string) => {
        if (name === 'platform_sessions') return sessions;
        if (name === 'platform_refresh_token_history') return history;
        throw new Error(`Unexpected collection: ${name}`);
      },
    } as unknown as Db;
    const transactionSession = {} as ClientSession;
    const manager = {
      getDatabase: vi.fn().mockResolvedValue(db),
      withTransaction: vi.fn(async (operation: (session: ClientSession) => Promise<unknown>) =>
        operation(transactionSession),
      ),
    } as unknown as PlatformMongoClientManager;

    const repository = new MongoPlatformSessionRepository(manager);
    await expect(repository.rotateByRefreshTokenHash(oldHash, 'c'.repeat(64), now)).resolves.toEqual(
      {
        kind: 'reused',
        sessionId,
        subjectUserId: userId,
      },
    );

    expect(sessions.updateOne).toHaveBeenCalledWith(
      { _id: sessionId },
      {
        $set: {
          status: 'COMPROMISED',
          revokedAt: now,
          revocationReason: 'Refresh token reuse detected',
        },
      },
      { session: transactionSession },
    );
    expect(history.updateOne).toHaveBeenCalledWith(
      { _id: historyDocument._id },
      { $set: { reuseDetectedAt: now } },
      { session: transactionSession },
    );
  });

  it('marks an expired current token instead of rotating it', async () => {
    const expiredSession = {
      _id: sessionId,
      schemaVersion: 1,
      createdAt: now,
      userId,
      refreshTokenHash: oldHash,
      tokenFamilyId,
      status: 'ACTIVE',
      ipAddress: null,
      userAgent: null,
      deviceName: null,
      deviceType: null,
      browser: null,
      operatingSystem: null,
      countryCode: null,
      lastActivityAt: now,
      expiresAt: new Date(now.getTime() - 1),
      revokedAt: null,
      revokedBy: null,
      revocationReason: null,
    };
    const sessions = {
      findOne: vi.fn().mockResolvedValue(expiredSession),
      findOneAndUpdate: vi.fn().mockResolvedValue(null),
      updateOne: vi.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    const history = { findOne: vi.fn() };
    const db = {
      collection: (name: string) => {
        if (name === 'platform_sessions') return sessions;
        if (name === 'platform_refresh_token_history') return history;
        throw new Error(`Unexpected collection: ${name}`);
      },
    } as unknown as Db;
    const transactionSession = {} as ClientSession;
    const manager = {
      getDatabase: vi.fn().mockResolvedValue(db),
      withTransaction: vi.fn(async (operation: (session: ClientSession) => Promise<unknown>) =>
        operation(transactionSession),
      ),
    } as unknown as PlatformMongoClientManager;

    const repository = new MongoPlatformSessionRepository(manager);
    await expect(repository.rotateByRefreshTokenHash(oldHash, newHash, now)).resolves.toEqual({
      kind: 'expired',
    });

    expect(sessions.updateOne).toHaveBeenCalledWith(
      { _id: sessionId },
      { $set: { status: 'EXPIRED' } },
      { session: transactionSession },
    );
    expect(history.findOne).not.toHaveBeenCalled();
  });
});
