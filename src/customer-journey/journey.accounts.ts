import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import { PasswordPolicyService } from '../auth/security/password-policy.service';
import {
  platformUserSchema,
  documentTimestamps,
  subscriptionSchema,
  platformPlanSchema,
} from '../platform-mongo/platform-mongo.models';
import { fail } from '../internal-operations/operations.errors';
import { JourneyStore, type Row, collection, parse, stored, expectVersion } from './journey.store';
import { JourneyIntegrations } from './journey.integrations';
import { customerDomainProjectionSchema, toCustomerDomainStatus } from './journey-domain';
import {
  accountSchema,
  command,
  version,
  profileInputSchema,
  orderSchema,
  registerSchema,
  WHATSAPP,
  defaultCatalog,
  PRELIMINARY_ORDER_TERMS,
  isPublicCatalogService,
} from './journey.model';
@Injectable()
export class JourneyAccounts {
  constructor(
    readonly store: JourneyStore,
    readonly passwords: PasswordHasherService,
    readonly policy: PasswordPolicyService,
    readonly integrations: JourneyIntegrations,
  ) {}
  async publicCatalog() {
    return this.store.run(async (tx) => {
      const catalog = await this.store.catalog(tx);
      const hasApprovedLiveCatalog = Boolean(
        catalog.live && catalog.liveVersion > 0 && catalog.publishedBy && catalog.publishedAt,
      );
      const demo = !hasApprovedLiveCatalog;
      const live = hasApprovedLiveCatalog ? catalog.live! : defaultCatalog().draft;
      const packages = live.packages.filter((x) => x.published);
      const settings = hasApprovedLiveCatalog ? live : catalog.draft;
      return {
        version: catalog.liveVersion,
        demo,
        requestOnly: demo,
        registrationOpen: settings.registrationOpen,
        ordersOpen: settings.ordersOpen,
        termsText: demo ? PRELIMINARY_ORDER_TERMS : live.termsText,
        services: demo ? [] : live.services.filter(isPublicCatalogService),
        packages,
        documents: demo ? (settings.ordersOpen ? live.documents : []) : live.documents,
        whatsapp: WHATSAPP,
      };
    });
  }
  async register(input: unknown): Promise<{ registered: true }> {
    const data = parse(registerSchema, input);
    this.policy.validate(data.password);
    const passwordHash = await this.passwords.hash(data.password);
    const userId = randomUUID();
    const { operationId, email, fullName } = data;
    const fields = { operationId, email, fullName };
    const result = await this.store.command(
      null,
      operationId,
      'customer.register',
      fields,
      async (tx) => {
        const catalog = await this.store.catalog(tx);
        if (!(catalog.live ?? catalog.draft).registrationOpen)
          fail('CUSTOMER_REGISTRATION_CLOSED', 'التسجيل مغلق حاليًا.', 403);
        const exists = await collection(tx, 'platform_users').findOne(
          { email: data.email },
          { session: tx.session, collation: { locale: 'en', strength: 1 } },
        );
        if (exists)
          fail(
            'CUSTOMER_REGISTRATION_CONFLICT',
            'تعذر إنشاء الحساب بهذه البيانات. استخدم تسجيل الدخول أو راجع الدعم.',
          );
        const now = new Date();
        const user = platformUserSchema.parse({
          _id: userId,
          ...documentTimestamps(),
          schemaVersion: 1,
          email: data.email,
          fullName: data.fullName,
          passwordHash,
          status: 'ACTIVE',
          tokenVersion: 0,
          failedLoginAttempts: 0,
          lockedUntil: null,
        });
        try {
          await collection(tx, 'platform_users').insertOne(user, { session: tx.session });
        } catch (error) {
          if (error && typeof error === 'object' && 'code' in error && error.code === 11000)
            fail('CUSTOMER_REGISTRATION_CONFLICT', 'تعذر إنشاء الحساب بهذه البيانات.');
          throw error;
        }
        const account = accountSchema.parse({
          _id: randomUUID(),
          userId,
          email: data.email,
          fullName: data.fullName,
          profile: null,
          version: 1,
          phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
          createdAt: now,
          updatedAt: now,
        });
        await collection(tx, 'customer_accounts').insertOne(account, { session: tx.session });
        return { result: { userId } };
      },
    );
    // A replay returns the original account ID. Verify outside the shared write fence.
    if (result.userId !== userId) {
      const db = await this.store.manager.getDatabase();
      const user = await db
        .collection<Row>('platform_users')
        .findOne({ _id: result.userId, email }, { projection: { passwordHash: 1 } });
      if (
        typeof user?.passwordHash !== 'string' ||
        !(await this.passwords.verify(user.passwordHash, data.password))
      )
        fail('CUSTOMER_IDEMPOTENCY_CONFLICT', 'استُخدم مرجع العملية لبيانات مختلفة.');
    }
    return { registered: true };
  }
  async me(userId: string) {
    return this.store.run(async (tx) => {
      const account = await this.store.account(tx, userId);
      const orders = await collection(tx, 'customer_orders')
        .find({ customerId: account._id }, { session: tx.session })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray();
      const savedOrders = orders.map((x) => stored(orderSchema, x));
      const clinicAccounts = [];
      for (const order of savedOrders) {
        if (
          !order.tenantId ||
          !order.subscriptionId ||
          !['ACTIVE', 'DELIVERED'].includes(order.status)
        )
          continue;
        const rawSubscription = await collection(tx, 'subscriptions').findOne(
          { _id: order.subscriptionId, tenantId: order.tenantId },
          { session: tx.session },
        );
        if (!rawSubscription) continue;
        const subscription = stored(subscriptionSchema, rawSubscription);
        const rawPlan = await collection(tx, 'platform_plans').findOne(
          { _id: subscription.planId },
          { session: tx.session },
        );
        const rawDomain = await collection(tx, 'tenant_custom_domains').findOne(
          { tenantId: order.tenantId },
          {
            session: tx.session,
            projection: {
              _id: 0,
              tenantId: 1,
              customDomain: 1,
              status: 1,
              verifiedAt: 1,
              renderStatus: 1,
              renderServiceHostname: 1,
            },
          },
        );
        const checkedDomain = rawDomain
          ? customerDomainProjectionSchema.safeParse(rawDomain)
          : null;
        if (checkedDomain && !checkedDomain.success)
          fail('CUSTOMER_DATA_INVALID', 'تعذر التحقق من حالة نطاق العيادة بأمان.', 503);
        const rawWebsite = await collection(tx, 'clinic_website_sites').findOne(
          { _id: order.tenantId },
          { session: tx.session, projection: { _id: 1, 'published.slug': 1 } },
        );
        const publishedSlug =
          typeof rawWebsite?.published === 'object' &&
          rawWebsite.published !== null &&
          typeof rawWebsite.published.slug === 'string' &&
          /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u.test(rawWebsite.published.slug)
            ? rawWebsite.published.slug
            : null;
        clinicAccounts.push({
          orderId: order._id,
          clinicName: order.profile.displayName || order.profile.legalName,
          orderStatus: order.status,
          packageName: order.packageSnapshot.nameAr || order.packageCode,
          subscription: {
            status: subscription.status,
            planName: rawPlan ? stored(platformPlanSchema, rawPlan).name : null,
            startsAt: subscription.startsAt,
            endsAt: subscription.endsAt,
          },
          domain: checkedDomain?.success
            ? {
                hostname: checkedDomain.data.customDomain,
                status: toCustomerDomainStatus(
                  checkedDomain.data.status,
                  checkedDomain.data.renderStatus,
                ),
                dnsTarget: checkedDomain.data.renderServiceHostname ?? null,
              }
            : { hostname: null, status: 'NOT_CONFIGURED', dnsTarget: null },
          website: {
            status: publishedSlug ? 'PUBLISHED' : rawWebsite ? 'DRAFT' : 'NOT_CREATED',
            publicPath: publishedSlug
              ? `/clinic-sites/?slug=${encodeURIComponent(publishedSlug)}`
              : null,
          },
        });
      }
      return {
        account,
        orders: savedOrders,
        clinicAccounts,
        whatsapp: WHATSAPP,
      };
    });
  }
  async profile(userId: string, input: unknown) {
    const data = parse(
      z.object({ ...command, version, profile: profileInputSchema }).strict(),
      input,
    );
    return this.store.command(userId, data.operationId, 'customer.profile', data, async (tx) => {
      const account = await this.store.account(tx, userId);
      expectVersion(account.version, data.version);
      const phoneChanged = data.profile.phoneE164 !== account.profile?.phoneE164;
      const updated = await this.store.save(tx, 'customer_accounts', account, {
        profile: data.profile,
        ...(phoneChanged
          ? {
              phoneVerification: {
                status: 'UNVERIFIED' as const,
                phoneE164: data.profile.phoneE164,
                verifiedAt: null,
              },
            }
          : {}),
      });
      return { result: updated };
    });
  }
  sendWhatsApp(userId: string, input: unknown) {
    return this.integrations.sendWhatsApp(userId, input);
  }
  verifyWhatsApp(userId: string, input: unknown) {
    return this.integrations.verifyWhatsApp(userId, input);
  }
}
