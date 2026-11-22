const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { documentTimestamps, platformUserSchema } = require('../dist/platform-mongo/platform-mongo.models');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const uiAccess = require('../public/clinical-work/permissions.js');

function itemsOf(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.data)) return value.data;
  return [];
}

async function createSmartClinicActors({
  db,
  request,
  tenantId,
  prefix,
  password,
  platformAuth,
  tenantAuth,
}) {
  const roles = itemsOf((await request('GET', `${prefix}/roles`, undefined, 200, tenantAuth())).json());
  const roleByCode = new Map(roles.map((role) => [role.code, role]));
  const passwordHash = await new PasswordHasherService().hash(password);
  const roleCodes = [
    'DOCTOR',
    'PHARMACIST',
    'LAB_TECH',
    'IMAGING_TECH',
    'FINANCE_PREPARER',
    'FINANCE_APPROVER',
    'RECEPTIONIST',
  ];
  const actors = {};

  for (const roleCode of roleCodes) {
    const role = roleByCode.get(roleCode);
    assert.ok(role?.id, `The built-in ${roleCode} role must be provisioned`);
    const userId = randomUUID();
    const email = `synthetic-${roleCode.toLowerCase()}-${userId}@example.test`;
    const now = new Date();
    await db.collection('platform_users').insertOne(
      platformUserSchema.parse({
        _id: userId,
        ...documentTimestamps(now),
        schemaVersion: 1,
        email,
        fullName: `Synthetic ${roleCode}`,
        passwordHash,
        status: 'ACTIVE',
        tokenVersion: 0,
        failedLoginAttempts: 0,
        lockedUntil: null,
      }),
    );
    const membership = (
      await request(
        'POST',
        `/api/v1/platform/tenants/${tenantId}/memberships`,
        { platformUserId: userId },
        201,
        platformAuth(),
      )
    ).json();
    await request(
      'POST',
      `/api/v1/platform/tenants/${tenantId}/memberships/${membership.id}/activate`,
      {},
      200,
      platformAuth(),
    );
    await request(
      'POST',
      `${prefix}/memberships/${membership.id}/roles/${role.id}`,
      undefined,
      201,
      tenantAuth(),
    );
    const login = await request('POST', '/api/v1/auth/login', { email, password }, 200);
    const actor = {
      roleCode,
      userId,
      email,
      membershipId: membership.id,
      token: login.json().accessToken,
      auth() {
        return { authorization: `Bearer ${this.token}`, 'x-tenant-id': tenantId };
      },
    };
    assert.ok(actor.token, `${roleCode} must be able to sign in`);
    actors[roleCode] = actor;
  }

  return actors;
}

