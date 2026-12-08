// Explicit development-only fixture. No deletion, password reset, or new platform-admin grants.
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { MongoClient } = require('mongodb');

const FIXTURE = 'thanarah-demo-clinic';
const ACTORS = [
  ['owner', 'مالك العيادة التجريبي', 'OWNER'],
  ['admin', 'مدير العيادة التجريبي', 'ADMIN'],
  ['doctor', 'الطبيب التجريبي', 'DOCTOR'],
  ['reception', 'موظف الاستقبال التجريبي', 'RECEPTIONIST'],
  ['ceo', 'الرئيس التنفيذي التجريبي', null],
  ['cto', 'الرئيس التقني التجريبي', null],
];
const AGENDA_APPOINTMENT_KEY = 'thanarah-demo-doctor-agenda';
const AGENDA_APPOINTMENT_REASON = 'موعد عرض تجريبي آلي';

function deterministicAppointmentId(tenantId, actorUserId, idempotencyKey) {
  const digest = createHash('sha256')
    .update(`${tenantId.toLowerCase()}\u0000${actorUserId.toLowerCase()}\u0000${idempotencyKey}`)
    .digest('hex')
    .slice(0, 32)
    .split('');
  digest[12] = '5';
  digest[16] = ((Number.parseInt(digest[16], 16) & 0x3) | 0x8).toString(16);
  const hex = digest.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function localDateTimeParts(instant, timeZone) {
  const values = new Map(
    new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, Number(part.value)]),
  );
  return {
    date: `${String(values.get('year')).padStart(4, '0')}-${String(values.get('month')).padStart(2, '0')}-${String(values.get('day')).padStart(2, '0')}`,
    minuteOfDay: values.get('hour') * 60 + values.get('minute'),
  };
}

function policyMinute(value) {
  if (value === '24:00') return 24 * 60;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/u.exec(value || '');
  assert.ok(match, 'The active facility policy has invalid operating hours');
  return Number(match[1]) * 60 + Number(match[2]);
}

function nextUpcomingDemoSlot(now, timeZone, localDateTimeToUtc, rules, busyAppointments = []) {
  const { date, minuteOfDay } = localDateTimeParts(now, timeZone);
  const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
    new Date(`${date}T00:00:00.000Z`).getUTCDay()
  ];
  const windows = rules?.operatingHours?.[day] || [];
  assert.ok(Array.isArray(windows) && windows.length,
    `The active facility policy has no operating hours for ${day}`);
  const duration = rules?.allowedDurationsMinutes?.includes(30) ? 30 : null;
  assert.ok(duration, 'The active facility policy must allow a 30-minute demo appointment');
  const minimumNotice = Math.max(5, Number(rules.minimumAdvanceNoticeMinutes || 0));
  const earliestMinute = minuteOfDay + minimumNotice;
  for (const window of windows) {
    const opensAt = policyMinute(window.start);
    const closesAt = policyMinute(window.end);
    const firstCandidate = Math.max(opensAt, earliestMinute);
    for (let minute = Math.ceil(firstCandidate / 30) * 30;
      minute + duration <= closesAt;
      minute += 30) {
      const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
      let startsAt;
      try {
        startsAt = localDateTimeToUtc(date, time, timeZone);
      } catch (error) {
        if (error instanceof RangeError) continue;
        throw error;
      }
      const endsAt = new Date(startsAt.getTime() + duration * 60 * 1000);
      const overlaps = busyAppointments.some(appointment =>
        new Date(appointment.startsAt).getTime() < endsAt.getTime() &&
        new Date(appointment.endsAt).getTime() > startsAt.getTime(),
      );
      if (!overlaps &&
          startsAt.getTime() >= now.getTime() + (minimumNotice + 2) * 60 * 1000) {
        return { date, startsAt, endsAt };
      }
    }
  }
  throw new Error(`No future 30-minute appointment slot remains today in ${timeZone}`);
}

