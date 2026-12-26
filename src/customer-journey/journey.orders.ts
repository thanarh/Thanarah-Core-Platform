import { requireVerifiedEmail } from './journey.email-verification';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { fail } from '../internal-operations/operations.errors';
import {
  createOrderSchema,
  customerActionSchema,
  documentSchema,
  invoiceSchema,
  orderSchema,
  reviewSchema,
  command,
  defaultCatalog,
  PRELIMINARY_ORDER_TERMS,
  type Order,
} from './journey.model';
import {
  JourneyStore,
  collection,
  expectVersion,
  parse,
  stored,
  type JourneyTx,
} from './journey.store';
import { canonical } from '../internal-operations/operations.store';
import { JourneyAccess } from './journey.access';
import { accountSchema } from './journey.model';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { platformPlanSchema, subscriptionSchema } from '../platform-mongo/platform-mongo.models';
import { JourneyProvisioning } from './journey.provisioning';
import { termPriceMinor } from '../subscriptions/billing-term';
import {
  customerDomainProjectionSchema,
  toCustomerDomainStatus,
  type CustomerDomainStatus,
} from './journey-domain';
@Injectable()
export class JourneyOrders {
  constructor(
    readonly store: JourneyStore,
    readonly access: JourneyAccess,
    readonly provisioning?: JourneyProvisioning,
  ) {}
  async create(userId: string, input: unknown): Promise<Order> {
    const data = parse(createOrderSchema, input);
    return this.store.command(
      userId,
      data.operationId,
      'customer.order.create',
      data,
      async (tx) => {
        const account = await this.store.account(tx, userId);
        if (!account.profile) fail('CUSTOMER_PROFILE_REQUIRED', 'أكمل ملف المنشأة أولًا.');
        if (!account.profile.taxNumber)
          fail('CUSTOMER_TAX_NUMBER_REQUIRED', 'أدخل الرقم الضريبي في ملف المنشأة أولًا.');
        const catalog = await this.store.catalog(tx);
        const hasApprovedLiveCatalog = Boolean(
          catalog.live && catalog.publishedBy && catalog.publishedAt && catalog.liveVersion > 0,
        );
        if (!hasApprovedLiveCatalog && data.parentOrderId)
          fail('CUSTOMER_CATALOG_UNPUBLISHED', 'التجديد يتطلب كتالوجًا معتمدًا ومنشورًا.');
        const intake = hasApprovedLiveCatalog ? catalog.live! : defaultCatalog().draft;
        const selected = intake.packages.find((x) => x.code === data.packageCode && x.published);
        if (
          !(hasApprovedLiveCatalog ? intake.ordersOpen : catalog.draft.ordersOpen) &&
          !data.parentOrderId
        )
          fail('CUSTOMER_ORDERS_CLOSED', 'استقبال الطلبات الجديدة مغلق حاليًا.', 403);
        if (!selected) fail('CUSTOMER_PACKAGE_UNAVAILABLE', 'الباقة غير متاحة حاليًا.');
        const sellsTerms = Boolean(
          selected.semiAnnualPriceMinor || selected.lifetimePriceMinor || data.term,
        );
        const term = sellsTerms ? (data.term ?? 'MONTHLY') : undefined;
        if (term && !termPriceMinor(selected, term))
          fail('CUSTOMER_TERM_UNAVAILABLE', 'مدة الاشتراك المختارة غير متاحة لهذه الباقة.');
        if (
          await collection(tx, 'customer_orders').findOne(
            { customerId: account._id, open: true },
            { session: tx.session },
          )
        )
          fail('CUSTOMER_OPEN_ORDER_EXISTS', 'لديك طلب مفتوح بالفعل؛ تابعه قبل إنشاء طلب آخر.');
        const delivered = await collection(tx, 'customer_orders').findOne(
          {
            customerId: account._id,
            status: 'DELIVERED',
          },
          { session: tx.session, sort: { deliveredAt: -1 } },
        );
        let parent: Order | null = null;
        if (data.parentOrderId) {
          parent = await this.store.order(tx, data.parentOrderId, account._id);
          if (parent.status !== 'DELIVERED' || delivered?._id !== parent._id)
            fail('CUSTOMER_RENEWAL_PARENT_INVALID', 'التجديد يبدأ من أحدث حساب مستلم.');
        } else if (delivered) fail('CUSTOMER_RENEWAL_REQUIRED', 'استخدم تجديد أحدث حساب مستلم.');
        const now = new Date();
        const order = orderSchema.parse({
          _id: randomUUID(),
          customerId: account._id,
          version: 1,
          preliminary: !hasApprovedLiveCatalog,
          purpose: parent ? 'RENEWAL' : 'NEW',
          packageCode: selected.code,
          packageSnapshot: selected,
          ...(term ? { term } : {}),
          requirements: intake.documents,
          termsVersion: hasApprovedLiveCatalog
            ? catalog.liveVersion
            : Math.max(catalog.version + 1, 1),
          termsText: hasApprovedLiveCatalog ? intake.termsText : PRELIMINARY_ORDER_TERMS,
          profile: account.profile,
          status: 'DRAFT',
          open: true,
          managerId: null,
          clientId: parent?.clientId ?? null,
          tenantId: parent?.tenantId ?? null,
          subscriptionId: null,
          parentOrderId: parent?._id ?? null,
          reason: null,
          createdAt: now,
          updatedAt: now,
          approvedBy: null,
          activatedBy: null,
          deliveredAt: null,
        });
        await collection(tx, 'customer_orders').insertOne(order, { session: tx.session });
        return { result: order, orderId: order._id };
      },
    );
  }
  async detail(tx: JourneyTx, order: Order) {
    const documents = await collection(tx, 'customer_documents')
      .find(
        { orderId: order._id, superseded: false },
        { session: tx.session, projection: { bytes: 0 } },
      )
      .sort({ key: 1 })
      .toArray();
    // Projection intentionally removes bytes; validate all other fields separately.
    const safeDocuments = documents.map((raw) => {
      const checked = documentSchema.omit({ bytes: true }).safeParse(raw);
      if (!checked.success) fail('CUSTOMER_DATA_INVALID', 'تعذر قراءة الوثائق بأمان.', 503);
      return checked.data;
    });
    const events = await collection(tx, 'customer_events')
      .find({ orderId: order._id }, { session: tx.session })
      .sort({ at: 1, _id: 1 })
      .limit(500)
      .toArray();
    const invoices = await collection(tx, 'customer_invoices')
      .find({ orderId: order._id }, { session: tx.session })
      .sort({ createdAt: -1 })
      .toArray();
    const review = await collection(tx, 'customer_reviews').findOne(
      { orderId: order._id },
      { session: tx.session },
    );
    let subscription: {
      status: string;
      planName: string | null;
      startsAt: Date;
      endsAt: Date | null;
    } | null = null;
    let website: { status: 'NOT_CREATED' | 'DRAFT' | 'PUBLISHED'; publicPath: string | null } = {
      status: 'NOT_CREATED',
      publicPath: null,
    };
    let domain: {
      hostname: string | null;
      status: CustomerDomainStatus;
      verifiedAt: string | null;
      dnsTarget: string | null;
    } = { hostname: null, status: 'NOT_CONFIGURED', verifiedAt: null, dnsTarget: null };
    if (order.tenantId) {
      const rawWebsite = await collection(tx, 'clinic_website_sites').findOne(
        { _id: order.tenantId },
        {
          session: tx.session,
          projection: { _id: 1, 'draft.slug': 1, 'published.slug': 1 },
        },
      );
      const publishedSlug =
        typeof rawWebsite?.published === 'object' &&
        rawWebsite.published !== null &&
        typeof rawWebsite.published.slug === 'string' &&
        /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u.test(rawWebsite.published.slug)
          ? rawWebsite.published.slug
          : null;
      website = {
        status: publishedSlug ? 'PUBLISHED' : rawWebsite ? 'DRAFT' : 'NOT_CREATED',
        publicPath: publishedSlug
          ? `/clinic-sites/?slug=${encodeURIComponent(publishedSlug)}`
          : null,
      };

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
      if (rawDomain) {
        const checkedDomain = customerDomainProjectionSchema.safeParse(rawDomain);
        if (!checkedDomain.success)
          fail('CUSTOMER_DATA_INVALID', 'تعذر التحقق من حالة نطاق العيادة بأمان.', 503);
        domain = {
          hostname: checkedDomain.data.customDomain,
          status: toCustomerDomainStatus(
            checkedDomain.data.status,
            checkedDomain.data.renderStatus,
          ),
          verifiedAt: checkedDomain.data.verifiedAt ?? null,
          dnsTarget: checkedDomain.data.renderServiceHostname ?? null,
        };
      }
    }
    if (order.tenantId && order.subscriptionId) {
      const rawSubscription = await collection(tx, 'subscriptions').findOne(
        { _id: order.subscriptionId, tenantId: order.tenantId },
        { session: tx.session },
      );
      if (rawSubscription) {
        const savedSubscription = stored(subscriptionSchema, rawSubscription);
        const rawPlan = await collection(tx, 'platform_plans').findOne(
          { _id: savedSubscription.planId },
          { session: tx.session },
        );
        subscription = {
          status: savedSubscription.status,
          planName: rawPlan ? stored(platformPlanSchema, rawPlan).name : null,
          startsAt: savedSubscription.startsAt,
          endsAt: savedSubscription.endsAt,
        };
      }
    }
    const paymentSettingsRaw = await collection(tx, 'subscription_payment_settings').findOne(
      { _id: 'default' },
      { session: tx.session },
    );
    const transferVisible = ['APPROVED', 'ACTIVE'].includes(order.status);
    const bankTransfer = !transferVisible
      ? { enabled: false, pendingApproval: true }
      : paymentSettingsRaw && paymentSettingsRaw.enabled === true
        ? {
            enabled: true,
            bankName: String(paymentSettingsRaw.bankName || ''),
            accountHolder: String(paymentSettingsRaw.accountHolder || ''),
            iban: String(paymentSettingsRaw.iban || ''),
            currencyCode: String(paymentSettingsRaw.currencyCode || 'SAR'),
          }
        : { enabled: false };
    let deliveryAvailable = false;
    if (order.status === 'ACTIVE' || order.status === 'DELIVERED') {
      // Revalidate actual access even after handoff: suspension must remove the link.
      const account = stored(
        accountSchema,
        await collection(tx, 'customer_accounts').findOne(
          { _id: order.customerId },
          { session: tx.session },
        ),
      );
      deliveryAvailable = await this.access.available(tx, account, order);
    }
    return {
      order,
      documents: safeDocuments,
      events,
      invoices: invoices.map((x) => stored(invoiceSchema, x)),
      review: review ? stored(reviewSchema, review) : null,
      subscription,
      website,
      domain,
      bankTransfer,
      delivery: { available: deliveryAvailable, url: deliveryAvailable ? '/clinic-setup/' : null },
    };
  }
  async get(userId: string, id: string) {
    return this.store.run(async (tx) => {
      const account = await this.store.account(tx, userId);
      return this.detail(tx, await this.store.order(tx, id, account._id));
    });
  }
  async action(
    actorInput: AuthenticatedPlatformUser | string,
    id: string,
    input: unknown,
    _requestId?: string,
  ): Promise<Order> {
    const actor =
      typeof actorInput === 'string'
        ? {
            userId: actorInput,
            sessionId: randomUUID(),
            tokenVersion: 0,
            platformRoleIds: [],
          }
        : actorInput;
    const data = parse(customerActionSchema, input);
    const result = await this.store.command(
      actor.userId,
      data.operationId,
      `customer.order.${data.action}`,
      { id, ...data },
      async (tx) => {
        const account = await this.store.account(tx, actor.userId);
        const order = await this.store.order(tx, id, account._id);
        expectVersion(order.version, data.version);
        let status: Order['status'] = order.status;
        let changes: Partial<Order> = {};
        if (data.action === 'submit') {
          if (!['DRAFT', 'CHANGES_REQUESTED'].includes(order.status))
            fail('CUSTOMER_TRANSITION_INVALID', 'لا يمكن إرسال الطلب من حالته الحالية.');
          if (data.acceptedTermsVersion !== order.termsVersion)
            fail('CUSTOMER_TERMS_REQUIRED', 'يلزم قبول شروط هذا الطلب صراحةً قبل إرساله.');
          if (!account.profile) fail('CUSTOMER_PROFILE_REQUIRED', 'أكمل ملف المنشأة.');
          requireVerifiedEmail(account);
          const docs = await collection(tx, 'customer_documents')
            .find({ orderId: id, superseded: false }, { session: tx.session })
            .toArray();
          const checked = docs.map((x) => stored(documentSchema, x));
          if (order.requirements.some((r) => r.required && !checked.some((d) => d.key === r.key)))
            fail('CUSTOMER_DOCUMENTS_REQUIRED', 'ارفع جميع الوثائق المطلوبة أولًا.');
          if (canonical(account.profile) !== canonical(order.profile)) {
            await collection(tx, 'customer_documents').updateMany(
              { orderId: id, superseded: false },
              {
                $set: { status: 'PENDING', reason: null, reviewedAt: null, reviewedBy: null },
                $inc: { version: 1 },
              },
              { session: tx.session },
            );
          }
          if (!this.provisioning)
            fail('CUSTOMER_PROVISIONING_UNAVAILABLE', 'تعذر تجهيز العيادة تلقائيًا.', 503);
          // Only staff activation may allocate a tenant, subscription and storage.
          const planId = await this.provisioning.resolvePlan(tx, order);
          changes = { packageSnapshot: { ...order.packageSnapshot, planId } };
          status = 'SUBMITTED';
        } else if (data.action === 'cancel') {
          if (!['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED'].includes(order.status))
            fail('CUSTOMER_TRANSITION_INVALID', 'لا يمكن إلغاء الطلب من حالته الحالية.');
          await collection(tx, 'customer_documents').deleteMany(
            { customerId: account._id, orderId: id },
            { session: tx.session },
          );
          status = 'CANCELLED';
        } else if (data.action === 'accept_final_terms') {
          const terms = order.finalTerms;
          if (!order.preliminary || order.status !== 'SUBMITTED' || !terms)
            fail(
              'CUSTOMER_FINAL_TERMS_NOT_AVAILABLE',
              'الشروط النهائية غير متاحة لهذا الطلب حاليًا.',
              409,
            );
          if (terms.acceptedAt)
            fail('CUSTOMER_FINAL_TERMS_ALREADY_ACCEPTED', 'سبق تسجيل موافقتك على هذه الشروط.');
          if (data.acceptedFinalTermsVersion !== terms.version)
            fail(
              'CUSTOMER_FINAL_TERMS_VERSION_CONFLICT',
              'تغيرت الشروط النهائية؛ حدّث الطلب قبل الموافقة.',
              409,
            );
          if (!account.profile || canonical(account.profile) !== canonical(order.profile))
            fail('CUSTOMER_PROFILE_CHANGED', 'تغير ملف المنشأة؛ راجع بياناتك قبل الموافقة.');
          changes = {
            finalTerms: {
              ...terms,
              acceptedAt: new Date(),
              acceptedBy: actor.userId,
              acceptedVersion: terms.version,
            },
          };
        } else {
          if (
            order.status !== 'ACTIVE' ||
            !order.activatedBy ||
            !account.profile ||
            canonical(account.profile) !== canonical(order.profile)
          )
            fail('CUSTOMER_DELIVERY_NOT_READY', 'الحساب غير جاهز للاستلام أو تغير ملف المنشأة.');
          if (!(await this.access.available(tx, account, order, true)))
            fail('CUSTOMER_DELIVERY_NOT_READY', 'الحساب غير متاح للاستلام.');
          status = 'DELIVERED';
        }
        const result = await this.store.save(tx, 'customer_orders', order, {
          ...changes,
          status,
          open: !['DELIVERED', 'CANCELLED'].includes(status),
          ...(status === 'SUBMITTED' ? { profile: account.profile! } : {}),
          ...(status === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
          ...(data.action === 'accept_final_terms' ? {} : { reason: data.reason ?? null }),
        });
        return {
          result,
          orderId: id,
          reason:
            data.action === 'accept_final_terms'
              ? `Customer accepted final terms version ${order.finalTerms?.version ?? ''}`
              : data.reason,
        };
      },
    );
    return result;
  }
  async review(userId: string, orderId: string, input: unknown) {
    const data = parse(
      z
        .object({
          ...command,
          rating: z.number().int().min(1).max(5),
          comment: z.string().trim().max(2000),
        })
        .strict(),
      input,
    );
    return this.store.command(
      userId,
      data.operationId,
      'customer.feedback',
      { orderId, ...data },
      async (tx) => {
        const account = await this.store.account(tx, userId);
        const order = await this.store.order(tx, orderId, account._id);
        if (order.status !== 'DELIVERED')
          fail('CUSTOMER_DELIVERY_REQUIRED', 'التقييم متاح بعد استلام الحساب فقط.');
        if (await collection(tx, 'customer_reviews').findOne({ orderId }, { session: tx.session }))
          fail('CUSTOMER_REVIEW_EXISTS', 'تم إرسال تقييم لهذا الطلب بالفعل.');
        const result = reviewSchema.parse({
          _id: randomUUID(),
          orderId,
          customerId: account._id,
          rating: data.rating,
          comment: data.comment,
          createdAt: new Date(),
        });
        await collection(tx, 'customer_reviews').insertOne(result, { session: tx.session });
        return { result, orderId };
      },
    );
  }
}
