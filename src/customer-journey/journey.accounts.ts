import { Injectable } from '@nestjs/common';
import { SmtpEmailService } from '../email/smtp-email.service';
import { digest, revokeSessions } from '../auth/security/credential-state';
import { randomBytes, randomUUID } from 'node:crypto';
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
import { JourneyStore, collection, parse, stored, expectVersion } from './journey.store';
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
    readonly mail?: SmtpEmailService,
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
  async register(input: unknown) {
    const data = parse(registerSchema, input);
    // Reserve the operation using only public fields. The password is chosen
    // later by the mailbox owner; a legacy client's password is never persisted.
    const { operationId, email, fullName } = data;
    if (data.password) this.policy.validate(data.password);
    const reservation = await this.store.command(
      null,
      operationId,
      'customer.register',
      { operationId, email, fullName },
      async () => ({ result: { checkEmail: true } }),
    );
    if (!reservation.checkEmail)
      fail('CUSTOMER_IDEMPOTENCY_CONFLICT', 'استُخدم مرجع العملية لبيانات مختلفة.');
    return this.requestLink(email, fullName);
  }
  async forgot(input: unknown) {
    const data = parse(
      z.object({ email: z.string().trim().toLowerCase().email().max(254) }).strict(),
      input,
    );
    return this.requestLink(data.email);
  }
  private async requestLink(email: string, fullName?: string) {
    if (!this.mail) fail('CUSTOMER_EMAIL_NOT_CONFIGURED', 'إرسال البريد غير مفعّل.', 503);
    const origin = this.mail.accountOrigin();
    const db = await this.store.manager.getDatabase();
    await this.store.ready(db);
    const token = randomBytes(32).toString('base64url');
    const _id = digest(token);
    const now = new Date();
    const requested = await this.store.run(async (tx) => {
      const { session } = tx;
      const existing = await collection(tx, 'platform_users').findOne(
        { email },
        { session, collation: { locale: 'en', strength: 1 } },
      );
      if (existing) {
        if (
          existing.email.toLowerCase() !== email ||
          existing.status !== 'ACTIVE' ||
          !(await collection(tx, 'customer_accounts').findOne(
            { userId: existing._id, email: existing.email },
            { session },
          ))
        )
          return false;
        if (fullName && existing.verifiedEmail === existing.email) return false;
      } else {
        if (!fullName) return false;
        const catalog = await this.store.catalog(tx);
        if (!(catalog.live ?? catalog.draft).registrationOpen) return 'closed';
      }
      const throttle = collection(tx, 'account_mail_limits');
      const key = digest(email);
      const last = await throttle.findOne({ _id: key }, { session });
      if (last && last.at.getTime() > now.getTime() - 60000) return false;
      await throttle.updateOne(
        { _id: key },
        { $set: { at: now, link: _id } },
        { session, upsert: true },
      );
      await collection(tx, 'account_links').insertOne(
        {
          _id,
          email: existing?.email ?? email,
          userId: existing?._id ?? null,
          tokenVersion: existing?.tokenVersion,
          fullName: existing ? null : fullName,
          expiresAt: new Date(now.getTime() + 900000),
        },
        { session },
      );
      return true;
    });
    if (requested === 'closed') fail('CUSTOMER_REGISTRATION_CLOSED', 'التسجيل مغلق حاليًا.', 403);
    if (requested) {
      try {
        await this.mail.sendSecurityMessage(
          email,
          'ثنارة — تأكيد البريد وتعيين كلمة المرور',
          `لتأكيد بريدك وتعيين كلمة مرور جديدة افتح الرابط خلال 15 دقيقة. تجاهل الرسالة إذا لم تطلبها. لا تشارك الرابط.\n${origin}/account/#${token}`,
        );
      } catch (error) {
        await db.collection('account_mail_limits').deleteOne({ link: _id });
        throw error;
      }
    }
    return { checkEmail: true };
  }
  async completeLink(input: unknown) {
    const { token, password } = parse(
      z
        .object({
          token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
          password: z.string().min(12).max(128),
        })
        .strict(),
      input,
    );
    this.policy.validate(password);
    const _id = digest(token);
    const invalid = () =>
      fail('CUSTOMER_LINK_INVALID', 'الرابط منتهي أو غير صالح. اطلب رابطًا جديدًا.', 400);
    const link = await this.store.run((tx) =>
      collection(tx, 'account_links').findOne(
        { _id, expiresAt: { $gt: new Date() } },
        { session: tx.session },
      ),
    );
    if (!link) return invalid();
    const passwordHash = await this.passwords.hash(password);
    const ok = await this.store.run(async (tx) => {
      const { session, db } = tx;
      const used = await collection(tx, 'account_links').findOneAndDelete(
        { _id, expiresAt: { $gt: new Date() } },
        { session },
      );
      if (!used) return false;
      const { email, userId, fullName, tokenVersion } = used;
      const users = collection(tx, 'platform_users');
      const now = new Date();
      if (userId) {
        const changed = await users.updateOne(
          { _id: userId, email, status: 'ACTIVE', tokenVersion },
          {
            $inc: { tokenVersion: 1 },
            $set: {
              passwordHash,
              verifiedEmail: email,
              failedLoginAttempts: 0,
              lockedUntil: null,
              updatedAt: now,
            },
          },
          { session },
        );
        if (!changed.matchedCount) return false;
        await revokeSessions(db, session, userId, 'PASSWORD_RESET');
      } else {
        const catalog = await this.store.catalog(tx);
        if (
          !(catalog.live ?? catalog.draft).registrationOpen ||
          (await users.findOne({ email }, { session, collation: { locale: 'en', strength: 1 } }))
        )
          return false;
        const id = randomUUID();
        await users.insertOne(
          platformUserSchema.parse({
            _id: id,
            ...documentTimestamps(),
            schemaVersion: 1,
            email,
            verifiedEmail: email,
            fullName,
            passwordHash,
            status: 'ACTIVE',
            tokenVersion: 0,
            failedLoginAttempts: 0,
            lockedUntil: null,
          }),
          { session },
        );
        await collection(tx, 'customer_accounts').insertOne(
          accountSchema.parse({
            _id: randomUUID(),
            userId: id,
            email,
            fullName,
            profile: null,
            version: 1,
            phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
            createdAt: now,
            updatedAt: now,
          }),
          { session },
        );
      }
      await collection(tx, 'account_links').deleteMany({ email }, { session });
      await collection(tx, 'account_mail_limits').deleteOne(
        { _id: digest(email.toLowerCase()) },
        { session },
      );
      await this.store.event(
        tx,
        null,
        userId ? 'customer.password.reset' : 'customer.register',
        userId,
      );
      return true;
    });
    if (!ok) return invalid();
    return { verified: true };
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
          ...(order.term ? { term: order.term } : {}),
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
  sendWhatsApp(userId: string, input: unknown, ip?: string) {
    return this.integrations.sendWhatsApp(userId, input, ip);
  }
  verifyWhatsApp(userId: string, input: unknown) {
    return this.integrations.verifyWhatsApp(userId, input);
  }
}