async function verifySmartClinicJourney({
  request,
  prefix,
  tenantId,
  tenantAuth,
  secondTenantAuth,
  actors,
  patient,
  appointment,
  encounter,
}) {
  const expectedTabs = {
    DOCTOR: ['prescriptions', 'labs', 'imaging'],
    PHARMACIST: ['prescriptions'],
    LAB_TECH: ['labs'],
    IMAGING_TECH: ['imaging'],
    FINANCE_PREPARER: ['insurance'],
    FINANCE_APPROVER: ['insurance'],
    RECEPTIONIST: [],
  };
  const workspaces = {};
  for (const [roleCode, actor] of Object.entries(actors)) {
    const session = await request('GET', '/api/v1/session/tenants', undefined, 200, actor.auth());
    const workspace = itemsOf(session.json()).find((item) => item.tenantId === tenantId);
    assert.ok(workspace, `${roleCode} must have an active clinic workspace`);
    assert.deepEqual(
      uiAccess.visibleTabs(workspace.permissionCodes),
      expectedTabs[roleCode],
      `${roleCode} must see only the clinical-work tabs granted to its role`,
    );
    workspaces[roleCode] = workspace;
  }

  const doctor = actors.DOCTOR;
  const pharmacist = actors.PHARMACIST;
  const labTech = actors.LAB_TECH;
  const imagingTech = actors.IMAGING_TECH;
  const preparer = actors.FINANCE_PREPARER;
  const approver = actors.FINANCE_APPROVER;
  const receptionist = actors.RECEPTIONIST;
  const clinicalBase = `${prefix}/clinical-work`;
  const prescriptionInput = {
    encounterId: encounter.id,
    medicationName: 'Synthetic test medication',
    strength: '10 mg',
    dose: '1 tablet',
    route: 'oral',
    frequency: 'once daily',
    durationDays: 5,
    quantity: 5,
    refills: 0,
    instructions: 'Synthetic integration fixture only',
  };

  await request(
    'POST',
    `${clinicalBase}/prescriptions`,
    prescriptionInput,
    403,
    receptionist.auth(),
  );
  const prescription = (
    await request(
      'POST',
      `${clinicalBase}/prescriptions`,
      prescriptionInput,
      201,
      doctor.auth(),
    )
  ).json();
  assert.equal(prescription.status, 'DRAFT');
  assert.deepEqual(
    uiAccess.rowActions('PRESCRIPTION', 'DRAFT', workspaces.DOCTOR.permissionCodes),
    ['sign', 'cancel-prescription'],
  );
  await request(
    'POST',
    `${clinicalBase}/prescriptions/${prescription.id}/sign`,
    undefined,
    201,
    doctor.auth(),
  );
  assert.deepEqual(
    uiAccess.rowActions('PRESCRIPTION', 'SIGNED', workspaces.PHARMACIST.permissionCodes),
    ['dispense'],
  );
  await request(
    'POST',
    `${clinicalBase}/prescriptions/${prescription.id}/dispense`,
    undefined,
    201,
    pharmacist.auth(),
  );

  const labOrder = (
    await request(
      'POST',
      `${clinicalBase}/laboratory`,
      {
        encounterId: encounter.id,
        tests: [{ name: 'Synthetic blood test', specimen: 'Synthetic sample' }],
        priority: 'ROUTINE',
      },
      201,
      doctor.auth(),
    )
  ).json();
  assert.deepEqual(
    uiAccess.rowActions('LAB', 'ORDERED', workspaces.LAB_TECH.permissionCodes),
    ['record-lab', 'show-lab'],
  );
  await request(
    'POST',
    `${clinicalBase}/laboratory/${labOrder.id}/results`,
    {
      results: [
        {
          testName: 'Synthetic blood test',
          value: 'within test range',
          unit: 'fixture',
          referenceRange: 'synthetic',
        },
      ],
    },
    201,
    labTech.auth(),
  );

  const imagingOrder = (
    await request(
      'POST',
      `${clinicalBase}/imaging`,
      {
        encounterId: encounter.id,
        modality: 'XRAY',
        bodyRegion: 'Synthetic test region',
        priority: 'ROUTINE',
        indication: 'Synthetic integration fixture only',
      },
      201,
      doctor.auth(),
    )
  ).json();
  assert.deepEqual(
    uiAccess.rowActions('IMAGING', 'ORDERED', workspaces.IMAGING_TECH.permissionCodes),
    ['record-imaging', 'show-imaging'],
  );
  await request(
    'POST',
    `${clinicalBase}/imaging/${imagingOrder.id}/report`,
    {
      findings: 'Synthetic test findings only.',
      impression: 'Synthetic test report only.',
    },
    201,
    imagingTech.auth(),
  );

  const insurance = (
    await request(
      'POST',
      `${clinicalBase}/insurance`,
      {
        encounterId: encounter.id,
        payerName: 'Synthetic test payer',
        serviceDescription: 'Synthetic consultation coverage request',
        requestNotes: 'Synthetic integration fixture only',
      },
      201,
      preparer.auth(),
    )
  ).json();
  await request(
    'POST',
    `${clinicalBase}/insurance/${insurance.id}/submit`,
    undefined,
    201,
    preparer.auth(),
  );
  await request(
    'POST',
    `${clinicalBase}/insurance/${insurance.id}/review`,
    { decision: 'APPROVED', reason: 'Approved for synthetic integration test only' },
    403,
    preparer.auth(),
  );
  assert.deepEqual(
    uiAccess.rowActions('INSURANCE', 'SUBMITTED', workspaces.FINANCE_APPROVER.permissionCodes),
    ['review-insurance'],
  );
  await request(
    'POST',
    `${clinicalBase}/insurance/${insurance.id}/review`,
    { decision: 'APPROVED', reason: 'Approved for synthetic integration test only' },
    201,
    approver.auth(),
  );

  const taxPolicyId = randomUUID();
  await request(
    'PUT',
    `${prefix}/finance/settings`,
    {
      expectedVersion: 0,
      currencyCode: 'SAR',
      lineRounding: 'HALF_UP',
      customFields: [],
      taxPolicies: [{ id: taxPolicyId, name: 'Synthetic no-tax test rule', type: 'NO_TAX' }],
      numberingPolicy: {
        mode: 'SEQUENTIAL',
        prefix: 'TEST-',
        minimumDigits: 3,
        startingNumber: 1,
      },
    },
    200,
    tenantAuth(),
  );
  const invoice = (
    await request(
      'POST',
      `${prefix}/finance/invoices`,
      {
        patientId: patient.id,
        recipientName: 'Synthetic patient',
        invoiceDate: new Date().toISOString().slice(0, 10),
        customFieldValues: {},
        taxPolicyId,
        lines: [
          {
            id: randomUUID(),
            description: 'Synthetic consultation — test only',
            quantityMilli: 1000,
            unitPriceMinor: 12500,
          },
        ],
      },
      201,
      { ...preparer.auth(), 'idempotency-key': `synthetic-smart-clinic-${randomUUID()}` },
    )
  ).json();
  assert.equal(invoice.status, 'DRAFT');
  assert.equal(invoice.patientId, patient.id);
  assert.deepEqual(
    uiAccess.rowActions('INSURANCE', 'DRAFT', workspaces.FINANCE_PREPARER.permissionCodes),
    ['submit-insurance', 'cancel-insurance'],
  );
  const reviewedInvoice = (
    await request(
      'POST',
      `${prefix}/finance/invoices/${invoice.id}/review`,
      { expectedVersion: invoice.version },
      200,
      approver.auth(),
    )
  ).json();
  const issuedInvoice = (
    await request(
      'POST',
      `${prefix}/finance/invoices/${invoice.id}/issue`,
      { expectedVersion: reviewedInvoice.version },
      200,
      approver.auth(),
    )
  ).json();
  assert.equal(issuedInvoice.status, 'ISSUED');
  assert.equal(issuedInvoice.invoiceNumber, 'TEST-001');
  assert.equal(issuedInvoice.patientId, patient.id);
  assert.equal(issuedInvoice.currencyCode, 'SAR');

  const currentEncounter = (
    await request('GET', `${prefix}/encounters/${encounter.id}`, undefined, 200, doctor.auth())
  ).json();
  const completedEncounter = (
    await request(
      'POST',
      `${prefix}/encounters/${encounter.id}/complete`,
      { expectedVersion: currentEncounter.version },
      200,
      doctor.auth(),
    )
  ).json();
  assert.equal(completedEncounter.status, 'COMPLETED');

  for (const [path, actor, expectedStatus] of [
    [`${clinicalBase}/prescriptions?encounterId=${encounter.id}`, doctor, 'DISPENSED'],
    [`${clinicalBase}/laboratory?encounterId=${encounter.id}`, labTech, 'RESULTED'],
    [`${clinicalBase}/imaging?encounterId=${encounter.id}`, imagingTech, 'REPORTED'],
    [`${clinicalBase}/insurance?encounterId=${encounter.id}`, approver, 'APPROVED'],
  ]) {
    const list = await request('GET', path, undefined, 200, actor.auth());
    assert.ok(itemsOf(list.json()).some((item) => item.status === expectedStatus));
  }

  const foreignPrescriptions = await request(
    'GET',
    `/api/v1/tenants/${secondTenantAuth.tenantId}/clinical-work/prescriptions?encounterId=${encounter.id}`,
    undefined,
    200,
    secondTenantAuth.headers,
  );
  assert.equal(itemsOf(foreignPrescriptions.json()).length, 0);
  const foreignInvoices = await request(
    'GET',
    `/api/v1/tenants/${secondTenantAuth.tenantId}/finance/invoices`,
    undefined,
    200,
    secondTenantAuth.headers,
  );
  assert.equal(itemsOf(foreignInvoices.json()).length, 0);

  return {
    prescriptionId: prescription.id,
    labOrderId: labOrder.id,
    imagingOrderId: imagingOrder.id,
    insuranceId: insurance.id,
    invoiceId: invoice.id,
    invoiceNumber: issuedInvoice.invoiceNumber,
    encounterId: encounter.id,
    appointmentId: appointment.id,
    actorIds: Object.fromEntries(
      Object.entries(actors).map(([role, actor]) => [role, actor.membershipId]),
    ),
  };
}

