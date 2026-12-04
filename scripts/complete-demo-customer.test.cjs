const assert = require('node:assert/strict');
const test = require('node:test');
const { stableId, demoSite, demoProfile } = require('./complete-demo-customer.cjs');

test('demo references are stable across retries', () => {
  assert.equal(stableId('home'), stableId('home'));
  assert.notEqual(stableId('home'), stableId('services'));
  assert.match(stableId('home'), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
});

test('demo profile identifies synthetic business data without phone verification', () => {
  const profile = demoProfile();
  assert.ok(profile.registrationNumber.includes('DEMO'));
  assert.ok(profile.taxNumber.includes('DEMO'));
  assert.equal(profile.phoneE164, '+19995550101');
  assert.equal(Object.hasOwn(profile, 'phoneVerification'), false);
});

test('website fixture preserves branding schema and references only its synthetic clinic', () => {
  const initial = { slug: 'initial', brand: { fontFamily: 'Tajawal' } };
  const ref = key => ({ id: stableId(key) });
  const refs = { service: ref('service'), doctor: ref('doctor'), facility: ref('facility'), branch: ref('branch') };
  const draft = demoSite(initial, refs);
  assert.equal(initial.slug, 'initial');
  assert.equal(draft.slug, 'thanarah-demo-clinic');
  assert.equal(draft.brand.fontFamily, 'Tajawal');
  const booking = draft.pages[0].sections.find(section => section.type === 'booking');
  assert.equal(booking.content.facilityId, refs.facility.id);
  assert.equal(booking.content.branchId, refs.branch.id);
  assert.deepEqual(booking.sourceIds, [refs.doctor.id, refs.service.id]);
  assert.equal(new Set(draft.pages[0].sections.map(section => section.id)).size, 5);
});
