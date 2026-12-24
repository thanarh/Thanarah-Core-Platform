const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { MongoClient } = require('mongodb');
const { createApplication } = require('../dist/main');
const { provisionPlatformMongoIndexes } = require('../dist/platform-mongo/platform-mongo.indexes');
const { provisionOperationsIndexes } = require('../dist/internal-operations/operations.indexes');
const { OperationsRecords } = require('../dist/internal-operations/operations.records');
const { initializeMongoReferenceData } = require('../dist/platform-mongo/platform-mongo.initialize');
const { documentTimestamps, stableAssignmentId, platformUserSchema } = require('../dist/platform-mongo/platform-mongo.models');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const { MongoTenantStorageRegistryService } = require('../dist/platform-mongo/mongo-tenant-storage-registry.service');
const { MongoTenantStorageActivationService } = require('../dist/platform-mongo/mongo-tenant-storage-activation.service');
const {
  authenticateSmartClinicActors,
  createSmartClinicActors,
  verifyClinicWebsiteLifecycle,
  verifySmartClinicJourney,
  verifySmartClinicPersistence,
} = require('./verify-smart-clinic-runtime.cjs');

function verifySmartClinicPersistenceAfterProcessRestart({
  prefix,
  actors,
  records,
}) {
  const actorHeaders = Object.fromEntries(
    ['WEBSITE_OWNER', 'DOCTOR', 'CLINICAL_SUPPORT', 'FINANCE_APPROVER'].map((role) => [
      role,
      actors[role].auth(),
    ]),
  );
  const environmentKeys = [
    'PATH',
    'HOME',
    'TMPDIR',
    'NODE_ENV',
    'PLATFORM_MONGO_URI',
    'PLATFORM_MONGO_DATABASE',
    'TENANT_STORAGE_PROVIDER',
    'TENANT_STORAGE_LAYOUT',
    'TENANT_STORAGE_MONGO_URI',
    'JWT_ACCESS_SECRET',
    'AUTH_ACCESS_TOKEN_TTL_MINUTES',
    'THROTTLE_TTL',
    'THROTTLE_LIMIT',
  ];
  const environment = Object.fromEntries(
    environmentKeys
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );
  const output = execFileSync(
    process.execPath,
    [require.resolve('./verify-mongo-restart-worker.cjs')],
    {
      input: JSON.stringify({ prefix, actorHeaders, records }),
      env: environment,
      encoding: 'utf8',
      timeout: 90_000,
      maxBuffer: 2_000_000,
    },
  );
  assert.ok(
    output.includes('MONGO_PROCESS_RESTART_PASSED'),
    'A new application process must confirm persisted clinic records',
  );
  console.log('MONGO_PROCESS_RESTART_PASSED');
}

