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


describe('non-development MongoDB transport security', () => {
  const stagingPlatform = {
    NODE_ENV: 'staging',
    PLATFORM_MONGO_URI: 'mongodb+srv://cluster.example.test/?retryWrites=true&w=majority',
    PLATFORM_MONGO_DATABASE: 'thanarah_platform',
  };

  it('rejects a platform MongoDB connection without validated TLS in staging', () => {
    expect(() =>
      validateEnv({
        ...stagingPlatform,
        PLATFORM_MONGO_URI: 'mongodb://db.example.test/thanarah?tls=false',
      }),
    ).toThrow(/Non-development platform MongoDB connections must use TLS/u);
  });

  it('rejects platform MongoDB connections that disable certificate validation in staging', () => {
    expect(() =>
      validateEnv({
        ...stagingPlatform,
        PLATFORM_MONGO_URI: 'mongodb://db.example.test/thanarah?tls=true&tlsInsecure=true',
      }),
    ).toThrow(/certificate and hostname validation/u);
  });

  it('accepts a MongoDB SRV connection with default certificate validation in staging', () => {
    expect(validateEnv(stagingPlatform).PLATFORM_MONGO_DATABASE).toBe('thanarah_platform');
  });

  it('requires validated TLS for a separately configured tenant MongoDB connection', () => {
    expect(() =>
      validateEnv({
        ...stagingPlatform,
        TENANT_STORAGE_MONGO_URI: 'mongodb://tenant.example.test/clinic?tls=false',
      }),
    ).toThrow(/Non-development MongoDB connections must use TLS/u);
  });
});
