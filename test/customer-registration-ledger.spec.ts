import { provisionJourneyIndexes } from '../src/customer-journey/journey.indexes';
import { createHash, randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { PasswordHasherService } from '../src/auth/security/password-hasher.service';
import { PasswordPolicyService } from '../src/auth/security/password-policy.service';
import { JourneyAccounts } from '../src/customer-journey/journey.accounts';
import { JourneyStore, type Row } from '../src/customer-journey/journey.store';
import { canonical } from '../src/internal-operations/operations.store';

it('fingerprints only public registration fields and verifies retries with Argon2id', async () => {
  const rows = new Map<string, Row>();
  const db = {
    collection: (name: string) => ({
      findOne: async () => rows.get(name),
      insertOne: async (row: Row) => rows.set(name, row),
    }),
  };
  const store = new JourneyStore({ getDatabase: async () => db } as never, {} as never);
  vi.spyOn(store, 'ready').mockResolvedValue();
  vi.spyOn(store, 'fence').mockResolvedValue();
  vi.spyOn(store, 'run').mockImplementation((fn) => fn({ db, session: {} } as never));
  const hasher = new PasswordHasherService();
  const verify = vi.spyOn(hasher, 'verify');
  const accounts = new JourneyAccounts(store, hasher, new PasswordPolicyService(), {} as never);
  const input = {
    operationId: randomUUID(),
    email: 'client@example.test',
    fullName: 'Test Client',
  };
  const request = { ...input, password: 'Synthetic-Test!2026' };
  await expect(accounts.register(request)).resolves.toEqual({ registered: true });
  const ledger = rows.get('customer_commands')!;
  const user = rows.get('platform_users')!;
  expect(user.passwordHash).toMatch(/^\$argon2id\$/);
  expect(ledger).toEqual({
    _id: input.operationId,
    userId: null,
    fingerprintVersion: 2,
    fingerprint: createHash('sha256')
      .update(canonical({ userId: null, action: 'customer.register', input }))
      .digest('hex'),
    result: { userId: user._id },
    createdAt: expect.any(Date),
  });
  await expect(accounts.register(request)).resolves.toEqual({ registered: true });
  expect(verify).toHaveBeenCalledWith(user.passwordHash, request.password);
  const conflict = { code: 'CUSTOMER_IDEMPOTENCY_CONFLICT' };
  await expect(
    accounts.register({ ...request, password: request.password + 'x' }),
  ).rejects.toMatchObject(conflict);
  await expect(
    accounts.register({ ...request, fullName: 'Different Client' }),
  ).rejects.toMatchObject(conflict);
  delete ledger.fingerprintVersion;
  await expect(accounts.register(request)).rejects.toMatchObject(conflict);
  expect(verify).toHaveBeenCalledTimes(2);
});

it('limits the cleanup to unversioned, anonymous ledger fingerprints', async () => {
  const updateMany = vi.fn();
  const db = {
    collection: (name: string) =>
      name === 'customer_commands' ? { updateMany } : { createIndexes: vi.fn() },
    listCollections: () => ({ hasNext: async () => true }),
  };
  await provisionJourneyIndexes(db as never);
  expect(updateMany).toHaveBeenCalledExactlyOnceWith(
    {
      userId: { $type: 'null' },
      fingerprintVersion: { $exists: false },
      fingerprint: { $exists: true },
    },
    { $unset: { fingerprint: '' } },
    { writeConcern: { w: 'majority' } },
  );
});
