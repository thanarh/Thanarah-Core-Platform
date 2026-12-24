import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env.schema';

describe('Render custom-domain configuration', () => {
  it('keeps Render automation disabled when its settings are absent', () => {
    expect(validateEnv({})).toMatchObject({
      RENDER_API_KEY: '',
      RENDER_SERVICE_ID: '',
    });
  });

  it('requires the API key and service ID together', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'staging',
        RENDER_API_KEY: 'synthetic-api-key',
      }),
    ).toThrow('RENDER_API_KEY and RENDER_SERVICE_ID must be configured together');
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        RENDER_SERVICE_ID: 'srv-synthetic',
      }),
    ).toThrow('RENDER_API_KEY and RENDER_SERVICE_ID must be configured together');
  });

  it('does not activate an incomplete Render setup in development', () => {
    expect(
      validateEnv({
        NODE_ENV: 'development',
        RENDER_API_KEY: 'synthetic-api-key',
      }),
    ).toMatchObject({ RENDER_SERVICE_ID: '' });
  });

  it('validates the Render service identifier before making provider calls', () => {
    expect(() =>
      validateEnv({ RENDER_API_KEY: 'synthetic-api-key', RENDER_SERVICE_ID: 'not-a-service' }),
    ).toThrow('RENDER_SERVICE_ID must be a Render service ID');
    expect(
      validateEnv({
        RENDER_API_KEY: 'synthetic-api-key',
        RENDER_SERVICE_ID: 'srv-synthetic123',
      }),
    ).toMatchObject({ RENDER_SERVICE_ID: 'srv-synthetic123' });
  });
});
