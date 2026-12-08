const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  assertTarget,
  localDateTimeParts,
  nextUpcomingDemoSlot,
} = require('./seed-demo-development.cjs');
const { localDateTimeToUtc } = require('../dist/tenant/appointment-timezone');

const target = {
  NODE_ENV: 'development',
  PLATFORM_MONGO_DATABASE: 'synthetic_dev',
  PLATFORM_MONGO_URI: 'mongodb://127.0.0.1:27017',
  TENANT_STORAGE_PROVIDER: 'mongodb',
  TENANT_STORAGE_LAYOUT: 'shared',
  BOOTSTRAP_PASSWORD: 'unit-test-placeholder-not-a-real-password',
};
const demoRules = {
  operatingHours: Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
      .map(day => [day, [{ start: '08:00', end: '20:00' }]]),
  ),
  allowedDurationsMinutes: [30],
  minimumAdvanceNoticeMinutes: null,
};

test('accepts an explicitly configured development target without connecting', () => {
  assert.doesNotThrow(() => assertTarget(target));
});

test('selects a future appointment on the facility local date and within policy hours', () => {
  const now = new Date('2026-12-08T04:52:00.000Z');
  const slot = nextUpcomingDemoSlot(now, 'Asia/Riyadh', localDateTimeToUtc, demoRules);
  assert.equal(slot.date, '2026-12-08');
  assert.equal(slot.startsAt.toISOString(), '2026-12-08T05:00:00.000Z');
  assert.equal(slot.endsAt.getTime() - slot.startsAt.getTime(), 30 * 60 * 1000);
  assert.equal(localDateTimeParts(slot.startsAt, 'Asia/Riyadh').date, slot.date);
});

test('fails explicitly when no future slot remains inside the facility hours', () => {
  assert.throws(
    () => nextUpcomingDemoSlot(
      new Date('2026-12-08T18:00:00.000Z'),
      'Asia/Riyadh',
      localDateTimeToUtc,
      demoRules,
    ),
    /No future 30-minute appointment slot remains today/u,
  );
});

test('skips slots occupied by other appointments instead of changing their records', () => {
  const busyAppointments = [{
    startsAt: '2026-12-08T05:00:00.000Z',
    endsAt: '2026-12-08T05:30:00.000Z',
  }];
  const slot = nextUpcomingDemoSlot(
    new Date('2026-12-08T04:52:00.000Z'),
    'Asia/Riyadh',
    localDateTimeToUtc,
    demoRules,
    busyAppointments,
  );
  assert.equal(slot.startsAt.toISOString(), '2026-12-08T05:30:00.000Z');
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
