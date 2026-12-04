// Additive, explicitly development-only continuation of the existing synthetic fixture.
// Never enables messaging, verifies a phone, creates a commercial order, or publishes a site.
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { MongoClient } = require('mongodb');
const { assertTarget } = require('./seed-demo-development.cjs');

const FIXTURE = 'thanarah-demo-customer-hub';

function stableId(key) {
  const bytes = createHash('sha256').update(`${FIXTURE}:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function demoProfile() {
  return {
    legalName: 'عيادة ثنارة التجريبية - بيانات وهمية',
    displayName: 'عيادة ثنارة التجريبية',
    registrationNumber: 'DEMO-NOT-A-REAL-REGISTRATION',
    taxNumber: 'DEMO-NOT-A-REAL-TAX-NUMBER',
    city: 'مدينة تجريبية',
    address: 'عنوان اصطناعي للتجربة فقط - ليس عنوان عيادة فعلية',
    contactName: 'مالك العيادة التجريبي',
    phoneE164: '+19995550101',
  };
}

function demoSite(initial, refs) {
  const draft = structuredClone(initial);
  draft.slug = 'thanarah-demo-clinic';
  draft.brand.name = 'عيادة ثنارة التجريبية';
  draft.brand.tagline = 'مساحة لتجربة إدارة العيادة والموقع — بيانات اصطناعية وليست خدمة طبية';
  draft.brand.logoText = 'ث';
  draft.brand.primaryColor = '#195d49';
  draft.brand.accentColor = '#b98b48';
  draft.pages = [{
    id: stableId('home'), slug: 'home', title: 'الرئيسية', visible: true,
    sections: [
      { id: stableId('hero'), type: 'hero', content: {
        heading: 'عيادتك وموقعك، من مساحة واحدة',
        text: 'هذا موقع عيادة تجريبية. جرّب تحرير النصوص والألوان والخدمات، واحفظ التغييرات لتجدها عند عودتك.',
        buttonLabel: 'استكشف خدمات العيادة',
      }, sourceIds: [] },
      { id: stableId('about'), type: 'richText', content: {
        heading: 'تجربة واضحة قبل التشغيل الفعلي',
        body: 'الحساب والمرضى والأطباء والمواعيد هنا بيانات اصطناعية. لا ترسل معلومات صحية حقيقية ولا تستخدم الموقع لطلب رعاية طبية.',
      }, sourceIds: [] },
      { id: stableId('services'), type: 'serviceList', content: {
        heading: 'خدمات العيادة التجريبية',
        text: 'الخدمات مرتبطة بكتالوج العيادة، ويمكن للمالك إدارتها من نظام العيادة.',
      }, sourceIds: [refs.service.id] },
      { id: stableId('doctors'), type: 'doctorList', content: {
        heading: 'الفريق التجريبي',
        text: 'ملف طبيب اصطناعي لعرض طريقة ربط الفريق بالموقع؛ لا يمثل ترخيصًا أو طبيبًا حقيقيًا.',
      }, sourceIds: [refs.doctor.id] },
      { id: stableId('booking'), type: 'booking', content: {
        title: 'طلب موعد تجريبي',
        text: 'يسجل الطلب في طابور العيادة عند النشر المحلي؛ لا يرسل رسالة ولا يؤكد حجزًا طبيًا.',
        facilityId: refs.facility.id, branchId: refs.branch.id,
      }, sourceIds: [refs.doctor.id, refs.service.id] },
    ],
  }];
  return draft;
}

async function main() {
  assertTarget(process.env);
  assert.ok(process.argv.includes('--apply'), 'Use --apply for this development-only fixture');
  const client = new MongoClient(process.env.PLATFORM_MONGO_URI, {
    serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000,
  });
  let app;
  let locked = false;
  let stage = 'preflight';
  const runId = randomUUID();
  try {
    await client.connect();
    const db = client.db(process.env.PLATFORM_MONGO_DATABASE);
    const topology = await db.admin().command({ hello: 1 });
    assert.ok(topology.setName || topology.msg === 'isdbgrid', 'Transactions are required');
    const manifests = db.collection('development_demo_fixtures');
    const base = await manifests.findOne({ _id: 'thanarah-demo-clinic' });
    const refs = base?.steps;
    assert.ok(refs?.users?.owner?.id && refs?.tenant?.id && refs?.subscription?.id,
      'The existing synthetic clinic must be provisioned first');
    assert.equal(base.running, false, 'Base fixture must not be running');
    for (const key of ['facility', 'branch', 'doctor', 'service', 'patient_1']) {
      assert.ok(refs[key]?.id, `Base fixture reference missing: ${key}`);
    }
    const user = await db.collection('platform_users').findOne({
      _id: refs.users.owner.id, email: 'demo-owner@example.test', status: 'ACTIVE',
    });
    assert.ok(user, 'Only the existing synthetic owner may be used');
    const tenant = await db.collection('tenants').findOne({
      _id: refs.tenant.id, slug: 'thanarah-demo-clinic', status: 'ACTIVE',
    });
    assert.ok(tenant, 'Only the existing synthetic clinic may be extended');
    const { PasswordHasherService } = require('../dist/auth/security/password-hasher.service');
    assert.ok(await new PasswordHasherService().verify(user.passwordHash, process.env.BOOTSTRAP_PASSWORD),
      'Saved development password must match the synthetic owner; no password reset is performed');
    let previous = await manifests.findOne({ _id: FIXTURE });
    if (!previous) {
      await manifests.insertOne({ _id: FIXTURE, running: false, steps: {}, createdAt: new Date() });
      previous = { steps: {} };
    }
    const lock = await manifests.updateOne({ _id: FIXTURE, running: { $ne: true } },
      { $set: { running: true, runId, updatedAt: new Date() } });
    assert.equal(lock.modifiedCount, 1, 'Another fixture extension is active');
    locked = true;
    const steps = previous.steps || {};
    async function step(key, work) {
      stage = key;
      if (Object.hasOwn(steps, key)) return steps[key];
      await manifests.updateOne({ _id: FIXTURE, runId, running: true },
        { $set: { pendingStep: key, updatedAt: new Date() } });
      const result = await work();
      const saved = await manifests.updateOne({ _id: FIXTURE, runId, running: true },
        { $set: { [`steps.${key}`]: result, updatedAt: new Date() }, $unset: { pendingStep: '' } });
      assert.equal(saved.modifiedCount, 1, 'Fixture progress must be recorded');
      steps[key] = result;
      console.log(JSON.stringify({ fixture: FIXTURE, completedStep: key }));
      return result;
    }

    await step('customer_indexes', async () => {
      const { provisionJourneyIndexes } = require('../dist/customer-journey/journey.indexes');
      const { provisionOperationsIndexes } = require('../dist/internal-operations/operations.indexes');
      await provisionOperationsIndexes(db);
      await provisionJourneyIndexes(db);
      return { provisioned: true, accountsOrPoliciesCreated: false };
    });
    await step('customer_account', async () => {
      const { accountSchema } = require('../dist/customer-journey/journey.model');
      // Unique index is mandatory: never create a second customer identity for this user.
      const indexes = await db.collection('customer_accounts').listIndexes().toArray();
      assert.ok(indexes.some(index => index.name === 'ux_customer_user' && index.unique),
        'Customer journey indexes must already be provisioned');
      const existing = await db.collection('customer_accounts').findOne({ userId: user._id });
      if (existing) {
        accountSchema.parse(existing);
        assert.equal(existing.email, user.email);
        return { id: existing._id, created: false, phoneVerified: false };
      }
      const now = new Date();
      const account = accountSchema.parse({
        _id: stableId('customer-account'), userId: user._id, email: user.email,
        fullName: 'مالك العيادة التجريبي', profile: demoProfile(), version: 1,
        phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
        createdAt: now, updatedAt: now,
      });
      const session = client.startSession();
      try {
        await session.withTransaction(async () => {
          const identity = await db.collection('platform_users').findOne({
            _id: user._id, email: 'demo-owner@example.test', status: 'ACTIVE',
          }, { session });
          assert.ok(identity, 'Synthetic identity must remain active');
          await db.collection('customer_accounts').insertOne(account, { session });
        });
      } finally { await session.endSession(); }
      return { id: account._id, created: true, phoneVerified: false };
    });

    const { createApplication } = require('../dist/main');
    app = await createApplication();
    app.useLogger(false);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    async function request(method, url, payload, status = 200, headers = {}) {
      const result = await app.inject({
        method, url,
        headers: {
          ...(['POST', 'PUT', 'PATCH'].includes(method) ? {
            'Idempotency-Key': stableId(JSON.stringify({ method, url, payload })),
          } : {}),
          ...headers,
        },
        ...(payload === undefined ? {} : { payload }),
      });
      assert.ok([].concat(status).includes(result.statusCode),
        `${method} ${url}: expected ${status}, received ${result.statusCode}`);
      return result.body ? result.json() : { ok: true };
    }
    const login = await request('POST', '/api/v1/auth/login',
      { email: user.email, password: process.env.BOOTSTRAP_PASSWORD });
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const prefix = `/api/v1/tenants/${tenant._id}`;
    await step('customer_identity_check', async () => {
      const me = await request('GET', '/api/v1/customer/me', undefined, 200, headers);
      assert.equal(me.account.userId, user._id);
      const workspaces = await request('GET', '/api/v1/session/tenants', undefined, 200, headers);
      const workspace = workspaces.items.find(item => item.tenantId === tenant._id);
      assert.ok(workspace?.permissionCodes.includes('tenant.websites.manage'));
      return { customerAccount: true, clinicAccessible: true, websiteEditable: true };
    });
    await step('website_draft', async () => {
      const initial = await request('GET', `${prefix}/clinic-website`, undefined, 200, headers);
      if (initial.currentVersion > 0) {
        // Preserve any edits made by the user or an interrupted earlier run.
        return { currentVersion: initial.currentVersion, created: false, userEditsPreserved: true };
      }
      const saved = await request('POST', `${prefix}/clinic-website/draft`, {
        expectedVersion: initial.currentVersion, draft: demoSite(initial.draft, refs),
      }, 201, headers);
      return { currentVersion: saved.currentVersion, created: true, published: false };
    });
    await step('subscription_check', async () => {
      const portal = await request('GET', `${prefix}/subscription-portal`, undefined, 200, headers);
      assert.equal(portal.subscription?.planName, 'خطة عرض تجريبية - ليست باقة تجارية');
      return { accessible: true, commercialPaymentEnabled: false };
    });
    const encounter = await step('open_encounter', () => request('POST', `${prefix}/encounters/direct`, {
      patientId: refs.patient_1.id, doctorId: refs.doctor.id,
      facilityId: refs.facility.id, branchId: refs.branch.id,
    }, 201, headers));
    await step('encounter_notes', async () => {
      const current = await request('GET', `${prefix}/encounters/${encounter.id}`, undefined, 200, headers);
      if (current.clinical?.chiefComplaint) return { id: current.id, existingNotesPreserved: true };
      const updated = await request('PATCH', `${prefix}/encounters/${encounter.id}/clinical`, {
        expectedVersion: current.version,
        clinical: {
          reason: 'زيارة اصطناعية لتجربة النظام فقط',
          chiefComplaint: 'حالة تجريبية لا تمثل مريضًا حقيقيًا',
          historyOfPresentIllness: 'بيانات معدّة لشرح توثيق الزيارة من حساب المالك أو الطبيب.',
          medicalHistory: { status: 'UNKNOWN' }, allergies: { status: 'UNKNOWN' },
          medicationHistory: { status: 'UNKNOWN' }, reviewOfSystems: { status: 'UNKNOWN' },
          vitalSigns: {
            heartRate: { value: 72, unit: 'bpm' },
            temperature: { value: 37, unit: '°C' },
            oxygenSaturation: { value: 98, unit: '%' },
          },
          examinationFindings: 'قيم اصطناعية للعرض فقط؛ لا تستخدم في رعاية فعلية.',
          assessment: 'سجل عرض تجريبي، وليس تشخيصًا طبيًا.',
          plan: 'تجربة مسودات الوصفة والمختبر والأشعة دون إرسال خارجي.',
          followUp: 'لا توجد متابعة طبية حقيقية.',
        },
      }, 200, headers);
      return { id: updated.id, version: updated.version, synthetic: true };
    });
    for (const [key, suffix, details] of [
      ['prescription', 'prescriptions', {
        medicationName: 'دواء اصطناعي للعرض فقط — لا يستخدم للعلاج',
        dose: 'جرعة تجريبية غير علاجية', route: 'غير علاجي', frequency: 'للعرض فقط',
        durationDays: 1, quantity: 1, refills: 0,
        instructions: 'بيانات اصطناعية لشرح إنشاء الوصفة؛ ليست توصية طبية.',
      }],
      ['lab', 'laboratory', {
        tests: [{ name: 'فحص اصطناعي للعرض', specimen: 'عينة تجريبية' }], priority: 'ROUTINE',
      }],
      ['imaging', 'imaging', {
        modality: 'OTHER', bodyRegion: 'تصوير تجريبي', priority: 'ROUTINE',
        indication: 'سجل اصطناعي غير طبي',
      }],
      ['insurance', 'insurance', {
        payerName: 'جهة تأمين اصطناعية', serviceDescription: 'طلب موافقة تجريبي غير مرسل',
        requestNotes: 'لا يرسل إلى شركة تأمين ولا ينشئ مطالبة حقيقية.',
      }],
    ]) {
      await step(`clinical_${key}`, async () => {
        const url = `${prefix}/clinical-work/${suffix}`;
        const list = await request('GET', `${url}?encounterId=${encounter.id}`, undefined, 200, headers);
        const items = Array.isArray(list) ? list : list.items || [];
        if (items.length) return { id: items[0].id, existing: true };
        const created = await request('POST', url, { encounterId: encounter.id, ...details }, 201, headers);
        return { id: created.id, created: true };
      });
    }
    await request('POST', '/api/v1/auth/logout', undefined, 204, headers);
    console.log(JSON.stringify({
      fixtureReady: true, customerEmail: user.email, customerPath: '/customer/',
      clinicPath: '/appointments/', editorPath: '/website-builder/',
      externalServicesEnabled: false, clinicalDataSynthetic: true,
    }));
  } catch (error) {
    console.error(JSON.stringify({
      fixtureStage: stage,
      errorType: error.name,
      ...(typeof error.code === 'number' ? { code: error.code } : {}),
    }));
    throw error;
  } finally {
    if (locked) {
      await client.db(process.env.PLATFORM_MONGO_DATABASE)
        .collection('development_demo_fixtures').updateOne({ _id: FIXTURE, runId }, {
          $set: { running: false, lastStage: stage, updatedAt: new Date() },
        }).catch(() => {});
    }
    if (app) await app.close().catch(() => {});
    await client.close().catch(() => {});
  }
}

if (require.main === module) main().catch(error => {
  console.error(JSON.stringify({
    fixtureReady: false,
    safeReason: error.code === 'ERR_ASSERTION' ? error.message : 'Fixture setup failed; secrets were not printed',
  }));
  process.exitCode = 1;
});

module.exports = { stableId, demoSite, demoProfile };
