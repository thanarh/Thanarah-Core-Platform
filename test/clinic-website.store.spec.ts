import { describe, expect, it, vi } from 'vitest';
import { ClinicWebsiteStore } from '../src/tenant/clinic-website.store';
import {
  clinicWebsiteVersionSchema,
  defaultClinicWebsiteDraft,
} from '../src/tenant/clinic-website.model';

const tenantId = 'c1e91c17-1213-41fb-a84f-3ff4a8bed1e2';
const actorId = '6ee88479-8a21-4dd7-b92a-b2d750941a52';

type FakeRow = Record<string, unknown>;

function matches(row: FakeRow, filter: FakeRow): boolean {
  return Object.entries(filter).every(([key, value]) => {
    let found: unknown = row;
    for (const part of key.split('.')) {
      found =
        typeof found === 'object' && found !== null && part in found
          ? (found as Record<string, unknown>)[part]
          : undefined;
    }
    if (value && typeof value === 'object' && '$exists' in value) {
      return Boolean(found) === (value as { $exists: boolean }).$exists;
    }
    return found === value;
  });
}

function makeStore() {
  const data = new Map<string, Map<string, FakeRow>>();
  const collection = (name: string) => {
    let rows = data.get(name);
    if (!rows) {
      rows = new Map();
      data.set(name, rows);
    }
    return {
      updateOne: vi.fn(async (filter, update, options) => {
        if (options?.upsert && !rows!.has(filter._id)) {
          rows!.set(filter._id, structuredClone(update.$setOnInsert));
        }
      }),
      findOne: vi.fn(async (filter) => {
        const direct = rows!.get(filter._id);
        const row = direct && matches(direct, filter)
          ? direct
          : [...rows!.values()].find((item) => matches(item, filter));
        return row ? structuredClone(row) : null;
      }),
      replaceOne: vi.fn(async (filter, replacement) => {
        const current = rows!.get(filter._id as string);
        if (!current || current.version !== filter.version) return { matchedCount: 0 };
        rows!.set(filter._id as string, structuredClone(replacement));
        return { matchedCount: 1 };
      }),
      insertOne: vi.fn(async (row) => {
        if (rows!.has(row._id)) {
          throw Object.assign(new Error('duplicate key'), { code: 11000 });
        }
        rows!.set(row._id, structuredClone(row));
        return { acknowledged: true };
      }),
      find: vi.fn((filter) => {
        const selected = [...rows!.values()].filter((row) => matches(row, filter));
        return {
          sort: () => ({
            limit: () => ({ toArray: async () => structuredClone(selected) }),
          }),
        };
      }),
    };
  };
  const database = {
    collection,
  };
  data.set('tenants', new Map([[tenantId, { _id: tenantId, status: 'ACTIVE' }]]));
  const mongo = {
    getDatabase: vi.fn(async () => database),
    withTransaction: vi.fn(async (operation) => operation({})),
  };
  return {
    store: new ClinicWebsiteStore(
      mongo as unknown as ConstructorParameters<typeof ClinicWebsiteStore>[0],
    ),
    mongo,
    data,
  };
}

