// Disposable loopback application for browser acceptance. Never uses saved Mongo secrets.
const { MongoClient } = require('mongodb');
const { randomUUID, randomBytes } = require('node:crypto');
const uri = 'mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true';
const browserPort = Number(process.env.CUSTOMER_BROWSER_PORT || 5000);
const database = `phase65_platform_cob_${randomUUID().replaceAll('-', '')}`;
const customerBrowserFixture = process.env.CUSTOMER_BROWSER_FIXTURE === 'true';
const syntheticOtpSecret = 'synthetic-customer-journey-otp-secret-do-not-use-outside-tests';
Object.assign(process.env, {
  NODE_ENV: 'development', PLATFORM_MONGO_URI: uri, PLATFORM_MONGO_DATABASE: database,
  TENANT_STORAGE_PROVIDER: 'mongodb', TENANT_STORAGE_LAYOUT: 'shared', TENANT_STORAGE_MONGO_URI: uri,
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  JWT_REFRESH_SECRET: randomBytes(48).toString('base64url'),
  ...(customerBrowserFixture ? {
    THANARAH_API_BASE_URL: 'https://whatsapp.synthetic.test',
    THANARAH_API_KEY: 'synthetic-test-only-api-key',
    WHATSAPP_OTP_HMAC_SECRET: syntheticOtpSecret,
    THROTTLE_LIMIT: '10000',
  } : {}),
});
if (customerBrowserFixture) {
  const liveFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const endpoint = new URL(
      typeof input === 'string' || input instanceof URL ? String(input) : input.url,
    );
    if (
      endpoint.origin === 'https://whatsapp.synthetic.test' &&
      endpoint.pathname === '/api/whatsapp/messages'
    ) {
      return new Response(JSON.stringify({ requestId: `synthetic-browser-${randomUUID()}` }), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (!['127.0.0.1', 'localhost', '::1'].includes(endpoint.hostname)) {
      throw new Error('Unexpected external request in the isolated customer browser fixture.');
    }
    return liveFetch(input, init);
  };
}
const { provisionPlatformMongoIndexes } = require('../dist/platform-mongo/platform-mongo.indexes');
const { initializeMongoReferenceData } = require('../dist/platform-mongo/platform-mongo.initialize');
const { provisionOperationsIndexes } = require('../dist/internal-operations/operations.indexes');
const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
const { platformUserSchema, documentTimestamps, stableAssignmentId } = require('../dist/platform-mongo/platform-mongo.models');
const { createApplication } = require('../dist/main');
const { OperationsRecords } = require('../dist/internal-operations/operations.records');
if (customerBrowserFixture) {
  const { PlatformWhatsAppBaileysService } = require('../dist/platform-whatsapp/platform-whatsapp-baileys.service');
  // The isolated browser suite uses a fake connected transport and never sends real WhatsApp messages.
  PlatformWhatsAppBaileysService.prototype.isReadyToSend = () => true;
  PlatformWhatsAppBaileysService.prototype.sendTextMessage = async () => {};
}

(async () => {
  const client = new MongoClient(uri);
  let app;
  let stopping = false;
  async function cleanup(exitCode = 0) {
    if (stopping) return;
    stopping = true;
    try { if (app) await app.close(); } catch {}
    try {
      if (/^phase65_platform_cob_[a-f0-9]{32}$/.test(database)) await client.db(database).dropDatabase();
    } catch {}
    await client.close();
    process.exit(exitCode);
  }
  process.once('SIGTERM', () => void cleanup());
  process.once('SIGINT', () => void cleanup());
  try {
    await client.connect();
    const db = client.db(database);
    await provisionPlatformMongoIndexes(db);
    await provisionOperationsIndexes(db);
    if (customerBrowserFixture) {
      await require('../dist/customer-journey/journey.indexes').provisionJourneyIndexes(db);
    }
    const session = client.startSession();
    try { await session.withTransaction(() => initializeMongoReferenceData(db, session)); }
    finally { await session.endSession(); }
    // Deliberately public, synthetic fixture password; no real credentials are read.
    const passwordHash = await new PasswordHasherService().hash('Synthetic-Company-Only!2026');
    const users = {};
    const role = await db.collection('platform_roles').findOne({ code: 'SUPER_ADMIN' });
    for (const [label, email] of Object.entries({
      maker: 'company-maker@example.test',
      reviewer: 'company-reviewer@example.test',
      cto: 'company-cto@example.test',
      accountManager: 'company-account-manager@example.test',
    })) {
      const user = platformUserSchema.parse({
        _id: randomUUID(), ...documentTimestamps(), schemaVersion: 1, email,
        fullName: `Synthetic company ${label}`, passwordHash, status: 'ACTIVE',
        tokenVersion: 0, failedLoginAttempts: 0, lockedUntil: null,
      });
      users[label] = user._id;
      await db.collection('platform_users').insertOne(user);
      if (label === 'maker') await db.collection('platform_user_roles').insertOne({
        _id: stableAssignmentId(user._id, role._id), userId: user._id, roleId: role._id,
      });
    }
    app = await createApplication();
    const records = app.get(OperationsRecords);
    const create = (kind, data) => records.write(users.maker, kind, { operationId: randomUUID(), data });
    const unit = await create('units', { name: 'شركة اختبار متصفح ثنارة', unitType: 'COMPANY', parentId: null, status: 'ACTIVE' });
    await create('employees', { name: 'مسؤول التقنية التجريبي', userId: users.cto, unitId: unit._id, jobTitle: 'CTO', roleIds: ['CTO'], status: 'ACTIVE' });
    await create('employees', { name: 'موظف استحقاق تجريبي', userId: null, unitId: unit._id, jobTitle: 'Specialist', roleIds: [], status: 'ACTIVE' });
    let journeyManagerId = null;
    let journeyLoginActor = null;
    let journeyPrepareTenant = null;
    if (customerBrowserFixture) {
      const { JourneyAdmin } = require('../dist/customer-journey/journey.admin');
      const {
        platformPlanSchema,
        tenantSchema,
        subscriptionSchema,
        tenantMembershipSchema,
        tenantRoleSchema,
        tenantMembershipRoleSchema,
      } = require('../dist/platform-mongo/platform-mongo.models');
      await create('employees', {
        name: 'مراجع مستقل لاختبار الرحلة',
        userId: users.reviewer,
        unitId: unit._id,
        jobTitle: 'Customer journey reviewer',
        roleIds: ['CEO'],
        status: 'ACTIVE',
      });
      const manager = await create('employees', { name: 'مدير حساب اختبار الرحلة', userId: users.accountManager, unitId: unit._id, jobTitle: 'Account manager', roleIds: ['ACCOUNT_MANAGER'], status: 'ACTIVE' });
      journeyManagerId = manager._id;
      const plan = platformPlanSchema.parse({
        _id: randomUUID(), ...documentTimestamps(), schemaVersion: 1,
        key: 'synthetic-journey', name: 'خطة اختبار معزولة', description: null,
        status: 'ACTIVE', statusChangedAt: new Date(),
      });
      await db.collection('platform_plans').insertOne(plan);
      const admin = app.get(JourneyAdmin);
      const catalog = await admin.saveCatalog(users.maker, {
        operationId: randomUUID(), version: 0, data: {
          registrationOpen: true,
          termsText: 'شروط اصطناعية للاختبار المعزول فقط، لا تمثل عقد ثنارة أو سياسة تشغيل معتمدة.',
          services: [{ key: 'synthetic-service', title: 'خدمة اختبار رحلة العميل', description: 'محتوى اصطناعي داخل قاعدة مؤقتة فقط.', published: true }],
          packages: ['Lite', 'Pro', 'Infinity'].map(code => ({
            code, description: 'باقة اختبار اصطناعية', features: ['خاصية اختبار وليست وعدًا تجاريًا'],
            planId: plan._id, priceMinor: '10005', published: true,
          })),
          documents: [{ key: 'license', label: 'وثيقة اختبار المنشأة', required: true }],
          seller: { name: 'بائع اصطناعي', address: 'عنوان اختبار غير حقيقي', taxNumber: 'SYNTHETIC', prefix: 'TEST' },
        },
      });
      await admin.publish(users.reviewer, { operationId: randomUUID(), version: catalog.version, reason: 'Synthetic isolated browser acceptance only' });
      journeyLoginActor = async label => {
        const response = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { email: `company-${label === 'accountManager' ? 'account-manager' : label}@example.test`, password: 'Synthetic-Company-Only!2026' },
        });
        if (response.statusCode !== 200) throw new Error(`Synthetic ${label} login failed`);
        const refreshCookie = [].concat(response.headers['set-cookie'] || [])[0];
        if (!refreshCookie) throw new Error(`Synthetic ${label} session cookie was missing`);
        return { email: `company-${label === 'accountManager' ? 'account-manager' : label}@example.test`, refreshCookie };
      };
      journeyPrepareTenant = async ({ userId, profile }) => {
        const tenantId = randomUUID();
        const membershipId = randomUUID();
        const ownerRoleId = randomUUID();
        const subscriptionId = randomUUID();
        const common = { ...documentTimestamps(), schemaVersion: 1 };
        await db.collection('tenants').insertOne(tenantSchema.parse({
          _id: tenantId,
          ...common,
          slug: `synthetic-${randomUUID().replaceAll('-', '').slice(0, 18)}`,
          legalName: profile.legalName,
          displayName: profile.displayName,
          status: 'ACTIVE',
          statusChangedAt: new Date(),
          suspendedAt: null,
          deactivatedAt: null,
        }));
        await db.collection('tenant_memberships').insertOne(tenantMembershipSchema.parse({
          _id: membershipId,
          ...common,
          tenantId,
          platformUserId: userId,
          status: 'ACTIVE',
          statusChangedAt: new Date(),
          activatedAt: new Date(),
          suspendedAt: null,
          removedAt: null,
        }));
        await db.collection('tenant_roles').insertOne(tenantRoleSchema.parse({
          _id: ownerRoleId,
          ...common,
          tenantId,
          code: 'OWNER',
          name: 'مالك اصطناعي للاختبار',
          description: null,
          isSystemRole: true,
        }));
        await db.collection('tenant_membership_roles').insertOne(tenantMembershipRoleSchema.parse({
          _id: stableAssignmentId(membershipId, ownerRoleId),
          tenantId,
          membershipId,
          tenantRoleId: ownerRoleId,
          assignedAt: new Date(),
        }));
        await db.collection('subscriptions').insertOne(subscriptionSchema.parse({
          _id: subscriptionId,
          ...common,
          tenantId,
          planId: plan._id,
          status: 'ACTIVE',
          startsAt: new Date(Date.now() - 60_000),
          endsAt: null,
          cancelledAt: null,
        }));
        await db.collection('tenant_storage_targets').insertOne({
          _id: randomUUID(),
          tenantId,
          provider: 'MONGODB',
          connectionReference: 'primary',
          databaseName: 'phase65_tenant_synthetic',
          status: 'ACTIVE',
          isPrimary: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        return { tenantId, subscriptionId };
      };
      console.log('Disposable customer catalog ready; the isolated browser uses a synthetic OTP transport only.');
    }
    for (const [code, name, type] of [
      ['100', 'صندوق اختبار المتصفح', 'ASSET'], ['110', 'بنك اختبار المتصفح', 'ASSET'],
      ['200', 'مستحقات اختبار المتصفح', 'LIABILITY'], ['300', 'حقوق ملكية اختبار المتصفح', 'EQUITY'],
      ['400', 'إيرادات اختبار المتصفح', 'REVENUE'], ['500', 'مصروفات اختبار المتصفح', 'EXPENSE'],
    ]) await create('accounts', { code, name, type, currency: 'SAR', status: 'ACTIVE' });
    await app.listen(browserPort, '127.0.0.1');
    console.log(`Disposable company browser fixture ready on port ${browserPort}. Synthetic users only.`);
    if (customerBrowserFixture) {
      await require('./verify-mongo-browser.cjs')({
        origin: `http://127.0.0.1:${browserPort}`,
        mode: 'customer-journey',
        customerJourneyActors: {
          manager: await journeyLoginActor('accountManager'),
          reviewer: await journeyLoginActor('reviewer'),
          customer: {
            email: `synthetic-customer-${randomUUID()}@example.test`,
            password: 'Synthetic-Customer-Browser!2026',
          },
        },
        customerJourneyRecords: { managerId: journeyManagerId },
        customerJourneyPrepareTenant: journeyPrepareTenant,
        customerJourneyLoginActor: async role =>
          journeyLoginActor(role === 'manager' ? 'accountManager' : 'reviewer'),
        customerJourneyOtpSecret: syntheticOtpSecret,
      });
      await cleanup();
    }
  } catch (error) {
    console.error(
      'Disposable company browser fixture failed; no credentials printed.',
      error instanceof Error ? error.message : 'Unknown test fixture error.',
    );
    await cleanup(1);
  }
})();
