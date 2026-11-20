import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env.schema';
import { effectiveTenantStorageProvider } from '../src/tenant/tenant-storage.mode';

describe('tenant storage configuration', () => {
  it('defaults to persistent MongoDB instead of silently selecting volatile storage', () => {
    const config = validateEnv({});

    expect(config.TENANT_STORAGE_PROVIDER).toBe('mongodb');
    expect(config.TENANT_STORAGE_LAYOUT).toBe('isolated');
    expect(config.TENANT_STORAGE_MONGO_URI).toBe('');
    expect(
      effectiveTenantStorageProvider(
        config.TENANT_STORAGE_PROVIDER,
        config.NODE_ENV === 'development',
      ),
    ).toBe('mongodb');
  });

  it('selects process-local memory only when explicitly enabled in development', () => {
    expect(effectiveTenantStorageProvider('memory', true)).toBe('memory');
    expect(effectiveTenantStorageProvider('memory', false)).toBe('disabled');
  });

  it('selects MongoDB explicitly and rejects unknown provider names', () => {
    expect(effectiveTenantStorageProvider('mongodb', false)).toBe('mongodb');
    expect(() => validateEnv({ TENANT_STORAGE_PROVIDER: 'mysql' })).toThrow(
      /TENANT_STORAGE_PROVIDER/u,
    );
  });

  it('accepts shared Mongo storage as an explicit layout', () => {
    expect(validateEnv({ TENANT_STORAGE_LAYOUT: 'shared' }).TENANT_STORAGE_LAYOUT).toBe('shared');
    expect(() => validateEnv({ TENANT_STORAGE_LAYOUT: 'single' })).toThrow(
      /TENANT_STORAGE_LAYOUT/u,
    );
  });
});
