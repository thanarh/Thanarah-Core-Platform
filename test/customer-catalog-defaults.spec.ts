import { describe, expect, it } from 'vitest';
import { JourneyAccounts } from '../src/customer-journey/journey.accounts';
import {
  catalogSchema,
  defaultCatalog,
  profileInputSchema,
  profileSchema,
} from '../src/customer-journey/journey.model';
import type { JourneyStore } from '../src/customer-journey/journey.store';

function accountsFor(catalog: ReturnType<typeof defaultCatalog>) {
  const store = {
    run: async (work: (tx: unknown) => unknown) => work({}),
    catalog: async () => catalog,
  } as unknown as JourneyStore;
  return new JourneyAccounts(store, {} as never, {} as never, {} as never);
}

function publishLiveCatalog(catalog: ReturnType<typeof defaultCatalog>) {
  const live = structuredClone(catalog.draft);
  catalog.live = live;
  catalog.liveVersion = 1;
  catalog.publishedBy = '00000000-0000-4000-8000-000000000001';
  catalog.publishedAt = new Date();
  return live;
}

describe('customer catalog defaults', () => {
  it('keeps owner-provided package details in draft and opens preliminary intake', () => {
    const catalog = defaultCatalog();
    expect(catalog.live).toBeNull();
    expect(catalog.draft.registrationOpen).toBe(true);
    expect(catalog.draft.ordersOpen).toBe(true);
    expect(catalog.draft.termsText).toContain('مسودة تجريبية');
    expect(catalog.draft.services.map((item) => item.key)).toEqual([
      'clinic-operations',
      'team-access',
    ]);
    expect(catalog.draft.services.every((item) => item.published)).toBe(false);
    const [main] = catalog.draft.packages;
    expect(catalog.draft.packages).toHaveLength(1);
    expect(main).toMatchObject({
      code: 'Main',
      published: true,
      priceMinor: '49900',
      semiAnnualPriceMinor: '229900',
      annualPriceMinor: '409900',
      lifetimePriceMinor: '10099900',
    });
    expect(catalog.draft.documents.map((item) => item.key)).toEqual([
      'commercial-register',
      'vat-certificate',
      'clinic-logo',
    ]);
    expect(catalog.draft.termsText).toContain('مسودة تجريبية');
  });

  it('requires a tax number on new profiles while reading older saved profiles', () => {
    const oldProfile = {
      legalName: 'Test clinic',
      displayName: 'Test clinic',
      registrationNumber: 'TEST-REG',
      city: 'Riyadh',
      address: 'Test address',
      contactName: 'Test contact',
      phoneE164: '+966500000001',
    };
    expect(profileSchema.safeParse(oldProfile).success).toBe(true);
    expect(profileInputSchema.safeParse(oldProfile).success).toBe(false);
    expect(profileInputSchema.safeParse({ ...oldProfile, taxNumber: 'TEST-VAT' }).success).toBe(
      true,
    );
  });

  it('shows a demo catalog and accepts preliminary requests without exposing draft services', async () => {
    const catalog = defaultCatalog();
    const published = await accountsFor(catalog).publicCatalog();
    expect(published.demo).toBe(true);
    expect(published.registrationOpen).toBe(true);
    expect(published.requestOnly).toBe(true);
    expect(published.ordersOpen).toBe(true);
    expect(published.termsText).toContain('لا يصدر فاتورة أو يسجل دفعة');
    expect(published.services).toEqual([]);
    expect(published.documents.map((item) => item.key)).toEqual([
      'commercial-register',
      'vat-certificate',
      'clinic-logo',
    ]);
    expect(published.packages.map((item) => item.code)).toEqual(['Main']);
    expect(published.packages[0].lifetimePriceMinor).toBe('10099900');
    expect(published.packages.every((item) => item.published)).toBe(true);
  });

  it('lets the platform close preliminary intake before a catalog is published', async () => {
    const catalog = defaultCatalog();
    catalog.draft.ordersOpen = false;

    const published = await accountsFor(catalog).publicCatalog();

    expect(published.requestOnly).toBe(true);
    expect(published.ordersOpen).toBe(false);
    expect(published.documents).toEqual([]);
  });

  it('does not expose a saved but unpublished draft as the public demo catalog', async () => {
    const catalog = defaultCatalog();
    catalog.draft.services[0].description = 'Unreviewed private draft details';
    catalog.draft.packages[0].priceMinor = '99900';
    const published = await accountsFor(catalog).publicCatalog();
    expect(published.services).toEqual([]);
    expect(published.packages[0].priceMinor).toBe('49900');
  });

  it('shows explicitly published services when a live catalog exists', async () => {
    const catalog = defaultCatalog();
    const live = publishLiveCatalog(catalog);
    live.services[0].description = 'Approved clinic operations service.';
    live.services[0].published = true;
    live.services[1].published = false;

    const published = await accountsFor(catalog).publicCatalog();

    expect(published.demo).toBe(false);
    expect(published.services.map((item) => item.key)).toEqual(['clinic-operations']);
    expect(published.services[0].description).toBe('Approved clinic operations service.');
  });

  it('hides legacy live services without explicit publication metadata', async () => {
    const catalog = defaultCatalog();
    const live = publishLiveCatalog(catalog);
    catalog.publishedBy = null;
    catalog.publishedAt = null;
    live.services = live.services.map((service) => ({
      ...service,
      description: 'Approved service description.',
      published: true,
    }));

    const published = await accountsFor(catalog).publicCatalog();

    expect(published.demo).toBe(true);
    expect(published.services).toEqual([]);
    expect(published.termsText).toContain('لا يصدر فاتورة أو يسجل دفعة');
  });

  it('filters draft-marked services from legacy live data and keeps approved services', async () => {
    const catalog = defaultCatalog();
    const live = publishLiveCatalog(catalog);
    live.termsText = 'Approved test terms for this synthetic catalog.';
    live.services = [
      {
        key: 'clinic-operations',
        title: 'Clinic operations',
        description: 'Approved clinic operations description.',
        published: true,
      },
      {
        key: 'team-access',
        title: 'مسودة تجريبية لإدارة الفريق',
        description: 'راجع التفاصيل قبل النشر.',
        published: true,
      },
    ];

    const published = await accountsFor(catalog).publicCatalog();

    expect(published.demo).toBe(false);
    expect(published.services.map((item) => item.key)).toEqual(['clinic-operations']);
  });

  it('returns no services when an approved catalog has none approved for public display', async () => {
    const catalog = defaultCatalog();
    const live = publishLiveCatalog(catalog);
    live.services = live.services.map((service) => ({
      ...service,
      description: 'Unpublished but retained service copy.',
      published: false,
    }));

    const published = await accountsFor(catalog).publicCatalog();

    expect(published.demo).toBe(false);
    expect(published.services).toEqual([]);
  });

  it('exposes only independently published package content', async () => {
    const catalog = defaultCatalog();
    const live = publishLiveCatalog(catalog);
    live.termsText = 'Approved test terms for this synthetic catalog.';
    live.packages.push(
      { ...live.packages[0], code: 'Pro', published: false },
      { ...live.packages[0], code: 'Infinity', priceMinor: '53850' },
    );
    const published = await accountsFor(catalog).publicCatalog();
    expect(published.demo).toBe(false);
    expect(published.termsText).toBe('Approved test terms for this synthetic catalog.');
    expect(published.packages.map((item) => item.code)).toEqual(['Main', 'Infinity']);
    expect(published.packages.map((item) => item.priceMinor)).toEqual(['49900', '53850']);
  });

  it('preserves prior order intake settings when loading a catalog without the new toggle', () => {
    const catalog = defaultCatalog();
    const legacyDraft = { ...catalog.draft };
    Reflect.deleteProperty(legacyDraft, 'ordersOpen');
    const legacy = catalogSchema.parse({ ...catalog, draft: legacyDraft });
    expect(legacy.draft.ordersOpen).toBe(legacy.draft.registrationOpen);
  });
});