describe('ClinicWebsiteStore', () => {
  it('reads an existing site without issuing a write', async () => {
    const { store, data } = makeStore();
    const first = await store.get(tenantId, actorId);
    const second = await store.get(tenantId, actorId);

    expect(second).toEqual(first);
    expect(data.get('clinic_website_sites')?.size).toBe(1);
  });

  it('returns the concurrently created default site after an insert race', async () => {
    const { store } = makeStore();
    const [first, second] = await Promise.all([
      store.get(tenantId, actorId),
      store.get(tenantId, actorId),
    ]);

    expect(second).toEqual(first);
  });

  it('recognizes old published history entries when reading the new visibility marker', () => {
    const legacyVersion = clinicWebsiteVersionSchema.parse({
      _id: `${tenantId}:v2`,
      tenantId,
      version: 2,
      action: 'PUBLISHED',
      draft: defaultClinicWebsiteDraft('legacy-clinic'),
      actorId,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      restoredFromVersion: null,
    });

    expect(legacyVersion.isPublished).toBe(true);
  });

  it('keeps draft edits and restoration separate from the published snapshot', async () => {
    const { store } = makeStore();
    const initial = await store.get(tenantId, actorId);
    expect(initial.currentVersion).toBe(0);

    const firstDraft = defaultClinicWebsiteDraft('clinic-first');
    firstDraft.brand.name = 'عيادة تجريبية';
    const saved = await store.saveDraft(tenantId, actorId, 0, firstDraft);
    expect(saved.currentVersion).toBe(1);

    const published = await store.publish(tenantId, actorId, 1);
    expect(published.publishedVersion).toBe(2);

    const nextDraft = { ...firstDraft, slug: 'clinic-second' };
    nextDraft.brand = { ...firstDraft.brand, name: 'مسودة جديدة' };
    const changed = await store.saveDraft(tenantId, actorId, 2, nextDraft);
    expect(changed.draft.slug).toBe('clinic-second');
    expect((await store.findPublishedBySlug('clinic-first')).draft.brand.name).toBe(
      'عيادة تجريبية',
    );
    await expect(store.findPublishedBySlug('clinic-second')).rejects.toMatchObject({
      status: 404,
    });

    const restored = await store.restore(tenantId, actorId, 1, 3);
    expect(restored.currentVersion).toBe(4);
    expect(restored.draft.slug).toBe('clinic-first');
    expect(restored.publishedVersion).toBe(2);
    expect((await store.findPublishedBySlug('clinic-first')).draft.brand.name).toBe(
      'عيادة تجريبية',
    );
  });

  it('restores a published version directly to the public site as a new version', async () => {
    const { store } = makeStore();
    await store.get(tenantId, actorId);

    const firstDraft = defaultClinicWebsiteDraft('clinic-first');
    firstDraft.brand.name = 'النسخة الأولى';
    await store.saveDraft(tenantId, actorId, 0, firstDraft);
    await store.publish(tenantId, actorId, 1);

    const secondDraft = {
      ...firstDraft,
      slug: 'clinic-second',
      brand: { ...firstDraft.brand, name: 'النسخة الثانية' },
    };
    await store.saveDraft(tenantId, actorId, 2, secondDraft);
    await store.publish(tenantId, actorId, 3);

    const restored = await store.restore(tenantId, actorId, 2, 4);
    expect(restored).toMatchObject({
      currentVersion: 5,
      publishedVersion: 5,
      status: 'PUBLISHED',
      draft: { slug: 'clinic-first', brand: { name: 'النسخة الأولى' } },
    });
    expect(await store.findPublishedBySlug('clinic-first')).toMatchObject({
      version: 5,
      draft: { brand: { name: 'النسخة الأولى' } },
    });
    await expect(store.findPublishedBySlug('clinic-second')).rejects.toMatchObject({
      status: 404,
    });

    const restoredVersion = (await store.listVersions(tenantId)).find(
      (version) => version.version === 5,
    );
    expect(restoredVersion).toMatchObject({
      action: 'RESTORED',
      isPublished: true,
      restoredFromVersion: 2,
      actorId,
    });
  });

  it('routes a verified custom domain only to its active tenant published site', async () => {
    const { store, data } = makeStore();
    await store.get(tenantId, actorId);
    const draft = defaultClinicWebsiteDraft('clinic-domain');
    await store.saveDraft(tenantId, actorId, 0, draft);
    await store.publish(tenantId, actorId, 1);
    data.set('tenant_custom_domains', new Map([[
      'domain-row',
      {
        _id: 'domain-row',
        tenantId,
        customDomain: 'clinic.example.sa',
        status: 'VERIFIED',
      },
    ]]));

    expect(await store.findPublishedByCustomDomain('clinic.example.sa')).toMatchObject({
      tenantId,
      draft: { slug: 'clinic-domain' },
    });
    await expect(store.findPublishedByCustomDomain('other.example.sa')).rejects.toMatchObject({
      status: 404,
    });
    data.get('tenants')?.set(tenantId, { _id: tenantId, status: 'SUSPENDED' });
    await expect(store.findPublishedByCustomDomain('clinic.example.sa')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('routes a clinic subdomain only to its active tenant published site', async () => {
    const { store, data } = makeStore();
    data.get('tenants')?.set(tenantId, {
      _id: tenantId,
      slug: 'north-clinic',
      status: 'ACTIVE',
    });
    await store.get(tenantId, actorId);
    const draft = defaultClinicWebsiteDraft('clinic-website-slug');
    await store.saveDraft(tenantId, actorId, 0, draft);
    await expect(store.findPublishedByTenantSlug('north-clinic')).rejects.toMatchObject({
      status: 404,
    });
    await store.publish(tenantId, actorId, 1);

    expect(await store.findPublishedByTenantSlug('north-clinic')).toMatchObject({
      tenantId,
      draft: { slug: 'clinic-website-slug' },
    });

    data.get('tenants')?.set(tenantId, {
      _id: tenantId,
      slug: 'north-clinic',
      status: 'SUSPENDED',
    });
    await expect(store.findPublishedByTenantSlug('north-clinic')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('rejects saves based on a stale version', async () => {
    const { store } = makeStore();
    await store.get(tenantId, actorId);
    await expect(
      store.saveDraft(tenantId, actorId, 9, defaultClinicWebsiteDraft('clinic-stale')),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('rejects malformed drafts as a client input error', async () => {
    const { store } = makeStore();
    await store.get(tenantId, actorId);
    await expect(store.saveDraft(tenantId, actorId, 0, { slug: '<script>' })).rejects.toMatchObject(
      {
        status: 400,
      },
    );
  });

  it('accepts Arabic page slugs generated from Arabic page titles', async () => {
    const { store } = makeStore();
    await store.get(tenantId, actorId);
    const draft = defaultClinicWebsiteDraft('clinic-arabic-pages');
    draft.pages.push({
      id: 'af69cb99-13d1-451d-bb91-f10acb3f0f84',
      slug: 'صفحة-الأطباء',
      title: 'الأطباء',
      visible: true,
      sections: [],
    });

    const saved = await store.saveDraft(tenantId, actorId, 0, draft);

    expect(saved.draft.pages[1].slug).toBe('صفحة-الأطباء');
  });
});
