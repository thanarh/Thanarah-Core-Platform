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
  roleAssignments: requestedRoleAssignments,
}) {
  const roles = itemsOf((await request('GET', `${prefix}/roles`, undefined, 200, tenantAuth())).json());
  const roleByCode = new Map(roles.map((role) => [role.code, role]));
  const passwordHash = await new PasswordHasherService().hash(password);
  const roleAssignments = requestedRoleAssignments ?? {
    WEBSITE_OWNER: ['OWNER'],
    DOCTOR: ['DOCTOR'],
    CLINICAL_SUPPORT: ['PHARMACIST', 'LAB_TECH', 'IMAGING_TECH'],
    FINANCE_PREPARER: ['FINANCE_PREPARER'],
    FINANCE_APPROVER: ['FINANCE_APPROVER'],
    RECEPTIONIST: ['RECEPTIONIST'],
  };
  const actors = {};

  for (const [actorCode, roleCodes] of Object.entries(roleAssignments)) {
    for (const roleCode of roleCodes) {
      assert.ok(roleByCode.get(roleCode)?.id, `The built-in ${roleCode} role must be provisioned`);
    }
    const userId = randomUUID();
    const email = `synthetic-${actorCode.toLowerCase()}-${userId}@example.test`;
    const now = new Date();
    await db.collection('platform_users').insertOne(
      platformUserSchema.parse({
        _id: userId,
        ...documentTimestamps(now),
        schemaVersion: 1,
        email,
        fullName: `Synthetic ${actorCode}`,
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
    for (const roleCode of roleCodes) {
      await request(
        'POST',
        `${prefix}/memberships/${membership.id}/roles/${roleByCode.get(roleCode).id}`,
        undefined,
        201,
        tenantAuth(),
      );
    }
    actors[actorCode] = {
      roleCodes,
      userId,
      email,
      membershipId: membership.id,
      token: null,
      auth() {
        assert.ok(this.token, `${this.roleCodes.join(',')} must be authenticated before use`);
        return { authorization: `Bearer ${this.token}`, 'x-tenant-id': tenantId };
      },
    };
  }

  return actors;
}

async function authenticateSmartClinicActors({ request, actors, password }) {
  for (const actor of Object.values(actors)) {
    const login = await request(
      'POST',
      '/api/v1/auth/login',
      { email: actor.email, password },
      200,
    );
    actor.token = login.json().accessToken;
    actor.refreshCookie = [].concat(login.headers['set-cookie'] || [])[0];
    assert.ok(actor.token, `${actor.roleCodes.join(',')} must be able to sign in`);
    assert.ok(actor.refreshCookie, `${actor.roleCodes.join(',')} must receive a refresh session`);
  }
}

async function verifySmartClinicJourney({
  db,
  request,
  prefix,
  tenantId,
  password,
  platformAuth,
  tenantAuth,
  secondTenantAuth,
  actors,
  patient,
  secondPatient,
  appointment,
  encounter,
  verifyClinicalWorkBrowser,
}) {
  const expectedTabs = {
    WEBSITE_OWNER: ['prescriptions', 'labs', 'imaging', 'insurance'],
    DOCTOR: ['prescriptions', 'labs', 'imaging'],
    CLINICAL_SUPPORT: ['prescriptions', 'labs', 'imaging'],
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
  const clinicalSupport = actors.CLINICAL_SUPPORT;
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
    uiAccess.rowActions('PRESCRIPTION', 'SIGNED', workspaces.CLINICAL_SUPPORT.permissionCodes),
    ['dispense'],
  );
  const dispenseResponses = await Promise.all([
    request(
      'POST',
      `${clinicalBase}/prescriptions/${prescription.id}/dispense`,
      undefined,
      [201, 409],
      clinicalSupport.auth(),
    ),
    request(
      'POST',
      `${clinicalBase}/prescriptions/${prescription.id}/dispense`,
      undefined,
      [201, 409],
      clinicalSupport.auth(),
    ),
  ]);
  assert.deepEqual(
    dispenseResponses.map((response) => response.statusCode).sort(),
    [201, 409],
    'Concurrent dispensing must create exactly one successful transition',
  );
  await request(
    'POST',
    `${clinicalBase}/prescriptions/${prescription.id}/dispense`,
    undefined,
    409,
    clinicalSupport.auth(),
  );
  const dispensedRecord = await db.collection('clinical_work_orders').findOne({
    _tenantId: tenantId,
    _id: prescription.id,
  });
  assert.equal(dispensedRecord?.status, 'DISPENSED');
  assert.equal(
    dispensedRecord?.history?.filter((event) => event.action === 'DISPENSED').length,
    1,
    'Dispensing history must contain exactly one event after concurrent retries',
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
    uiAccess.rowActions('LAB', 'ORDERED', workspaces.CLINICAL_SUPPORT.permissionCodes),
    ['record-lab', 'show-lab'],
  );
  const labResultInput = {
    results: [
      {
        testName: 'Synthetic blood test',
        value: 'within test range',
        unit: 'fixture',
        referenceRange: 'synthetic',
      },
    ],
  };
  const labResultResponses = await Promise.all([
    request(
      'POST',
      `${clinicalBase}/laboratory/${labOrder.id}/results`,
      labResultInput,
      [201, 409],
      clinicalSupport.auth(),
    ),
    request(
      'POST',
      `${clinicalBase}/laboratory/${labOrder.id}/results`,
      labResultInput,
      [201, 409],
      clinicalSupport.auth(),
    ),
  ]);
  assert.deepEqual(
    labResultResponses.map((response) => response.statusCode).sort(),
    [201, 409],
    'Concurrent lab result submissions must create exactly one successful transition',
  );
  await request(
    'POST',
    `${clinicalBase}/laboratory/${labOrder.id}/results`,
    labResultInput,
    409,
    clinicalSupport.auth(),
  );
  const labRecord = await db.collection('clinical_work_orders').findOne({
    _tenantId: tenantId,
    _id: labOrder.id,
  });
  assert.equal(labRecord?.status, 'RESULTED');
  assert.equal(labRecord?.labResult?.results?.length, 1);
  assert.equal(
    labRecord?.history?.filter((event) => event.action === 'RESULT_RECORDED').length,
    1,
    'Lab history must contain exactly one result event after concurrent retries',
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
    uiAccess.rowActions('IMAGING', 'ORDERED', workspaces.CLINICAL_SUPPORT.permissionCodes),
    ['record-imaging', 'show-imaging'],
  );
  const imagingReportInput = {
    findings: 'Synthetic test findings only.',
    impression: 'Synthetic test report only.',
  };
  const imagingReportResponses = await Promise.all([
    request(
      'POST',
      `${clinicalBase}/imaging/${imagingOrder.id}/report`,
      imagingReportInput,
      [201, 409],
      clinicalSupport.auth(),
    ),
    request(
      'POST',
      `${clinicalBase}/imaging/${imagingOrder.id}/report`,
      imagingReportInput,
      [201, 409],
      clinicalSupport.auth(),
    ),
  ]);
  assert.deepEqual(
    imagingReportResponses.map((response) => response.statusCode).sort(),
    [201, 409],
    'Concurrent imaging report submissions must create exactly one successful transition',
  );
  await request(
    'POST',
    `${clinicalBase}/imaging/${imagingOrder.id}/report`,
    imagingReportInput,
    409,
    clinicalSupport.auth(),
  );
  const imagingRecord = await db.collection('clinical_work_orders').findOne({
    _tenantId: tenantId,
    _id: imagingOrder.id,
  });
  assert.equal(imagingRecord?.status, 'REPORTED');
  assert.equal(imagingRecord?.imagingReport?.impression, imagingReportInput.impression);
  assert.equal(
    imagingRecord?.history?.filter((event) => event.action === 'REPORT_RECORDED').length,
    1,
    'Imaging history must contain exactly one report event after concurrent retries',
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
  const insuranceReviewedInUi = verifyClinicalWorkBrowser
    ? await verifyClinicalWorkBrowser({
        encounterId: encounter.id,
        insuranceId: insurance.id,
        labOrderId: labOrder.id,
      })
    : false;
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
  if (insuranceReviewedInUi) {
    const reviewedInsurance = await request(
      'GET',
      `${clinicalBase}/insurance?encounterId=${encodeURIComponent(encounter.id)}&limit=100&offset=0`,
      undefined,
      200,
      approver.auth(),
    );
    assert.ok(
      itemsOf(reviewedInsurance.json()).some(
        (item) => item.id === insurance.id && item.status === 'APPROVED',
      ),
      'Finance review submitted in the browser must be approved in the API',
    );
  } else {
    await request(
      'POST',
      `${clinicalBase}/insurance/${insurance.id}/review`,
      { decision: 'APPROVED', reason: 'Approved for synthetic integration test only' },
      201,
      approver.auth(),
    );
  }

  const competingInsurance = (
    await request(
      'POST',
      `${clinicalBase}/insurance`,
      {
        encounterId: encounter.id,
        payerName: 'Synthetic concurrent payer',
        serviceDescription: 'Synthetic concurrent coverage request',
        requestNotes: 'Synthetic race fixture only',
      },
      201,
      preparer.auth(),
    )
  ).json();
  await request(
    'POST',
    `${clinicalBase}/insurance/${competingInsurance.id}/submit`,
    undefined,
    201,
    preparer.auth(),
  );
  const competingReviews = await Promise.all([
    request(
      'POST',
      `${clinicalBase}/insurance/${competingInsurance.id}/review`,
      { decision: 'APPROVED', reason: 'Synthetic concurrent approval attempt' },
      [201, 409],
      approver.auth(),
    ),
    request(
      'POST',
      `${clinicalBase}/insurance/${competingInsurance.id}/review`,
      { decision: 'DENIED', reason: 'Synthetic concurrent denial attempt' },
      [201, 409],
      approver.auth(),
    ),
  ]);
  assert.deepEqual(
    competingReviews.map((response) => response.statusCode).sort(),
    [201, 409],
    'Concurrent insurance decisions must allow exactly one successful review',
  );
  await request(
    'POST',
    `${clinicalBase}/insurance/${competingInsurance.id}/review`,
    { decision: 'APPROVED', reason: 'Synthetic repeat review attempt' },
    409,
    approver.auth(),
  );
  const competingInsuranceRecord = await db.collection('clinical_work_orders').findOne({
    _tenantId: tenantId,
    _id: competingInsurance.id,
  });
  assert.ok(['APPROVED', 'DENIED'].includes(competingInsuranceRecord?.status));
  assert.equal(competingInsuranceRecord?.insuranceDecision?.decision, competingInsuranceRecord?.status);
  assert.equal(
    competingInsuranceRecord?.history?.filter((event) => event.action === 'REVIEWED').length,
    1,
    'Concurrent insurance review must create exactly one decision history event',
  );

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

  const eligibleEncounters = await request(
    'GET',
    `${prefix}/finance/eligible-encounters?search=${encodeURIComponent(patient.patientNumber)}&limit=100&offset=0&encounterId=${encounter.id}`,
    undefined,
    200,
    preparer.auth(),
  );
  const eligibleReference = itemsOf(eligibleEncounters.json()).find(
    (item) => item.encounterId === encounter.id,
  );
  assert.ok(eligibleReference, 'Finance preparers must see the completed visit reference');
  assert.equal(eligibleReference.patientId, patient.id);
  assert.equal(eligibleReference.patientNumber, patient.patientNumber);
  assert.equal(Object.hasOwn(eligibleReference, 'clinical'), false);
  const nameSearch = await request(
    'GET',
    `${prefix}/finance/eligible-encounters?search=${encodeURIComponent(`${patient.firstName} ${patient.lastName}`)}&limit=100&offset=0`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.ok(
    itemsOf(nameSearch.json()).some((item) => item.encounterId === encounter.id),
    'Finance preparers must be able to search completed visits by patient name',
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
        patientId: null,
        encounterId: encounter.id,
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
  assert.equal(invoice.encounterId, encounter.id);
  await request(
    'POST',
    `/api/v1/tenants/${secondTenantAuth.tenantId}/finance/invoices`,
    {
      patientId: secondPatient.id,
      encounterId: encounter.id,
      recipientName: 'Second synthetic patient',
      invoiceDate: new Date().toISOString().slice(0, 10),
      customFieldValues: {},
      taxPolicyId: null,
      lines: [
        {
          id: randomUUID(),
          description: 'Synthetic cross-tenant attempt',
          quantityMilli: 1000,
          unitPriceMinor: 0,
        },
      ],
    },
    400,
    secondTenantAuth.headers,
  );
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
  assert.equal(issuedInvoice.encounterId, encounter.id);
  assert.equal(issuedInvoice.currencyCode, 'SAR');

  for (const [path, actor, expectedStatus] of [
    [`${clinicalBase}/prescriptions?encounterId=${encounter.id}`, doctor, 'DISPENSED'],
    [`${clinicalBase}/laboratory?encounterId=${encounter.id}`, clinicalSupport, 'RESULTED'],
    [`${clinicalBase}/imaging?encounterId=${encounter.id}`, clinicalSupport, 'REPORTED'],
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

  const branchBase = `${prefix}/facilities/${appointment.facilityId}/branches`;
  const branchA = (
    await request(
      'POST',
      branchBase,
      { name: `Synthetic finance branch A ${randomUUID()}` },
      201,
      tenantAuth(),
    )
  ).json();
  const branchB = (
    await request(
      'POST',
      branchBase,
      { name: `Synthetic finance branch B ${randomUUID()}` },
      201,
      tenantAuth(),
    )
  ).json();
  const financeStaff = (
    await request(
      'POST',
      `${prefix}/staff`,
      {
        membershipId: preparer.membershipId,
        displayName: 'Synthetic branch-scoped finance preparer',
      },
      201,
      tenantAuth(),
    )
  ).json();
  await request(
    'POST',
    `${prefix}/staff/${financeStaff.id}/branches`,
    { branchId: branchA.id },
    201,
    tenantAuth(),
  );
  const branchBActors = await createSmartClinicActors({
    db,
    request,
    tenantId,
    prefix,
    password,
    platformAuth,
    tenantAuth,
    roleAssignments: { FINANCE_PREPARER: ['FINANCE_PREPARER'] },
  });
  await authenticateSmartClinicActors({
    request,
    actors: branchBActors,
    password,
  });
  const branchBPreparer = branchBActors.FINANCE_PREPARER;
  const branchBFinanceStaff = (
    await request(
      'POST',
      `${prefix}/staff`,
      {
        membershipId: branchBPreparer.membershipId,
        displayName: 'Synthetic branch B finance preparer',
      },
      201,
      tenantAuth(),
    )
  ).json();
  await request(
    'POST',
    `${prefix}/staff/${branchBFinanceStaff.id}/branches`,
    { branchId: branchB.id },
    201,
    tenantAuth(),
  );

  async function createCompletedBranchVisit(branchId, suffix) {
    const created = (
      await request(
        'POST',
        `${prefix}/encounters/direct`,
        {
          patientId: patient.id,
          doctorId: encounter.doctorId,
          facilityId: appointment.facilityId,
          branchId,
        },
        201,
        { ...tenantAuth(), 'idempotency-key': `synthetic-branch-visit-${suffix}` },
      )
    ).json();
    const completed = (
      await request(
        'POST',
        `${prefix}/encounters/${created.id}/complete`,
        { expectedVersion: created.version },
        200,
        tenantAuth(),
      )
    ).json();
    assert.equal(completed.status, 'COMPLETED');
    return completed;
  }

  const branchVisitA = await createCompletedBranchVisit(branchA.id, 'a');
  const secondBranchVisitA = await createCompletedBranchVisit(branchA.id, 'a-second');
  const branchVisitB = await createCompletedBranchVisit(branchB.id, 'b');
  const visitSearchUrl =
    `${prefix}/finance/eligible-encounters?search=${encodeURIComponent(patient.patientNumber)}`;
  const firstVisitPage = await request(
    'GET',
    `${visitSearchUrl}&limit=1&offset=0`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.equal(firstVisitPage.json().total, 2);
  assert.equal(itemsOf(firstVisitPage.json()).length, 1);
  assert.equal(firstVisitPage.json().hasNext, true);
  const secondVisitPage = await request(
    'GET',
    `${visitSearchUrl}&limit=1&offset=1`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.equal(secondVisitPage.json().total, 2);
  assert.equal(itemsOf(secondVisitPage.json()).length, 1);
  assert.equal(secondVisitPage.json().hasNext, false);
  assert.notEqual(
    itemsOf(firstVisitPage.json())[0]?.encounterId,
    itemsOf(secondVisitPage.json())[0]?.encounterId,
  );
  assert.ok(
    ![...itemsOf(firstVisitPage.json()), ...itemsOf(secondVisitPage.json())].some(
      (item) => item.encounterId === branchVisitB.id,
    ),
    'Branch-scoped finance search must not return visits from another branch',
  );

  const invoiceCountBeforeBranchCheck = itemsOf(
    (
      await request(
        'GET',
        `${prefix}/finance/invoices?limit=100&offset=0`,
        undefined,
        200,
        preparer.auth(),
      )
    ).json(),
  ).length;
  const branchInvoice = (
    await request(
      'POST',
      `${prefix}/finance/invoices`,
      {
        patientId: patient.id,
        encounterId: branchVisitA.id,
        recipientName: 'Synthetic branch A patient',
        invoiceDate: new Date().toISOString().slice(0, 10),
        customFieldValues: {},
        taxPolicyId,
        lines: [
          {
            id: randomUUID(),
            description: 'Synthetic branch-scoped consultation',
            quantityMilli: 1000,
            unitPriceMinor: 1000,
          },
        ],
      },
      201,
      { ...preparer.auth(), 'idempotency-key': `synthetic-branch-invoice-${randomUUID()}` },
    )
  ).json();
  assert.equal(branchInvoice.encounterId, branchVisitA.id);
  const branchInvoiceB = (
    await request(
      'POST',
      `${prefix}/finance/invoices`,
      {
        patientId: patient.id,
        encounterId: branchVisitB.id,
        recipientName: 'Synthetic branch B patient',
        invoiceDate: new Date().toISOString().slice(0, 10),
        customFieldValues: {},
        taxPolicyId,
        lines: [
          {
            id: randomUUID(),
            description: 'Synthetic branch B consultation',
            quantityMilli: 1000,
            unitPriceMinor: 1000,
          },
        ],
      },
      201,
      { ...tenantAuth(), 'idempotency-key': `synthetic-branch-b-invoice-${randomUUID()}` },
    )
  ).json();
  const unlinkedInvoice = (
    await request(
      'POST',
      `${prefix}/finance/invoices`,
      {
        patientId: patient.id,
        recipientName: 'Synthetic unlinked invoice',
        invoiceDate: new Date().toISOString().slice(0, 10),
        customFieldValues: {},
        taxPolicyId,
        lines: [
          {
            id: randomUUID(),
            description: 'Synthetic clinic-wide invoice',
            quantityMilli: 1000,
            unitPriceMinor: 1000,
          },
        ],
      },
      201,
      { ...tenantAuth(), 'idempotency-key': `synthetic-unlinked-invoice-${randomUUID()}` },
    )
  ).json();
  await request(
    'POST',
    `${prefix}/finance/invoices`,
    {
      patientId: patient.id,
      recipientName: 'Synthetic forbidden unlinked invoice',
      invoiceDate: new Date().toISOString().slice(0, 10),
      customFieldValues: {},
      taxPolicyId,
      lines: [
        {
          id: randomUUID(),
          description: 'Synthetic branch-scoped invoice without a visit',
          quantityMilli: 1000,
          unitPriceMinor: 1000,
        },
      ],
    },
    400,
    { ...preparer.auth(), 'idempotency-key': `synthetic-forbidden-unlinked-${randomUUID()}` },
  );
  const branchScopedInvoices = await request(
    'GET',
    `${prefix}/finance/invoices?limit=100&offset=0`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.equal(branchScopedInvoices.json().total, 1);
  assert.deepEqual(itemsOf(branchScopedInvoices.json()).map((item) => item.id), [branchInvoice.id]);
  await request(
    'GET',
    `${prefix}/finance/invoices/${branchInvoice.id}`,
    undefined,
    200,
    preparer.auth(),
  );
  await request(
    'GET',
    `${prefix}/finance/invoices/${branchInvoiceB.id}`,
    undefined,
    404,
    preparer.auth(),
  );
  await request(
    'GET',
    `${prefix}/finance/invoices/${unlinkedInvoice.id}`,
    undefined,
    404,
    preparer.auth(),
  );
  await request(
    'PATCH',
    `${prefix}/finance/invoices/${branchInvoiceB.id}`,
    { expectedVersion: branchInvoiceB.version, recipientName: 'Unauthorized branch edit' },
    404,
    preparer.auth(),
  );
  await request(
    'GET',
    `${prefix}/finance/invoices/${branchInvoice.id}`,
    undefined,
    404,
    branchBPreparer.auth(),
  );
  await request(
    'GET',
    `${prefix}/finance/invoices/${branchInvoiceB.id}`,
    undefined,
    200,
    branchBPreparer.auth(),
  );
  await request(
    'PATCH',
    `${prefix}/finance/invoices/${branchInvoice.id}`,
    { expectedVersion: branchInvoice.version, recipientName: 'Unauthorized branch B edit' },
    404,
    branchBPreparer.auth(),
  );
  const branchBScopedInvoices = await request(
    'GET',
    `${prefix}/finance/invoices?limit=100&offset=0`,
    undefined,
    200,
    branchBPreparer.auth(),
  );
  assert.equal(branchBScopedInvoices.json().total, 1);
  assert.deepEqual(
    itemsOf(branchBScopedInvoices.json()).map((item) => item.id),
    [branchInvoiceB.id],
  );
  await request(
    'GET',
    `${prefix}/finance/invoices/${unlinkedInvoice.id}`,
    undefined,
    404,
    branchBPreparer.auth(),
  );
  await request(
    'GET',
    `${prefix}/finance/invoices/${unlinkedInvoice.id}`,
    undefined,
    200,
    tenantAuth(),
  );
  const updatedOwnBranchInvoice = await request(
    'PATCH',
    `${prefix}/finance/invoices/${branchInvoiceB.id}`,
    { expectedVersion: branchInvoiceB.version, recipientName: 'Synthetic branch B updated' },
    200,
    branchBPreparer.auth(),
  );
  assert.equal(updatedOwnBranchInvoice.json().version, branchInvoiceB.version + 1);
  const unchangedBranchInvoiceB = await request(
    'GET',
    `${prefix}/finance/invoices/${branchInvoiceB.id}`,
    undefined,
    200,
    tenantAuth(),
  );
  assert.equal(unchangedBranchInvoiceB.json().status, 'DRAFT');
  assert.equal(unchangedBranchInvoiceB.json().version, branchInvoiceB.version + 1);
  assert.equal(unchangedBranchInvoiceB.json().recipientName, 'Synthetic branch B updated');
  await request(
    'POST',
    `${prefix}/finance/invoices`,
    {
      patientId: patient.id,
      encounterId: branchVisitB.id,
      recipientName: 'Synthetic branch B patient',
      invoiceDate: new Date().toISOString().slice(0, 10),
      customFieldValues: {},
      taxPolicyId,
      lines: [
        {
          id: randomUUID(),
          description: 'Synthetic forbidden branch visit',
          quantityMilli: 1000,
          unitPriceMinor: 1000,
        },
      ],
    },
    400,
    { ...preparer.auth(), 'idempotency-key': `synthetic-forbidden-branch-${randomUUID()}` },
  );
  const invoicesAfterBranchCheck = await request(
    'GET',
    `${prefix}/finance/invoices?limit=100&offset=0`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.equal(
    itemsOf(invoicesAfterBranchCheck.json()).length,
    invoiceCountBeforeBranchCheck + 1,
    'An out-of-branch visit must not create an invoice',
  );

  const broadSearchEncounterIds = [];
  for (let index = 0; index < 101; index += 1) {
    const suffix = String(index).padStart(3, '0');
    const birthYear = 1950 + Math.floor(index / 12);
    const birthMonth = String((index % 12) + 1).padStart(2, '0');
    const wideSearchPatient = (
      await request(
        'POST',
        `${prefix}/patients`,
        {
          patientNumber: `SYNTHETIC-WIDE-SEARCH-${suffix}`,
          firstName: 'RepeatedSearchName',
          lastName: `Match${suffix}`,
          phone: `+9665${10000000 + index}`,
          email: `synthetic-wide-search-${suffix}@example.test`,
          dateOfBirth: `${birthYear}-${birthMonth}-01`,
        },
        201,
        tenantAuth(),
      )
    ).json();
    const createdVisit = (
      await request(
        'POST',
        `${prefix}/encounters/direct`,
        {
          patientId: wideSearchPatient.id,
          doctorId: encounter.doctorId,
          facilityId: appointment.facilityId,
          branchId: branchA.id,
        },
        201,
        { ...tenantAuth(), 'idempotency-key': `synthetic-wide-search-visit-${suffix}` },
      )
    ).json();
    const completedVisit = await request(
      'POST',
      `${prefix}/encounters/${createdVisit.id}/complete`,
      { expectedVersion: createdVisit.version },
      200,
      tenantAuth(),
    );
    assert.equal(completedVisit.json().status, 'COMPLETED');
    broadSearchEncounterIds.push(createdVisit.id);
  }

  const broadSearchUrl =
    `${prefix}/finance/eligible-encounters?search=${encodeURIComponent('RepeatedSearchName')}`;
  const broadFirstPage = await request(
    'GET',
    `${broadSearchUrl}&limit=100&offset=0`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.equal(broadFirstPage.json().total, 101);
  assert.equal(itemsOf(broadFirstPage.json()).length, 100);
  assert.equal(broadFirstPage.json().hasNext, true);
  const broadSecondPage = await request(
    'GET',
    `${broadSearchUrl}&limit=100&offset=100`,
    undefined,
    200,
    preparer.auth(),
  );
  assert.equal(broadSecondPage.json().total, 101);
  assert.equal(itemsOf(broadSecondPage.json()).length, 1);
  assert.equal(broadSecondPage.json().hasNext, false);
  const pagedEncounterIds = [
    ...itemsOf(broadFirstPage.json()),
    ...itemsOf(broadSecondPage.json()),
  ].map((item) => item.encounterId);
  assert.equal(new Set(pagedEncounterIds).size, 101);
  assert.deepEqual(new Set(pagedEncounterIds), new Set(broadSearchEncounterIds));

  return {
    prescriptionId: prescription.id,
    labOrderId: labOrder.id,
    imagingOrderId: imagingOrder.id,
    insuranceId: insurance.id,
    invoiceId: invoice.id,
    invoiceNumber: issuedInvoice.invoiceNumber,
    encounterId: encounter.id,
    appointmentId: appointment.id,
    branchAId: branchA.id,
    actorIds: Object.fromEntries(
      Object.entries(actors).map(([role, actor]) => [role, actor.membershipId]),
    ),
  };
}

async function verifyClinicWebsiteLifecycle({
  request,
  prefix,
  tenantId,
  tenantAuth,
  secondTenantId,
  secondTenantAuth,
  facilityId,
  branchId,
  doctorId,
  serviceId,
  patientId,
  occupiedAppointment,
  unauthorizedTenantAuth,
  verifyPublicBookingBrowser,
  verifyBookingQueueBrowser,
}) {
  const websiteBase = `${prefix}/clinic-website`;
  const slug = `website-${tenantId.replace(/-/gu, '')}`;
  assert.equal(typeof unauthorizedTenantAuth, 'function');
  const initial = (
    await request('GET', websiteBase, undefined, 200, tenantAuth())
  ).json();
  assert.equal(initial.status, 'PUBLISHED');
  assert.equal(initial.publishedVersion, 2);
  await request('GET', websiteBase, undefined, 403, unauthorizedTenantAuth());

  if (secondTenantId && secondTenantAuth) {
    const secondWebsiteBase = `/api/v1/tenants/${secondTenantId}/clinic-website`;
    const secondWebsite = (
      await request('GET', secondWebsiteBase, undefined, 200, secondTenantAuth())
    ).json();
    assert.notEqual(secondWebsite.draft.slug, slug);
    assert.notEqual(secondWebsite.draft.brand.name, 'Synthetic Clinic Website First');
    await request('GET', websiteBase, undefined, 403, secondTenantAuth());
  }

  const firstDraft = structuredClone(initial.draft);
  firstDraft.slug = slug;
  firstDraft.brand.name = 'Synthetic Clinic Website First';
  const bookingSectionId = randomUUID();
  firstDraft.pages[0].sections.push({
    id: bookingSectionId,
    type: 'booking',
    content: {
      title: 'طلب حجز',
      text: 'تتواصل العيادة لتأكيد الموعد.',
      facilityId,
      branchId,
    },
    sourceIds: [doctorId, serviceId],
  });
  const savedFirst = (
    await request(
      'POST',
      `${websiteBase}/draft`,
      { expectedVersion: initial.currentVersion, draft: firstDraft },
      201,
      tenantAuth(),
    )
  ).json();
  assert.equal(savedFirst.currentVersion, initial.currentVersion + 1);
  await request('GET', `/api/v1/public/clinic-sites/${slug}`, undefined, 404);

  const firstPublished = (
    await request(
      'POST',
      `${websiteBase}/publish`,
      { expectedVersion: savedFirst.currentVersion },
      201,
      tenantAuth(),
    )
  ).json();
  assert.equal(firstPublished.publishedVersion, initial.currentVersion + 2);
  const firstPublic = (
    await request('GET', `/api/v1/public/clinic-sites/${slug}`, undefined, 200)
  ).json();
  assert.equal(firstPublic.publishedVersion.draft.brand.name, firstDraft.brand.name);
  assert.ok(
    firstPublic.catalog.doctors.some((doctor) => doctor.id === doctorId),
    'The selected doctor must be public before availability is queried',
  );
  assert.ok(
    firstPublic.catalog.services.some((service) => service.id === serviceId),
    'The selected service must be public before availability is queried',
  );

  const localDateParts = new Map(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date(occupiedAppointment.startsAt))
      .map(({ type, value }) => [type, value]),
  );
  const requestedDate = `${localDateParts.get('year')}-${localDateParts.get('month')}-${localDateParts.get('day')}`;
  const availabilityQuery = new URLSearchParams({
    date: requestedDate,
    sectionId: bookingSectionId,
    doctorId,
    serviceId,
    branchId,
  });
  const availability = (
    await request(
      'GET',
      `/api/v1/public/clinic-sites/${slug}/availability?${availabilityQuery.toString()}`,
      undefined,
      200,
    )
  ).json();
  assert.equal(availability.timeZone, 'Asia/Riyadh');
  assert.ok(availability.slots.length > 0, 'Configured clinic policy must provide public time choices');
  assert.ok(
    availability.slots.every(
      (slot) =>
        new Date(slot.startsAt) >= new Date(occupiedAppointment.endsAt) ||
        new Date(slot.endsAt) <= new Date(occupiedAppointment.startsAt),
    ),
    'Publicly offered times must not overlap an existing scheduled appointment',
  );
  const requestedSlot = availability.slots[0];
  const wrongBranchResponse = await request(
    'POST',
    `/api/v1/public/clinic-sites/${slug}/booking-requests`,
    {
      fullName: 'Synthetic Wrong Branch Visitor',
      phone: '0500000003',
      sectionId: bookingSectionId,
      doctorId,
      serviceId,
      branchId: randomUUID(),
      requestedDate,
      requestedStartsAt: requestedSlot.startsAt,
      requestedEndsAt: requestedSlot.endsAt,
      consentAccepted: true,
    },
    404,
  );
  assert.equal(
    wrongBranchResponse.json().error.code,
    'CLINIC_WEBSITE_BOOKING_UNAVAILABLE',
    'A booking request must not override the clinic website branch policy',
  );
  const bookingRequest = (
    await request(
      'POST',
      `/api/v1/public/clinic-sites/${slug}/booking-requests`,
      {
        fullName: 'Synthetic Website Visitor',
        phone: '0500000000',
        sectionId: bookingSectionId,
        doctorId,
        serviceId,
        branchId,
        requestedDate,
        requestedStartsAt: requestedSlot.startsAt,
        requestedEndsAt: requestedSlot.endsAt,
        consentAccepted: true,
      },
      201,
    )
  ).json();
  assert.match(bookingRequest.reference, /^CBR-[0-9A-F-]{36}$/u);
  const requestQueue = itemsOf(
    (
      await request(
        'GET',
        `${websiteBase}/booking-requests`,
        undefined,
        200,
        tenantAuth(),
      )
    ).json(),
  );
  const bookingQueueRecord = requestQueue.find(
    (item) => item.reference === bookingRequest.reference,
  );
  assert.ok(bookingQueueRecord);
  assert.equal(bookingQueueRecord.status, 'NEW');
  assert.equal(bookingQueueRecord.branchId, branchId);

  const secondDraft = structuredClone(firstDraft);
  secondDraft.brand.name = 'Synthetic Clinic Website Second';
  const savedSecond = (
    await request(
      'POST',
      `${websiteBase}/draft`,
      { expectedVersion: firstPublished.currentVersion, draft: secondDraft },
      201,
      tenantAuth(),
    )
  ).json();
  const stillFirstPublic = (
    await request('GET', `/api/v1/public/clinic-sites/${slug}`, undefined, 200)
  ).json();
  assert.equal(
    stillFirstPublic.publishedVersion.draft.brand.name,
    firstDraft.brand.name,
    'Saving a draft must not alter the public website',
  );

  const secondPublished = (
    await request(
      'POST',
      `${websiteBase}/publish`,
      { expectedVersion: savedSecond.currentVersion },
      201,
      tenantAuth(),
    )
  ).json();
  const secondPublic = (
    await request('GET', `/api/v1/public/clinic-sites/${slug}`, undefined, 200)
  ).json();
  assert.equal(secondPublic.publishedVersion.draft.brand.name, secondDraft.brand.name);

  const restored = (
    await request(
      'POST',
      `${websiteBase}/versions/${firstPublished.publishedVersion}/restore`,
      { expectedVersion: secondPublished.currentVersion },
      201,
      tenantAuth(),
    )
  ).json();
  assert.equal(restored.publishedVersion, restored.currentVersion);
  const restoredPublic = (
    await request('GET', `/api/v1/public/clinic-sites/${slug}`, undefined, 200)
  ).json();
  assert.equal(restoredPublic.publishedVersion.draft.brand.name, firstDraft.brand.name);
  assert.equal(restoredPublic.publishedVersion.version, restored.currentVersion);
  const requestsAfterRestore = itemsOf(
    (
      await request(
        'GET',
        `${websiteBase}/booking-requests`,
        undefined,
        200,
        tenantAuth(),
      )
    ).json(),
  );
  const preservedRequest = requestsAfterRestore.find(
    (item) => item.reference === bookingRequest.reference,
  );
  assert.ok(preservedRequest, 'Restoring a website must preserve its booking request');
  assert.equal(preservedRequest.status, 'NEW');
  assert.equal(preservedRequest.branchId, branchId);
  if (secondTenantId && secondTenantAuth) {
    const secondTenantQueue = itemsOf(
      (
        await request(
          'GET',
          `/api/v1/tenants/${secondTenantId}/clinic-website/booking-requests`,
          undefined,
          200,
          secondTenantAuth(),
        )
      ).json(),
    );
    assert.ok(
      !secondTenantQueue.some((item) => item.reference === bookingRequest.reference),
      'A clinic must not see another tenant website booking request',
    );
    await request(
      'POST',
      `/api/v1/tenants/${secondTenantId}/clinic-website/booking-requests/${bookingQueueRecord._id}/status`,
      { status: 'CLOSED' },
      404,
      secondTenantAuth(),
    );
  }

  const versions = itemsOf(
    (await request('GET', `${websiteBase}/versions`, undefined, 200, tenantAuth())).json(),
  );
  const restoreRecord = versions.find((version) => version.version === restored.currentVersion);
  assert.deepEqual(
    {
      action: restoreRecord?.action,
      isPublished: restoreRecord?.isPublished,
      restoredFromVersion: restoreRecord?.restoredFromVersion,
    },
    {
      action: 'RESTORED',
      isPublished: true,
      restoredFromVersion: firstPublished.publishedVersion,
    },
  );
  assert.ok(
    bookingQueueRecord.fullName === 'Synthetic Website Visitor' &&
      bookingQueueRecord.phone === '0500000000' &&
      bookingQueueRecord.branchId === branchId &&
      bookingQueueRecord.requestedDate === requestedDate &&
      bookingQueueRecord.requestedStartsAt &&
      bookingQueueRecord.requestedTimeZone === 'Asia/Riyadh' &&
      bookingQueueRecord.status === 'NEW',
  );
  const contacted = (
    await request(
      'POST',
      `${websiteBase}/booking-requests/${bookingQueueRecord._id}/status`,
      { status: 'CONTACTED' },
      201,
      tenantAuth(),
    )
  ).json();
  assert.equal(contacted.status, 'CONTACTED');
  if (verifyPublicBookingBrowser) {
    await verifyPublicBookingBrowser({
      slug,
      date: requestedDate,
      doctorId,
      serviceId,
      branchId,
      sectionId: bookingSectionId,
      startsAt: requestedSlot.startsAt,
    });
  }
  if (verifyBookingQueueBrowser) {
    await verifyBookingQueueBrowser({ slug, reference: bookingRequest.reference });
  }
  const clinicConfirmedAppointment = (
    await request(
      'POST',
      `${prefix}/appointments`,
      {
        patientId,
        doctorId,
        serviceId,
        facilityId,
        branchId,
        startsAt: requestedSlot.startsAt,
        endsAt: requestedSlot.endsAt,
      },
      201,
      tenantAuth(),
    )
  ).json();
  const staleRequest = await request(
    'POST',
    `/api/v1/public/clinic-sites/${slug}/booking-requests`,
    {
      fullName: 'Synthetic Stale Slot Request',
      phone: '0500000002',
      sectionId: bookingSectionId,
      doctorId,
      serviceId,
      branchId,
      requestedDate,
      requestedStartsAt: requestedSlot.startsAt,
      requestedEndsAt: requestedSlot.endsAt,
      consentAccepted: true,
    },
    409,
  );
  assert.equal(staleRequest.json().error.code, 'CLINIC_WEBSITE_SLOT_UNAVAILABLE');
  const refreshedAvailability = (
    await request(
      'GET',
      `/api/v1/public/clinic-sites/${slug}/availability?${availabilityQuery.toString()}`,
      undefined,
      200,
    )
  ).json();
  assert.ok(
    !refreshedAvailability.slots.some((slot) => slot.startsAt === requestedSlot.startsAt),
    'A clinic-confirmed appointment must disappear from public availability',
  );
  return {
    clinicWebsiteSlug: slug,
    clinicWebsiteBookingReference: bookingRequest.reference,
    clinicWebsiteAppointmentId: clinicConfirmedAppointment.id,
  };
}

async function verifySmartClinicPersistence({ request, prefix, actors, records, tenantAuth }) {
  if (records.clinicWebsiteAppointmentId) {
    const confirmedAppointment = await request(
      'GET',
      `${prefix}/appointments/${encodeURIComponent(records.clinicWebsiteAppointmentId)}`,
      undefined,
      200,
      typeof tenantAuth === 'function'
        ? tenantAuth()
        : actors.WEBSITE_OWNER?.auth?.() ?? actors.DOCTOR?.auth?.(),
    );
    assert.equal(confirmedAppointment.json().id, records.clinicWebsiteAppointmentId);
  }
  if (records.clinicWebsiteSlug) {
    const website = await request(
      'GET',
      `/api/v1/public/clinic-sites/${encodeURIComponent(records.clinicWebsiteSlug)}`,
      undefined,
      200,
    );
    assert.equal(
      website.json().publishedVersion.draft.brand.name,
      'Synthetic Clinic Website First',
      'The restored published website must remain visible after a fresh process starts',
    );
  }
  if (records.clinicWebsiteBookingReference && actors.WEBSITE_OWNER?.auth) {
    const bookingRequests = itemsOf(
      (
        await request(
          'GET',
          `${prefix}/clinic-website/booking-requests`,
          undefined,
          200,
          actors.WEBSITE_OWNER.auth(),
        )
      ).json(),
    );
    assert.ok(
      bookingRequests.some(
        (item) =>
          item.reference === records.clinicWebsiteBookingReference &&
          item.status === 'CONTACTED',
      ),
      'The contacted website request must remain in the tenant queue after a process restart',
    );
  }

  const persisted = [
    {
      path: `${prefix}/clinical-work/prescriptions?encounterId=${records.encounterId}`,
      actor: actors.DOCTOR,
      id: records.prescriptionId,
      status: 'DISPENSED',
    },
    {
      path: `${prefix}/clinical-work/laboratory?encounterId=${records.encounterId}`,
      actor: actors.CLINICAL_SUPPORT,
      id: records.labOrderId,
      status: 'RESULTED',
    },
    {
      path: `${prefix}/clinical-work/imaging?encounterId=${records.encounterId}`,
      actor: actors.CLINICAL_SUPPORT,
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
        invoice.status === 'ISSUED' &&
        invoice.encounterId === records.encounterId,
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

module.exports = {
  authenticateSmartClinicActors,
  createSmartClinicActors,
  verifyClinicWebsiteLifecycle,
  verifySmartClinicJourney,
  verifySmartClinicPersistence,
};