async function verifyPatientDuplicateControls({ app, db, prefix, tenantId, tenantAuth, secondTenantAuth }) {
  const collection = db.collection('patients');
  const races = [
    {
      rule: 'phone',
      patients: [
        {
          patientNumber: 'SYNTHETIC-DUP-PHONE-A',
          firstName: 'RacePhone',
          middleName: 'Same',
          lastName: 'Patient',
          phone: '+966500000101',
          email: 'race-phone-a@example.test',
          dateOfBirth: '1980-01-01',
        },
        {
          patientNumber: 'SYNTHETIC-DUP-PHONE-B',
          firstName: 'racephone',
          middleName: 'Same',
          lastName: 'Patient',
          phone: '+966500000101',
          email: 'race-phone-b@example.test',
          dateOfBirth: '1981-01-01',
        },
      ],
    },
    {
      rule: 'email',
      patients: [
        {
          patientNumber: 'SYNTHETIC-DUP-EMAIL-A',
          firstName: 'RaceEmail',
          lastName: 'Patient',
          phone: '+966500000102',
          email: 'race-email@example.test',
          dateOfBirth: '1980-02-01',
        },
        {
          patientNumber: 'SYNTHETIC-DUP-EMAIL-B',
          firstName: 'RaceEmail',
          lastName: 'Patient',
          phone: '+966500000103',
          email: 'race-email@example.test',
          dateOfBirth: '1981-02-01',
        },
      ],
    },
    {
      rule: 'date of birth',
      patients: [
        {
          patientNumber: 'SYNTHETIC-DUP-DOB-A',
          firstName: 'RaceBirth',
          middleName: 'First',
          lastName: 'Patient',
          phone: '+966500000104',
          email: 'race-dob-a@example.test',
          dateOfBirth: '1982-03-04',
        },
        {
          patientNumber: 'SYNTHETIC-DUP-DOB-B',
          firstName: 'racebirth',
          middleName: 'Different',
          lastName: 'Patient',
          phone: '+966500000105',
          email: 'race-dob-b@example.test',
          dateOfBirth: '1982-03-04',
        },
      ],
    },
  ];

  for (const race of races) {
    const responses = await Promise.all(
      race.patients.map((payload) =>
        app.inject({
          method: 'POST',
          url: `${prefix}/patients`,
          payload,
          headers: tenantAuth(),
        }),
      ),
    );
    assert.deepEqual(
      responses.map((response) => response.statusCode).sort((left, right) => left - right),
      [201, 409],
      `The ${race.rule} duplicate race must create only one patient`,
    );
    const conflict = responses.find((response) => response.statusCode === 409);
    assert.deepEqual(conflict?.json().error, {
      code: 'PATIENT_DUPLICATE_POSSIBLE',
      message: 'A possible matching patient already exists.',
    });
    assert.equal(
      await collection.countDocuments({
        _tenantId: tenantId,
        patientNumber: { $in: race.patients.map((patient) => patient.patientNumber) },
      }),
      1,
      `Only one ${race.rule} duplicate may persist`,
    );
  }

  const phoneRace = races[0];
  const crossTenantCopy = {
    ...phoneRace.patients[0],
    patientNumber: 'SYNTHETIC-CROSS-TENANT-DUP-PHONE',
  };
  const crossTenantResponse = await app.inject({
    method: 'POST',
    url: `/api/v1/tenants/${secondTenantAuth.tenantId}/patients`,
    payload: crossTenantCopy,
    headers: secondTenantAuth.headers,
  });
  assert.equal(crossTenantResponse.statusCode, 201, crossTenantResponse.body);

  const updateSources = [
    {
      patientNumber: 'SYNTHETIC-DUP-UPDATE-A',
      firstName: 'UpdateSourceA',
      lastName: 'Patient',
      phone: '+966500000201',
      email: 'update-source-a@example.test',
    },
    {
      patientNumber: 'SYNTHETIC-DUP-UPDATE-B',
      firstName: 'UpdateSourceB',
      lastName: 'Patient',
      phone: '+966500000202',
      email: 'update-source-b@example.test',
    },
  ];
  const updateIds = [];
  for (const payload of updateSources) {
    const response = await app.inject({
      method: 'POST',
      url: `${prefix}/patients`,
      payload,
      headers: tenantAuth(),
    });
    assert.equal(response.statusCode, 201, response.body);
    updateIds.push(response.json().id);
  }
  const updateResponses = await Promise.all(
    updateIds.map((patientId) =>
      app.inject({
        method: 'PATCH',
        url: `${prefix}/patients/${patientId}`,
        payload: {
          firstName: 'ConcurrentUpdate',
          lastName: 'Patient',
          phone: '+966500000299',
        },
        headers: tenantAuth(),
      }),
    ),
  );
  assert.deepEqual(
    updateResponses.map((response) => response.statusCode).sort((left, right) => left - right),
    [200, 409],
    'Concurrent identity updates must leave at most one patient with the new identity',
  );
  assert.equal(
    updateResponses.find((response) => response.statusCode === 409)?.json().error?.code,
    'PATIENT_DUPLICATE_POSSIBLE',
  );
  const updateRecords = await collection
    .find({ _tenantId: tenantId, _id: { $in: updateIds } })
    .toArray();
  assert.equal(updateRecords.length, 2);
  assert.equal(
    updateRecords.filter(
      (patient) =>
        patient.firstName === 'ConcurrentUpdate' &&
        patient.lastName === 'Patient' &&
        patient.phone === '+966500000299',
    ).length,
    1,
    'Exactly one concurrent update may claim the duplicate identity',
  );
  assert.equal(
    updateRecords.filter(
      (patient) =>
        patient.firstName === 'UpdateSourceA' || patient.firstName === 'UpdateSourceB',
    ).length,
    1,
    'The rejected concurrent update must preserve its original patient record',
  );

  const duplicatePhoneIndex = 'tenant_patient_duplicate_phone_name_unique_idx';
  const existingIndexes = await collection.indexes();
  assert.ok(existingIndexes.some((index) => index.name === duplicatePhoneIndex));
  let indexDropped = false;
  try {
    await collection.dropIndex(duplicatePhoneIndex);
    indexDropped = true;
    const blockedNumber = 'SYNTHETIC-MISSING-DUP-INDEX';
    const blocked = await app.inject({
      method: 'POST',
      url: `${prefix}/patients`,
      payload: {
        patientNumber: blockedNumber,
        firstName: 'IndexUnavailable',
        lastName: 'Patient',
        phone: '+966500000301',
        email: 'index-unavailable@example.test',
      },
      headers: tenantAuth(),
    });
    assert.equal(blocked.statusCode, 503, blocked.body);
    assert.equal(blocked.json().error?.code, 'TENANT_STORAGE_UNAVAILABLE');
    assert.equal(
      await collection.countDocuments({ _tenantId: tenantId, patientNumber: blockedNumber }),
      0,
      'The API must not write a patient while a required duplicate index is missing',
    );
  } finally {
    if (indexDropped) {
      await collection.createIndex(
        { _tenantId: 1, firstName: 1, middleName: 1, lastName: 1, phone: 1 },
        {
          name: duplicatePhoneIndex,
          unique: true,
          partialFilterExpression: { phone: { $type: 'string' } },
          collation: { locale: 'en', strength: 2 },
        },
      );
    }
  }
  assert.ok((await collection.indexes()).some((index) => index.name === duplicatePhoneIndex));
}

