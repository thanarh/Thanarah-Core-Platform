import { JourneyEmailVerification } from '../src/customer-journey/journey.email-verification';
import { randomUUID, createHash } from 'node:crypto';
import { MongoClient, Binary, type Db } from 'mongodb';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import {
  PlatformMongoClientManager,
  OfficialPlatformMongoClientFactory,
} from '../src/platform-mongo/platform-mongo.client.manager';
import { provisionPlatformMongoIndexes } from '../src/platform-mongo/platform-mongo.indexes';
import { initializeMongoReferenceData } from '../src/platform-mongo/platform-mongo.initialize';
import {
  documentTimestamps,
  platformUserSchema,
  platformPlanSchema,
  stableAssignmentId,
} from '../src/platform-mongo/platform-mongo.models';
import { provisionOperationsIndexes } from '../src/internal-operations/operations.indexes';
import { OperationsStore } from '../src/internal-operations/operations.store';
import { OperationsRecords } from '../src/internal-operations/operations.records';
import { PasswordHasherService } from '../src/auth/security/password-hasher.service';
import { PasswordPolicyService } from '../src/auth/security/password-policy.service';
import type { TenantMongoClientManager } from '../src/tenant/tenant-mongo-client.manager';
import { provisionJourneyIndexes } from '../src/customer-journey/journey.indexes';
import { JourneyStore } from '../src/customer-journey/journey.store';
import { JourneyAccounts } from '../src/customer-journey/journey.accounts';
import { JourneyAccess } from '../src/customer-journey/journey.access';
import { JourneyOrders } from '../src/customer-journey/journey.orders';
import { JourneyDocuments } from '../src/customer-journey/journey.documents';
import { JourneyAdmin } from '../src/customer-journey/journey.admin';
import { JourneyBilling } from '../src/customer-journey/journey.billing';
import { JourneyIntegrations } from '../src/customer-journey/journey.integrations';
import { JourneyEmailDelivery } from '../src/customer-journey/journey.email';
import { JourneyProvisioning } from '../src/customer-journey/journey.provisioning';
import { MongoFacilitySchedulingPolicyRepository } from '../src/platform-mongo/mongo-facility-scheduling-policy.repository';
import type { TenantStorageProvisioningService } from '../src/tenant/tenant-storage-provisioning.service';
import type { SmtpEmailService } from '../src/email/smtp-email.service';
import { defaultCatalog, type Account } from '../src/customer-journey/journey.model';
import { addMonths } from '../src/subscriptions/billing-term';
import type { PlatformWhatsAppBaileysService } from '../src/platform-whatsapp/platform-whatsapp-baileys.service';

const expected =
  'mongodb://127.0.0.1:45271,127.0.0.1:45272,127.0.0.1:45273/?replicaSet=rs0&retryWrites=true';
if (process.env.CUSTOMER_TEST_MONGO_URI && process.env.CUSTOMER_TEST_MONGO_URI !== expected)
  throw new Error('Customer tests require isolated credential-free loopback MongoDB.');
const suite = process.env.CUSTOMER_TEST_MONGO_URI ? describe : describe.skip;
const database = `phase65_platform_cj_${randomUUID().replaceAll('-', '')}`;
const manager = new PlatformMongoClientManager(
  {
    platformMongoUri: expected,
    platformMongoDatabase: database,
  } as ConfigService,
  new OfficialPlatformMongoClientFactory(),
);
const company = new OperationsStore(manager),
  records = new OperationsRecords(company);
const store = new JourneyStore(manager, company);
const journeyConfig = {
  thanarahApiBaseUrl: 'https://ai.thanarah.com',
  thanarahApiKey: '',
  thanarahEmbedKey: '',
  thanarahEmbedIntegrationId: '6afa6048869da5a0dc6f4c21',
  thanarahEmbedAllowedOrigins: ['https://thanarah.com'],
  whatsappOtpHmacSecret: '',
} as ConfigService;
const disconnectedWhatsApp = {
  isReadyToSend: () => false,
  sendTextMessage: async () => undefined,
} as unknown as PlatformWhatsAppBaileysService;
const integrations = new JourneyIntegrations(store, journeyConfig, disconnectedWhatsApp);
const mailbox = new Map<string, string>();
const accounts = new JourneyAccounts(
  store,
  new PasswordHasherService(),
  new PasswordPolicyService(),
  integrations,
  {
    accountOrigin: () => 'https://test.example.test',
    sendSecurityMessage: async (to: string, _subject: string, text: string) => {
      mailbox.set(to, text.split('#')[1]!);
    },
  } as never,
);
// Real isolated replica set for all business writes. Only the remote tenant ping
// is replaced by a harmless test double; browser fixture never forges verification.
const access = new JourneyAccess({
  getDatabase: async () => ({ command: async () => ({ ok: 1 }) }),
} as unknown as TenantMongoClientManager);
const storageProvisioning = {
  provision: async (tenantId: string) => {
    const existing = await db
      .collection('tenant_storage_targets')
      .findOne({ tenantId, status: 'ACTIVE', isPrimary: true });
    if (!existing) {
      const now = new Date();
      await db.collection('tenant_storage_targets').insertOne({
        _id: randomUUID(),
        tenantId,
        provider: 'MONGODB',
        connectionReference: 'primary',
        databaseName: `phase65_tenant_${tenantId.replaceAll('-', '').slice(0, 16)}`,
        status: 'ACTIVE',
        isPrimary: true,
        createdAt: now,
        updatedAt: now,
      } as never);
    }
    return { status: 'READY' };
  },
} as unknown as TenantStorageProvisioningService;
const provisioning = new JourneyProvisioning(storageProvisioning);
const orders = new JourneyOrders(store, access, provisioning),
  documents = new JourneyDocuments(store);
const syntheticFinalTermsEmails: Array<{
  to: string;
  customerName: string;
  orderId: string;
  termsVersion: number;
  termsText: string;
}> = [];
let failNextFinalTermsDelivery = false;
const emailDelivery = new JourneyEmailDelivery(store, {
  sendCustomerFinalTerms: async (message) => {
    if (failNextFinalTermsDelivery) {
      failNextFinalTermsDelivery = false;
      throw new Error('Synthetic SMTP failure');
    }
    syntheticFinalTermsEmails.push(message);
  },
} as SmtpEmailService);
const admin = new JourneyAdmin(store, orders, access, emailDelivery, provisioning),
  billing = new JourneyBilling(store);
const root = randomUUID(),
  reviewer = randomUUID(),
  billingClerk = randomUUID(),
  tech = randomUUID(),
  accountManager = randomUUID();
