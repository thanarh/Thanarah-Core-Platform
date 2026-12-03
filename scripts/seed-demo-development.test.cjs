const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assertTarget } = require('./seed-demo-development.cjs');

const target = {
  NODE_ENV: 'development',
  PLATFORM_MONGO_DATABASE: 'synthetic_dev',
  PLATFORM_MONGO_URI: 'mongodb://127.0.0.1:27017',
  TENANT_STORAGE_PROVIDER: 'mongodb',
  TENANT_STORAGE_LAYOUT: 'shared',
  BOOTSTRAP_PASSWORD: 'unit-test-placeholder-not-a-real-password',
};

test('accepts an explicitly configured development target without connecting', () => {
  assert.doesNotThrow(() => assertTarget(target));
});

for (const [key, value] of [
  ['NODE_ENV', 'production'],
  ['PLATFORM_MONGO_DATABASE', 'production'],
  ['PLATFORM_MONGO_DATABASE', 'admin'],
  ['PLATFORM_MONGO_DATABASE', 'unsafe_dev/name'],
  ['PLATFORM_MONGO_URI', ''],
  ['TENANT_STORAGE_PROVIDER', 'memory'],
  ['TENANT_STORAGE_LAYOUT', 'isolated'],
  ['BOOTSTRAP_PASSWORD', ''],
]) {
  test(`refuses an unsafe target when ${key} is invalid`, () => {
    assert.throws(() => assertTarget({ ...target, [key]: value }));
  });
}
