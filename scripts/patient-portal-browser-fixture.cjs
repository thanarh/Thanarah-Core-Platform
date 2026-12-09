// Disposable patient-portal browser acceptance. Uses synthetic users and loopback Mongo only.
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { MongoClient } = require('mongodb');

const uri =
  'mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true';
const browserPort = Number(process.env.CUSTOMER_BROWSER_PORT || 5018);
const database = `patient_portal_browser_${randomUUID().replaceAll('-', '')}`;
const syntheticOtpSecret = 'synthetic-patient-portal-otp-secret-never-use-outside-tests';
const syntheticQiroxOtpUrl =
  'https://qiroxstudio.online/api/v1/projects/aaaaaaaaaaaaaaaaaaaaaaaa/whatsapp';
const syntheticQiroxApiKey = 'synthetic-qirox-patient-portal-key';
const operationIdForFixture = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const password = 'Synthetic-Patient-Portal!2026';
const otpMessages = [];

Object.assign(process.env, {
  NODE_ENV: 'development',
  PLATFORM_MONGO_URI: uri,
  PLATFORM_MONGO_DATABASE: database,
  TENANT_STORAGE_PROVIDER: 'mongodb',
  TENANT_STORAGE_LAYOUT: 'shared',
  TENANT_STORAGE_MONGO_URI: uri,
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  JWT_REFRESH_SECRET: randomBytes(48).toString('base64url'),
  THANARAH_API_BASE_URL: 'https://patient-portal.synthetic.test',
  THANARAH_API_KEY: 'synthetic-patient-portal-key',
  WHATSAPP_OTP_HMAC_SECRET: syntheticOtpSecret,
  QIROX_WHATSAPP_OTP_ENABLED: 'true',
  QIROX_WHATSAPP_OTP_API_URL: syntheticQiroxOtpUrl,
  QIROX_WHATSAPP_OTP_API_KEY: syntheticQiroxApiKey,
});

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const endpoint = new URL(
    typeof input === 'string' || input instanceof URL ? String(input) : input.url,
  );
  if (endpoint.href === syntheticQiroxOtpUrl) {
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${syntheticQiroxApiKey}`);
    assert.equal(new Headers(init?.headers).get('idempotency-key'), operationIdForFixture);
    const body = JSON.parse(String(init?.body || '{}'));
    otpMessages.push({
      to: body.recipient?.phone,
      code: body.code,
      text: body.message,
    });
    return new Response(JSON.stringify({ requestId: `synthetic-portal-${randomUUID()}` }), {
      status: 202,
      headers: { 'content-type': 'application/json' },
    });
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(endpoint.hostname)) {
    throw new Error('Unexpected external request in patient-portal fixture.');
  }
  return nativeFetch(input, init);
};

const { provisionPlatformMongoIndexes } = require('../dist/platform-mongo/platform-mongo.indexes');
const {
  initializeMongoReferenceData,
} = require('../dist/platform-mongo/platform-mongo.initialize');
const { provisionOperationsIndexes } = require('../dist/internal-operations/operations.indexes');
const {
  documentTimestamps,
  platformUserSchema,
  stableAssignmentId,
} = require('../dist/platform-mongo/platform-mongo.models');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const {
  MongoTenantStorageRegistryService,
} = require('../dist/platform-mongo/mongo-tenant-storage-registry.service');
const {
  MongoTenantStorageActivationService,
} = require('../dist/platform-mongo/mongo-tenant-storage-activation.service');
const { createApplication } = require('../dist/main');

async function main() {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  let app;
  let stopped = false;
  let stage = 'connect disposable MongoDB';

  async function cleanup(exitCode = 0) {
    if (stopped) return;
    stopped = true;
    try {
      if (app) await app.close();
    } catch {}
    try {
      if (/^patient_portal_browser_[a-f0-9]{32}$/u.test(database)) {
        await client.db(database).dropDatabase();
      }
    } catch {}
    try {
      await client.close();
    } catch {}
    process.exit(exitCode);
  }

  process.once('SIGTERM', () => void cleanup(143));
  process.once('SIGINT', () => void cleanup(130));

  try {
    await client.connect();
    const db = client.db(database);
    stage = 'provision disposable database indexes';
    await provisionPlatformMongoIndexes(db);
    await provisionOperationsIndexes(db);
    stage = 'initialize disposable reference records';
    const session = client.startSession();
    try {
      await session.withTransaction(() => initializeMongoReferenceData(db, session));
    } finally {
      await session.endSession();
    }

    const rootId = randomUUID();
    const patientAId = randomUUID();
    const patientBId = randomUUID();
    const rootEmail = 'patient-portal-root@example.test';
    const patientAEmail = 'patient-portal-a@example.test';
    const patientBEmail = 'patient-portal-b@example.test';
    const passwordHash = await new PasswordHasherService().hash(password);
    stage = 'create synthetic platform users';
    const users = [
      [rootId, rootEmail, 'Synthetic portal test administrator'],
      [patientAId, patientAEmail, 'Synthetic patient account A'],
      [patientBId, patientBEmail, 'Synthetic patient account B'],
    ];
    for (const [id, email, fullName] of users) {
      await db.collection('platform_users').insertOne(
        platformUserSchema.parse({
          _id: id,
          ...documentTimestamps(),
          schemaVersion: 1,
          email,
          fullName,
          passwordHash,
          status: 'ACTIVE',
          tokenVersion: 0,
          failedLoginAttempts: 0,
          lockedUntil: null,
        }),
      );
    }
    const superAdminRole = await db.collection('platform_roles').findOne({ code: 'SUPER_ADMIN' });
    assert.ok(superAdminRole, 'Synthetic platform administrator role must exist');
    await db.collection('platform_user_roles').insertOne({
      _id: stableAssignmentId(rootId, superAdminRole._id),
      userId: rootId,
      roleId: superAdminRole._id,
    });

    stage = 'start synthetic application';
    app = await createApplication();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    const api = async (method, url, payload, expectedStatus, headers = {}) => {
      const response = await app.inject({
        method,
        url,
        ...(payload === undefined ? {} : { payload }),
        headers,
      });
      assert.equal(
        response.statusCode,
        expectedStatus,
        `${method} ${url} returned ${response.statusCode}: ${response.body}`,
      );
      return response;
    };

    stage = 'sign in synthetic platform administrator';
    const rootLogin = await api('POST', '/api/v1/auth/login', { email: rootEmail, password }, 200);
    const rootAuth = { authorization: `Bearer ${rootLogin.json().accessToken}` };
    const tenants = [];
    for (const [suffix, patientUserId, email] of [
      ['alpha', patientAId, patientAEmail],
      ['beta', patientBId, patientBEmail],
    ]) {
      stage = `create synthetic clinic ${suffix}`;
      const tenant = (
        await api(
          'POST',
          '/api/v1/platform/tenants',
          {
            slug: `patient-portal-${suffix}-${randomUUID().replaceAll('-', '').slice(0, 10)}`,
            legalName: `Synthetic patient portal clinic ${suffix}`,
          },
          201,
          rootAuth,
        )
      ).json();
      stage = `activate synthetic clinic ${suffix} owner`;
      const membership = (
        await api(
          'POST',
          `/api/v1/platform/tenants/${tenant.id}/memberships`,
          { platformUserId: patientUserId },
          201,
          rootAuth,
        )
      ).json();
      await api(
        'POST',
        `/api/v1/platform/tenants/${tenant.id}/memberships/${membership.id}/activate`,
        {},
        200,
        rootAuth,
      );
      await api(
        'POST',
        `/api/v1/platform/tenants/${tenant.id}/roles/bootstrap`,
        { platformUserId: patientUserId },
        200,
        rootAuth,
      );

      const registry = app.get(MongoTenantStorageRegistryService);
      const activation = app.get(MongoTenantStorageActivationService);
      stage = `register synthetic clinic ${suffix} storage target`;
      const target = await registry.registerTarget(tenant.id, `${database}_${suffix}`);
      stage = `provision synthetic clinic ${suffix} storage indexes`;
      await activation.setTargetStatus(tenant.id, target.id, 'ACTIVE');
      stage = `select synthetic clinic ${suffix} primary storage target`;
      await activation.setPrimaryTarget(tenant.id, target.id);

      stage = `create synthetic clinic ${suffix} patient`;
      const patientLogin = await api('POST', '/api/v1/auth/login', { email, password }, 200);
      const accessToken = patientLogin.json().accessToken;
      const refreshCookie = [].concat(patientLogin.headers['set-cookie'] || [])[0];
      assert.ok(accessToken && refreshCookie, 'Synthetic patient session must be available');
      const tenantAuth = {
        authorization: `Bearer ${accessToken}`,
        'x-tenant-id': tenant.id,
      };
      stage = `create synthetic clinic ${suffix} patient record`;
      const patient = (
        await api(
          'POST',
          `/api/v1/tenants/${tenant.id}/patients`,
          {
            patientNumber: `SYNTHETIC-${suffix.toUpperCase()}-001`,
            firstName: 'Synthetic',
            lastName: `Patient ${suffix}`,
            phone: suffix === 'alpha' ? '+966501234567' : '+966501234568',
            email,
          },
          201,
          tenantAuth,
        )
      ).json();

      stage = `configure synthetic clinic ${suffix} invoice settings`;
      const taxPolicyId = randomUUID();
      await api(
        'PUT',
        `/api/v1/tenants/${tenant.id}/finance/settings`,
        {
          expectedVersion: 0,
          currencyCode: 'SAR',
          lineRounding: 'HALF_UP',
          customFields: [],
          taxPolicies: [{ id: taxPolicyId, name: 'Synthetic no-tax policy', type: 'NO_TAX' }],
          numberingPolicy: {
            mode: 'MANUAL',
            prefix: `TEST-${suffix.toUpperCase()}-`,
            minimumDigits: 3,
          },
        },
        200,
        tenantAuth,
      );
      await api(
        'PUT',
        `/api/v1/tenants/${tenant.id}/finance/payment-settings`,
        {
          expectedVersion: 1,
          bankTransfer: {
            enabled: true,
            bankName: 'Synthetic test bank',
            accountHolder: `Synthetic clinic ${suffix}`,
            iban: 'SA0000000000000000000000',
            currencyCode: 'SAR',
          },
        },
        200,
        tenantAuth,
      );

      const createInvoice = async (invoicePatient, number) => {
        const draft = (
          await api(
            'POST',
            `/api/v1/tenants/${tenant.id}/finance/invoices`,
            {
              patientId: invoicePatient.id,
              recipientName: `Synthetic ${invoicePatient.firstName} ${invoicePatient.lastName}`,
              invoiceDate: new Date().toISOString().slice(0, 10),
              taxPolicyId,
              manualInvoiceNumber: `TEST-${suffix.toUpperCase()}-${number}`,
              lines: [
                {
                  id: randomUUID(),
                  description: 'Synthetic portal invoice item',
                  quantityMilli: 1000,
                  unitPriceMinor: 12500,
                },
              ],
            },
            201,
            tenantAuth,
          )
        ).json();
        const reviewed = (
          await api(
            'POST',
            `/api/v1/tenants/${tenant.id}/finance/invoices/${draft.id}/review`,
            { expectedVersion: draft.version },
            200,
            tenantAuth,
          )
        ).json();
        const issued = (
          await api(
            'POST',
            `/api/v1/tenants/${tenant.id}/finance/invoices/${draft.id}/issue`,
            { expectedVersion: reviewed.version },
            200,
            tenantAuth,
          )
        ).json();
        return issued;
      };

      let unrelatedPatient = null;
      if (suffix === 'alpha') {
        unrelatedPatient = (
          await api(
            'POST',
            `/api/v1/tenants/${tenant.id}/patients`,
            {
              patientNumber: 'SYNTHETIC-ALPHA-UNLINKED',
              firstName: 'Unlinked',
              lastName: 'Synthetic Patient',
              phone: '+966501234569',
              email: 'unlinked-patient@example.test',
            },
            201,
            tenantAuth,
          )
        ).json();
      }
      const invoice = await createInvoice(patient, '001');
      const unrelatedInvoice = unrelatedPatient && (await createInvoice(unrelatedPatient, '002'));

      tenants.push({
        id: tenant.id,
        patientId: patient.id,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        email,
        userId: patientUserId,
        accessToken,
        refreshCookie,
        ...(unrelatedInvoice ? { unrelatedInvoiceId: unrelatedInvoice.id } : {}),
      });
    }

    await app.listen(browserPort, '127.0.0.1');
    const [alpha, beta] = tenants;
    assert.ok(alpha && beta);
    stage = 'run patient portal browser acceptance';
    console.log(
      'Disposable patient portal fixture ready. Synthetic clinics, accounts, and invoices only.',
    );
    await require('./verify-mongo-browser.cjs')({
      origin: `http://127.0.0.1:${browserPort}`,
      mode: 'patient-portal',
      patientPortalActors: { alpha, beta },
      patientPortalRecords: {
        tenantAId: alpha.id,
        tenantBId: beta.id,
        patientAId: alpha.patientId,
        invoiceAId: alpha.invoiceId,
        invoiceAOtherPatientId: alpha.unrelatedInvoiceId,
        invoiceBId: beta.invoiceId,
      },
      patientPortalOtpSecret: syntheticOtpSecret,
      patientPortalOperationId: operationIdForFixture,
      patientPortalChangeEmail: async () => {
        const response = await api(
          'PATCH',
          `/api/v1/tenants/${alpha.id}/patients/${alpha.patientId}`,
          { email: 'patient-portal-a-updated@example.test' },
          200,
          { authorization: `Bearer ${alpha.accessToken}`, 'x-tenant-id': alpha.id },
        );
        assert.equal(response.json().email, 'patient-portal-a-updated@example.test');
      },
    });

    assert.equal(otpMessages.length, 1, 'Only the matched patient should receive a synthetic OTP');
    assert.equal(otpMessages[0]?.to, '+966501234567');
    assert.match(otpMessages[0]?.code || '', /^\d{6}$/u);
    assert.equal(
      await db.collection('clinic_invoice_transfers').countDocuments({
        _tenantId: alpha.id,
        invoiceId: alpha.invoiceId,
        status: 'PENDING_REVIEW',
      }),
      1,
      'The receipt must remain pending clinic review',
    );
    const storedInvoice = await db.collection('clinic_invoices').findOne({
      _id: alpha.invoiceId,
      _tenantId: alpha.id,
    });
    assert.equal(storedInvoice?.status, 'ISSUED');
    assert.equal(storedInvoice?.paidAt, undefined);
    assert.equal(storedInvoice?.paymentStatus, undefined);
    assert.equal(
      await db.collection('clinic_invoice_transfers').countDocuments({ _tenantId: beta.id }),
      0,
      'The other clinic must not receive the patient receipt',
    );
    console.log('PATIENT_PORTAL_MONGO_BROWSER_PASSED');
    await cleanup();
  } catch (error) {
    console.error(
      `Disposable patient portal fixture failed during ${stage}; no credentials printed.`,
      error instanceof Error ? error.message : 'Unknown fixture error.',
    );
    await cleanup(1);
  }
}

main().catch(() => {
  console.error('Disposable patient portal fixture failed during initialization.');
  process.exit(1);
});
