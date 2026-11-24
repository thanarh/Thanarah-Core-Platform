import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { JourneyTx, JourneyStore } from '../src/customer-journey/journey.store';
import { JourneyAdmin } from '../src/customer-journey/journey.admin';
import { defaultCatalog } from '../src/customer-journey/journey.model';

function harness() {
  let catalog = defaultCatalog();
  const settings = {
    replaceOne: vi.fn(async (_filter: unknown, value: unknown) => {
      catalog = value as typeof catalog;
      return { matchedCount: 1 };
    }),
  };
  const tx = {
    db: { collection: () => settings },
    session: {},
  } as unknown as JourneyTx;
  const command = vi.fn(
    async (
      _userId: string,
      _operationId: string,
      _action: string,
      _input: unknown,
      run: (work: JourneyTx) => Promise<{ result: unknown }>,
    ) => (await run(tx)).result,
  );
  const store = {
    catalog: vi.fn(async () => catalog),
    command,
  } as unknown as JourneyStore;
  const admin = new JourneyAdmin(store, {} as never, {} as never);
  return { admin, settings, getCatalog: () => catalog };
}

function readyDraft() {
  const draft = defaultCatalog().draft;
  draft.termsText = 'Approved synthetic commercial terms.';
  draft.ordersOpen = true;
  draft.services = draft.services.map((service) => ({
    ...service,
    title: 'Clinic services',
    description: 'Published synthetic clinic services.',
  }));
  draft.packages = draft.packages.map((item) => ({
    ...item,
    description: 'Published synthetic package.',
    features: ['Patient and appointment workflow'],
    published: true,
  }));
  return draft;
}

describe('Platform customer catalog management', () => {
  it('keeps enabled intake in draft until a different admin publishes it', async () => {
    const { admin, getCatalog } = harness();
    const editorId = randomUUID();
    const reviewerId = randomUUID();
    const saved = await admin.platformSaveCatalog(editorId, {
      operationId: randomUUID(),
      version: 0,
      data: readyDraft(),
    });

    expect(saved.draft.ordersOpen).toBe(true);
    expect(getCatalog().live).toBeNull();
    await expect(
      admin.platformPublishCatalog(editorId, {
        operationId: randomUUID(),
        version: saved.version,
        reason: 'Synthetic independent review',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INDEPENDENT_REVIEW_REQUIRED' });

    await admin.platformPublishCatalog(reviewerId, {
      operationId: randomUUID(),
      version: saved.version,
      reason: 'Synthetic independent review',
    });
    expect(getCatalog().live?.ordersOpen).toBe(true);
  });

  it('keeps seller policy and subscription-plan links outside platform catalog editing', async () => {
    const { admin, getCatalog } = harness();
    const seller = {
      name: 'Synthetic seller',
      address: 'Synthetic finance-owned address',
      taxNumber: 'TEST-VAT',
      prefix: 'TEST',
    };
    const sellerChange = readyDraft();
    sellerChange.seller = seller;
    await expect(
      admin.platformSaveCatalog('editor', {
        operationId: randomUUID(),
        version: 0,
        data: sellerChange,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_CATALOG_FINANCE_REVIEW_REQUIRED' });

    const planChange = readyDraft();
    planChange.packages[0].planId = '00000000-0000-4000-8000-000000000001';
    await expect(
      admin.platformSaveCatalog('editor', {
        operationId: randomUUID(),
        version: 0,
        data: planChange,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_CATALOG_PLAN_MAPPING_LOCKED' });
    expect(getCatalog().version).toBe(0);
  });
});