let db: Db, client: MongoClient, planId: string, managerId: string;
const op = () => ({ operationId: randomUUID() });
const password = 'Synthetic-Customer-Only!2026';
const profile = {
  legalName: 'Synthetic Clinic',
  displayName: 'Synthetic Clinic Display',
  registrationNumber: 'SYNTHETIC-ONLY',
  taxNumber: 'SYNTHETIC-VAT',
  city: 'Test city',
  address: 'Synthetic test address',
  contactName: 'Synthetic client',
  phoneE164: '+966500000001',
};
const sendCode = vi.fn(async (_to: string, _code: string) => undefined);
const verification = new JourneyEmailVerification(store, {
  sendCustomerVerification: sendCode,
} as unknown as SmtpEmailService);
async function customer(email = `${randomUUID()}@example.test`, verify = true) {
  await accounts.register({ ...op(), fullName: 'Synthetic customer', email, password });
  await accounts.completeLink({ token: mailbox.get(email), password });
  const account = await db.collection('customer_accounts').findOne({ email });
  const saved = (await accounts.profile(String(account!.userId), {
    ...op(),
    version: 1,
    profile,
  })) as Account;
  if (!verify) return saved;
  await verification.send(saved.userId);
  await verification.verify(saved.userId, { code: sendCode.mock.calls.at(-1)![1] });
  return (await accounts.me(saved.userId)).account;
}
function reviewedCatalog() {
  const data = defaultCatalog().draft;
  data.termsText = 'Synthetic test-only terms, not a real commercial or legal policy.';
  data.services = data.services.map((service) => ({
    ...service,
    description: 'Synthetic test-only service copy.',
  }));
  data.packages = data.packages.map((item) => ({
    ...item,
    description: 'Synthetic test-only package copy.',
  }));
  return data;
}
async function publish() {
  const data = reviewedCatalog();
  data.ordersOpen = true;
  data.documents = [{ key: 'license', label: 'Test license', required: true }];
  data.packages = data.packages.map((p) => ({
    ...p,
    description: 'Synthetic test-only package copy.',
    planId,
    priceMinor: '10005',
    semiAnnualPriceMinor: '50005',
    annualPriceMinor: '90005',
    lifetimePriceMinor: '900005',
    features: ['Synthetic only'],
    published: true,
  }));
  data.seller = {
    name: 'Synthetic seller',
    address: 'Test-only address',
    taxNumber: 'TEST',
    prefix: 'TEST',
  };
  const current = await admin.catalog(root);
  const saved = await admin.saveCatalog(root, { ...op(), version: current.version, data });
  return admin.publish(reviewer, {
    ...op(),
    version: saved.version,
    reason: 'Synthetic publication',
  });
}
async function draft() {
  await publish();
  const account = await customer();
  const order = await orders.create(account.userId, { ...op(), packageCode: 'Main' });
  return { account, order };
}
const fileBytes = Buffer.from('%PDF-1.4\nSynthetic document, not real customer data.\n%%EOF');
const file = {
  bytes: fileBytes,
  fileName: 'synthetic.pdf',
  mimeType: 'application/pdf' as const,
  sha256: createHash('sha256').update(fileBytes).digest('hex'),
};
async function submitted() {
  const { account, order } = await draft();
  const doc = await documents.upload(account.userId, order._id, file, {
    ...op(),
    key: 'license',
    version: order.version,
  });
  const assigned = await admin.action(reviewer, order._id, {
    ...op(),
    version: order.version + 1,
    action: 'assign',
    managerId,
    reason: 'Synthetic assignment',
  });
  const current = await orders.action(account.userId, order._id, {
    ...op(),
    version: assigned.version,
    action: 'submit',
    acceptedTermsVersion: order.termsVersion,
  });
  return { account, order: current, doc };
}
async function preliminarySubmitted(publishCatalog = true) {
  const account = await customer();
  let order = await orders.create(account.userId, { ...op(), packageCode: 'Main' });
  const docs: Array<{ _id: string; version: number }> = [];
  for (const requirement of order.requirements) {
    docs.push(
      await documents.upload(account.userId, order._id, file, {
        ...op(),
        key: requirement.key,
        version: order.version,
      }),
    );
    order = (await orders.get(account.userId, order._id)).order;
  }
  if (publishCatalog) await publish();
  order = await admin.action(reviewer, order._id, {
    ...op(),
    version: order.version,
    action: 'assign',
    managerId,
    reason: 'Synthetic preliminary request assignment',
  });
  order = await orders.action(account.userId, order._id, {
    ...op(),
    version: order.version,
    action: 'submit',
    acceptedTermsVersion: order.termsVersion,
  });
  return { account, order, docs };
}
async function approved() {
  const data = await submitted();
  await documents.review(reviewer, data.doc._id, {
    ...op(),
    version: data.doc.version,
    decision: 'APPROVED',
    reason: 'Synthetic document review',
  });
  const order = await admin.action(reviewer, data.order._id, {
    ...op(),
    version: data.order.version,
    action: 'approve',
    reason: 'Synthetic approval',
  });
  return { ...data, order };
}
async function active() {
  const data = await approved();
  const order = await admin.action(reviewer, data.order._id, {
    ...op(),
    version: data.order.version,
    action: 'activate',
    reason: 'Synthetic activation after guard fixture',
  });
  const links = {
    tenantId: order.tenantId!,
    subscriptionId: order.subscriptionId!,
  };
  return { ...data, order, links };
}
suite('Customer journey isolated business acceptance', () => {
  beforeAll(async () => {
    client = new MongoClient(expected);
    await client.connect();
    db = client.db(database);
    await provisionPlatformMongoIndexes(db);
    await provisionOperationsIndexes(db);
    await provisionJourneyIndexes(db);
    const session = client.startSession();
    try {
      await session.withTransaction(() => initializeMongoReferenceData(db, session));
    } finally {
      await session.endSession();
    }
    const role = await db.collection('platform_roles').findOne({ code: 'SUPER_ADMIN' });
    for (const userId of [root, reviewer, billingClerk, tech, accountManager]) {
      await db.collection('platform_users').insertOne(
        platformUserSchema.parse({
          _id: userId,
          ...documentTimestamps(),
          schemaVersion: 1,
          email: `${userId}@example.test`,
          fullName: 'Synthetic operator',
          passwordHash: 'synthetic-test-only',
          status: 'ACTIVE',
          tokenVersion: 0,
          failedLoginAttempts: 0,
          lockedUntil: null,
        }) as never,
      );
      if (userId === root)
        await db.collection('platform_user_roles').insertOne({
          _id: stableAssignmentId(userId, String(role!._id)),
          userId,
          roleId: role!._id,
        } as never);
    }
    const unit = await records.write(root, 'units', {
      ...op(),
      data: {
        name: 'Synthetic company',
        unitType: 'COMPANY',
        parentId: null,
        status: 'ACTIVE',
      },
    });
    for (const [userId, roleId] of [
      [tech, 'CTO'],
      [accountManager, 'ACCOUNT_MANAGER'],
      [reviewer, 'CEO'],
      [billingClerk, 'CEO'],
    ]) {
      const employee = await records.write(root, 'employees', {
        ...op(),
        data: {
          name: 'Synthetic employee',
          userId,
          unitId: unit._id,
          jobTitle: roleId,
          roleIds: [roleId],
          status: 'ACTIVE',
        },
      });
      if (userId === accountManager) managerId = employee._id;
    }
    for (const key of ['MAIN', 'PRO']) {
      const plan = platformPlanSchema.parse({
        _id: randomUUID(),
        ...documentTimestamps(),
        schemaVersion: 1,
        key,
        name: `Synthetic ${key} plan`,
        description: null,
        status: 'ACTIVE',
        statusChangedAt: new Date(),
      });
      await db.collection('platform_plans').insertOne(plan as never);
      if (key === 'MAIN') planId = plan._id;
    }
  }, 30000);
  beforeEach(async () => {
    for (const name of [
      'customer_accounts',
      'customer_orders',
      'customer_settings',
      'customer_documents',
      'customer_invoices',
      'customer_reviews',
      'customer_events',
      'customer_commands',
      'customer_counters',
      'subscription_payment_settings',
      'subscriptions',
      'subscription_transfers',
      'tenants',
      'tenant_memberships',
      'tenant_roles',
      'tenant_role_permissions',
      'tenant_membership_roles',
      'tenant_storage_targets',
      'platform_audit_logs',
      'communication_limits',
    ])
      await db.collection(name).deleteMany({});
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    await manager.onApplicationShutdown();
    if (db && /^phase65_platform_cj_[a-f0-9]{32}$/u.test(database)) await db.dropDatabase();
    await client?.close();
  });
  it('registers a strict existing-platform identity without granting any staff or tenant roles', async () => {
    const a = await customer(),
      raw = await db.collection('platform_users').findOne({ _id: a.userId } as never);
    expect(platformUserSchema.safeParse(raw).success).toBe(true);
    expect(await db.collection('platform_user_roles').countDocuments({ userId: a.userId })).toBe(0);
    expect(
      await db.collection('tenant_memberships').countDocuments({ platformUserId: a.userId }),
    ).toBe(0);
    await expect(admin.session(a.userId)).rejects.toMatchObject({ code: 'COMPANY_ACCESS_DENIED' });
  });
  it('scrubs only legacy registration fingerprints and keeps their operation IDs reserved', async () => {
    const ledger = db.collection<{
      _id: string;
      userId: string | null;
      fingerprint?: string;
      fingerprintVersion?: number;
    }>('customer_commands');
    const legacy = { _id: randomUUID(), userId: null, fingerprint: 'legacy' };
    const current = {
      _id: randomUUID(),
      userId: null,
      fingerprint: 'current',
      fingerprintVersion: 2,
    };
    const other = { _id: randomUUID(), userId: randomUUID(), fingerprint: 'other' };
    await ledger.insertMany([legacy, current, other]);
    await provisionJourneyIndexes(db);
    await provisionJourneyIndexes(db);
    expect(await ledger.findOne({ _id: legacy._id })).toEqual({ _id: legacy._id, userId: null });
    expect(await ledger.findOne({ _id: current._id })).toEqual(current);
    expect(await ledger.findOne({ _id: other._id })).toEqual(other);
  });
  it('makes registration retry-safe, normalizes duplicates and rejects injected roles', async () => {
    const input = {
      ...op(),
      fullName: 'Test client',
      email: `${randomUUID()}@example.test`,
      password,
    };
    await accounts.register(input);
    await accounts.register(input);
    expect(await db.collection('customer_accounts').countDocuments({ email: input.email })).toBe(0);
    await accounts.completeLink({ token: mailbox.get(input.email), password });
    await accounts.register({ ...input, ...op(), email: input.email.toUpperCase() });
    expect(await db.collection('customer_accounts').countDocuments({ email: input.email })).toBe(1);
    await expect(accounts.register({ ...input, ...op(), roles: ['OWNER'] })).rejects.toMatchObject({
      code: 'CUSTOMER_INPUT_INVALID',
    });
  });
  it('rejects stale profile edits and clears verification only when the phone changes', async () => {
    const a = await customer();
    await db.collection('customer_accounts').updateOne({ _id: a._id } as never, {
      $set: {
        phoneVerification: {
          status: 'VERIFIED',
          phoneE164: profile.phoneE164,
          verifiedAt: new Date(),
        },
      },
    });
    await expect(
      accounts.profile(a.userId, { ...op(), version: 1, profile }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_VERSION_CONFLICT' });
    const updated = await accounts.profile(a.userId, {
      ...op(),
      version: a.version,
      profile: { ...profile, phoneE164: '+966500000002' },
    });
    expect(updated.phoneVerification.status).toBe('UNVERIFIED');
  });
  it('shows only the fixed demo catalog, not saved unpublished draft details', async () => {
    const data = defaultCatalog().draft;
    data.packages[0].priceMinor = '99999';
    data.packages[0].features = ['UNPUBLISHED'];
    data.services[0].description = 'UNPUBLISHED SERVICE DETAILS';
    await admin.saveCatalog(root, { ...op(), version: 0, data });
    const c = await accounts.publicCatalog();
    expect(c.demo).toBe(true);
    expect(c.requestOnly).toBe(true);
    expect(c.packages.map((item) => item.code)).toEqual(['Main']);
    expect(c.packages.map((item) => item.priceMinor)).toEqual(['49900']);
    expect(c.packages[0].features).not.toContain('UNPUBLISHED');
    expect(c.services).toHaveLength(0);
    expect(c.termsText).toContain('سجلات تجهيز غير مفعّلة');
    expect(c.termsText).toContain('لا يصدر فاتورة');
    expect(c.ordersOpen).toBe(true);
    expect(c.documents.map((item) => item.key)).toEqual([
      'commercial-register',
      'vat-certificate',
      'clinic-logo',
    ]);
  });
  it('keeps customer registration separate from new-order intake', async () => {
    const data = reviewedCatalog();
    data.ordersOpen = false;
    const saved = await admin.saveCatalog(root, { ...op(), version: 0, data });
    await admin.publish(reviewer, {
      ...op(),
      version: saved.version,
      reason: 'Synthetic independent review',
    });
    const account = await customer();
    await expect(
      orders.create(account.userId, { ...op(), packageCode: 'Main' }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_ORDERS_CLOSED' });
  });
  it('keeps platform catalog edits in draft until a different reviewer publishes them', async () => {
    const data = reviewedCatalog();
    data.ordersOpen = true;
    const current = await admin.platformCatalog(root);
    const saved = await admin.platformSaveCatalog(root, {
      ...op(),
      version: current.version,
      data,
    });

    expect(saved.draft.ordersOpen).toBe(true);
    expect((await accounts.publicCatalog()).ordersOpen).toBe(true);
    await expect(
      admin.platformPublishCatalog(root, {
        ...op(),
        version: saved.version,
        reason: 'Synthetic platform publication',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INDEPENDENT_REVIEW_REQUIRED' });

    await admin.platformPublishCatalog(reviewer, {
      ...op(),
      version: saved.version,
      reason: 'Synthetic independent platform review',
    });
    const published = await accounts.publicCatalog();
    expect(published.demo).toBe(false);
    expect(published.ordersOpen).toBe(true);
  });
  it('keeps demo terms private and refuses to publish demo catalog copy', async () => {
    const data = defaultCatalog().draft;
    data.termsText = 'مسودة تجريبية للشروط؛ استبدلها قبل النشر.';
    data.ordersOpen = false;
    const saved = await admin.saveCatalog(root, { ...op(), version: 0, data });
    expect(saved.draft.termsText).toContain('مسودة تجريبية');
    await expect(
      admin.publish(reviewer, {
        ...op(),
        version: saved.version,
        reason: 'Synthetic demo copy',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_CATALOG_DEMO_CONTENT' });
  });
  it('refuses to publish catalog terms that still contain unresolved placeholders', async () => {
    const data = defaultCatalog().draft;
    data.termsText = 'الشروط التجارية المعتمدة [تُستكمل بعد المراجعة].';
    const saved = await admin.saveCatalog(root, { ...op(), version: 0, data });
    await expect(
      admin.publish(reviewer, {
        ...op(),
        version: saved.version,
        reason: 'Synthetic unresolved placeholder review',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_CATALOG_DEMO_CONTENT' });
  });
  it('requires legacy clinic profiles to add a tax number before opening an order', async () => {
    await publish();
    const account = await customer();
    await db
      .collection('customer_accounts')
      .updateOne({ userId: account.userId }, { $unset: { 'profile.taxNumber': '' } } as never);
    await expect(
      orders.create(account.userId, { ...op(), packageCode: 'Main' }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_TAX_NUMBER_REQUIRED' });
  });
  it('creates a preliminary order before catalog publication and still requires independent publication', async () => {
    const a = await customer();
    const preliminary = await orders.create(a.userId, { ...op(), packageCode: 'Main' });
    expect(preliminary.status).toBe('DRAFT');
    expect(preliminary.termsVersion).toBeGreaterThan(0);
    expect(preliminary.termsText).toContain('سجلات تجهيز غير مفعّلة');
    expect(preliminary.termsText).toContain('لا يصدر فاتورة');
    expect(preliminary.requirements.map((item) => item.key)).toEqual([
      'commercial-register',
      'vat-certificate',
      'clinic-logo',
    ]);
    const data = reviewedCatalog();
    const c = await admin.saveCatalog(root, { ...op(), version: 0, data });
    await expect(
      admin.publish(root, { ...op(), version: c.version, reason: 'Self approval' }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INDEPENDENT_REVIEW_REQUIRED' });
    await admin.publish(reviewer, {
      ...op(),
      version: c.version,
      reason: 'Independent synthetic approval',
    });
  });
  it('supports optional final terms before approving and activating a preliminary request', async () => {
    const { account, order, docs } = await preliminarySubmitted();
    expect((await admin.get(reviewer, order._id)).catalogReadiness).toEqual({
      status: 'READY',
    });

    const termsText = 'Synthetic test-only final monthly terms; no real commercial offer.';
    const sent = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version,
      action: 'send_final_terms',
      finalTermsText: termsText,
      reason: 'Synthetic final terms for customer consent',
    });
    expect(sent).toMatchObject({
      preliminary: true,
      status: 'SUBMITTED',
      finalTerms: { version: 1, text: termsText, sentBy: reviewer, acceptedAt: null },
      packageSnapshot: { planId },
    });
    expect(syntheticFinalTermsEmails.at(-1)).toEqual({
      to: account.email,
      customerName: 'Synthetic customer',
      orderId: order._id,
      termsVersion: 1,
      termsText,
    });
    const outbox = await db
      .collection('customer_email_outbox')
      .findOne({ _id: `customer-final-terms:${order._id}:v1` });
    expect(outbox).toMatchObject({ status: 'SENT', attempts: 1 });

    const accepted = await orders.action(account.userId, order._id, {
      ...op(),
      version: sent.version,
      action: 'accept_final_terms',
      acceptedFinalTermsVersion: sent.finalTerms!.version,
    });
    expect(accepted).toMatchObject({
      preliminary: true,
      finalTerms: { version: 1, acceptedBy: account.userId, acceptedVersion: 1 },
    });
    expect(accepted.finalTerms?.acceptedAt).toBeInstanceOf(Date);

    for (const document of docs) {
      await documents.review(reviewer, document._id, {
        ...op(),
        version: document.version,
        decision: 'APPROVED',
        reason: 'Synthetic document approval',
      });
    }
    const approvedOrder = await admin.action(reviewer, accepted._id, {
      ...op(),
      version: accepted.version,
      action: 'approve',
      reason: 'Synthetic approval after consent',
    });
    const activeOrder = await admin.action(reviewer, approvedOrder._id, {
      ...op(),
      version: approvedOrder.version,
      action: 'activate',
      reason: 'Synthetic activation after final terms consent',
    });
    expect(activeOrder).toMatchObject({
      status: 'DELIVERED',
      preliminary: true,
      finalTerms: { acceptedBy: account.userId, acceptedVersion: 1 },
    });
    const receipt = await documents.upload(account.userId, activeOrder._id, file, {
      ...op(),
      key: 'bank-transfer-receipt',
      version: activeOrder.version,
    });
    const reviewedReceipt = await documents.review(reviewer, receipt._id, {
      ...op(),
      version: receipt.version,
      decision: 'APPROVED',
      reason: 'Synthetic receipt file review after customer consent',
    });
    expect(reviewedReceipt.status).toBe('APPROVED');
    expect(
      await db.collection('customer_invoices').countDocuments({ orderId: activeOrder._id }),
    ).toBe(0);
  });
  it('retries failed final-terms email delivery with the same operation reference', async () => {
    const { account, order } = await preliminarySubmitted();
    const operation = op();
    const input = {
      ...operation,
      version: order.version,
      action: 'send_final_terms' as const,
      finalTermsText: 'Synthetic retry-safe final terms for email delivery.',
      reason: 'Synthetic delivery retry',
    };
    failNextFinalTermsDelivery = true;

    await expect(admin.action(reviewer, order._id, input)).rejects.toThrow(
      'Synthetic SMTP failure',
    );
    expect(
      await db
        .collection('customer_email_outbox')
        .findOne({ _id: `customer-final-terms:${order._id}:v1` }),
    ).toMatchObject({ status: 'FAILED', attempts: 1 });

    const retried = await admin.action(reviewer, order._id, input);
    expect(retried.finalTerms).toMatchObject({ version: 1, acceptedAt: null });
    expect(
      await db
        .collection('customer_email_outbox')
        .findOne({ _id: `customer-final-terms:${order._id}:v1` }),
    ).toMatchObject({ status: 'SENT', attempts: 2 });
    expect(syntheticFinalTermsEmails.at(-1)).toMatchObject({
      to: account.email,
      orderId: order._id,
      termsVersion: 1,
    });
  });
  it('defers clinic and subscription creation until staff activation', async () => {
    const { account: a, order, docs } = await preliminarySubmitted(false);
    expect((await admin.get(reviewer, order._id)).catalogReadiness).toEqual({
      status: 'CATALOG_NOT_PUBLISHED',
    });
    expect(order.tenantId).toBeNull();
    expect(order.subscriptionId).toBeNull();
    const activeOrder = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version,
      action: 'activate',
    });
    const linkedSubscription = await db
      .collection('subscriptions')
      .findOne({ _id: activeOrder.subscriptionId } as never);
    expect(activeOrder.packageSnapshot.planId).toBe(linkedSubscription?.planId);

    expect(activeOrder).toMatchObject({
      status: 'DELIVERED',
      open: false,
      managerId,
      approvedBy: reviewer,
      activatedBy: reviewer,
      finalTerms: null,
      tenantId: expect.any(String),
      subscriptionId: expect.any(String),
    });
    expect(activeOrder.deliveredAt).toBeInstanceOf(Date);
    expect((await accounts.me(a.userId)).account.phoneVerification.status).toBe('UNVERIFIED');
    const detail = await orders.get(a.userId, order._id);
    expect(detail.delivery.available).toBe(true);
    expect(detail.documents.every((document) => document.status === 'PENDING')).toBe(true);
    expect(docs.length).toBeGreaterThan(0);

    const receipt = await documents.upload(a.userId, activeOrder._id, file, {
      ...op(),
      key: 'bank-transfer-receipt',
      version: activeOrder.version,
    });
    const reviewedReceipt = await documents.review(reviewer, receipt._id, {
      ...op(),
      version: receipt.version,
      decision: 'APPROVED',
      reason: 'Synthetic financial receipt review',
    });
    expect(reviewedReceipt.status).toBe('APPROVED');
    expect(
      await db.collection('customer_invoices').countDocuments({ orderId: activeOrder._id }),
    ).toBe(0);
  });
  it('auto provisions an older submitted order when its activation is retried', async () => {
    const { order } = await approved();
    await db
      .collection('customer_orders')
      .updateOne({ _id: order._id }, { $set: { tenantId: null, subscriptionId: null } });

    const activated = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version,
      action: 'activate',
    });

    expect(activated.status).toBe('DELIVERED');
    expect(activated.open).toBe(false);
    expect(activated.tenantId).toBeTruthy();
    expect(activated.subscriptionId).toBeTruthy();
    expect(
      await db.collection('tenant_storage_targets').findOne({
        tenantId: activated.tenantId,
        status: 'ACTIVE',
        isPrimary: true,
      } as never),
    ).toBeTruthy();
  });
  it('allows transfer receipt review after handover without recording payment', async () => {
    const { account: a, order } = await preliminarySubmitted(false);
    const activeOrder = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version,
      action: 'activate',
    });
    const receipt = await documents.upload(a.userId, activeOrder._id, file, {
      ...op(),
      key: 'bank-transfer-receipt',
      version: activeOrder.version,
    });
    const afterReceipt = await orders.get(a.userId, activeOrder._id);
    expect(afterReceipt.order).toMatchObject({ status: 'DELIVERED', open: false });

    const reviewedReceipt = await documents.review(reviewer, receipt._id, {
      ...op(),
      version: receipt.version,
      decision: 'APPROVED',
      reason: 'Synthetic receipt evidence review after handover',
    });
    expect(reviewedReceipt.status).toBe('APPROVED');
    expect(
      await db.collection('customer_invoices').countDocuments({ orderId: activeOrder._id }),
    ).toBe(0);
    const subscription = await db
      .collection('subscriptions')
      .findOne({ _id: activeOrder.subscriptionId } as never);
    expect(subscription).toMatchObject({ status: 'ACTIVE' });
  });
  it('requires a published package linked to an active platform plan before sending final terms', async () => {
    const { order } = await preliminarySubmitted(false);
    expect((await admin.get(reviewer, order._id)).catalogReadiness).toEqual({
      status: 'CATALOG_NOT_PUBLISHED',
    });
    await expect(
      admin.action(reviewer, order._id, {
        ...op(),
        version: order.version,
        action: 'send_final_terms',
        finalTermsText: 'Synthetic terms cannot be sent without a published package.',
        reason: 'Synthetic unpublished package guard',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_CATALOG_UNPUBLISHED' });
  });
  it('invalidates prior consent and approval when revised terms are sent', async () => {
    const { account, order, docs } = await preliminarySubmitted();
    const firstTerms = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version,
      action: 'send_final_terms',
      finalTermsText: 'Synthetic first final terms version for consent.',
      reason: 'Synthetic first terms',
    });
    const accepted = await orders.action(account.userId, order._id, {
      ...op(),
      version: firstTerms.version,
      action: 'accept_final_terms',
      acceptedFinalTermsVersion: firstTerms.finalTerms!.version,
    });
    for (const document of docs) {
      await documents.review(reviewer, document._id, {
        ...op(),
        version: document.version,
        decision: 'APPROVED',
        reason: 'Synthetic document approval',
      });
    }
    const approvedOrder = await admin.action(reviewer, accepted._id, {
      ...op(),
      version: accepted.version,
      action: 'approve',
      reason: 'Synthetic approval before terms revision',
    });
    const revised = await admin.action(reviewer, approvedOrder._id, {
      ...op(),
      version: approvedOrder.version,
      action: 'send_final_terms',
      finalTermsText: 'Synthetic revised final terms version for customer consent.',
      reason: 'Synthetic revised terms',
    });
    expect(revised).toMatchObject({
      status: 'SUBMITTED',
      approvedBy: null,
      finalTerms: { version: 2, acceptedAt: null, acceptedBy: null, acceptedVersion: null },
    });
    await expect(
      orders.action(account.userId, revised._id, {
        ...op(),
        version: revised.version,
        action: 'accept_final_terms',
        acceptedFinalTermsVersion: firstTerms.finalTerms!.version,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_FINAL_TERMS_VERSION_CONFLICT' });
  });
  it('requires email proof before file storage or submission and limits attempts', async () => {
    await publish();
    const a = await customer(undefined, false);
    const order = await orders.create(a.userId, { ...op(), packageCode: 'Main' });
    await expect(
      documents.upload(a.userId, order._id, file, { ...op(), key: 'license', version: 1 }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_EMAIL_REQUIRED' });
    await expect(
      orders.action(a.userId, order._id, {
        ...op(),
        action: 'submit',
        version: 1,
        acceptedTermsVersion: order.termsVersion,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_EMAIL_REQUIRED' });
    await verification.send(a.userId);
    const code = sendCode.mock.calls.at(-1)![1];
    await expect(verification.send(a.userId)).rejects.toMatchObject({ status: 429 });
    for (let i = 0; i < 5; i++)
      await expect(
        verification.verify(a.userId, { code: '0000000000000000' }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_EMAIL_CODE_INVALID' });
    await expect(verification.verify(a.userId, { code })).rejects.toMatchObject({
      code: 'CUSTOMER_EMAIL_CODE_INVALID',
    });
    expect((await accounts.me(a.userId)).account.verifiedEmail).toBeUndefined();
  });
  it('purges cancelled files and allocates no clinic across repeat submissions', async () => {
    const { account, order } = await submitted();
    await orders.action(account.userId, order._id, {
      ...op(),
      action: 'cancel',
      version: order.version,
    });
    expect(
      await db.collection('customer_documents').countDocuments({ customerId: account._id }),
    ).toBe(0);
    const next = await orders.create(account.userId, { ...op(), packageCode: 'Main' });
    await documents.upload(account.userId, next._id, file, { ...op(), key: 'license', version: 1 });
    const result = await orders.action(account.userId, next._id, {
      ...op(),
      action: 'submit',
      version: 2,
      acceptedTermsVersion: next.termsVersion,
    });
    expect(result).toMatchObject({ status: 'SUBMITTED', tenantId: null, subscriptionId: null });
    expect(
      await db.collection('tenant_memberships').countDocuments({ platformUserId: account.userId }),
    ).toBe(0);
  });
  it('rolls back replacement when the account byte quota is exceeded', async () => {
    const { account, order } = await draft();
    const first = await documents.upload(account.userId, order._id, file, {
      ...op(),
      key: 'license',
      version: 1,
    });
    await db.collection('customer_documents').insertMany(
      Array.from({ length: 5 }, () => ({
        customerId: account._id,
        orderId: randomUUID(),
        key: 'license',
        superseded: false,
        size: 4 * 1024 * 1024,
      })),
    );
    await expect(
      documents.upload(account.userId, order._id, file, { ...op(), key: 'license', version: 2 }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_DOCUMENT_QUOTA' });
    expect((await documents.download(account.userId, first._id)).bytes).toEqual(fileBytes);
  });
  it('blocks missing documents, duplicate open orders and missing explicit terms consent', async () => {
    const { account: a, order: o } = await draft();
    await expect(
      documents.upload(a.userId, o._id, file, {
        ...op(),
        key: 'bank-transfer-receipt',
        version: o.version,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_UPLOAD_NOT_ALLOWED' });
    await expect(orders.create(a.userId, { ...op(), packageCode: 'Main' })).rejects.toMatchObject({
      code: 'CUSTOMER_OPEN_ORDER_EXISTS',
    });
    await expect(
      orders.action(a.userId, o._id, { ...op(), version: o.version, action: 'submit' }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_TERMS_REQUIRED' });
    await expect(
      orders.action(a.userId, o._id, {
        ...op(),
        version: o.version,
        action: 'submit',
        acceptedTermsVersion: o.termsVersion,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_DOCUMENTS_REQUIRED' });
  });
  it('does not expose transfer details before approval and accepts receipt only afterward', async () => {
    const { account, order } = await draft();
    await db.collection('subscription_payment_settings').insertOne({
      _id: 'default',
      enabled: true,
      bankName: 'Synthetic Bank',
      accountHolder: 'Synthetic Account',
      iban: 'SA0000000000000000000000',
      currencyCode: 'SAR',
    });
    const pending = await orders.get(account.userId, order._id);
    expect(pending.bankTransfer).toEqual({ enabled: false, pendingApproval: true });
    await expect(
      documents.upload(account.userId, order._id, file, {
        ...op(),
        key: 'bank-transfer-receipt',
        version: order.version,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_UPLOAD_NOT_ALLOWED' });

    const approvedOrder = await approved();
    const receipt = await documents.upload(
      approvedOrder.account.userId,
      approvedOrder.order._id,
      file,
      {
        ...op(),
        key: 'bank-transfer-receipt',
        version: approvedOrder.order.version,
      },
    );
    expect(receipt).not.toHaveProperty('bytes');
    expect(
      (await orders.get(approvedOrder.account.userId, approvedOrder.order._id)).bankTransfer,
    ).toMatchObject({
      enabled: true,
      bankName: 'Synthetic Bank',
    });
    const reviewedReceipt = await documents.review(reviewer, receipt._id, {
      ...op(),
      version: receipt.version,
      decision: 'APPROVED',
      reason: 'Synthetic receipt file review',
    });
    expect(reviewedReceipt.status).toBe('APPROVED');
    expect(
      await db.collection('customer_invoices').countDocuments({ orderId: approvedOrder.order._id }),
    ).toBe(0);
  });
  it('isolates customers and removes replaced documents without exposing bytes', async () => {
    const { account: a, order: o } = await draft(),
      b = await customer();
    const first = await documents.upload(a.userId, o._id, file, {
      ...op(),
      key: 'license',
      version: 1,
    });
    const second = await documents.upload(a.userId, o._id, file, {
      ...op(),
      key: 'license',
      version: 2,
    });
    expect((await orders.get(a.userId, o._id)).documents).toHaveLength(1);
    expect(first).not.toHaveProperty('bytes');
    expect(second).not.toHaveProperty('bytes');
    expect((await documents.download(a.userId, second._id)).bytes.equals(fileBytes)).toBe(true);
    await expect(orders.get(b.userId, o._id)).rejects.toMatchObject({
      code: 'CUSTOMER_ORDER_NOT_FOUND',
    });
    await expect(documents.download(a.userId, first._id)).rejects.toMatchObject({
      code: 'CUSTOMER_DOCUMENT_NOT_FOUND',
    });
    await expect(documents.download(b.userId, second._id)).rejects.toMatchObject({
      code: 'CUSTOMER_ORDER_NOT_FOUND',
    });
  });
  it('scopes account managers to assigned orders and excludes CTO', async () => {
    const { order } = await submitted();
    expect((await admin.list(accountManager, {})).items.map((x) => x._id)).toEqual([order._id]);
    await expect(admin.list(tech, {})).rejects.toMatchObject({ code: 'COMPANY_PERMISSION_DENIED' });
    await expect(
      admin.action(accountManager, order._id, {
        ...op(),
        version: order.version,
        action: 'approve',
        reason: 'Unauthorized review',
      }),
    ).rejects.toMatchObject({ code: 'COMPANY_PERMISSION_DENIED' });
    const clients = await db
      .collection('company_records')
      .find({ _id: order.clientId } as never)
      .toArray();
    expect(clients[0].data.ownerId).toBe(managerId);
  });
  it('does not require document review before approval', async () => {
    const { account: a, order: o } = await submitted();
    const approvedOrder = await admin.action(reviewer, o._id, {
      ...op(),
      version: o.version,
      action: 'approve',
    });
    expect(approvedOrder.status).toBe('APPROVED');
    expect((await orders.get(a.userId, o._id)).documents[0].status).toBe('PENDING');
  });
  it('keeps WhatsApp sending unavailable until a real provider is configured', async () => {
    const { account: a, order: o } = await approved();
    await expect(
      accounts.sendWhatsApp(a.userId, {
        operationId: randomUUID(),
        consentAccepted: true,
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_WHATSAPP_UNAVAILABLE', status: 503 });
    expect((await accounts.me(a.userId)).account.phoneVerification.status).toBe('UNVERIFIED');
    expect(o.status).toBe('APPROVED');
  });
  it('rejects activation when the owner membership does not match the customer', async () => {
    const { account: a, order } = await approved();
    const o = await store.run(async (tx) => {
      const pending = await provisioning.createPendingClinic(tx, order, a, {
        userId: reviewer,
        sessionId: randomUUID(),
        platformRoleIds: [],
        tokenVersion: 0,
      });
      return store.save(tx, 'customer_orders', order, pending);
    });
    const facility = await db.collection('facilities').findOne({ tenantId: o.tenantId } as never);
    await expect(
      new MongoFacilitySchedulingPolicyRepository(manager).findActiveByFacility(
        o.tenantId!,
        String(facility?._id),
      ),
    ).resolves.toMatchObject({ timeZone: 'Asia/Riyadh', version: 1 });
    await db
      .collection('tenant_memberships')
      .updateOne({ tenantId: o.tenantId, platformUserId: a.userId } as never, {
        $set: { platformUserId: randomUUID() },
      });
    await expect(
      admin.action(reviewer, o._id, {
        ...op(),
        version: o.version,
        action: 'activate',
        reason: 'Wrong owner synthetic check',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_TENANT_NOT_READY' });
  });
  it('automatically closes a prepared account and allows feedback without a receipt step', async () => {
    const { account: a, order: o } = await active();
    expect(o).toMatchObject({ status: 'DELIVERED', open: false });
    expect(o.deliveredAt).toBeInstanceOf(Date);
    expect((await orders.get(a.userId, o._id)).delivery.available).toBe(true);
    expect(
      (
        await orders.review(a.userId, o._id, {
          ...op(),
          rating: 5,
          comment: 'Synthetic private feedback',
        })
      ).rating,
    ).toBe(5);
    await expect(
      orders.review(a.userId, o._id, { ...op(), rating: 4, comment: 'Duplicate' }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_REVIEW_EXISTS' });
  });
  it('returns verified domain ownership without exposing TXT credentials or claiming HTTPS readiness', async () => {
    const { account: a, order: o } = await active();
    await db.collection('tenant_custom_domains').insertOne({
      tenantId: o.tenantId,
      customDomain: 'clinic.example.test',
      status: 'VERIFIED',
      txtHost: '_thanarah-verify.clinic.example.test',
      txtToken: 'secret-synthetic-verification-token',
      verifiedAt: '2026-12-24T10:00:00.000Z',
    });
    await db.collection('clinic_website_sites').insertOne({
      _id: o.tenantId!,
      draft: { slug: 'synthetic-draft' },
      published: { slug: 'synthetic-clinic' },
    });

    const detail = await orders.get(a.userId, o._id);

    expect(detail.domain).toEqual({
      hostname: 'clinic.example.test',
      status: 'OWNERSHIP_VERIFIED',
      verifiedAt: '2026-12-24T10:00:00.000Z',
      dnsTarget: null,
    });
    expect(detail.website).toEqual({
      status: 'PUBLISHED',
      publicPath: '/clinic-sites/?slug=synthetic-clinic',
    });
    expect(JSON.stringify(detail)).not.toContain('secret-synthetic-verification-token');
    const dashboard = await accounts.me(a.userId);
    expect(dashboard.clinicAccounts).toHaveLength(1);
    expect(dashboard.clinicAccounts[0]).toMatchObject({
      clinicName: 'Synthetic Clinic Display',
      orderStatus: 'DELIVERED',
      packageName: 'Main',
      subscription: { status: 'ACTIVE', planName: 'Synthetic MAIN plan' },
      domain: { hostname: 'clinic.example.test', status: 'OWNERSHIP_VERIFIED' },
      website: { status: 'PUBLISHED', publicPath: '/clinic-sites/?slug=synthetic-clinic' },
    });
    expect(JSON.stringify(dashboard)).not.toContain('secret-synthetic-verification-token');
  });
  it('removes delivery availability after subscription suspension', async () => {
    const { account: a, order: o } = await active();
    await db
      .collection('subscriptions')
      .updateOne({ _id: o.subscriptionId } as never, { $set: { status: 'SUSPENDED' } });
    expect((await orders.get(a.userId, o._id)).delivery.available).toBe(false);
  });
  it('starts renewal as a fresh review without automatically extending the old subscription', async () => {
    const { account: a, order: o } = await active();
    await expect(orders.create(a.userId, { ...op(), packageCode: 'Main' })).rejects.toMatchObject({
      code: 'CUSTOMER_RENEWAL_REQUIRED',
    });
    const renewal = await orders.create(a.userId, {
      ...op(),
      packageCode: 'Main',
      parentOrderId: o._id,
    });
    expect(renewal.purpose).toBe('RENEWAL');
    expect(renewal.tenantId).toBe(o.tenantId);
    expect(renewal.subscriptionId).toBeNull();
    expect(renewal.status).toBe('DRAFT');
  });
  it.each([
    ['MONTHLY', 1],
    ['SEMI_ANNUAL', 6],
    ['ANNUAL', 12],
    ['LIFETIME', null],
  ] as const)('dates a %s order from activation', async (term, months) => {
    await publish();
    const account = await customer();
    let order = await orders.create(account.userId, { ...op(), packageCode: 'Main', term });
    expect(order.term).toBe(term);
    const doc = await documents.upload(account.userId, order._id, file, {
      ...op(),
      key: 'license',
      version: order.version,
    });
    const assigned = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version + 1,
      action: 'assign',
      managerId,
      reason: 'Synthetic assignment',
    });
    order = await orders.action(account.userId, order._id, {
      ...op(),
      version: assigned.version,
      action: 'submit',
      acceptedTermsVersion: order.termsVersion,
    });
    await documents.review(reviewer, doc._id, {
      ...op(),
      version: doc.version,
      decision: 'APPROVED',
      reason: 'Synthetic document review',
    });
    order = await admin.action(reviewer, order._id, {
      ...op(),
      version: order.version,
      action: 'activate',
      reason: 'Synthetic term activation',
    });
    const subscription = await db
      .collection('subscriptions')
      .findOne({ _id: order.subscriptionId } as never);
    expect(subscription?.status).toBe('ACTIVE');
    expect(subscription?.endsAt ?? null).toEqual(
      months === null ? null : addMonths(subscription!.startsAt as Date, months),
    );

    // Renewing early must add the new term after the days already paid for.
    if (months === null) return;
    const renewal = await orders.create(account.userId, {
      ...op(),
      packageCode: 'Main',
      term: 'MONTHLY',
      parentOrderId: order._id,
    });
    const licence = await documents.upload(account.userId, renewal._id, file, {
      ...op(),
      key: 'license',
      version: renewal.version,
    });
    const renewalAssigned = await admin.action(reviewer, renewal._id, {
      ...op(),
      version: renewal.version + 1,
      action: 'assign',
      managerId,
      reason: 'Synthetic renewal assignment',
    });
    const renewalSubmitted = await orders.action(account.userId, renewal._id, {
      ...op(),
      version: renewalAssigned.version,
      action: 'submit',
      acceptedTermsVersion: renewal.termsVersion,
    });
    await documents.review(reviewer, licence._id, {
      ...op(),
      version: licence.version,
      decision: 'APPROVED',
      reason: 'Synthetic document review',
    });
    const renewed = await admin.action(reviewer, renewal._id, {
      ...op(),
      version: renewalSubmitted.version,
      action: 'activate',
      reason: 'Synthetic renewal activation',
    });
    const next = await db
      .collection('subscriptions')
      .findOne({ _id: renewed.subscriptionId } as never);
    expect(next?.endsAt).toEqual(addMonths(subscription!.endsAt as Date, 1));
  });
  it('calculates invoice totals in integers and independently issues an immutable number', async () => {
    const { order: o } = await active();
    const invoice = await billing.create(billingClerk, o._id, {
      ...op(),
      subtotalMinor: '10005',
      taxMinor: '1',
      description: 'Synthetic invoice',
      dueDate: '2026-12-01',
    });
    expect(invoice.totalMinor).toBe('10006');
    await expect(
      billing.action(billingClerk, invoice._id, {
        ...op(),
        version: 1,
        action: 'issue',
        reason: 'Self issue',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INDEPENDENT_REVIEW_REQUIRED' });
    const issued = await billing.action(reviewer, invoice._id, {
      ...op(),
      version: 1,
      action: 'issue',
      reason: 'Synthetic independent issue',
    });
    expect(issued.number).toMatch(/^TEST-\d{4}-000001$/u);
    expect(issued.status).toBe('ISSUED');
    await expect(
      billing.action(reviewer, issued._id, {
        ...op(),
        version: issued.version,
        action: 'link_payment',
        reason: 'Missing evidence',
        transferId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INVOICE_PAYMENT_INVALID' });
  });
  it('settles invoices only against exact, approved existing subscription transfers', async () => {
    const { order: o } = await active();
    const draft = await billing.create(billingClerk, o._id, {
      ...op(),
      subtotalMinor: '10005',
      taxMinor: '0',
      description: 'Synthetic invoice evidence',
      dueDate: '2026-12-01',
    });
    const invoice = await billing.action(reviewer, draft._id, {
      ...op(),
      version: 1,
      action: 'issue',
      reason: 'Synthetic issue',
    });
    const transferId = randomUUID();
    await db.collection('subscription_transfers').insertOne({
      _id: transferId,
      tenantId: o.tenantId,
      subscriptionId: o.subscriptionId,
      status: 'PENDING_REVIEW',
      amountMinor: '10005',
      currencyCode: 'SAR',
      receiptFileName: file.fileName,
      receiptMimeType: file.mimeType,
      receiptSha256: file.sha256,
      receiptBytes: new Binary(file.bytes),
      submittedBy: root,
      submittedAt: new Date(),
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      version: 1,
      history: [],
      idempotencyKeyHash: null,
    } as never);
    const input = {
      ...op(),
      version: invoice.version,
      action: 'link_payment',
      reason: 'Synthetic linking',
      transferId,
    };
    await expect(billing.action(reviewer, invoice._id, input)).rejects.toMatchObject({
      code: 'CUSTOMER_INVOICE_PAYMENT_MISMATCH',
    });
    await db.collection('subscription_transfers').updateOne({ _id: transferId } as never, {
      $set: {
        status: 'APPROVED',
        reviewedBy: reviewer,
        reviewedAt: new Date(),
        reviewReason: 'Synthetic approval',
      },
    });
    const paid = await billing.action(reviewer, invoice._id, { ...input, ...op() });
    expect(paid.status).toBe('PAID');
    await expect(
      billing.action(reviewer, paid._id, {
        ...op(),
        version: paid.version,
        action: 'void',
        reason: 'Must not silently refund',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INVOICE_VOID_BLOCKED' });
  });
  it('fails closed without duplicating invoice numbers if the sequence counter is lost', async () => {
    const { order: o } = await active();
    const make = () =>
      billing.create(billingClerk, o._id, {
        ...op(),
        subtotalMinor: '100',
        taxMinor: '0',
        description: 'Synthetic numbering fault',
        dueDate: '2026-12-01',
      });
    const first = await make();
    const issued = await billing.action(reviewer, first._id, {
      ...op(),
      version: 1,
      action: 'issue',
      reason: 'First issue',
    });
    await billing.action(reviewer, first._id, {
      ...op(),
      version: issued.version,
      action: 'void',
      reason: 'Synthetic void',
    });
    await db.collection('customer_counters').deleteMany({});
    const second = await make();
    await expect(
      billing.action(reviewer, second._id, {
        ...op(),
        version: 1,
        action: 'issue',
        reason: 'Counter-loss check',
      }),
    ).rejects.toBeDefined();
    expect(await db.collection('customer_invoices').countDocuments({ number: issued.number })).toBe(
      1,
    );
    expect(
      (await db.collection('customer_invoices').findOne({ _id: second._id } as never))?.status,
    ).toBe('DRAFT');
  });
  it('rolls back the business write and retry record when audit storage fails', async () => {
    await publish();
    const a = await customer(),
      input = { ...op(), packageCode: 'Main' };
    try {
      await db.command({
        collMod: 'customer_events',
        validator: { action: { $ne: 'customer.order.create' } },
        validationLevel: 'strict',
      });
      await expect(orders.create(a.userId, input)).rejects.toBeDefined();
      expect(await db.collection('customer_orders').countDocuments({ customerId: a._id })).toBe(0);
      expect(
        await db
          .collection('customer_commands')
          .countDocuments({ _id: input.operationId } as never),
      ).toBe(0);
    } finally {
      await db.command({ collMod: 'customer_events', validator: {}, validationLevel: 'strict' });
    }
  });
});
