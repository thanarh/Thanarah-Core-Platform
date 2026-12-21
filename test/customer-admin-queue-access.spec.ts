import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { JourneyAdmin } from '../src/customer-journey/journey.admin';
import { JourneyStore, canReadCustomerOrders } from '../src/customer-journey/journey.store';
import type { Work } from '../src/internal-operations/operations.store';
import { BUILTIN_ROLES } from '../src/internal-operations/operations.model';

function fakeWork(permissions: string[], isRoot = false): Work {
  return {
    db: {} as Work['db'],
    session: {} as Work['session'],
    actor: {
      userId: 'synthetic-user',
      employeeId: 'synthetic-employee',
      isRoot,
      permissions: permissions as Work['actor']['permissions'],
      roles: ['SYNTHETIC'],
    },
  };
}

describe('customer service order inbox access', () => {
  it('grants unassigned requests to reviewers, but keeps platform roots out', () => {
    expect(canReadCustomerOrders(fakeWork(['customers.review']).actor)).toBe(true);
    expect(canReadCustomerOrders(fakeWork(['customers.read']).actor)).toBe(true);
    expect(canReadCustomerOrders(fakeWork(['customers.manage_all']).actor)).toBe(true);
    expect(canReadCustomerOrders(fakeWork(['customers.manage_all'], true).actor)).toBe(true);
    expect(canReadCustomerOrders(fakeWork([], false).actor)).toBe(false);
  });

  it('provides a least-privilege built-in service role', () => {
    expect(BUILTIN_ROLES.CUSTOMER_SERVICE).toEqual({
      name: 'فريق خدمة العملاء',
      permissions: ['customers.read', 'customers.review'],
    });
  });

  it('scopes reviewers to their assigned and unassigned orders only', () => {
    const store = new JourneyStore({} as never, {} as never);
    expect(store.scope(fakeWork(['customers.review']))).toEqual({
      $or: [{ managerId: 'synthetic-employee' }, { managerId: null }],
    });
    expect(store.scope(fakeWork(['customers.read']))).toEqual({
      managerId: 'synthetic-employee',
    });
    expect(store.scope(fakeWork(['customers.manage_all']))).toEqual({});
  });

  it('lists newly unassigned submitted orders for a reviewer', async () => {
    const rows = {
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: vi.fn().mockResolvedValue([]),
    };
    const orders = {
      countDocuments: vi.fn().mockResolvedValue(0),
      find: vi.fn().mockReturnValue(rows),
    };
    const work = fakeWork(['customers.review']);
    const company = {
      read: vi.fn(async (_userId: string, _permission: unknown, run: (w: Work) => unknown) =>
        run({ ...work, db: { collection: () => orders } as unknown as Work['db'] }),
      ),
    };
    const store = new JourneyStore({} as never, company as never);
    const admin = new JourneyAdmin(store, {} as never, {} as never);

    await admin.list('synthetic-user', { page: 1, unassigned: true });

    const expected = {
      $and: [
        { $or: [{ managerId: 'synthetic-employee' }, { managerId: null }] },
        { managerId: null },
        { status: 'SUBMITTED' },
      ],
    };
    expect(orders.countDocuments).toHaveBeenCalledWith(expected, { session: work.session });
    expect(orders.find).toHaveBeenCalledWith(expected, { session: work.session });
    expect(rows.limit).toHaveBeenCalledWith(30);
  });

  it('does not let read-only staff request the unassigned-review inbox', async () => {
    const collection = vi.fn();
    const work = {
      ...fakeWork(['customers.read']),
      db: { collection } as unknown as Work['db'],
    };
    const company = {
      read: vi.fn(async (_userId: string, _permission: unknown, run: (w: Work) => unknown) =>
        run(work),
      ),
    };
    const store = new JourneyStore({} as never, company as never);
    const admin = new JourneyAdmin(store, {} as never, {} as never);

    await expect(admin.list('synthetic-user', { page: 1, unassigned: true })).rejects.toMatchObject(
      {
        code: 'COMPANY_PERMISSION_DENIED',
      },
    );
    expect(collection).not.toHaveBeenCalled();
  });

  it('lets platform root roles read the complete customer order queue', async () => {
    const work = fakeWork(['customers.manage_all'], true);
    const rows = {
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: vi.fn().mockResolvedValue([]),
    };
    const orders = {
      countDocuments: vi.fn().mockResolvedValue(0),
      find: vi.fn().mockReturnValue(rows),
    };
    const company = {
      read: vi.fn(async (_userId: string, _permission: unknown, run: (w: Work) => unknown) =>
        run({ ...work, db: { collection: () => orders } as unknown as Work['db'] }),
      ),
    };
    const store = new JourneyStore({} as never, company as never);
    const admin = new JourneyAdmin(store, {} as never, {} as never);

    await admin.list('synthetic-user', { page: 1 });
    expect(orders.find).toHaveBeenCalledWith({ $and: [{}] }, { session: work.session });
  });

  it('lets a reviewer claim an unassigned submitted order for themselves', async () => {
    const customerId = randomUUID();
    const employeeId = randomUUID();
    const profile = {
      legalName: 'Synthetic Clinic',
      displayName: 'Synthetic Clinic',
      registrationNumber: 'SYNTHETIC-ONLY',
      taxNumber: 'SYNTHETIC-VAT',
      city: 'Test',
      address: 'Synthetic test address',
      contactName: 'Synthetic Contact',
      phoneE164: '+966500000001',
    };
    const order = {
      _id: 'synthetic-order',
      customerId,
      version: 1,
      preliminary: true,
      purpose: 'NEW',
      packageCode: 'Lite',
      packageSnapshot: {
        code: 'Lite',
        description: 'Synthetic package',
        features: ['Synthetic feature'],
        planId: null,
        priceMinor: '19900',
        currency: 'SAR',
      },
      requirements: [],
      termsVersion: 1,
      termsText: 'Synthetic non-binding preliminary terms',
      profile,
      status: 'SUBMITTED',
      open: true,
      managerId: null,
      clientId: null,
      tenantId: null,
      subscriptionId: null,
      parentOrderId: null,
      reason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      approvedBy: null,
      activatedBy: null,
      deliveredAt: null,
    };
    const account = {
      _id: customerId,
      userId: randomUUID(),
      email: 'synthetic@example.test',
      fullName: 'Synthetic customer',
      profile,
      version: 1,
      phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const work = fakeWork(['customers.review']);
    work.actor.employeeId = employeeId;
    const dbCollection = { findOne: vi.fn(async () => account) };
    const saved = vi.fn(
      async (_w: Work, _name: string, original: typeof order, changes: object) => ({
        ...original,
        ...changes,
        version: original.version + 1,
      }),
    );
    const store = {
      company: {},
      adminOrder: vi.fn(async () => order),
      save: saved,
      adminCommand: vi.fn(async (...args: unknown[]) => {
        const permission = args[4];
        expect(permission).toBe('customers.review');
        const run = args[5] as (w: Work) => Promise<{ result: unknown }>;
        return (
          await run({
            ...work,
            db: { collection: () => dbCollection } as unknown as Work['db'],
          })
        ).result;
      }),
    };
    const admin = new JourneyAdmin(store as unknown as JourneyStore, {} as never, {} as never);

    const claimed = await admin.action('synthetic-staff', order._id, {
      operationId: randomUUID(),
      version: 1,
      action: 'claim',
      reason: 'استلام الطلب من صندوق خدمة العملاء',
    });

    expect(claimed.managerId).toBe(employeeId);
    expect(saved).toHaveBeenCalledOnce();
  });
});