async function verifySmartClinicPersistence({ request, prefix, actors, records }) {
  const persisted = [
    {
      path: `${prefix}/clinical-work/prescriptions?encounterId=${records.encounterId}`,
      actor: actors.DOCTOR,
      id: records.prescriptionId,
      status: 'DISPENSED',
    },
    {
      path: `${prefix}/clinical-work/laboratory?encounterId=${records.encounterId}`,
      actor: actors.LAB_TECH,
      id: records.labOrderId,
      status: 'RESULTED',
    },
    {
      path: `${prefix}/clinical-work/imaging?encounterId=${records.encounterId}`,
      actor: actors.IMAGING_TECH,
      id: records.imagingOrderId,
      status: 'REPORTED',
    },
    {
      path: `${prefix}/clinical-work/insurance?encounterId=${records.encounterId}`,
      actor: actors.FINANCE_APPROVER,
      id: records.insuranceId,
      status: 'APPROVED',
    },
  ];
  for (const item of persisted) {
    const response = await request('GET', item.path, undefined, 200, item.actor.auth());
    assert.ok(
      itemsOf(response.json()).some(
        (record) => record.id === item.id && record.status === item.status,
      ),
      `${item.status} clinical work must remain after an application restart`,
    );
  }
  const invoices = await request(
    'GET',
    `${prefix}/finance/invoices?status=ISSUED`,
    undefined,
    200,
    actors.FINANCE_APPROVER.auth(),
  );
  assert.ok(
    itemsOf(invoices.json()).some(
      (invoice) =>
        invoice.id === records.invoiceId &&
        invoice.invoiceNumber === records.invoiceNumber &&
        invoice.status === 'ISSUED',
    ),
    'The issued synthetic invoice must remain after an application restart',
  );
  const encounter = await request(
    'GET',
    `${prefix}/encounters/${records.encounterId}`,
    undefined,
    200,
    actors.DOCTOR.auth(),
  );
  assert.equal(encounter.json().status, 'COMPLETED');
}

module.exports = { createSmartClinicActors, verifySmartClinicJourney, verifySmartClinicPersistence };
