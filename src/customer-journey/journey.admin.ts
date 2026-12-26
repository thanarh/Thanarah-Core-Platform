import { Injectable } from '@nestjs/common';
import type { Filter } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { fail } from '../internal-operations/operations.errors';
import { canonical, type Work } from '../internal-operations/operations.store';
import {
  catalogDataSchema,
  catalogSchema,
  accountSchema,
  adminActionSchema,
  command,
  invoiceSchema,
  orderSchema,
  orderStatus,
  reason,
  version,
  hasCatalogDraftCopy,
  type Order,
} from './journey.model';
import {
  JourneyStore,
  canReadCustomerOrders,
  collection,
  expectVersion,
  parse,
  stored,
  type Row,
} from './journey.store';
import { JourneyOrders } from './journey.orders';
import { JourneyAccess } from './journey.access';
import {
  platformPlanSchema,
  subscriptionSchema,
  tenantSchema,
} from '../platform-mongo/platform-mongo.models';
import { clinicWebsiteSlugSchema } from '../tenant/clinic-website.model';
import { JourneyEmailDelivery } from './journey.email';
import { JourneyProvisioning } from './journey.provisioning';

const customerProjectFileSchema = z.object({
  _id: z.string().uuid(),
  name: z.string().min(1).max(191),
  summary: z.string().max(2000).optional().default(''),
  mode: z.enum(['ISOLATED_SITE', 'SOFTWARE_PROJECT']),
  status: z.enum(['PLANNING', 'ACTIVE', 'PAUSED', 'ARCHIVED']),
  tenantId: z.string().uuid().nullable().optional().default(null),
  repository: z
    .object({
      provider: z.literal('GITHUB'),
      status: z.enum(['NOT_CONNECTED', 'PENDING_VERIFICATION', 'VERIFIED']),
      fullName: z.string().max(140).nullable(),
      url: z
        .string()
        .url()
        .refine((value) => /^https:\/\/github\.com\/[^/]+\/[^/]+(?:\/|$)/u.test(value))
        .nullable(),
    })
    .optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
const customerWebsiteSummarySchema = z.object({
  _id: z.string().uuid(),
  draft: z.object({ slug: clinicWebsiteSlugSchema }).optional(),
  published: z
    .object({
      slug: clinicWebsiteSlugSchema,
      publishedAt: z.date(),
    })
    .nullable()
    .optional(),
});
const customerTransferSummarySchema = z.object({
  _id: z.string().uuid(),
  subscriptionId: z.string().uuid(),
  status: z.enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED']),
  amountMinor: z.string().nullable(),
  currencyCode: z.string().nullable(),
  submittedAt: z.date(),
  reviewedAt: z.date().nullable(),
  reviewReason: z.string().nullable(),
});

import { termEndsAt, termPriceMinor } from '../subscriptions/billing-term';
@Injectable()
export class JourneyAdmin {
  constructor(
    readonly store: JourneyStore,
    readonly orders: JourneyOrders,
    readonly access: JourneyAccess,
    readonly emailDelivery: JourneyEmailDelivery,
    readonly provisioning?: JourneyProvisioning,
  ) {}
  private readCustomerOrders<T>(userId: string, run: (w: Work) => Promise<T>) {
    return this.store.company.read(userId, undefined, async (w) => {
      if (!canReadCustomerOrders(w.actor))
        fail('COMPANY_PERMISSION_DENIED', 'لا تملك صلاحية الاطلاع على طلبات العيادات.', 403);
      return run(w);
    });
  }
  async session(userId: string) {
    return this.store.company.read(userId, undefined, async (w) => {
      const all = w.actor.permissions.includes('customers.manage_all');
      const employees = all
        ? await this.store.company.all(w, 'employees', { 'data.status': 'ACTIVE' })
        : w.actor.employeeId
          ? [await this.store.company.get(w, 'employees', w.actor.employeeId)]
          : [];
      const plans = w.actor.permissions.includes('customers.catalog')
        ? await collection(w, 'platform_plans')
            .find({ status: 'ACTIVE' }, { session: w.session })
            .limit(500)
            .toArray()
        : [];
      return {
        ...w.actor,
        employees: employees.map((e) => ({
          _id: e._id,
          data: {
            name: e.data.name,
            roleIds: e.data.roleIds,
            status: e.data.status,
          },
        })),
        plans: plans.map((x) => {
          const p = stored(platformPlanSchema, x);
          return { _id: p._id, key: p.key, name: p.name, status: p.status };
        }),
      };
    });
  }
  async catalog(userId: string) {
    return this.store.company.read(userId, 'customers.catalog', (w) => this.store.catalog(w));
  }
  async saveCatalog(userId: string, input: unknown) {
    const data = parse(z.object({ ...command, version, data: catalogDataSchema }).strict(), input);
    return this.store.adminCommand(
      userId,
      data.operationId,
      'customer.catalog.save',
      data,
      'customers.catalog',
      async (w) => {
        const current = await this.store.catalog(w);
        expectVersion(current.version, data.version);
        if (canonical(current.draft.seller) !== canonical(data.data.seller))
          this.store.company.require(w.actor, 'finance.manage');
        for (const p of data.data.packages)
          if (p.planId) {
            const plan = await collection(w, 'platform_plans').findOne(
              { _id: p.planId },
              { session: w.session },
            );
            if (!plan || stored(platformPlanSchema, plan).status !== 'ACTIVE')
              fail('CUSTOMER_PLAN_UNAVAILABLE', 'اختر خطة منصة نشطة لكل باقة مربوطة.');
            await collection(w, 'platform_plans').updateOne(
              { _id: p.planId },
              { $inc: { referenceVersion: 1 } },
              { session: w.session },
            );
          }
        const result = catalogSchema.parse({
          ...current,
          draft: data.data,
          version: current.version + 1,
          updatedBy: userId,
          updatedAt: new Date(),
        });
        await collection(w, 'customer_settings').replaceOne({ _id: 'catalog' }, result, {
          session: w.session,
          upsert: true,
        });
        return {
          result,
          orderId: 'catalog',
          fromVersion: current.version,
          toVersion: result.version,
        };
      },
    );
  }
  async publish(userId: string, input: unknown) {
    const data = parse(z.object({ ...command, version, reason }).strict(), input);
    return this.store.adminCommand(
      userId,
      data.operationId,
      'customer.catalog.publish',
      data,
      'customers.catalog',
      async (w) => {
        const current = await this.store.catalog(w);
        expectVersion(current.version, data.version);
        if (canonical(current.live?.seller ?? null) !== canonical(current.draft.seller))
          this.store.company.require(w.actor, 'finance.post');
        if (!current.updatedBy || current.updatedBy === userId)
          fail(
            'CUSTOMER_INDEPENDENT_REVIEW_REQUIRED',
            'نشر الشروط والباقات يحتاج مراجعًا مختلفًا عن آخر محرر.',
          );
        if (current.draft.termsText.length < 20)
          fail('CUSTOMER_TERMS_UNCONFIGURED', 'أدخل شروط التسجيل والمراجعة قبل النشر.');
        const hasDemoText = [
          current.draft.termsText,
          ...current.draft.services
            .filter((service) => service.published)
            .flatMap((service) => [service.title, service.description]),
          ...current.draft.packages.flatMap((item) => [item.description, ...item.features]),
        ].some(hasCatalogDraftCopy);
        if (hasDemoText)
          fail(
            'CUSTOMER_CATALOG_DEMO_CONTENT',
            'استبدل النص التجريبي في الشروط والخدمات والباقات قبل النشر.',
          );
        const result = catalogSchema.parse({
          ...current,
          live: current.draft,
          liveVersion: current.version + 1,
          version: current.version + 1,
          publishedBy: userId,
          publishedAt: new Date(),
        });
        await collection(w, 'customer_settings').replaceOne({ _id: 'catalog' }, result, {
          session: w.session,
        });
        return {
          result,
          orderId: 'catalog',
          fromVersion: current.version,
          toVersion: result.version,
        };
      },
    );
  }
  async platformCatalog(userId: string) {
    return this.store.run(async (tx) => {
      await this.store.identity(tx, userId);
      return this.store.catalog(tx);
    });
  }
  async platformSaveCatalog(userId: string, input: unknown) {
    const data = parse(z.object({ ...command, version, data: catalogDataSchema }).strict(), input);
    return this.store.command(
      userId,
      data.operationId,
      'platform.customer.catalog.save',
      data,
      async (tx) => {
        const current = await this.store.catalog(tx);
        expectVersion(current.version, data.version);
        if (canonical(current.draft.seller) !== canonical(data.data.seller))
          fail(
            'CUSTOMER_CATALOG_FINANCE_REVIEW_REQUIRED',
            'تعديل بيانات البائع يتطلب صلاحية مالية من مكتب الخدمة.',
            403,
          );
        const currentPlans = new Map(
          current.draft.packages.map((item) => [item.code, item.planId]),
        );
        if (data.data.packages.some((item) => currentPlans.get(item.code) !== item.planId))
          fail(
            'CUSTOMER_CATALOG_PLAN_MAPPING_LOCKED',
            'تغيير ربط الباقة بخطة المنصة يبقى ضمن إدارة مكتب الخدمة.',
            403,
          );
        const result = catalogSchema.parse({
          ...current,
          draft: data.data,
          version: current.version + 1,
          updatedBy: userId,
          updatedAt: new Date(),
        });
        await collection(tx, 'customer_settings').replaceOne({ _id: 'catalog' }, result, {
          session: tx.session,
          upsert: true,
        });
        return {
          result,
          orderId: 'catalog',
          reason: 'حفظ مسودة كتالوج استقبال طلبات العملاء من إدارة المنصة',
          fromVersion: current.version,
          toVersion: result.version,
        };
      },
    );
  }
  async platformPublishCatalog(userId: string, input: unknown) {
    const data = parse(z.object({ ...command, version, reason }).strict(), input);
    return this.store.command(
      userId,
      data.operationId,
      'platform.customer.catalog.publish',
      data,
      async (tx) => {
        const current = await this.store.catalog(tx);
        expectVersion(current.version, data.version);
        if (canonical(current.live?.seller ?? null) !== canonical(current.draft.seller))
          fail(
            'CUSTOMER_CATALOG_FINANCE_REVIEW_REQUIRED',
            'بيانات البائع تحتاج مراجعة مالية من مكتب الخدمة قبل النشر.',
            403,
          );
        if (!current.updatedBy || current.updatedBy === userId)
          fail(
            'CUSTOMER_INDEPENDENT_REVIEW_REQUIRED',
            'نشر الشروط والباقات يحتاج مراجعًا مختلفًا عن آخر محرر.',
          );
        if (current.draft.termsText.length < 20)
          fail('CUSTOMER_TERMS_UNCONFIGURED', 'أدخل شروط التسجيل والمراجعة قبل النشر.');
        const hasDemoText = [
          current.draft.termsText,
          ...current.draft.services
            .filter((service) => service.published)
            .flatMap((service) => [service.title, service.description]),
          ...current.draft.packages.flatMap((item) => [item.description, ...item.features]),
        ].some(hasCatalogDraftCopy);
        if (hasDemoText)
          fail(
            'CUSTOMER_CATALOG_DEMO_CONTENT',
            'استبدل النص التجريبي في الشروط والخدمات والباقات قبل النشر.',
          );
        const result = catalogSchema.parse({
          ...current,
          live: current.draft,
          liveVersion: current.version + 1,
          version: current.version + 1,
          publishedBy: userId,
          publishedAt: new Date(),
        });
        await collection(tx, 'customer_settings').replaceOne({ _id: 'catalog' }, result, {
          session: tx.session,
        });
        return {
          result,
          orderId: 'catalog',
          reason: data.reason,
          fromVersion: current.version,
          toVersion: result.version,
        };
      },
    );
  }
  async list(userId: string, input: unknown) {
    const data = parse(
      z
        .object({
          page: z.coerce.number().int().min(1).max(100000).default(1),
          status: orderStatus.optional(),
          unassigned: z
            .union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')])
            .optional(),
        })
        .strict(),
      input,
    );
    return this.readCustomerOrders(userId, async (w) => {
      if (
        data.unassigned &&
        !w.actor.permissions.includes('customers.review') &&
        !w.actor.permissions.includes('customers.manage_all')
      )
        fail(
          'COMPANY_PERMISSION_DENIED',
          'صندوق الطلبات غير المعيّنة مخصص لفريق مراجعة العملاء.',
          403,
        );
      const clauses: Filter<Row>[] = [this.store.scope(w)];
      if (data.status) clauses.push({ status: data.status });
      if (data.unassigned) {
        clauses.push({ managerId: null });
        if (!data.status) clauses.push({ status: 'SUBMITTED' });
      }
      const filter = { $and: clauses };
      const total = await collection(w, 'customer_orders').countDocuments(filter, {
        session: w.session,
      });
      const rows = await collection(w, 'customer_orders')
        .find(filter, { session: w.session })
        .sort({ updatedAt: -1, _id: 1 })
        .skip((data.page - 1) * 30)
        .limit(30)
        .toArray();
      return { items: rows.map((x) => stored(orderSchema, x)), total, page: data.page, limit: 30 };
    });
  }
  async get(userId: string, orderId: string) {
    return this.readCustomerOrders(userId, async (w) => {
      const order = await this.store.adminOrder(w, orderId);
      const account = stored(
        accountSchema,
        await collection(w, 'customer_accounts').findOne(
          { _id: order.customerId },
          { session: w.session },
        ),
      );
      return {
        ...(await this.orders.detail(w, order)),
        account,
        catalogReadiness: await this.catalogReadiness(w, order),
      };
    });
  }
  private async catalogReadiness(
    w: Work,
    order: Order,
  ): Promise<{
    status:
      | 'READY'
      | 'CATALOG_NOT_PUBLISHED'
      | 'PACKAGE_NOT_PUBLISHED'
      | 'PLAN_NOT_LINKED'
      | 'PLAN_NOT_ACTIVE';
  } | null> {
    if (!order.preliminary) return null;
    const catalog = await this.store.catalog(w);
    if (!catalog.live || !catalog.publishedBy || !catalog.publishedAt || catalog.liveVersion < 1)
      return { status: 'CATALOG_NOT_PUBLISHED' };
    const packageRecord = catalog.live.packages.find(
      (item) => item.code === order.packageCode && item.published,
    );
    if (!packageRecord) return { status: 'PACKAGE_NOT_PUBLISHED' };
    if (!packageRecord.planId) return { status: 'PLAN_NOT_LINKED' };
    const rawPlan = await collection(w, 'platform_plans').findOne(
      { _id: packageRecord.planId },
      { session: w.session },
    );
    if (!rawPlan || stored(platformPlanSchema, rawPlan).status !== 'ACTIVE')
      return { status: 'PLAN_NOT_ACTIVE' };
    return { status: 'READY' };
  }
  async customerFile(userId: string, customerId: string) {
    return this.readCustomerOrders(userId, async (w) => {
      const orders = (
        await collection(w, 'customer_orders')
          .find({ $and: [this.store.scope(w), { customerId }] }, { session: w.session })
          .sort({ createdAt: -1, _id: -1 })
          .limit(100)
          .toArray()
      ).map((raw) => stored(orderSchema, raw));
      if (!orders.length)
        fail('CUSTOMER_ACCOUNT_NOT_FOUND', 'ملف العميل غير متاح ضمن نطاق صلاحياتك.', 404);

      const rawAccount = await collection(w, 'customer_accounts').findOne(
        { _id: customerId },
        { session: w.session },
      );
      if (!rawAccount) fail('CUSTOMER_ACCOUNT_NOT_FOUND', 'ملف العميل غير متاح.', 404);
      const account = stored(accountSchema, rawAccount);
      const orderIds = orders.map((order) => order._id);
      const tenantIds = [
        ...new Set(orders.flatMap((order) => (order.tenantId ? [order.tenantId] : []))),
      ];
      const subscriptionIds = [
        ...new Set(orders.flatMap((order) => (order.subscriptionId ? [order.subscriptionId] : []))),
      ];
      const tenants = (
        await collection(w, 'tenants')
          .find({ _id: { $in: tenantIds } }, { session: w.session })
          .toArray()
      ).map((raw) => stored(tenantSchema, raw));
      const subscriptions = (
        await collection(w, 'subscriptions')
          .find({ _id: { $in: subscriptionIds } }, { session: w.session })
          .toArray()
      ).map((raw) => stored(subscriptionSchema, raw));
      const planIds = [...new Set(subscriptions.map((subscription) => subscription.planId))];
      const plans = (
        await collection(w, 'platform_plans')
          .find({ _id: { $in: planIds } }, { session: w.session })
          .toArray()
      ).map((raw) => stored(platformPlanSchema, raw));
      const websiteRows = await collection(w, 'clinic_website_sites')
        .find(
          { _id: { $in: tenantIds } },
          {
            session: w.session,
            projection: {
              _id: 1,
              'draft.slug': 1,
              'published.slug': 1,
              'published.publishedAt': 1,
            },
          },
        )
        .toArray();
      const websites = new Map(
        websiteRows.map((raw) => {
          const website = stored(customerWebsiteSummarySchema, raw);
          return [website._id, website] as const;
        }),
      );

      const financialRead = w.actor.permissions.some((permission) =>
        ['finance.read', 'finance.manage', 'finance.post'].includes(permission),
      );
      const invoices = financialRead
        ? (
            await collection(w, 'customer_invoices')
              .find({ customerId, orderId: { $in: orderIds } }, { session: w.session })
              .sort({ createdAt: -1 })
              .limit(100)
              .toArray()
          ).map((raw) => {
            const invoice = stored(invoiceSchema, raw);
            return {
              id: invoice._id,
              orderId: invoice.orderId,
              number: invoice.number,
              status: invoice.status,
              subtotalMinor: invoice.subtotalMinor,
              taxMinor: invoice.taxMinor,
              totalMinor: invoice.totalMinor,
              currency: invoice.currency,
              dueDate: invoice.dueDate,
            };
          })
        : [];
      const transfers =
        financialRead && subscriptionIds.length
          ? (
              await collection(w, 'subscription_transfers')
                .find(
                  { subscriptionId: { $in: subscriptionIds } },
                  {
                    session: w.session,
                    projection: {
                      _id: 1,
                      subscriptionId: 1,
                      status: 1,
                      amountMinor: 1,
                      currencyCode: 1,
                      submittedAt: 1,
                      reviewedAt: 1,
                      reviewReason: 1,
                    },
                  },
                )
                .sort({ submittedAt: -1 })
                .limit(100)
                .toArray()
            ).map((raw) => {
              const transfer = stored(customerTransferSummarySchema, raw);
              return {
                id: transfer._id,
                subscriptionId: transfer.subscriptionId,
                status: transfer.status,
                amountMinor: transfer.amountMinor,
                currencyCode: transfer.currencyCode,
                submittedAt: transfer.submittedAt,
                reviewedAt: transfer.reviewedAt,
                reviewReason: transfer.reviewReason,
              };
            })
          : [];

      let projects: Array<z.infer<typeof customerProjectFileSchema>> = [];
      let projectChangeCount = 0;
      const canReadProjects = w.actor.permissions.includes('projects.read');
      if (canReadProjects) {
        const projectTenantScope =
          tenantIds.length > 0
            ? { $or: [{ tenantId: { $in: tenantIds } }, { tenantId: null }] }
            : { tenantId: null };
        const projectRows = await collection(w, 'customer_projects')
          .find(
            { $and: [{ customerId }, projectTenantScope] },
            {
              session: w.session,
              projection: {
                _id: 1,
                name: 1,
                summary: 1,
                mode: 1,
                status: 1,
                tenantId: 1,
                'repository.provider': 1,
                'repository.status': 1,
                'repository.fullName': 1,
                'repository.url': 1,
                createdAt: 1,
                updatedAt: 1,
              },
            },
          )
          .sort({ updatedAt: -1, _id: 1 })
          .limit(100)
          .toArray();
        projects = projectRows.map((raw) => stored(customerProjectFileSchema, raw));
        if (projects.length)
          projectChangeCount = await collection(w, 'project_change_requests').countDocuments(
            { customerId, projectId: { $in: projects.map((project) => project._id) } },
            { session: w.session },
          );
      }
      const documents = await collection(w, 'customer_documents')
        .find(
          { orderId: { $in: orderIds }, superseded: false },
          {
            session: w.session,
            projection: {
              _id: 1,
              orderId: 1,
              key: 1,
              fileName: 1,
              status: 1,
              reason: 1,
              uploadedAt: 1,
            },
          },
        )
        .sort({ uploadedAt: -1, _id: 1 })
        .limit(200)
        .toArray();
      const safeDocuments = documents.map((raw) => ({
        id: String(raw._id),
        orderId: String(raw.orderId),
        key: typeof raw.key === 'string' ? raw.key : '',
        fileName: typeof raw.fileName === 'string' ? raw.fileName : '',
        status: ['PENDING', 'APPROVED', 'REJECTED'].includes(String(raw.status))
          ? String(raw.status)
          : 'PENDING',
        reason: typeof raw.reason === 'string' ? raw.reason : null,
        uploadedAt: raw.uploadedAt instanceof Date ? raw.uploadedAt : null,
      }));

      return {
        account: {
          id: account._id,
          fullName: account.fullName,
          email: account.email,
          phoneVerification: account.phoneVerification.status,
          createdAt: account.createdAt,
          updatedAt: account.updatedAt,
        },
        profile: account.profile,
        orders: orders.map((order) => ({
          id: order._id,
          purpose: order.purpose,
          packageCode: order.packageCode,
          status: order.status,
          preliminary: order.preliminary,
          tenantId: order.tenantId,
          subscriptionId: order.subscriptionId,
          managerId: order.managerId,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          deliveredAt: order.deliveredAt,
          reason: order.reason,
        })),
        documents: safeDocuments,
        tenants: tenants.map((tenant) => {
          const website = websites.get(tenant._id);
          const publishedSlug = website?.published?.slug ?? null;
          return {
            id: tenant._id,
            slug: tenant.slug,
            legalName: tenant.legalName,
            displayName: tenant.displayName,
            status: tenant.status,
            website: {
              status: publishedSlug ? 'PUBLISHED' : website ? 'DRAFT' : 'NOT_CREATED',
              slug: publishedSlug ?? website?.draft?.slug ?? null,
              publicPath: publishedSlug
                ? `/clinic-sites/?slug=${encodeURIComponent(publishedSlug)}`
                : null,
              publishedAt: website?.published?.publishedAt ?? null,
              customDomain: 'NOT_MANAGED',
            },
            subscription: subscriptions
              .filter((subscription) => subscription.tenantId === tenant._id)
              .map((subscription) => ({
                id: subscription._id,
                status: subscription.status,
                planName:
                  plans.find((plan) => plan._id === subscription.planId)?.name ?? 'خطة غير متاحة',
                startsAt: subscription.startsAt,
                endsAt: subscription.endsAt,
              })),
          };
        }),
        invoices,
        transfers,
        projects: projects.map((project) => ({
          id: project._id,
          name: project.name,
          summary: project.summary,
          mode: project.mode,
          status: project.status,
          tenantId: project.tenantId ?? null,
          repository: project.repository
            ? {
                provider: project.repository.provider,
                status: project.repository.status,
                fullName: project.repository.fullName,
                url: project.repository.url,
              }
            : null,
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
        })),
        usage: {
          projectCount: projects.length,
          projectChangeCount,
          clinicalUsage: null,
          note: 'لا يوجد حاليًا عداد موثوق لاستخدام الميزات الطبية؛ لا تُعرض أرقام تقديرية.',
        },
        access: {
          canReadFinance: financialRead,
          canReadProjects,
        },
      };
    });
  }
  async action(
    actorInput: AuthenticatedPlatformUser | string,
    orderId: string,
    input: unknown,
    requestId?: string,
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
    const userId = actor.userId;
    const data = parse(adminActionSchema, input);
    const permission =
      data.action === 'activate'
        ? 'customers.activate'
        : ['claim', 'approve', 'reject', 'request_changes', 'send_final_terms'].includes(
              data.action,
            )
          ? 'customers.review'
          : 'customers.manage';
    let preparedVersion: number | null = null;
    if (data.action === 'activate' && this.provisioning) {
      const snapshot = await this.store.company.read(userId, 'customers.activate', async (w) => {
        const order = await this.store.adminOrder(w, orderId);
        if (order.status === 'ACTIVE') return order;
        expectVersion(order.version, data.version);
        const account = stored(
          accountSchema,
          await collection(w, 'customer_accounts').findOne(
            { _id: order.customerId },
            { session: w.session },
          ),
        );
        await this.assertActivationReady(w, userId, order, account);
        return order;
      });

      if (snapshot.status !== 'ACTIVE') {
        let order = snapshot;
        if (!order.tenantId || !order.subscriptionId) {
          order = await this.store.adminCommand(
            userId,
            randomUUID(),
            'customer.admin.auto_provision',
            { orderId, expectedVersion: data.version },
            'customers.activate',
            async (w) => {
              const current = await this.store.adminOrder(w, orderId);
              expectVersion(current.version, data.version);
              const account = stored(
                accountSchema,
                await collection(w, 'customer_accounts').findOne(
                  { _id: current.customerId },
                  { session: w.session },
                ),
              );
              await this.assertActivationReady(w, userId, current, account);
              const pending = await this.provisioning!.createPendingClinic(
                w,
                current,
                account,
                actor,
              );
              const saved = await this.store.save(w, 'customer_orders', current, pending);
              return {
                result: saved,
                orderId,
                fromVersion: current.version,
                toVersion: saved.version,
              };
            },
          );
          preparedVersion = order.version;
        }
        if (!order.tenantId) fail('CUSTOMER_TENANT_NOT_READY', 'تعذر تجهيز عيادة هذا الطلب.');
        await this.provisioning.provisionStorage(order.tenantId, actor, requestId);
      }
    }

    const result = await this.store.adminCommand(
      userId,
      data.operationId,
      `customer.admin.${data.action}`,
      { orderId, ...data },
      permission,
      async (w) => {
        const order = await this.store.adminOrder(w, orderId);
        expectVersion(order.version, preparedVersion ?? data.version);
        const account = stored(
          accountSchema,
          await collection(w, 'customer_accounts').findOne(
            { _id: order.customerId },
            { session: w.session },
          ),
        );
        if (account.userId === userId)
          fail('CUSTOMER_INDEPENDENT_REVIEW_REQUIRED', 'لا يجوز إدارة أو اعتماد طلبك الشخصي.');
        const actionReason =
          data.reason ??
          (data.action === 'assign'
            ? 'تعيين مسؤول الحساب'
            : data.action === 'approve'
              ? 'اعتماد الطلب'
              : data.action === 'activate'
                ? 'تفعيل بعد تعيين مسؤول الحساب'
                : 'إجراء إداري');
        let changes: Partial<Order> = { reason: actionReason };
        if (data.action === 'claim') {
          if (!w.actor.permissions.includes('customers.review'))
            fail('CUSTOMER_ASSIGNMENT_DENIED', 'استلام الطلب يتطلب صلاحية مراجعة العملاء.', 403);
          if (order.status !== 'SUBMITTED' || !order.open || order.managerId || !w.actor.employeeId)
            fail('CUSTOMER_CLAIM_UNAVAILABLE', 'لم يعد هذا الطلب متاحًا للاستلام من صندوق الطلبات.');
          changes = { ...changes, managerId: w.actor.employeeId };
        } else if (data.action === 'assign') {
          if (!w.actor.permissions.includes('customers.manage_all'))
            fail(
              'CUSTOMER_ASSIGNMENT_DENIED',
              'توزيع الطلبات يتطلب صلاحية إدارة جميع العملاء.',
              403,
            );
          if (!data.managerId || !order.open)
            fail('CUSTOMER_MANAGER_REQUIRED', 'اختر مدير حساب لطلب مفتوح.');
          const employee = await this.store.company.get(w, 'employees', data.managerId);
          if (employee.data.status !== 'ACTIVE' || !employee.data.userId)
            fail('CUSTOMER_MANAGER_UNAVAILABLE', 'اختر موظفًا نشطًا مرتبطًا بحساب دخول.');
          const manager = await this.store.company.context(w.db, employee.data.userId, w.session);
          if (!manager.permissions.includes('customers.manage'))
            fail('CUSTOMER_MANAGER_UNAVAILABLE', 'الموظف لا يملك صلاحية إدارة طلبات العملاء.');
          let clientId = order.clientId;
          if (!clientId) {
            const client = await this.store.company.insert(w, 'clients', {
              name: order.profile.legalName,
              contact: account.email,
              ownerId: employee._id,
              stage: 'QUALIFIED',
            });
            clientId = client._id;
          } else {
            const client = await this.store.company.get(w, 'clients', clientId);
            await this.store.company.save(w, client, { ...client.data, ownerId: employee._id });
          }
          changes = { ...changes, managerId: employee._id, clientId };
        } else if (data.action === 'request_changes' || data.action === 'reject') {
          if (!data.reason)
            fail('CUSTOMER_REASON_REQUIRED', 'اكتب ملاحظة للعميل قبل طلب التعديل أو الرفض.');
          if (!['SUBMITTED', 'APPROVED'].includes(order.status))
            fail('CUSTOMER_TRANSITION_INVALID', 'الطلب ليس في حالة تسمح بهذا القرار.');
          changes = {
            ...changes,
            status: data.action === 'reject' ? 'REJECTED' : 'CHANGES_REQUESTED',
            open: data.action !== 'reject',
            approvedBy: null,
          };
        } else if (data.action === 'send_final_terms') {
          if (
            !order.preliminary ||
            !['SUBMITTED', 'APPROVED'].includes(order.status) ||
            !order.open
          )
            fail(
              'CUSTOMER_FINAL_TERMS_NOT_AVAILABLE',
              'لا يمكن إرسال شروط نهائية من حالة الطلب الحالية.',
              409,
            );
          if (!order.managerId)
            fail('CUSTOMER_REVIEW_NOT_READY', 'استلم الطلب وعيّن مسؤولًا قبل إرسال الشروط.');
          if (!data.finalTermsText)
            fail('CUSTOMER_FINAL_TERMS_REQUIRED', 'أدخل الشروط النهائية كاملة قبل إرسالها.');
          const catalog = await this.store.catalog(w);
          if (
            !catalog.live ||
            !catalog.publishedBy ||
            !catalog.publishedAt ||
            catalog.liveVersion < 1
          )
            fail(
              'CUSTOMER_CATALOG_UNPUBLISHED',
              'انشر الكتالوج بمراجعة مستقلة قبل إرسال الشروط النهائية للعميل.',
            );
          const livePackage = catalog.live.packages.find(
            (item) => item.code === order.packageCode && item.published,
          );
          if (!livePackage)
            fail(
              'CUSTOMER_PACKAGE_UNAVAILABLE',
              'الباقة المحددة غير موجودة في الكتالوج المنشور؛ راجع الطلب قبل إرسال الشروط.',
            );
          if (order.term && !termPriceMinor(livePackage, order.term))
            fail(
              'CUSTOMER_TERM_UNAVAILABLE',
              'مدة الاشتراك المطلوبة غير مسعّرة في الكتالوج المنشور.',
            );
          if (!livePackage.planId)
            fail(
              'CUSTOMER_PACKAGE_PLAN_REQUIRED',
              'اربط الباقة المنشورة بخطة منصة نشطة قبل إرسال الشروط النهائية.',
            );
          const linkedPlan = await collection(w, 'platform_plans').findOne(
            { _id: livePackage.planId },
            { session: w.session },
          );
          if (!linkedPlan || stored(platformPlanSchema, linkedPlan).status !== 'ACTIVE')
            fail(
              'CUSTOMER_PACKAGE_PLAN_REQUIRED',
              'خطة الباقة المنشورة غير نشطة؛ فعّل الخطة قبل إرسال الشروط النهائية.',
            );
          const now = new Date();
          changes = {
            ...changes,
            status: 'SUBMITTED',
            approvedBy: null,
            packageSnapshot: livePackage,
            finalTerms: {
              version: (order.finalTerms?.version ?? 0) + 1,
              text: data.finalTermsText,
              sentAt: now,
              sentBy: userId,
              acceptedAt: null,
              acceptedBy: null,
              acceptedVersion: null,
            },
          };
        } else if (data.action === 'approve') {
          if (order.status !== 'SUBMITTED' || !order.managerId)
            fail('CUSTOMER_REVIEW_NOT_READY', 'يلزم إرسال الطلب وتعيين مدير حساب أولًا.');
          if (canonical(account.profile) !== canonical(order.profile))
            fail('CUSTOMER_PROFILE_CHANGED', 'تغير ملف المنشأة؛ اطلب التعديل وإعادة الإرسال.');
          changes = { ...changes, status: 'APPROVED', approvedBy: userId };
        } else {
          if (!['SUBMITTED', 'APPROVED'].includes(order.status))
            fail('CUSTOMER_REVIEW_NOT_READY', 'أرسل الطلب أولًا قبل التفعيل.');
          if (!order.managerId) fail('CUSTOMER_MANAGER_REQUIRED', 'عيّن موظفًا مسؤولًا قبل التفعيل.');
          if (order.status === 'APPROVED' && !order.approvedBy)
            fail('CUSTOMER_REVIEW_NOT_READY', 'حالة الاعتماد غير مكتملة؛ حدّث الطلب وحاول مجددًا.');
          const assignedEmployee = await this.store.company.get(w, 'employees', order.managerId);
          if (assignedEmployee.data.status !== 'ACTIVE' || !assignedEmployee.data.userId)
            fail('CUSTOMER_MANAGER_UNAVAILABLE', 'الموظف المسؤول لم يعد نشطًا؛ عيّن موظفًا آخر.');
          const assignedManager = await this.store.company.context(
            w.db,
            assignedEmployee.data.userId,
            w.session,
          );
          if (!assignedManager.permissions.includes('customers.manage'))
            fail('CUSTOMER_MANAGER_UNAVAILABLE', 'الموظف المسؤول لا يملك صلاحية إدارة العملاء.');
          if (!account.profile || canonical(account.profile) !== canonical(order.profile))
            fail('CUSTOMER_PROFILE_CHANGED', 'تغير ملف المنشأة؛ أعد المراجعة.');
          if (!order.tenantId || !order.subscriptionId)
            fail(
              'CUSTOMER_ACTIVATION_LINKS_REQUIRED',
              'تعذر تجهيز العيادة والاشتراك من بيانات الطلب؛ أعد المحاولة أو راجع دعم المنصة.',
            );
          const selectedSubscriptionRaw = await collection(w, 'subscriptions').findOne(
            { _id: order.subscriptionId, tenantId: order.tenantId },
            { session: w.session },
          );
          if (!selectedSubscriptionRaw)
            fail('CUSTOMER_TENANT_NOT_READY', 'اشتراك الطلب غير مرتبط بالعيادة.');
          let selectedSubscription = stored(subscriptionSchema, selectedSubscriptionRaw);
          if (
            order.packageSnapshot.planId &&
            order.packageSnapshot.planId !== selectedSubscription.planId
          )
            fail('CUSTOMER_PACKAGE_PLAN_MISMATCH', 'الاشتراك لا يطابق خطة الباقة المختارة.');
          const tenantRaw = await collection(w, 'tenants').findOne(
            { _id: order.tenantId },
            { session: w.session },
          );
          if (!tenantRaw)
            fail('CUSTOMER_TENANT_NOT_READY', 'العيادة التي أنشأها الطلب غير موجودة.');
          const tenant = stored(tenantSchema, tenantRaw);
          if (tenant.legalName !== order.profile.legalName)
            fail('CUSTOMER_TENANT_NOT_READY', 'بيانات العيادة لا تطابق ملف الطلب.');
          const now = new Date();
          const tenantActivated = tenant.status === 'SUSPENDED';
          if (tenant.status === 'SUSPENDED') {
            await collection(w, 'tenants').updateOne(
              { _id: tenant._id, status: 'SUSPENDED' },
              {
                $set: {
                  status: 'ACTIVE',
                  statusChangedAt: now,
                  suspendedAt: null,
                  updatedAt: now,
                },
              },
              { session: w.session },
            );
          } else if (tenant.status !== 'ACTIVE') {
            fail('CUSTOMER_TENANT_NOT_READY', 'حالة العيادة لا تسمح بالتفعيل.');
          }
          const subscriptionActivated = selectedSubscription.status === 'SUSPENDED';
          if (selectedSubscription.status === 'SUSPENDED') {
            // The paid term starts at activation; an early renewal keeps the days left.
            let endsAt = selectedSubscription.endsAt;
            if (order.term) {
              let from = now;
              if (order.purpose === 'RENEWAL' && order.parentOrderId) {
                const parent = await this.store.order(w, order.parentOrderId, order.customerId);
                const previous = parent.subscriptionId
                  ? await collection(w, 'subscriptions').findOne(
                      { _id: parent.subscriptionId, tenantId: order.tenantId },
                      { session: w.session },
                    )
                  : null;
                const paidUntil = previous ? stored(subscriptionSchema, previous).endsAt : null;
                if (paidUntil && paidUntil > now) from = paidUntil;
              }
              endsAt = termEndsAt(from, order.term);
            }
            await collection(w, 'subscriptions').updateOne(
              { _id: selectedSubscription._id, tenantId: order.tenantId, status: 'SUSPENDED' },
              { $set: { status: 'ACTIVE', startsAt: now, endsAt, updatedAt: now } },
              { session: w.session },
            );
            const activated = await collection(w, 'subscriptions').findOne(
              { _id: selectedSubscription._id, tenantId: order.tenantId },
              { session: w.session },
            );
            if (!activated) fail('CUSTOMER_TENANT_NOT_READY', 'تعذر تفعيل اشتراك الطلب.');
            selectedSubscription = stored(subscriptionSchema, activated);
          } else if (selectedSubscription.status !== 'ACTIVE') {
            fail('CUSTOMER_TENANT_NOT_READY', 'حالة اشتراك الطلب لا تسمح بالتفعيل.');
          }
          const membership = await collection(w, 'tenant_memberships').findOne(
            { tenantId: order.tenantId, platformUserId: account.userId },
            { session: w.session },
          );
          if (!membership) fail('CUSTOMER_TENANT_NOT_READY', 'لم تُجهز عضوية مالك العيادة.');
          const membershipActivated = membership.status === 'INVITED';
          if (membership.status === 'INVITED') {
            await collection(w, 'tenant_memberships').updateOne(
              { _id: membership._id, tenantId: order.tenantId, status: 'INVITED' },
              {
                $set: {
                  status: 'ACTIVE',
                  statusChangedAt: now,
                  activatedAt: now,
                  updatedAt: now,
                },
              },
              { session: w.session },
            );
          } else if (membership.status !== 'ACTIVE') {
            fail('CUSTOMER_TENANT_NOT_READY', 'عضوية مالك العيادة لا تسمح بالتفعيل.');
          }
          if (order.purpose === 'RENEWAL' && order.parentOrderId) {
            const parent = await this.store.order(w, order.parentOrderId, order.customerId);
            if (parent.subscriptionId && parent.subscriptionId !== selectedSubscription._id) {
              await collection(w, 'subscriptions').updateOne(
                { _id: parent.subscriptionId, tenantId: order.tenantId, status: 'ACTIVE' },
                { $set: { status: 'EXPIRED', endsAt: now, updatedAt: now } },
                { session: w.session },
              );
            }
          }
          const candidate = {
            ...order,
            tenantId: order.tenantId,
            subscriptionId: order.subscriptionId,
            packageSnapshot: { ...order.packageSnapshot, planId: selectedSubscription.planId },
          };
          if (!(await this.access.available(w, account, candidate, true)))
            fail(
              'CUSTOMER_TENANT_NOT_READY',
              'تحقق من نشاط المنشأة والاشتراك والخطة وعضوية المالك وتخزينها الأساسي.',
            );
          const used = await collection(w, 'customer_orders').findOne(
            {
              _id: { $ne: orderId },
              subscriptionId: order.subscriptionId,
            },
            { session: w.session },
          );
          if (used)
            fail(
              'CUSTOMER_SUBSCRIPTION_ALREADY_DELIVERED',
              'الاشتراك مرتبط بطلب آخر؛ التجديد يحتاج فترة اشتراك مستقلة.',
            );
          changes = {
            ...changes,
            packageSnapshot: candidate.packageSnapshot,
            status: 'DELIVERED',
            open: false,
            approvedBy: order.approvedBy ?? userId,
            activatedBy: userId,
            deliveredAt: now,
          };
          await this.provisioning?.recordActivationAudits(
            w,
            actor,
            candidate,
            account,
            selectedSubscription._id,
            now,
            tenantActivated,
            membershipActivated,
            subscriptionActivated,
          );
          if (order.clientId) {
            const client = await this.store.company.get(w, 'clients', order.clientId);
            await this.store.company.save(w, client, { ...client.data, stage: 'WON' });
          }
        }
        const result = await this.store.save(w, 'customer_orders', order, changes);
        if (data.action === 'send_final_terms') {
          const finalTerms = result.finalTerms;
          if (!finalTerms)
            fail('CUSTOMER_FINAL_TERMS_REQUIRED', 'تعذر تجهيز الشروط النهائية للإرسال.', 503);
          if (
            !(await collection(w, 'platform_users').findOne(
              { _id: account.userId, email: account.email, verifiedEmail: account.email },
              { session: w.session },
            ))
          )
            fail('CUSTOMER_EMAIL_UNVERIFIED', 'يجب تأكيد بريد العميل أولًا.', 403);
          await this.emailDelivery.queueFinalTerms(w, {
            to: account.email,
            customerName: account.fullName,
            orderId: result._id,
            termsVersion: finalTerms.version,
            termsText: finalTerms.text,
          });
        }
        return { result, orderId, fromVersion: order.version, toVersion: result.version };
      },
    );
    if (data.action === 'send_final_terms' && result.finalTerms) {
      await this.emailDelivery.deliverFinalTerms(orderId, result.finalTerms.version);
    }
    return result;
  }
  private async assertActivationReady(
    w: Work,
    userId: string,
    order: Order,
    account: z.infer<typeof accountSchema>,
  ): Promise<void> {
    if (account.userId === userId)
      fail('CUSTOMER_INDEPENDENT_REVIEW_REQUIRED', 'لا يجوز إدارة أو اعتماد طلبك الشخصي.');
    if (!['SUBMITTED', 'APPROVED'].includes(order.status))
      fail('CUSTOMER_REVIEW_NOT_READY', 'أرسل الطلب أولًا قبل التفعيل.');
    if (!order.managerId) fail('CUSTOMER_MANAGER_REQUIRED', 'عيّن موظفًا مسؤولًا قبل التفعيل.');
    if (!account.profile || canonical(account.profile) !== canonical(order.profile))
      fail('CUSTOMER_PROFILE_CHANGED', 'تغير ملف المنشأة؛ أعد المراجعة.');
    const assignedEmployee = await this.store.company.get(w, 'employees', order.managerId);
    if (assignedEmployee.data.status !== 'ACTIVE' || !assignedEmployee.data.userId)
      fail('CUSTOMER_MANAGER_UNAVAILABLE', 'الموظف المسؤول لم يعد نشطًا؛ عيّن موظفًا آخر.');
    const assignedManager = await this.store.company.context(
      w.db,
      assignedEmployee.data.userId,
      w.session,
    );
    if (!assignedManager.permissions.includes('customers.manage'))
      fail('CUSTOMER_MANAGER_UNAVAILABLE', 'الموظف المسؤول لا يملك صلاحية إدارة العملاء.');
  }
  async events(userId: string, input: unknown) {
    const data = parse(
      z.object({ page: z.coerce.number().int().min(1).max(100000).default(1) }).strict(),
      input,
    );
    return this.readCustomerOrders(userId, async (w) => {
      const all = w.actor.permissions.includes('customers.manage_all');
      const ids = all
        ? null
        : await collection(w, 'customer_orders')
            .find(this.store.scope(w), { session: w.session, projection: { _id: 1 } })
            .toArray();
      const filter = ids ? { orderId: { $in: ids.map((x) => x._id) } } : {};
      const total = await collection(w, 'customer_events').countDocuments(filter, {
        session: w.session,
      });
      const items = await collection(w, 'customer_events')
        .find(filter, { session: w.session })
        .sort({ at: -1, _id: 1 })
        .skip((data.page - 1) * 50)
        .limit(50)
        .toArray();
      return { items, total, page: data.page, limit: 50 };
    });
  }
}
