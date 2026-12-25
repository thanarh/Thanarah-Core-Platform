import { provisionJourneyIndexes } from '../src/customer-journey/journey.indexes';
import { createHash, randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { PasswordHasherService } from '../src/auth/security/password-hasher.service';
import { PasswordPolicyService } from '../src/auth/security/password-policy.service';
import { JourneyAccounts } from '../src/customer-journey/journey.accounts';
import { JourneyStore, type Row } from '../src/customer-journey/journey.store';
import { canonical } from '../src/internal-operations/operations.store';

it('fingerprints only public registration fields and defers passwords until mailbox proof', async () => {
  const rows = new Map<string, Row>();
  const db = {
    collection: (name: string) => ({
      findOne: async () => rows.get(name),
      updateOne: async (_filter: unknown, update: { $set: Row }) => rows.set(name, update.$set),
      insertOne: async (row: Row) => rows.set(name, row),
    }),
  };
  const store = new JourneyStore({ getDatabase: async () => db } as never, {} as never);
  vi.spyOn(store, 'ready').mockResolvedValue();
  vi.spyOn(store, 'fence').mockResolvedValue();
  vi.spyOn(store, 'run').mockImplementation((fn) => fn({ db, session: {} } as never));
  const hasher = new PasswordHasherService();
  const hash = vi.spyOn(hasher, 'hash');
  const sendSecurityMessage = vi.fn();
  const accounts = new JourneyAccounts(
    store,
    hasher,
    new PasswordPolicyService(),
    {} as never,
    { accountOrigin: () => 'https://example.test', sendSecurityMessage } as never,
  );
  const input = {
    operationId: randomUUID(),
    email: 'client@example.test',
    fullName: 'Test Client',
  };
  const request = { ...input, password: 'Synthetic-Test!2026' };
  await expect(accounts.register(request)).resolves.toEqual({ checkEmail: true });
  const ledger = rows.get('customer_commands')!;
  expect(rows.has('platform_users')).toBe(false);
  expect(hash).not.toHaveBeenCalled();
  expect(ledger).toEqual({
    _id: input.operationId,
    userId: null,
    fingerprintVersion: 2,
    fingerprint: createHash('sha256')
      .update(canonical({ userId: null, action: 'customer.register', input }))
      .digest('hex'),
    result: { checkEmail: true },
    createdAt: expect.any(Date),
  });
  await expect(accounts.register(request)).resolves.toEqual({ checkEmail: true });
  expect(sendSecurityMessage).toHaveBeenCalledOnce();
  const conflict = { code: 'CUSTOMER_IDEMPOTENCY_CONFLICT' };
  await expect(
    accounts.register({ ...request, password: request.password + 'x' }),
  ).resolves.toEqual({ checkEmail: true });
  await expect(
    accounts.register({ ...request, fullName: 'Different Client' }),
  ).rejects.toMatchObject(conflict);
  delete ledger.fingerprintVersion;
  await expect(accounts.register(request)).rejects.toMatchObject(conflict);
  expect(hash).not.toHaveBeenCalled();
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
