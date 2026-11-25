import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

interface DraftCache {
  read(tenantId: string): { expectedVersion: number; draft: Record<string, unknown> } | null;
  write(tenantId: string, expectedVersion: number, draft: Record<string, unknown>): boolean;
  clear(tenantId: string): void;
}

function loadCache(options: { blocked?: boolean } = {}): {
  cache: DraftCache;
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  const localStorage = {
    getItem(key: string): string | null {
      if (options.blocked) throw new Error('Storage unavailable');
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (options.blocked) throw new Error('Storage unavailable');
      values.set(key, value);
    },
    removeItem(key: string): void {
      if (options.blocked) throw new Error('Storage unavailable');
      values.delete(key);
    },
  };
  const window = { localStorage } as unknown as Window & typeof globalThis;
  runInNewContext(readFileSync('public/website-builder/draft-cache.js', 'utf8'), { window });
  return {
    cache: (window as unknown as { ThanarahClinicWebsiteDraftCache: DraftCache })
      .ThanarahClinicWebsiteDraftCache,
    values,
  };
}

describe('clinic website draft recovery cache', () => {
  it('stores drafts separately for each tenant and clears only the requested tenant', () => {
    const { cache, values } = loadCache();
    const firstDraft = { slug: 'clinic-one', pages: [] };
    const secondDraft = { slug: 'clinic-two', pages: [] };

    expect(cache.write('tenant-one', 4, firstDraft)).toBe(true);
    expect(cache.write('tenant-two', 9, secondDraft)).toBe(true);
    expect(cache.read('tenant-one')).toEqual({ expectedVersion: 4, draft: firstDraft });
    expect(cache.read('tenant-two')).toEqual({ expectedVersion: 9, draft: secondDraft });

    cache.clear('tenant-one');
    expect(cache.read('tenant-one')).toBeNull();
    expect(cache.read('tenant-two')).toEqual({ expectedVersion: 9, draft: secondDraft });
    expect(values.size).toBe(1);
  });

  it('rejects malformed cached entries and invalid version writes', () => {
    const { cache, values } = loadCache();
    values.set('thanarah:clinic-website-draft:tenant-one', '{"expectedVersion":-1,"draft":{}}');

    expect(cache.read('tenant-one')).toBeNull();
    expect(values.has('thanarah:clinic-website-draft:tenant-one')).toBe(false);
    expect(cache.write('tenant-one', -1, { slug: 'invalid' })).toBe(false);
  });

  it('fails safely when browser storage is unavailable', () => {
    const { cache } = loadCache({ blocked: true });

    expect(cache.read('tenant-one')).toBeNull();
    expect(cache.write('tenant-one', 0, { slug: 'clinic-one' })).toBe(false);
    expect(() => cache.clear('tenant-one')).not.toThrow();
  });
});
