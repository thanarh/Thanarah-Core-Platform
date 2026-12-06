import { describe, expect, it, vi } from 'vitest';
import { MongoSubscriptionPaymentService } from '../src/platform-mongo/mongo-subscription-payment.service';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('Mongo subscription customer portal reads', () => {
  it('starts subscription, payment settings, and transfer reads concurrently', async () => {
    type Portal = Awaited<ReturnType<MongoSubscriptionPaymentService['getTenantPortal']>>;
    type Settings = Awaited<ReturnType<MongoSubscriptionPaymentService['getSettings']>>;
    type Transfers = Awaited<ReturnType<MongoSubscriptionPaymentService['listTransfers']>>;

    const service = new MongoSubscriptionPaymentService({} as never);
    const subscription = deferred<Portal['subscription']>();
    const settings = deferred<Settings>();
    const transfers = deferred<Transfers>();
    const run = vi.fn().mockReturnValue(subscription.promise);
    Object.defineProperty(service, 'run', { value: run });
    const settingsRead = vi.spyOn(service, 'getSettings').mockReturnValue(settings.promise);
    const transferRead = vi.spyOn(service, 'listTransfers').mockReturnValue(transfers.promise);

    const result = service.getTenantPortal('synthetic-tenant');

    expect(run).toHaveBeenCalledOnce();
    expect(settingsRead).toHaveBeenCalledOnce();
    expect(transferRead).toHaveBeenCalledWith({
      tenantId: 'synthetic-tenant',
      limit: 50,
      offset: 0,
    });

    subscription.resolve(null);
    settings.resolve({
      enabled: false,
      bankName: null,
      accountHolder: null,
      iban: null,
      currencyCode: 'SAR',
      version: 0,
      updatedAt: null,
      updatedBy: null,
      history: [],
    });
    transfers.resolve({ items: [], total: 0, limit: 50, offset: 0 });

    await expect(result).resolves.toMatchObject({
      subscription: null,
      bankTransfer: { enabled: false, currencyCode: 'SAR' },
      transfers: [],
    });
  });
});
