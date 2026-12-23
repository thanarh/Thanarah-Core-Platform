import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { JourneyAdmin } from '../src/customer-journey/journey.admin';
import { JourneyBilling } from '../src/customer-journey/journey.billing';
import { JourneyOrders } from '../src/customer-journey/journey.orders';
import {
  defaultCatalog,
  finalTermsAccepted,
  PRELIMINARY_ORDER_TERMS,
} from '../src/customer-journey/journey.model';
import type { JourneyStore } from '../src/customer-journey/journey.store';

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

function ordersFor(catalog = defaultCatalog()) {
  const account = {
    _id: randomUUID(),
    userId: randomUUID(),
    profile,
  };
  let savedOrder: Record<string, unknown> | null = null;
  const ordersCollection = {
    findOne: vi.fn(async () => null),
    insertOne: vi.fn(async (order: Record<string, unknown>) => {
      savedOrder = order;
      return { acknowledged: true };
    }),
  };
  const tx = {
    db: { collection: vi.fn(() => ordersCollection) },
    session: {},
  };
  const store = {
    account: vi.fn(async () => account),
    catalog: vi.fn(async () => catalog),
    command: async (
      _userId: string,
      _operationId: string,
      _action: string,
      _input: unknown,
      run: (transaction: typeof tx) => Promise<{ result: unknown }>,
    ) => (await run(tx)).result,
  } as unknown as JourneyStore;
  return {
    service: new JourneyOrders(store, {} as never),
    ordersCollection,
    savedOrder: () => savedOrder,
    account,
  };
}

describe('preliminary customer order intake', () => {
  it('creates a real customer order with non-binding terms before catalog publication', async () => {
    const h = ordersFor();
    const order = await h.service.create(h.account.userId, {
      operationId: randomUUID(),
      packageCode: 'Lite',
    });

    expect(order.status).toBe('DRAFT');
    expect(order.preliminary).toBe(true);
    expect(order.packageSnapshot.code).toBe('Lite');
    expect(order.packageSnapshot.priceMinor).toBe('19900');
    expect(order.termsVersion).toBe(1);
    expect(order.termsText).toBe(PRELIMINARY_ORDER_TERMS);
    expect(order.requirements.map((item) => item.key)).toEqual([
      'commercial-register',
      'vat-certificate',
      'clinic-logo',
    ]);
    expect(h.ordersCollection.insertOne).toHaveBeenCalledOnce();
    expect(h.savedOrder()?._id).toBe(order._id);
  });

  it('honors the platform switch that closes preliminary intake', async () => {
    const catalog = defaultCatalog();
    catalog.draft.ordersOpen = false;
    const h = ordersFor(catalog);

    await expect(
      h.service.create(h.account.userId, {
        operationId: randomUUID(),
        packageCode: 'Lite',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_ORDERS_CLOSED' });
    expect(h.ordersCollection.insertOne).not.toHaveBeenCalled();
  });

  it('requires an assigned employee before activating a preliminary request', async () => {
    const userId = randomUUID();
    const orderId = randomUUID();
    const account = {
      _id: randomUUID(),
      userId: randomUUID(),
      email: 'synthetic@example.test',
      fullName: 'Synthetic customer',
      profile,
      version: 1,
      phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const work = {
      actor: { permissions: [] },
      session: {},
      db: { collection: () => ({ findOne: async () => account }) },
    };
    const store = {
      company: { require: vi.fn() },
      adminOrder: vi.fn(async () => ({
        _id: orderId,
        version: 1,
        customerId: account._id,
        preliminary: true,
        status: 'APPROVED',
        managerId: null,
      })),
      adminCommand: async (
        _userId: string,
        _operationId: string,
        _action: string,
        _input: unknown,
        _permission: string,
        run: (transaction: typeof work) => Promise<unknown>,
      ) => run(work),
    } as unknown as JourneyStore;
    const service = new JourneyAdmin(store, {} as never, {} as never);

    await expect(
      service.action(userId, orderId, {
        operationId: randomUUID(),
        version: 1,
        action: 'activate',
        reason: 'Synthetic activation test',
        tenantId: randomUUID(),
        subscriptionId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_MANAGER_REQUIRED' });
  });

  it('keeps draft invoices for unactivated preliminary requests behind customer terms', async () => {
    const orderId = randomUUID();
    const store = {
      company: { require: vi.fn() },
      adminOrder: vi.fn(async () => ({ preliminary: true, status: 'SUBMITTED' })),
      adminCommand: async (
        _userId: string,
        _operationId: string,
        _action: string,
        _input: unknown,
        _permission: string,
        run: (work: { actor: object }) => Promise<unknown>,
      ) => run({ actor: {} }),
    } as unknown as JourneyStore;
    const service = new JourneyBilling(store);

    await expect(
      service.create(randomUUID(), orderId, {
        operationId: randomUUID(),
        subtotalMinor: '19900',
        taxMinor: '0',
        description: 'Synthetic invoice test',
        dueDate: '2026-11-26',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_PRELIMINARY_ORDER_NOT_BILLABLE' });
  });

  it('recognizes consent only for the exact current final-terms version', () => {
    const terms = {
      version: 2,
      text: 'Synthetic final terms for model validation.',
      sentAt: new Date(),
      sentBy: randomUUID(),
      acceptedAt: new Date(),
      acceptedBy: randomUUID(),
      acceptedVersion: 1,
    };
    expect(finalTermsAccepted({ preliminary: true, finalTerms: terms })).toBe(false);
    expect(
      finalTermsAccepted({
        preliminary: true,
        finalTerms: { ...terms, acceptedVersion: 2 },
      }),
    ).toBe(true);
    expect(finalTermsAccepted({ preliminary: false, finalTerms: null })).toBe(true);
  });
});
