import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { JourneyInquiries } from '../src/customer-journey/journey.inquiries';
import type { JourneyStore } from '../src/customer-journey/journey.store';
import type { Work } from '../src/internal-operations/operations.store';

const employeeId = randomUUID();
function workFor(permissions: string[], isRoot = false): Work {
  return {
    db: {} as Work['db'],
    session: {} as Work['session'],
    actor: {
      userId: randomUUID(),
      employeeId,
      isRoot,
      permissions: permissions as Work['actor']['permissions'],
      roles: ['SYNTHETIC'],
    },
  };
}

function record(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-12-06T10:00:00.000Z');
  return {
    _id: randomUUID(),
    reference: `TH-${randomUUID()}`,
    fingerprint: 'synthetic-fingerprint',
    payload: {
      fullName: 'Synthetic Clinic Contact',
      email: 'clinic@example.test',
      organization: 'Synthetic Clinic',
      phone: '+966500000001',
      topic: 'clinic',
      packageCode: 'Lite',
      message: 'Synthetic business inquiry with no patient information.',
      consent: true,
      locale: 'ar',
    },
    status: 'NEW',
    managerId: null,
    version: 1,
    reason: null,
    assignedAt: null,
    closedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeService(
  permissions: string[],
  inquiry = record(),
  options: { isRoot?: boolean; matchedCount?: number } = {},
) {
  const work = workFor(permissions, options.isRoot);
  let saved = inquiry;
  const rows = {
    sort: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    toArray: vi.fn(async () => [saved]),
  };
  const collection = {
    createIndexes: vi.fn(async () => []),
    find: vi.fn(() => rows),
    findOne: vi.fn(async () => saved),
    replaceOne: vi.fn(async (_filter: unknown, replacement: typeof saved) => {
      if (options.matchedCount !== 0) saved = replacement;
      return { matchedCount: options.matchedCount ?? 1 };
    }),
  };
  work.db = { collection: () => collection } as unknown as Work['db'];
  const read = vi.fn(async (_userId: string, _permission: unknown, run: (input: Work) => unknown) =>
    run(work),
  );
  const command = vi.fn(async (...args: unknown[]) => {
    const run = args[4] as (input: Work) => Promise<{ result: unknown }>;
    return (await run(work)).result;
  });
  const service = new JourneyInquiries(
    {} as never,
    { company: { read, command } } as unknown as JourneyStore,
  );
  return { service, work, collection, read, command, getSaved: () => saved };
}

describe('customer inquiry service inbox', () => {
  it('limits reviewers to their assigned and unassigned leads', async () => {
    const { service, collection, read } = makeService(['customers.read', 'customers.review']);

    const result = await service.list('synthetic-staff');

    expect(read).toHaveBeenCalledWith('synthetic-staff', undefined, expect.any(Function));
    expect(collection.find).toHaveBeenCalledWith(
      {
        $or: [{ managerId: employeeId }, { managerId: null }],
      },
      expect.any(Object),
    );
    expect(result.items[0]).toMatchObject({
      organization: 'Synthetic Clinic',
      status: 'NEW',
      managerId: null,
      version: 1,
    });
  });

  it('pages by immutable timestamp and id without widening reviewer scope', async () => {
    const { service, collection } = makeService(['customers.review']);
    const rows = Array.from({ length: 51 }, () => record());
    collection.find().toArray.mockResolvedValueOnce(rows);
    const first = await service.list('staff', { status: 'NEW' });
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).toBe(`${rows[49].createdAt.getTime()}:${rows[49]._id}`);
    await service.list('staff', { status: 'NEW', cursor: first.nextCursor });
    expect(collection.find).toHaveBeenLastCalledWith(
      {
        $and: [
          { $or: [{ managerId: employeeId }, { managerId: null }] },
          expect.any(Object),
          {
            $or: [
              { createdAt: { $lt: rows[49].createdAt } },
              { createdAt: rows[49].createdAt, _id: { $lt: rows[49]._id } },
            ],
          },
        ],
      },
      expect.any(Object),
    );
  });
  it('only expires manager-marked spam and cancels expiry on reopen', async () => {
    const lead = record();
    const { service, getSaved } = makeService(['customers.manage_all'], lead);
    const action = { operationId: randomUUID(), action: 'spam', version: 1, reason: 'spam' };
    await expect(
      makeService(['customers.review'], lead).service.action('staff', lead._id, action),
    ).rejects.toThrow();
    await service.action('staff', lead._id, action);
    expect(getSaved()).toMatchObject({ status: 'CLOSED', spamExpiresAt: expect.any(Date) });
    await service.action('staff', lead._id, {
      ...action,
      operationId: randomUUID(),
      action: 'reopen',
      version: 2,
    });
    expect(getSaved()).not.toHaveProperty('spamExpiresAt');
  });
  it('lets platform root accounts read the complete customer inquiry inbox', async () => {
    const { service, collection } = makeService(['customers.manage_all'], record(), {
      isRoot: true,
    });

    const result = await service.list('platform-root');
    expect(collection.find).toHaveBeenCalledWith({}, expect.any(Object));
    expect(result.items).toHaveLength(1);
  });

  it('lets an authorized reviewer claim an unassigned lead and records the new version', async () => {
    const lead = record();
    const { service, command, getSaved } = makeService(['customers.review'], lead);

    const result = await service.action('synthetic-staff', lead._id, {
      operationId: randomUUID(),
      version: 1,
      action: 'claim',
      reason: 'استلمت الاستفسار للمتابعة',
    });

    expect(command).toHaveBeenCalledOnce();
    expect(command.mock.calls[0]?.[5]).toBe('customers.review');
    expect(result).toMatchObject({
      status: 'CLAIMED',
      managerId: employeeId,
      version: 2,
    });
    expect(getSaved()).toMatchObject({ status: 'CLAIMED', managerId: employeeId, version: 2 });
  });

  it('rejects a stale concurrent claim instead of overwriting a newer action', async () => {
    const lead = record();
    const { service } = makeService(['customers.review'], lead, { matchedCount: 0 });

    await expect(
      service.action('synthetic-staff', lead._id, {
        operationId: randomUUID(),
        version: 1,
        action: 'claim',
        reason: 'محاولة استلام متزامنة',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INQUIRY_VERSION_CONFLICT' });
  });

  it('can claim an older lead that predates the versioned inbox fields', async () => {
    const legacy = record();
    delete (legacy as { version?: number }).version;
    delete (legacy as { managerId?: string | null }).managerId;
    const { service, collection } = makeService(['customers.review'], legacy);

    await service.action('synthetic-staff', legacy._id, {
      operationId: randomUUID(),
      version: 1,
      action: 'claim',
      reason: 'استلام استفسار قديم',
    });

    expect(collection.replaceOne).toHaveBeenCalledWith(
      { _id: legacy._id, version: { $exists: false } },
      expect.objectContaining({ status: 'CLAIMED', managerId: employeeId, version: 2 }),
      expect.any(Object),
    );
  });
});
