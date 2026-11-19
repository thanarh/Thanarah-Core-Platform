const assert = require('node:assert/strict');
const test = require('node:test');
const {
  isSafeDevelopmentDatabaseName,
  parseArguments,
} = require('./activate-tenant-storage-dev.cjs');

test('accepts only a safe development or test database name', () => {
  assert.equal(isSafeDevelopmentDatabaseName('clinic_123_dev'), true);
  assert.equal(isSafeDevelopmentDatabaseName('clinic-test'), true);
  assert.equal(isSafeDevelopmentDatabaseName('clinic_prod'), false);
  assert.equal(isSafeDevelopmentDatabaseName('admin'), false);
  assert.equal(isSafeDevelopmentDatabaseName('clinic name_dev'), false);
});

test('requires a tenant UUID and a development database name', () => {
  assert.deepEqual(
    parseArguments(['f47ac10b-58cc-4372-a567-0e02b2c3d479', 'clinic_dev']),
    {
      help: false,
      tenantId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
      databaseName: 'clinic_dev',
    },
  );
  assert.throws(() => parseArguments(['not-a-uuid', 'clinic_dev']));
  assert.throws(() =>
    parseArguments(['f47ac10b-58cc-4372-a567-0e02b2c3d479', 'clinic_prod']),
  );
});
