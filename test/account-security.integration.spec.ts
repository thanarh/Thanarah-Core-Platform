import { randomUUID } from 'node:crypto';
import { MongoClient, type ClientSession } from 'mongodb';
import { TOTP } from 'otpauth';
import { it, expect, describe, beforeAll, afterAll } from 'vitest';
import { SecondFactorService } from '../src/auth/services/second-factor.service';
import { digest, records, reservePortalAttempt } from '../src/auth/security/credential-state';
import { JourneyStore } from '../src/customer-journey/journey.store';
import { JourneyAccounts } from '../src/customer-journey/journey.accounts';
import { provisionJourneyIndexes } from '../src/customer-journey/journey.indexes';
import { PasswordPolicyService } from '../src/auth/security/password-policy.service';
import { PasswordHasherService } from '../src/auth/security/password-hasher.service';
import type { PlatformMongoClientManager } from '../src/platform-mongo/platform-mongo.client.manager';

describe.runIf(process.env.TEST_LOCAL_ACCOUNT_SECURITY === '1')(
  'credential lifecycle on disposable replica set',
  () => {
    const client = new MongoClient('mongodb://127.0.0.1:45321/?replicaSet=security', {
      serverSelectionTimeoutMS: 3000,
    });
    const db = client.db('security_test_' + randomUUID());
    const manager = {
      getDatabase: async () => db,
      withTransaction: async (fn: (session: ClientSession) => Promise<unknown>) =>
        client.withSession((session) => session.withTransaction(fn)),
    } as unknown as PlatformMongoClientManager;
    const messages: string[] = [];
    const mail = {
      accountOrigin: () => 'https://platform.example.test',
      sendSecurityMessage: async (_to: string, _subject: string, text: string) => {
        messages.push(text);
      },
    };
    const factors = new SecondFactorService(
      manager,
      { jwtAccessSecret: 'k'.repeat(36) } as never,
      mail as never,
    );
    const store = new JourneyStore(manager, {} as never);
    const passwords = new PasswordHasherService();
    const accounts = new JourneyAccounts(
      store,
      passwords,
      new PasswordPolicyService(),
      {} as never,
      mail as never,
    );
    beforeAll(async () => {
      await client.connect();
      await provisionJourneyIndexes(db);
      await db.collection('platform_users').createIndex({ email: 1 }, { unique: true });
    });
    afterAll(async () => {
      await db.dropDatabase();
      await client.close();
    });
    it('creates only after mailbox confirmation and resets once with session revocation', async () => {
      const email = 'test@example.test',
        password = 'Example-Unique12!',
        operationId = randomUUID();
      await accounts.register({ email, operationId, fullName: 'Test' });
      await accounts.register({ email, operationId, fullName: 'Test' });
      expect(messages).toHaveLength(1);
      expect(await db.collection('platform_users').countDocuments()).toBe(0);
      const token = messages[0]!.split('#')[1]!;
      expect(token).toHaveLength(43);
      expect(await records(db, 'account_links').findOne({ _id: digest(token) })).toBeTruthy();
      await accounts.completeLink({ token, password });
      await expect(accounts.completeLink({ token, password })).rejects.toMatchObject({
        code: 'CUSTOMER_LINK_INVALID',
      });
      const user = await records(db, 'platform_users').findOne({ email });
      expect(user?.verifiedEmail).toBe(email);
      await db
        .collection('platform_sessions')
        .insertMany([1, 2].map(() => ({ userId: user!._id, status: 'ACTIVE' })));
      await accounts.forgot({ email });
      const reset = messages.at(-1)!.split('#')[1]!;
      const results = await Promise.allSettled(
        [1, 2].map(() => accounts.completeLink({ token: reset, password: password + '2' })),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await db.collection('platform_sessions').countDocuments({ status: 'ACTIVE' })).toBe(0);
      const updated = await records(db, 'platform_users').findOne({ email });
      expect(updated?.tokenVersion).toBe(1);
      expect(await passwords.verify(updated?.passwordHash, password + '2')).toBe(true);
      await accounts.forgot({ email });
      await db
        .collection('account_links')
        .updateMany({ email }, { $set: { expiresAt: new Date(0) } });
      await expect(
        accounts.completeLink({ token: messages.at(-1)!.split('#')[1], password }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_LINK_INVALID' });
    });
    it('requires TOTP after promotion, rejects replay, forces freshness and rotates via recovery', async () => {
      const id = randomUUID(),
        email = 'staff@example.test';
      const record = {
        id,
        email,
        tokenVersion: 0,
        status: 'ACTIVE' as const,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordHash: 'dummy',
      };
      await records(db, 'platform_users').insertOne({
        _id: id,
        email,
        verifiedEmail: email,
        tokenVersion: 0,
        status: 'ACTIVE',
      });
      await db.collection('customer_accounts').insertOne({ userId: id, email });
      await factors.bind(
        id,
        'prior',
        await factors.login(record, {}),
        new Date(Date.now() + 600000),
      );
      await db.collection('tenant_memberships').insertOne({ platformUserId: id });
      await expect(factors.assert(id, 'prior', 0, true)).rejects.toThrow();
      await expect(factors.login(record, {})).rejects.toMatchObject({
        response: { code: 'AUTH_MFA_SETUP' },
      });
      const grant = messages.at(-1)!.split('\n').at(-1)!;
      const setup = await factors.prepare(record, grant);
      await expect(factors.prepare(record, grant)).rejects.toThrow();
      const factorCode = new TOTP({ secret: setup.secret }).generate();
      const proof = await factors.login(record, { factorCode, setupId: setup.setupId });
      expect(proof.version).toBe(1);
      record.tokenVersion = 1;
      await expect(factors.login(record, { factorCode })).rejects.toThrow();
      await factors.bind(
        id,
        'session',
        { ...proof, at: new Date(Date.now() - 901000) },
        new Date(Date.now() + 600000),
      );
      await factors.assert(id, 'session', 1, false);
      await expect(factors.assert(id, 'session', 1, true)).rejects.toMatchObject({
        response: { code: 'AUTH_MFA_FRESH' },
      });
      await factors.stepUp(
        id,
        'session',
        1,
        new TOTP({ secret: setup.secret }).generate({ timestamp: Date.now() + 30000 }),
      );
      await factors.assert(id, 'session', 1, true);
      await db.collection('platform_sessions').insertOne({ userId: id, status: 'ACTIVE' });
      const replacement = await factors.prepare(record, setup.codes[0]!);
      await expect(factors.prepare(record, setup.codes[0]!)).rejects.toThrow();
      await factors.login(record, {
        setupId: replacement.setupId,
        factorCode: new TOTP({ secret: replacement.secret }).generate(),
      });
      expect(
        await db.collection('platform_sessions').countDocuments({ userId: id, status: 'ACTIVE' }),
      ).toBe(0);
    });
    it('enforces durable rolling budgets across replacements, accounts and tenants', async () => {
      const reserve = (kind: 'verify' | 'send', a = 'a', p = 'p', op = 'op') =>
        reservePortalAttempt(manager, a, 't', p, kind, op);
      expect(await reserve('send')).toBe(true);
      expect(await reserve('send')).toBe(false);
      expect(await reserve('send', 'b')).toBe(false);
      for (let i = 0; i < 10; i++) expect(await reserve('verify')).toBe(true);
      expect(await reserve('verify', 'b')).toBe(false);
      expect(await reservePortalAttempt(manager, 'a', 'other', 'other', 'verify', 'other')).toBe(
        false,
      );
      const limits = records(db, 'patient_claim_limits');
      await limits.updateMany(
        {},
        {
          $set: {
            attempts: [],
            sends: Array.from({ length: 5 }, (_, i) => ({
              at: Date.now() - 120000 * (i + 1),
              operationId: String(i),
            })),
          },
        },
      );
      expect(await reserve('send')).toBe(false);
      await limits.updateMany(
        {},
        { $set: { sends: [{ at: Date.now() - 86400001, operationId: 'op' }] } },
      );
      const concurrent = await Promise.all([reserve('send'), reserve('send')]);
      expect(concurrent.sort()).toEqual([false, true]);
    });
  },
);