function assertTarget(env) {
  assert.equal(env.NODE_ENV, 'development', 'Development mode is required');
  assert.match(env.PLATFORM_MONGO_DATABASE || '', /(?:^|[_-])(?:dev|test)(?:[_-]|$)/iu);
  assert.match(env.PLATFORM_MONGO_DATABASE || '', /^[A-Za-z0-9_-]{1,63}$/u);
  assert.equal(env.TENANT_STORAGE_PROVIDER, 'mongodb');
  assert.equal(env.TENANT_STORAGE_LAYOUT, 'shared');
  assert.ok(env.PLATFORM_MONGO_URI, 'MongoDB configuration is required');
  assert.ok(env.BOOTSTRAP_PASSWORD, 'The saved bootstrap password is required');
}

async function main() {
  assertTarget(process.env);
  assert.ok(process.argv.includes('--apply'), 'Use --apply to create the development fixture');
  const { createApplication } = require('../dist/main');
  const { documentTimestamps, platformUserSchema, tenantPermissionSchema } = require('../dist/platform-mongo/platform-mongo.models');
  const { TENANT_PERMISSION_DEFINITIONS } = require('../dist/tenant/tenant-authorization.constants');
  const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
  const { PasswordPolicyService } = require('../dist/auth/security/password-policy.service');
  const { MongoTenantStorageRegistryService } = require('../dist/platform-mongo/mongo-tenant-storage-registry.service');
  const { MongoTenantStorageActivationService } = require('../dist/platform-mongo/mongo-tenant-storage-activation.service');
  const { OperationsRecords } = require('../dist/internal-operations/operations.records');
  const { OperationsStore } = require('../dist/internal-operations/operations.store');
  const client = new MongoClient(process.env.PLATFORM_MONGO_URI, {
    serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000,
  });
  let app;
  let locked = false;
  const runId = randomUUID();
  let stage = 'preflight';
  try {
    await client.connect();
    const db = client.db(process.env.PLATFORM_MONGO_DATABASE);
    const topology = await db.admin().command({ hello: 1 });
    assert.ok(topology.setName || topology.msg === 'isdbgrid', 'Transactions are required');
    const hasher = new PasswordHasherService();
    new PasswordPolicyService().validate(process.env.BOOTSTRAP_PASSWORD);
    const admin = await db.collection('platform_users').findOne({ email: 'admin@thanarah.com', status: 'ACTIVE' });
    assert.ok(admin, 'An existing active administrator is required');
    assert.ok(await hasher.verify(admin.passwordHash, process.env.BOOTSTRAP_PASSWORD),
      'Saved bootstrap password does not match the existing administrator; no changes made');
    const manifests = db.collection('development_demo_fixtures');
    const previous = await manifests.findOne({ _id: FIXTURE });
    if (previous) {
      const lock = await manifests.updateOne(
        { _id: FIXTURE, running: { $ne: true } },
        { $set: { running: true, runId, updatedAt: new Date() } },
      );
      assert.equal(lock.modifiedCount, 1, 'Another fixture run is active; no changes made');
    } else {
      assert.equal(await db.collection('tenants').countDocuments({ slug: FIXTURE }), 0,
        'A clinic already owns the fixture slug; no changes made');
      for (const [key] of ACTORS) {
        assert.equal(await db.collection('platform_users').countDocuments({ email: `demo-${key}@example.test` }), 0,
          'An account already owns a reserved demo email; no changes made');
      }
      await manifests.insertOne({ _id: FIXTURE, running: true, runId, steps: {}, createdAt: new Date() });
    }
    locked = true;
    const completed = previous?.steps || {};
    // Persist only resource identifiers / fixture data, never passwords or session tokens.
    async function step(key, work) {
      stage = key;
      if (Object.hasOwn(completed, key)) return completed[key];
      const result = await work();
      const saved = await manifests.updateOne(
        { _id: FIXTURE, runId, running: true },
        { $set: { [`steps.${key}`]: result, updatedAt: new Date() } },
      );
      assert.equal(saved.modifiedCount, 1, 'Fixture journal could not be saved');
      completed[key] = result;
      return result;
    }
    await step('missing_permission_definitions', async () => {
      const session = client.startSession();
      let added = 0;
      try {
        await session.withTransaction(async () => {
          added = 0;
          for (const definition of TENANT_PERMISSION_DEFINITIONS) {
            const result = await db.collection('tenant_permissions').updateOne(
              { code: definition.code },
              { $setOnInsert: tenantPermissionSchema.parse({
                _id: randomUUID(), ...documentTimestamps(), schemaVersion: 1,
                code: definition.code, description: definition.description,
              }) },
              { session, upsert: true },
            );
            added += result.upsertedCount;
          }
        });
      } finally { await session.endSession(); }
      return { added, existingRoleAssignmentsChanged: false };
    });
    app = await createApplication();
    app.useLogger(false);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    async function request(method, url, payload, status, headers = {}) {
      const response = await app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
      // Do not include response bodies: authentication responses contain credentials.
      assert.ok([].concat(status).includes(response.statusCode),
        `${method} ${url}: expected ${status}, received ${response.statusCode}`);
      return response.body ? response.json() : { ok: true };
    }
    async function findAppointment(id, headers) {
      const response = await app.inject({
        method: 'GET',
        url: `${prefix}/appointments/${encodeURIComponent(id)}`,
        headers,
      });
      assert.ok([200, 404].includes(response.statusCode),
        `GET appointment: expected 200 or 404, received ${response.statusCode}`);
      return response.statusCode === 404 ? null : response.json();
    }
    const login = email => request('POST', '/api/v1/auth/login',
      { email, password: process.env.BOOTSTRAP_PASSWORD }, 200);
    const rootSession = await login(admin.email);
    const rootAuth = { authorization: `Bearer ${rootSession.accessToken}` };
    await request('GET', '/api/v1/platform/tenants?limit=1', undefined, 200, rootAuth);
    const users = await step('users', async () => {
      const passwordHash = await hasher.hash(process.env.BOOTSTRAP_PASSWORD);
      const session = client.startSession();
      const created = {};
      try {
        await session.withTransaction(async () => {
          for (const [key, fullName] of ACTORS) {
            const user = platformUserSchema.parse({
              _id: randomUUID(), ...documentTimestamps(), schemaVersion: 1,
              email: `demo-${key}@example.test`, fullName, passwordHash, status: 'ACTIVE',
              tokenVersion: 0, failedLoginAttempts: 0, lockedUntil: null,
            });
            await db.collection('platform_users').insertOne(user, { session });
            created[key] = { id: user._id, email: user.email };
          }
        });
      } finally { await session.endSession(); }
      return created;
    });
    const tenant = await step('tenant', () => request('POST', '/api/v1/platform/tenants', {
      slug: FIXTURE, legalName: 'عيادة ثنارة التجريبية - بيانات وهمية',
      displayName: 'عيادة ثنارة التجريبية',
    }, 201, rootAuth));
    const prefix = `/api/v1/tenants/${tenant.id}`;
    for (const [key, , role] of ACTORS.filter(([, , role]) => role)) {
      const membership = await step(`membership_${key}`, () => request('POST',
        `/api/v1/platform/tenants/${tenant.id}/memberships`, { platformUserId: users[key].id }, 201, rootAuth));
      users[key].membershipId = membership.id;
      await step(`activate_${key}`, () => request('POST',
        `/api/v1/platform/tenants/${tenant.id}/memberships/${membership.id}/activate`, {}, 200, rootAuth));
    }
    await step('bootstrap_roles', () => request('POST',
      `/api/v1/platform/tenants/${tenant.id}/roles/bootstrap`,
      { platformUserId: users.owner.id }, 200, rootAuth));
    const ownerSession = await login(users.owner.email);
    const ownerAuth = { authorization: `Bearer ${ownerSession.accessToken}`, 'x-tenant-id': tenant.id };
    const roleResponse = await request('GET', `${prefix}/roles`, undefined, 200, ownerAuth);
    const roles = Array.isArray(roleResponse) ? roleResponse : roleResponse.items;
    for (const [key, , role] of ACTORS.filter(([, , role]) => role && role !== 'OWNER')) {
      const roleId = roles.find(candidate => candidate.code === role)?.id;
      assert.ok(roleId, 'Required built-in clinic role is missing');
      await step(`role_${key}`, () => request('POST',
        `${prefix}/memberships/${users[key].membershipId}/roles/${roleId}`, undefined, 201, ownerAuth));
    }
    await step('storage', async () => {
      const registry = app.get(MongoTenantStorageRegistryService);
      const activation = app.get(MongoTenantStorageActivationService);
      const target = await registry.registerTarget(tenant.id, process.env.PLATFORM_MONGO_DATABASE);
      await activation.setTargetStatus(tenant.id, target.id, 'ACTIVE');
      await activation.setPrimaryTarget(tenant.id, target.id);
      return { id: target.id };
    });
    const plan = await step('plan', () => request('POST', '/api/v1/platform/plans',
      { key: 'THANARAH_DEMO_ONLY', name: 'خطة عرض تجريبية - ليست باقة تجارية' }, 201, rootAuth));
    await step('subscription', () => request('POST', '/api/v1/platform/subscriptions',
      { tenantId: tenant.id, planId: plan.id, startsAt: new Date(Date.now() - 60000).toISOString() }, 201, rootAuth));
    const facility = await step('facility', () => request('POST', `${prefix}/facilities`,
      { name: 'المركز الطبي التجريبي' }, 201, ownerAuth));
    await step('branch', () => request('POST', `${prefix}/facilities/${facility.id}/branches`,
      { name: 'الفرع التجريبي' }, 201, ownerAuth));
    const staff = await step('staff', () => request('POST', `${prefix}/staff`,
      { membershipId: users.doctor.membershipId, displayName: 'طبيب تجريبي' }, 201, ownerAuth));
    await step('staff_facility', () => request('POST', `${prefix}/staff/${staff.id}/facilities`,
      { facilityId: facility.id }, 201, ownerAuth));
    const receptionStaff = await step('reception_staff', async () => {
      const staffResponse = await request('GET', `${prefix}/staff?limit=100&offset=0`,
        undefined, 200, ownerAuth);
      const staffItems = Array.isArray(staffResponse.items) ? staffResponse.items : [];
      const existing = staffItems.find(item => item.membershipId === users.reception.membershipId);
      return existing
        ? { id: existing.id }
        : request('POST', `${prefix}/staff`,
          { membershipId: users.reception.membershipId, displayName: 'موظف استقبال تجريبي' },
          201, ownerAuth);
    });
    await step('reception_staff_facility', () => request('POST',
      `${prefix}/staff/${receptionStaff.id}/facilities`,
      { facilityId: facility.id }, 201, ownerAuth));
    const doctor = await step('doctor', () => request('POST', `${prefix}/doctors`,
      { staffId: staff.id, professionalDisplayName: 'طبيب ثنارة التجريبي' }, 201, ownerAuth));
    const service = await step('service', () => request('POST', `${prefix}/services`,
      { name: 'كشف عام تجريبي' }, 201, ownerAuth));
    await step('doctor_service', () => request('POST', `${prefix}/doctors/${doctor.id}/services`,
      { serviceId: service.id, facilityId: facility.id }, 201, ownerAuth));
    const policyUrl = `${prefix}/facilities/${facility.id}/scheduling-policy`;
    const policy = await step('policy', () => request('PUT', policyUrl, {
      timeZone: 'Asia/Riyadh', rules: {
        allowedDurationsMinutes: [30],
        operatingHours: Object.fromEntries(
          ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
            .map(day => [day, [{ start: '08:00', end: '20:00' }]])),
      },
    }, 200, ownerAuth));
    await step('policy_active', () => request('POST', `${policyUrl}/activate`,
      { expectedVersion: policy.version ?? 1 }, 200, ownerAuth));
    const patients = [];
    for (let i = 1; i <= 5; i++) {
      patients.push(await step(`patient_${i}`, () => request('POST', `${prefix}/patients`, {
        patientNumber: `DEMO-${String(i).padStart(3, '0')}`,
        firstName: 'مريض تجريبي', lastName: `${i}`,
      }, 201, ownerAuth)));
    }
    // Fixed Riyadh business hours on the next day. No messages or external calls are sent.
    const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    for (let i = 0; i < 3; i++) {
      const startsAt = new Date(`${day}T${String(9 + i).padStart(2, '0')}:00:00+03:00`);
      await step(`appointment_${i}`, () => request('POST', `${prefix}/appointments`, {
        patientId: patients[i].id, doctorId: doctor.id, facilityId: facility.id, serviceId: service.id,
        startsAt: startsAt.toISOString(), endsAt: new Date(+startsAt + 1800000).toISOString(),
      }, 201, ownerAuth));
    }
    stage = 'appointment_today';
    const effectiveZones = await request('GET',
      `${prefix}/appointments/effective-time-zones?facilityIds=${encodeURIComponent(facility.id)}`,
      undefined, 200, ownerAuth);
    const effectiveZone = effectiveZones.items.find(item => item.facilityId === facility.id);
    assert.ok(effectiveZone?.status === 'ACTIVE_POLICY' && effectiveZone.timeZone,
      'An active facility timezone policy is required for the demo doctor agenda');
    const activePolicy = await request('GET', policyUrl, undefined, 200, ownerAuth);
    assert.equal(activePolicy.status, 'ACTIVE', 'The demo scheduling policy must remain active');
    assert.equal(activePolicy.timeZone, effectiveZone.timeZone,
      'The active policy and effective facility timezone must match');
    const { localDateTimeToUtc } = require('../dist/tenant/appointment-timezone');
    const currentLocalDate = localDateTimeParts(new Date(), effectiveZone.timeZone).date;
    const daySchedule = await request('GET',
      `${prefix}/appointments?facilityId=${encodeURIComponent(facility.id)}` +
      `&doctorId=${encodeURIComponent(doctor.id)}&fromDate=${currentLocalDate}` +
      `&toDate=${currentLocalDate}&status=SCHEDULED&limit=100`,
      undefined, 200, ownerAuth);
    assert.equal(daySchedule.hasNext, false,
      'The demo doctor agenda must inspect all scheduled appointments for the local day');
    const appointmentId = deterministicAppointmentId(
      tenant.id, users.owner.id, AGENDA_APPOINTMENT_KEY,
    );
    const appointmentUrl = `${prefix}/appointments/${encodeURIComponent(appointmentId)}`;
    const busyAppointments = daySchedule.items.filter(item => item.id !== appointmentId);
    let todayAppointment = await findAppointment(appointmentId, ownerAuth);
    if (todayAppointment) {
      assert.equal(todayAppointment.id, appointmentId);
      assert.equal(todayAppointment.patientId, patients[4].id,
        'The agenda appointment must belong to its reserved synthetic patient');
      assert.equal(todayAppointment.doctorId, doctor.id);
      assert.equal(todayAppointment.facilityId, facility.id);
      assert.equal(todayAppointment.serviceId, service.id);
      assert.equal(todayAppointment.status, 'SCHEDULED');
      assert.equal(todayAppointment.reason, AGENDA_APPOINTMENT_REASON,
        'Only the marked synthetic agenda appointment may be maintained');
    } else {
      const slot = nextUpcomingDemoSlot(
        new Date(), effectiveZone.timeZone, localDateTimeToUtc, activePolicy.rules, busyAppointments,
      );
      todayAppointment = await request('POST', `${prefix}/appointments`, {
        patientId: patients[4].id,
        doctorId: doctor.id,
        facilityId: facility.id,
        serviceId: service.id,
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        reason: AGENDA_APPOINTMENT_REASON,
      }, 201, { ...ownerAuth, 'idempotency-key': AGENDA_APPOINTMENT_KEY });
      assert.equal(todayAppointment.id, appointmentId,
        'The idempotent agenda appointment must use its reserved identifier');
    }
    const isUpcomingToday = todayAppointment.status === 'SCHEDULED' &&
      localDateTimeParts(new Date(todayAppointment.startsAt), effectiveZone.timeZone).date === currentLocalDate &&
      new Date(todayAppointment.startsAt).getTime() > Date.now();
    if (!isUpcomingToday) {
      const slot = nextUpcomingDemoSlot(
        new Date(), effectiveZone.timeZone, localDateTimeToUtc, activePolicy.rules, busyAppointments,
      );
      todayAppointment = await request('POST', `${appointmentUrl}/reschedule`, {
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
      }, 200, ownerAuth);
    }
    assert.equal(todayAppointment.id, appointmentId);
    const savedAgenda = await manifests.updateOne(
      { _id: FIXTURE, runId, running: true },
      { $set: {
        'steps.appointment_today': {
          id: todayAppointment.id,
          patientId: todayAppointment.patientId,
          facilityId: todayAppointment.facilityId,
          timeZone: effectiveZone.timeZone,
        },
        updatedAt: new Date(),
      } },
    );
    assert.equal(savedAgenda.modifiedCount, 1, 'Agenda appointment journal could not be saved');
    completed.appointment_today = {
      id: todayAppointment.id,
      patientId: todayAppointment.patientId,
      facilityId: todayAppointment.facilityId,
      timeZone: effectiveZone.timeZone,
    };
    // CEO/CTO use the existing internal roles, never platform administrator roles.
    const operations = app.get(OperationsRecords);
    const opsCollection = app.get(OperationsStore).collection(db);
    const company = await step('company', async () => {
      const existing = await opsCollection.findOne({
        kind: 'units', 'data.unitType': 'COMPANY', 'data.status': 'ACTIVE',
      });
      assert.ok(!existing || existing.data.name === 'شركة ثنارة التجريبية',
        'An existing company must not receive synthetic employees automatically');
      return existing || operations.write(admin._id, 'units', { operationId: randomUUID(), data: {
        name: 'شركة ثنارة التجريبية', unitType: 'COMPANY', parentId: null, status: 'ACTIVE',
      } });
    });
    for (const role of ['ceo', 'cto']) {
      await step(`employee_${role}`, () => operations.write(admin._id, 'employees', {
        operationId: randomUUID(), data: {
          name: role === 'ceo' ? 'الرئيس التنفيذي التجريبي' : 'الرئيس التقني التجريبي',
          userId: users[role].id, unitId: company._id, jobTitle: role.toUpperCase(),
          roleIds: [role.toUpperCase()], status: 'ACTIVE',
        },
      }));
    }
    stage = 'verification';
    for (const [key, , role] of ACTORS) {
      const session = await login(users[key].email);
      const headers = { authorization: `Bearer ${session.accessToken}` };
      if (role) {
        const workspaces = await request('GET', '/api/v1/session/tenants', undefined, 200, headers);
        const workspace = workspaces.items.find(item => item.tenantId === tenant.id);
        assert.ok(workspace, 'Demo account must have a clinic workspace');
        assert.ok(Array.isArray(workspace.permissionCodes), 'Resolved permissions are required');
      } else {
        const internal = await request('GET', '/api/v1/internal/session', undefined, 200, headers);
        assert.ok(internal.permissions.includes(`dashboard.${key}`), 'Internal dashboard access is required');
        await request('GET', '/api/v1/platform/tenants', undefined, 403, headers);
      }
    }
    await request('GET', `${prefix}/patients`, undefined, 200, ownerAuth);
    await request('GET', `${prefix}/appointments`, undefined, 200, ownerAuth);
    await manifests.updateOne({ _id: FIXTURE, runId }, { $set: { verifiedAt: new Date() } });
    console.log(JSON.stringify({
      demoReady: true, clinic: tenant.displayName, patients: patients.length, appointments: 4,
      doctorAgendaAppointment: 'upcoming today in active facility timezone',
      accounts: ACTORS.map(([key, name, role]) => ({ email: users[key].email, name, role: role || key.toUpperCase() })),
      passwordSource: 'Saved BOOTSTRAP_PASSWORD; value never printed', newPlatformAdminGrants: 0,
    }));
  } catch (error) {
    // Never output driver errors, request bodies, sessions, or environment values.
    console.error(JSON.stringify({ demoReady: false, stage, errorType: error.name,
      safeReason: error.code === 'ERR_ASSERTION' ? error.message : 'Operation failed; configuration and credentials were not printed.' }));
    process.exitCode = 1;
  } finally {
    if (locked) await client.db(process.env.PLATFORM_MONGO_DATABASE).collection('development_demo_fixtures')
      .updateOne({ _id: FIXTURE, runId }, { $set: { running: false, updatedAt: new Date() } }).catch(() => {});
    if (app) await app.close();
    await client.close();
  }
}

module.exports = { assertTarget, localDateTimeParts, nextUpcomingDemoSlot };
if (require.main === module) main();