async function main() {
  if (!/^phase65_platform_[A-Za-z0-9_]+_runtime$/u.test(process.env.PLATFORM_MONGO_DATABASE || '') ||
    !/^mongodb:\/\/127\.0\.0\.1:45271,127\.0\.0\.1:45272,127\.0\.0\.1:45273\/\?replicaSet=rs0&retryWrites=true$/u.test(process.env.PLATFORM_MONGO_URI || '')) {
    throw new Error('Only the disposable loopback runtime fixture is allowed');
  }
  const client = new MongoClient(process.env.PLATFORM_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  let app;
  let browserOrigin;
  const dbName = process.env.PLATFORM_MONGO_DATABASE;
  let clinicalName;
  let secondClinicalName;
  try {
    await client.connect();
    const db = client.db(dbName);
    await provisionPlatformMongoIndexes(db);
    await provisionOperationsIndexes(db);
    const session = client.startSession();
    try { await session.withTransaction(() => initializeMongoReferenceData(db, session)); }
    finally { await session.endSession(); }
    const userId = randomUUID();
    const password = `Synthetic-Aa1!-${randomUUID()}`;
    const email = `${userId}@example.test`;
    const now = new Date();
    await db.collection('platform_users').insertOne(platformUserSchema.parse({
      _id: userId, ...documentTimestamps(now), schemaVersion: 1, email, fullName: 'Synthetic administrator',
      passwordHash: await new PasswordHasherService().hash(password), status: 'ACTIVE',
      tokenVersion: 0, failedLoginAttempts: 0, lockedUntil: null,
    }));
    const companyCeoId = randomUUID();
    const companyCeoEmail = `${companyCeoId}@example.test`;
    const companyCtoId = randomUUID();
    const companyCtoEmail = `${companyCtoId}@example.test`;
    const companyDirectorId = randomUUID();
    const companyDirectorEmail = `${companyDirectorId}@example.test`;
    const companyObserverId = randomUUID();
    const companyObserverEmail = `${companyObserverId}@example.test`;
    const companyInviteeEmail = `${randomUUID()}@example.test`;
    const companyInviteePassword = `Synthetic-Invite-Aa1!-${randomUUID()}`;
    const companyInviteeName = 'Synthetic invitation employee';
    const companyRolePasswordHash = await new PasswordHasherService().hash(password);
    for (const [id, companyEmail, fullName] of [
      [companyCeoId, companyCeoEmail, 'Synthetic company CEO'],
      [companyCtoId, companyCtoEmail, 'Synthetic company CTO'],
      [companyDirectorId, companyDirectorEmail, 'Synthetic general director'],
      [companyObserverId, companyObserverEmail, 'Synthetic requests observer'],
    ]) {
      await db.collection('platform_users').insertOne(platformUserSchema.parse({
        _id: id, ...documentTimestamps(now), schemaVersion: 1, email: companyEmail, fullName,
        passwordHash: companyRolePasswordHash, status: 'ACTIVE',
        tokenVersion: 0, failedLoginAttempts: 0, lockedUntil: null,
      }));
    }
    const role = await db.collection('platform_roles').findOne({ code: 'SUPER_ADMIN' });
    assert.ok(role);
    await db.collection('platform_user_roles').insertOne({ _id: stableAssignmentId(userId, role._id), userId, roleId: role._id });
    async function start() {
      app = await createApplication();
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      assert.ok(!Object.keys(require.cache).some(path => /node_modules\/(?:@prisma\/client|\.prisma\/client)\//u.test(path)),
        'Application must not load generated Prisma classes or the SQL client');
    }
    await start();
    let syntheticLoginIpCounter = 0;
    async function request(method, url, payload, expected, headers = {}, extra = {}) {
      const injectExtra =
        !extra.remoteAddress && method === 'POST' && url === '/api/v1/auth/login'
          ? { ...extra, remoteAddress: `127.0.0.${2 + (syntheticLoginIpCounter++ % 200)}` }
          : extra;
      const response = await app.inject({
        method,
        url,
        ...(payload === undefined ? {} : { payload }),
        headers,
        ...injectExtra,
      });
      const expectedStatuses = Array.isArray(expected) ? expected : [expected];
      assert.ok(
        expectedStatuses.includes(response.statusCode),
        `${method} ${url}: expected ${expectedStatuses.join(' or ')}, received ${response.statusCode}: ${response.body}`,
      );
      return response;
    }
    let token;
    let tenantToken;
    let secondTenantToken;
    let refreshCookie;
    function auth(extra = {}) { return { authorization: `Bearer ${token}`, ...extra }; }
    const login = await request('POST', '/api/v1/auth/login', { email, password }, 200);
    token = login.json().accessToken;
    assert.ok(token);
    refreshCookie = [].concat(login.headers['set-cookie'] || [])[0]?.split(';')[0];
    assert.ok(refreshCookie);
    await request('GET', '/ready', undefined, 200);
    const clinicAdminPhone = `+9665${randomUUID().replace(/\D/gu, '').slice(0, 8)}`;
    const clinicAdminEmail = `clinic-admin-${randomUUID()}@example.test`;
    const tenant = (await request('POST', '/api/v1/platform/tenants', {
      slug: `synthetic-${randomUUID()}`,
      legalName: 'Synthetic clinic',
      clinicAdminPhone,
      clinicAdminEmail,
    }, 201, auth())).json();
    assert.ok(tenant.id);
    const ownerCredentials = tenant.clinicLaunch?.adminCredentials;
    assert.ok(ownerCredentials?.userId);
    assert.equal(ownerCredentials.mustChangePassword, true);
    assert.equal(ownerCredentials.clinicPhone, clinicAdminPhone);
    const ownerId = ownerCredentials.userId;
    const ownerEmail = ownerCredentials.email;
    await request('POST', `/api/v1/platform/tenants/${tenant.id}/memberships`, { platformUserId: userId }, 403, auth());
    const ownerTemporaryLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { phone: clinicAdminPhone, password: ownerCredentials.temporaryPassword },
      200,
    );
    assert.equal(ownerTemporaryLogin.json().mustChangePassword, true);
    assert.equal(ownerTemporaryLogin.json().clinicSlug, tenant.slug);
    const blockedWorkspace = await request(
      'GET',
      '/api/v1/session/tenants',
      undefined,
      401,
      { authorization: `Bearer ${ownerTemporaryLogin.json().accessToken}` },
    );
    assert.equal(blockedWorkspace.json().error.code, 'AUTH_PASSWORD_CHANGE_REQUIRED');
    await request(
      'POST',
      '/api/v1/auth/change-password',
      { currentPassword: ownerCredentials.temporaryPassword, newPassword: password },
      200,
      { authorization: `Bearer ${ownerTemporaryLogin.json().accessToken}` },
    );
    const ownerLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { phone: clinicAdminPhone, password },
      200,
    );
    assert.equal(ownerLogin.json().mustChangePassword, undefined);
    tenantToken = ownerLogin.json().accessToken;
    const ownerRefreshCookieHeader = [].concat(ownerLogin.headers['set-cookie'] || [])[0];
    const ownerCookie = ownerRefreshCookieHeader?.split(';')[0];
    assert.ok(ownerCookie);
    clinicalName = `${dbName}_clinical`;
    const target = await app.get(MongoTenantStorageRegistryService).registerTarget(tenant.id, clinicalName);
    await app.get(MongoTenantStorageActivationService).setTargetStatus(tenant.id, target.id, 'ACTIVE');
    await app.get(MongoTenantStorageActivationService).setPrimaryTarget(tenant.id, target.id);
    // Clinical routes use real authentication and the server-validated tenant header.
    const tenantAuth = () => ({ authorization: `Bearer ${tenantToken}`, 'x-tenant-id': tenant.id });
    const secondClinicAdminPhone = `+9665${randomUUID().replace(/\D/gu, '').slice(0, 8)}`;
    const secondTenant = (await request('POST', '/api/v1/platform/tenants', {
      slug: `synthetic-${randomUUID()}`,
      legalName: 'Second synthetic clinic',
      clinicAdminPhone: secondClinicAdminPhone,
      clinicAdminEmail: `second-clinic-admin-${randomUUID()}@example.test`,
    }, 201, auth())).json();
    const secondOwnerCredentials = secondTenant.clinicLaunch?.adminCredentials;
    assert.ok(secondOwnerCredentials?.userId);
    const secondOwnerTemporaryLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { phone: secondClinicAdminPhone, password: secondOwnerCredentials.temporaryPassword },
      200,
    );
    assert.equal(secondOwnerTemporaryLogin.json().mustChangePassword, true);
    await request(
      'POST',
      '/api/v1/auth/change-password',
      { currentPassword: secondOwnerCredentials.temporaryPassword, newPassword: password },
      200,
      { authorization: `Bearer ${secondOwnerTemporaryLogin.json().accessToken}` },
    );
    const secondLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { phone: secondClinicAdminPhone, password },
      200,
    );
    secondTenantToken = secondLogin.json().accessToken;
    const secondTenantAuth = () => ({
      authorization: `Bearer ${secondTenantToken}`,
      'x-tenant-id': secondTenant.id,
    });
    secondClinicalName = `${dbName}_second_clinical`;
    const secondTarget = await app.get(MongoTenantStorageRegistryService).registerTarget(
      secondTenant.id,
      secondClinicalName,
    );
    await app.get(MongoTenantStorageActivationService).setTargetStatus(
      secondTenant.id,
      secondTarget.id,
      'ACTIVE',
    );
    await app.get(MongoTenantStorageActivationService).setPrimaryTarget(
      secondTenant.id,
      secondTarget.id,
    );
    await request('GET', '/api/v1/session/tenants', undefined, 200, tenantAuth());
    await request('GET', '/api/v1/platform/plans', undefined, 200, auth());
    await request('GET', '/api/v1/platform/subscriptions', undefined, 200, auth());
    const plan = (await request('POST', '/api/v1/platform/plans', { key: 'SYNTHETIC_RUNTIME', name: 'Synthetic plan' }, 201, auth())).json();
    const subscription = (await request('POST', '/api/v1/platform/subscriptions', {
      tenantId: tenant.id, planId: plan.id, startsAt: new Date(Date.now() - 60_000).toISOString(),
    }, 201, auth())).json();
    assert.ok(subscription.id);
    const prefix = `/api/v1/tenants/${tenant.id}`;
    const smartClinicActors = await createSmartClinicActors({
      db,
      request,
      tenantId: tenant.id,
      prefix,
      password,
      platformAuth: () => auth(),
      tenantAuth,
    });
    const facility = (await request('POST', `${prefix}/facilities`, { name: 'Synthetic facility' }, 201, tenantAuth())).json();
    const staff = (await request('POST', `${prefix}/staff`, {
      membershipId: smartClinicActors.DOCTOR.membershipId,
      displayName: 'Synthetic doctor',
    }, 201, tenantAuth())).json();
    await request('POST', `${prefix}/staff/${staff.id}/facilities`, { facilityId: facility.id }, 201, tenantAuth());
    const doctor = (await request('POST', `${prefix}/doctors`, {
      staffId: staff.id,
      professionalDisplayName: 'Synthetic doctor',
    }, 201, tenantAuth())).json();
    const service = (await request('POST', `${prefix}/services`, { name: 'Synthetic consultation' }, 201, tenantAuth())).json();
    await request('POST', `${prefix}/doctors/${doctor.id}/services`, { serviceId: service.id, facilityId: facility.id }, 201, tenantAuth());
    const policyUrl = `${prefix}/facilities/${facility.id}/scheduling-policy`;
    await request('PUT', policyUrl, { timeZone: 'Asia/Riyadh', rules: {
      allowedDurationsMinutes: [30],
      operatingHours: Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(day => [day, [{ start: '00:00', end: '23:59' }]])),
    } }, 200, tenantAuth());
    await request('POST', `${policyUrl}/activate`, { expectedVersion: 1 }, 200, tenantAuth());
    const patient = (await request('POST', `${prefix}/patients`, {
      patientNumber: 'SYNTHETIC-1', firstName: 'Synthetic', lastName: 'Patient',
    }, 201, tenantAuth())).json();
    assert.equal(
      await db.collection('patients').countDocuments({ _tenantId: tenant.id, _id: patient.id }),
      1,
      'Clinic patient data must be stored in the shared platform database with tenant scope',
    );
    assert.equal(
      await client.db(clinicalName).collection('patients').countDocuments({ _tenantId: tenant.id }),
      0,
      'Shared layout must not write clinic patients to a separate tenant database',
    );
    const secondPatient = (await request('POST', `/api/v1/tenants/${secondTenant.id}/patients`, {
      patientNumber: 'SYNTHETIC-1', firstName: 'Second', lastName: 'Patient',
    }, 201, secondTenantAuth())).json();
    assert.notEqual(secondPatient.id, patient.id);
    const sharedPatients = await db.collection('patients')
      .find({ patientNumber: 'SYNTHETIC-1' }, { projection: { _id: 1, _tenantId: 1 } })
      .toArray();
    assert.equal(sharedPatients.length, 2, 'Shared patient indexes must scope uniqueness by tenant');
    assert.deepEqual(
      new Set(sharedPatients.map((record) => record._tenantId)),
      new Set([tenant.id, secondTenant.id]),
    );
    await request('GET', `${prefix}/patients/${secondPatient.id}`, undefined, 404, tenantAuth());
    await request(
      'GET',
      `/api/v1/tenants/${secondTenant.id}/patients/${patient.id}`,
      undefined,
      404,
      secondTenantAuth(),
    );
    await verifyPatientDuplicateControls({
      app,
      db,
      prefix,
      tenantId: tenant.id,
      tenantAuth,
      secondTenantAuth: {
        tenantId: secondTenant.id,
        headers: secondTenantAuth(),
      },
    });
    const startsAt = new Date(Date.now() + 2 * 86400_000);
    startsAt.setUTCMinutes(0, 0, 0);
    const appointment = (await request('POST', `${prefix}/appointments`, {
      patientId: patient.id, doctorId: doctor.id, facilityId: facility.id, serviceId: service.id,
      startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
    }, 201, tenantAuth())).json();
    assert.ok(appointment.id);
    await app.listen(0, '127.0.0.1');
    browserOrigin = `http://127.0.0.1:${app.getHttpServer().address().port}`;
    await authenticateSmartClinicActors({
      request,
      actors: smartClinicActors,
      password,
    });
    const encounterHeaders = { ...tenantAuth(), 'idempotency-key': 'synthetic-encounter-create' };
    const doctorHeaders = {
      ...smartClinicActors.DOCTOR.auth(),
      'idempotency-key': encounterHeaders['idempotency-key'],
    };
    const encounter = (await request(
      'POST',
      `${prefix}/encounters/from-appointment`,
      { appointmentId: appointment.id },
      201,
      doctorHeaders,
    )).json();
    assert.ok(encounter.id);
    const replay = (await request(
      'POST',
      `${prefix}/encounters/from-appointment`,
      { appointmentId: appointment.id },
      201,
      doctorHeaders,
    )).json();
    assert.equal(replay.id, encounter.id);
    assert.ok(await db.collection('encounter_operations').findOne({ tenantId: tenant.id, resourceId: encounter.id, mutationState: 'CONFIRMED' }));
    const smartClinicRecords = await verifySmartClinicJourney({
      db,
      request,
      prefix,
      tenantId: tenant.id,
      password,
      platformAuth: () => auth(),
      tenantAuth,
      secondTenantAuth: {
        tenantId: secondTenant.id,
        headers: secondTenantAuth(),
      },
      actors: smartClinicActors,
      patient,
      secondPatient,
      appointment,
      encounter,
      verifyClinicalWorkBrowser: async ({ encounterId, insuranceId, labOrderId }) => {
        await require('./verify-mongo-browser.cjs')({
          origin: browserOrigin,
          mode: 'clinical-roles',
          clinicalWorkActors: smartClinicActors,
          clinicalWorkRecords: {
            encounterId,
            labOrderId,
            pendingInsuranceId: insuranceId,
          },
        });
        return true;
      },
    });
    assert.equal(smartClinicRecords.encounterId, encounter.id);
    Object.assign(
      smartClinicRecords,
      await verifyClinicWebsiteLifecycle({
        request,
        prefix,
        tenantId: tenant.id,
        tenantAuth,
        secondTenantId: secondTenant.id,
        secondTenantAuth,
        facilityId: appointment.facilityId,
        branchId: smartClinicRecords.branchAId,
        doctorId: appointment.doctorId,
        serviceId: appointment.serviceId,
        patientId: patient.id,
        occupiedAppointment: appointment,
        unauthorizedTenantAuth: () => smartClinicActors.DOCTOR.auth(),
        verifyPublicBookingBrowser: async (bookingSelection) => {
          await require('./verify-mongo-browser.cjs')({
            origin: browserOrigin,
            mode: 'public-booking',
            clinicWebsiteSlug: bookingSelection.slug,
            clinicWebsiteSelection: bookingSelection,
          });
        },
        verifyBookingQueueBrowser: async ({ slug, reference }) => {
          await require('./verify-mongo-browser.cjs')({
            origin: browserOrigin,
            mode: 'website-builder',
            ownerRefreshCookieHeader,
            clinicWebsiteSlug: slug,
            clinicWebsiteTenantId: tenant.id,
            clinicWebsiteBookingReference: reference,
          });
        },
      }),
    );
    const financeWorkspaceLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { email: ownerEmail, password },
      200,
    );
    const financeRefreshCookieHeader = [].concat(
      financeWorkspaceLogin.headers['set-cookie'] || [],
    )[0];
    assert.ok(financeRefreshCookieHeader, 'Synthetic finance workspace session must be available');
    const finalOwnerLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { email: ownerEmail, password },
      200,
    );
    const finalOwnerRefreshCookieHeader = [].concat(
      finalOwnerLogin.headers['set-cookie'] || [],
    )[0];
    assert.ok(finalOwnerRefreshCookieHeader, 'Fresh owner browser session must be available');
    const platformAdminBrowserLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { email, password },
      200,
    );
    const platformAdminBrowserCookieHeader = [].concat(
      platformAdminBrowserLogin.headers['set-cookie'] || [],
    )[0];
    assert.ok(platformAdminBrowserCookieHeader, 'Fresh platform administrator browser session must be available');
    const operationsRecords = app.get(OperationsRecords);
    const companyUnit = await operationsRecords.write(userId, 'units', {
      operationId: randomUUID(),
      data: { name: 'Synthetic Thanarah company', unitType: 'COMPANY', parentId: null, status: 'ACTIVE' },
    });
    for (const [companyUserId, roleCode, fullName] of [
      [companyCeoId, 'CEO', 'Synthetic company CEO'],
      [companyCtoId, 'CTO', 'Synthetic company CTO'],
      [companyDirectorId, 'GENERAL_DIRECTOR', 'Synthetic general director'],
    ]) {
      await operationsRecords.write(userId, 'employees', {
        operationId: randomUUID(),
        data: {
          name: fullName,
          userId: companyUserId,
          unitId: companyUnit._id,
          jobTitle: roleCode,
          roleIds: [roleCode],
          status: 'ACTIVE',
        },
      });
    }
    await operationsRecords.write(userId, 'employees', {
      operationId: randomUUID(),
      data: {
        name: 'Synthetic requests observer',
        userId: companyObserverId,
        unitId: companyUnit._id,
        jobTitle: 'Synthetic requests observer',
        roleIds: [],
        status: 'ACTIVE',
      },
    });
    await operationsRecords.write(userId, 'employees', {
      operationId: randomUUID(),
      data: {
        name: companyInviteeName,
        userId: null,
        unitId: companyUnit._id,
        jobTitle: 'Synthetic invited employee',
        roleIds: ['CTO'],
        status: 'ACTIVE',
      },
    });
    await require('./verify-mongo-browser.cjs')({
      origin: browserOrigin,
      mode: 'workspace',
      email: ownerEmail,
      facilityId: facility.id,
      doctorId: doctor.id,
      ownerRefreshCookieHeader: finalOwnerRefreshCookieHeader,
      financeRefreshCookieHeader,
    });
    await require('./verify-mongo-browser.cjs')({
      origin: browserOrigin,
      mode: 'platform-admin',
      email,
      platformRefreshCookieHeader: platformAdminBrowserCookieHeader,
      expectedTenantName: 'Synthetic clinic',
    });
    await require('./verify-mongo-browser.cjs')({
      origin: browserOrigin,
      mode: 'company-operations',
      companyOperationsActors: {
        ceo: { email: companyCeoEmail, password },
        cto: { email: companyCtoEmail, password },
        director: { email: companyDirectorEmail, password },
        root: { email, password },
        observer: {
          email: companyObserverEmail,
          password,
          name: 'Synthetic requests observer',
        },
        invitee: {
          email: companyInviteeEmail,
          password: companyInviteePassword,
          name: companyInviteeName,
        },
      },
    });
    assert.equal((await request('GET', '/clinical-work/', undefined, 200)).statusCode, 200);
    const foreignTenant = (await request('POST', '/api/v1/platform/tenants', {
      slug: `foreign-${randomUUID()}`,
      legalName: 'Other synthetic clinic',
      clinicAdminPhone: `+9665${randomUUID().replace(/\D/gu, '').slice(0, 8)}`,
      clinicAdminEmail: `foreign-clinic-admin-${randomUUID()}@example.test`,
    }, 201, auth())).json();
    const unavailableForeignTenant = await request(
      'GET',
      `/api/v1/tenants/${foreignTenant.id}/patients/${patient.id}`,
      undefined,
      503,
      auth(),
    );
    assert.equal(unavailableForeignTenant.json().error.code, 'TENANT_STORAGE_NOT_CONFIGURED');
    assert.equal((await app.inject({ method: 'GET', url: '/appointments/' })).statusCode, 200);
    // A missing invariant blocks readiness, then recovers after explicit index repair.
    await db.collection('encounter_operations').dropIndex('ux_encounter_operation_history');
    await request('GET', '/ready', undefined, 503);
    await request('GET', '/health', undefined, 200);
    await provisionPlatformMongoIndexes(db);
    await request('GET', '/ready', undefined, 200);
    // A dependency error must not become a bad-credentials response or clear refresh cookies.
    await client.db('admin').command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: {
      failCommands: ['find'], appName: 'thanarah-platform-storage', errorCode: 13,
    } });
    try {
      const unavailable = await request('POST', '/api/v1/auth/refresh', {}, 503, { cookie: refreshCookie });
      assert.equal(unavailable.json().error.code, 'DATABASE_UNAVAILABLE');
      assert.ok(!String(unavailable.headers['set-cookie'] || '').includes('Max-Age=0'));
      const replacementCookie = [].concat(unavailable.headers['set-cookie'] || [])[0]?.split(';')[0];
      assert.ok(replacementCookie, 'A committed refresh rotation must return its replacement cookie');
      refreshCookie = replacementCookie;
    } finally { await client.db('admin').command({ configureFailPoint: 'failCommand', mode: 'off' }); }
    const refresh = await request('POST', '/api/v1/auth/refresh', {}, 200, { cookie: refreshCookie });
    token = refresh.json().accessToken;
    const rotatedCookie = [].concat(refresh.headers['set-cookie'] || [])[0]?.split(';')[0];
    assert.ok(rotatedCookie);
    await app.close();
    app = undefined;
    await start();
    await request('GET', '/ready', undefined, 200);
    await request('GET', '/api/v1/platform/tenants', undefined, 200, auth());
    await request('GET', `${prefix}/patients/${patient.id}`, undefined, 200, tenantAuth());
    await request(
      'GET',
      `/api/v1/tenants/${secondTenant.id}/patients/${secondPatient.id}`,
      undefined,
      200,
      secondTenantAuth(),
    );
    await request('GET', `${prefix}/encounters/${encounter.id}`, undefined, 200, tenantAuth());
    await verifySmartClinicPersistence({
      request,
      prefix,
      actors: smartClinicActors,
      records: smartClinicRecords,
      tenantAuth,
    });
    await request('POST', '/api/v1/auth/refresh', {}, 401, { cookie: refreshCookie });
    await request('POST', '/api/v1/auth/refresh', {}, 401, { cookie: rotatedCookie });
    await request('GET', '/api/v1/platform/tenants', undefined, 401, auth());
    await request('POST', '/api/v1/auth/logout-all', {}, 204, tenantAuth());
    await request('GET', `${prefix}/patients/${patient.id}`, undefined, 401, tenantAuth());
    await request('POST', '/api/v1/auth/refresh', {}, 401, { cookie: ownerCookie });
    await app.close();
    app = undefined;
    verifySmartClinicPersistenceAfterProcessRestart({
      prefix,
      actors: smartClinicActors,
      records: smartClinicRecords,
    });
    await start();
    await app.listen(0, '127.0.0.1');
    browserOrigin = `http://127.0.0.1:${app.getHttpServer().address().port}`;
    const clinicAdminFixture = {
      slug: `onboarding-${randomUUID().slice(0, 8)}`,
      clinicName: 'Synthetic clinic onboarding',
      clinicAdminPhone: `+9665${randomUUID().replace(/\D/gu, '').slice(0, 8)}`,
      clinicAdminEmail: `clinic-admin-${randomUUID()}@example.test`,
    };
    const clinicPlatformAdminLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { email, password },
      200,
    );
    const clinicPlatformAdminCookieHeader = [].concat(
      clinicPlatformAdminLogin.headers['set-cookie'] || [],
    )[0];
    assert.ok(clinicPlatformAdminCookieHeader, 'Clinic creation browser session must be fresh');
    const clinicLaunch = await require('./verify-mongo-browser.cjs')({
      origin: browserOrigin,
      mode: 'platform-admin',
      email,
      platformRefreshCookieHeader: clinicPlatformAdminCookieHeader,
      expectedTenantName: 'Synthetic clinic',
      createClinicFixture: clinicAdminFixture,
    });
    assert.ok(clinicLaunch?.tenantId, 'Platform UI must return the created clinic route');
    const clinicAdminLoginUrl = new URL(clinicLaunch.adminLoginUrl, browserOrigin);
    assert.equal(clinicAdminLoginUrl.origin, browserOrigin);
    const clinicAdminLoginPath = `${clinicAdminLoginUrl.pathname}${clinicAdminLoginUrl.search}`;
    const clinicAdminNewPassword = `Synthetic-Clinic-Aa1!-${randomUUID()}`;
    await require('./verify-mongo-browser.cjs')({
      origin: browserOrigin,
      mode: 'clinic-admin-onboarding',
      clinicAdminLoginPath,
      clinicAdminPhone: clinicAdminFixture.clinicAdminPhone,
      clinicAdminTemporaryPassword: clinicLaunch.temporaryPassword,
      clinicAdminNewPassword,
      clinicTenantId: clinicLaunch.tenantId,
    });
    const clinicPhoneNormalized = clinicAdminFixture.clinicAdminPhone
      .replace(/\D/gu, '')
      .slice(-9);
    const clinicCredentials = await db
      .collection('clinic_standalone_credentials')
      .findOne({ phoneNormalized: clinicPhoneNormalized });
    assert.ok(clinicCredentials, 'The clinic login credential must persist in MongoDB');
    assert.equal(clinicCredentials.mustChangePassword, false);
    const clinicTenant = await db.collection('tenants').findOne({
      _id: clinicLaunch.tenantId,
      slug: clinicAdminFixture.slug,
      status: 'ACTIVE',
    });
    assert.ok(clinicTenant, 'The UI-created clinic must persist as active');
    const clinicOwnerMembership = await db.collection('tenant_memberships').findOne({
      tenantId: clinicLaunch.tenantId,
      platformUserId: clinicCredentials.userId,
      status: 'ACTIVE',
    });
    assert.ok(clinicOwnerMembership, 'Clinic creation must activate its initial owner membership');
    const clinicOwnerRole = await db.collection('tenant_roles').findOne({
      tenantId: clinicLaunch.tenantId,
      code: 'OWNER',
    });
    assert.ok(clinicOwnerRole, 'Clinic creation must provision its owner role');
    const clinicOwnerAssignment = await db.collection('tenant_membership_roles').findOne({
      tenantId: clinicLaunch.tenantId,
      membershipId: clinicOwnerMembership._id,
      tenantRoleId: clinicOwnerRole._id,
    });
    assert.ok(clinicOwnerAssignment, 'The initial owner must receive the owner role');
    const clinicStorageTarget = await db.collection('tenant_storage_targets').findOne({
      tenantId: clinicLaunch.tenantId,
      provider: 'MONGODB',
      status: 'ACTIVE',
      isPrimary: true,
    });
    assert.ok(clinicStorageTarget, 'The platform UI must activate the clinic storage target');
    const clinicOwnerUser = await db.collection('platform_users').findOne({
      _id: clinicCredentials.userId,
    });
    assert.ok(
      await new PasswordHasherService().verify(
        clinicOwnerUser.passwordHash,
        clinicAdminNewPassword,
      ),
      'The new password must survive persistence and the first-login change',
    );
    await app.close();
    app = undefined;
    await start();
    await request('GET', '/ready', undefined, 200);
    const persistedClinicLogin = await request(
      'POST',
      '/api/v1/auth/login',
      { phone: clinicAdminFixture.clinicAdminPhone, password: clinicAdminNewPassword },
      200,
    );
    assert.equal(persistedClinicLogin.json().mustChangePassword, undefined);
    const persistedClinicToken = persistedClinicLogin.json().accessToken;
    const persistedClinicWorkspaces = await request(
      'GET',
      '/api/v1/session/tenants',
      undefined,
      200,
      { authorization: `Bearer ${persistedClinicToken}` },
    );
    assert.ok(
      persistedClinicWorkspaces.json().items.some(
        (workspace) => workspace.tenantId === clinicLaunch.tenantId,
      ),
      'The clinic owner workspace must survive a new application process',
    );
    await app.listen(0, '127.0.0.1');
    browserOrigin = `http://127.0.0.1:${app.getHttpServer().address().port}`;
    await require('./verify-mongo-browser.cjs')({
      origin: browserOrigin,
      mode: 'health-os-login',
    });
    await app.close();
    app = undefined;
    console.log('SMART_CLINIC_MONGO_JOURNEY_PASSED');
    console.log('CLINIC_ADMIN_ONBOARDING_MONGO_JOURNEY_PASSED');
    console.log('MONGO_ONLY_RUNTIME_PASSED');
  } finally {
    if (app) {
      try {
        await app.close();
      } catch {
        console.warn('Synthetic runtime app cleanup did not finish cleanly.');
      }
    }
    const dropSyntheticDatabase = async (name) => {
      try {
        await client.db(name).dropDatabase();
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String(error.code)
            : 'unknown';
        console.warn(`Synthetic Mongo cleanup warning (${name === dbName ? 'runtime' : 'tenant'}, ${code}).`);
      }
    };
    if (clinicalName) await dropSyntheticDatabase(clinicalName);
    if (secondClinicalName) await dropSyntheticDatabase(secondClinicalName);
    await dropSyntheticDatabase(dbName);
    try {
      await client.close();
    } catch {
      console.warn('Synthetic Mongo client cleanup did not finish cleanly.');
    }
  }
}
main().catch((error) => {
  console.error('Mongo-only runtime verification failed. See the assertion output below only for synthetic fixture data.');
  console.error(error);
  process.exitCode = 1;
});
