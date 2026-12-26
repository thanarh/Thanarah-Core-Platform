import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { PlatformAuditEventType } from '../common/domain-enums';
import { fail } from '../internal-operations/operations.errors';
import { DEFAULT_TENANT_ROLES } from '../tenant/tenant-authorization.constants';
import {
  TenantStorageProvisioningService,
  type TenantStorageProvisioningResult,
} from '../tenant/tenant-storage-provisioning.service';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
} from '../tenant/tenant-storage.errors';
import {
  documentTimestamps,
  newStableId,
  platformAuditLogSchema,
  platformPlanSchema,
  stableAssignmentId,
  subscriptionSchema,
  tenantMembershipRoleSchema,
  tenantMembershipSchema,
  tenantSchema,
  tenantRolePermissionSchema,
  tenantRoleSchema,
  type PlatformAuditLogDocument,
} from '../platform-mongo/platform-mongo.models';
import { ensureDefaultClinicFacility } from '../platform-mongo/default-clinic-facility';
import { collection, stored, type JourneyTx } from './journey.store';
import type { Account, Order } from './journey.model';

@Injectable()
export class JourneyProvisioning {
  private readonly logger = new Logger(JourneyProvisioning.name);

  constructor(private readonly storage: TenantStorageProvisioningService) {}

  async createPendingClinic(
    tx: JourneyTx,
    order: Order,
    account: Account,
    actor: AuthenticatedPlatformUser,
  ): Promise<Pick<Order, 'tenantId' | 'subscriptionId' | 'packageSnapshot'>> {
    if (order.tenantId && order.subscriptionId) {
      return {
        tenantId: order.tenantId,
        subscriptionId: order.subscriptionId,
        packageSnapshot: order.packageSnapshot,
      };
    }
    if (!account.profile) fail('CUSTOMER_PROFILE_REQUIRED', 'أكمل ملف المنشأة.');

    const packageSnapshot = {
      ...order.packageSnapshot,
      planId: await this.resolvePlan(tx, order),
    };
    const now = new Date();
    let tenantId = order.tenantId;
    if (order.purpose === 'NEW' && !tenantId) {
      tenantId = newStableId();
      const tenant = tenantSchema.parse({
        _id: tenantId,
        ...documentTimestamps(now),
        schemaVersion: 1,
        slug: `clinic-${tenantId.replaceAll('-', '').slice(0, 16)}`,
        legalName: account.profile.legalName,
        displayName: account.profile.displayName,
        status: 'SUSPENDED',
        statusChangedAt: now,
        suspendedAt: now,
        deactivatedAt: null,
      });
      await collection(tx, 'tenants').insertOne(tenant, { session: tx.session });
      await ensureDefaultClinicFacility(
        tx.db,
        { tenantId, clinicName: tenant.displayName, actorUserId: actor.userId },
        tx.session,
      );
      const membershipId = await this.createInvitedOwner(tx, tenantId, account.userId, now);
      await this.recordAudit(tx, actor, PlatformAuditEventType.TENANT_CREATED, tenantId, null, {
        tenantSlug: tenant.slug,
        status: tenant.status,
        source: 'customer-journey',
        orderId: order._id,
      });
      await this.recordAudit(
        tx,
        actor,
        PlatformAuditEventType.TENANT_MEMBERSHIP_INVITED,
        tenantId,
        account.userId,
        { membershipId, source: 'customer-journey', orderId: order._id },
      );
      await this.recordAudit(
        tx,
        actor,
        PlatformAuditEventType.TENANT_OWNER_ASSIGNED,
        tenantId,
        account.userId,
        { membershipId, roleCode: 'OWNER', source: 'customer-journey', orderId: order._id },
      );
    } else if (order.purpose === 'RENEWAL' && !tenantId) {
      fail('CUSTOMER_RENEWAL_TENANT_REQUIRED', 'تعذر العثور على عيادة الحساب الحالي للتجديد.');
    }

    if (!tenantId) fail('CUSTOMER_TENANT_NOT_READY', 'تعذر تجهيز سجل العيادة.');
    const tenantRaw = await collection(tx, 'tenants').findOne(
      { _id: tenantId },
      { session: tx.session },
    );
    if (!tenantRaw) fail('CUSTOMER_TENANT_NOT_READY', 'تعذر تجهيز سجل العيادة.');
    const tenant = stored(tenantSchema, tenantRaw);
    if (tenant.legalName !== account.profile.legalName)
      fail('CUSTOMER_TENANT_NOT_READY', 'بيانات العيادة لا تطابق ملف الطلب.');

    const planRaw = await collection(tx, 'platform_plans').findOne(
      { _id: packageSnapshot.planId, status: 'ACTIVE' },
      { session: tx.session },
    );
    if (!planRaw || stored(platformPlanSchema, planRaw).status !== 'ACTIVE')
      fail('CUSTOMER_PACKAGE_PLAN_REQUIRED', 'الخطة المرتبطة بالباقة غير نشطة.');

    const subscriptionId = order.subscriptionId ?? newStableId();
    if (!order.subscriptionId) {
      const subscription = subscriptionSchema.parse({
        _id: subscriptionId,
        ...documentTimestamps(now),
        schemaVersion: 1,
        tenantId,
        planId: packageSnapshot.planId,
        status: 'SUSPENDED',
        startsAt: now,
        endsAt: null,
        cancelledAt: null,
      });
      await collection(tx, 'subscriptions').insertOne(subscription, { session: tx.session });
      await this.recordAudit(
        tx,
        actor,
        PlatformAuditEventType.SUBSCRIPTION_CREATED,
        tenantId,
        account.userId,
        { subscriptionId, planId: packageSnapshot.planId, status: 'SUSPENDED', orderId: order._id },
      );
    }

    return { tenantId, subscriptionId, packageSnapshot };
  }

  async provisionStorage(
    tenantId: string,
    actor: AuthenticatedPlatformUser,
    requestId?: string,
  ): Promise<void> {
    let result: TenantStorageProvisioningResult;
    try {
      result = await this.storage.provision(tenantId, actor, {
        requestId: requestId ?? `customer-order:${tenantId}`,
      });
    } catch (error) {
      const diagnostic = storageFailureDiagnostic(error);
      this.logger.error(
        {
          requestId: requestId ?? 'unknown',
          failureStage: 'customer_clinic_storage',
          ...diagnostic,
        },
        'Customer clinic storage provisioning failed',
      );
      if (error instanceof TenantStorageNotConfiguredError) {
        fail(
          'CUSTOMER_STORAGE_NOT_CONFIGURED',
          'تخزين MongoDB غير مهيأ لهذه البيئة؛ راجع إعدادات التخزين ثم أعد المحاولة.',
          503,
        );
      }
      if (error instanceof HttpException && error.getStatus() === 409) {
        fail(
          'CUSTOMER_STORAGE_REVIEW_REQUIRED',
          'إعدادات تخزين العيادة تحتاج مراجعة مسؤول المنصة قبل المتابعة.',
          409,
        );
      }
      fail('CUSTOMER_STORAGE_PROVISIONING_FAILED', 'تعذر تجهيز تخزين العيادة؛ أعد المحاولة.', 503);
    }
    if (result.status !== 'READY') {
      this.logger.warn(
        {
          requestId: requestId ?? 'unknown',
          failureStage: 'customer_clinic_storage',
          storageStatus: result.status,
        },
        'Customer clinic storage was not ready after provisioning',
      );
      fail('CUSTOMER_STORAGE_PROVISIONING_FAILED', 'تعذر تجهيز تخزين العيادة؛ أعد المحاولة.', 503);
    }
  }

  async resolvePlan(tx: JourneyTx, order: Order): Promise<string> {
    if (order.packageSnapshot.planId) {
      const linked = await collection(tx, 'platform_plans').findOne(
        { _id: order.packageSnapshot.planId, status: 'ACTIVE' },
        { session: tx.session },
      );
      if (!linked) fail('CUSTOMER_PACKAGE_PLAN_REQUIRED', 'الخطة المرتبطة بالباقة غير نشطة.');
      return stored(platformPlanSchema, linked)._id;
    }
    const raw = await collection(tx, 'platform_plans').findOne(
      { key: order.packageCode.toUpperCase(), status: 'ACTIVE' },
      { session: tx.session, collation: { locale: 'en', strength: 2 } },
    );
    if (!raw)
      fail('CUSTOMER_PACKAGE_PLAN_REQUIRED', 'اربط الباقة بخطة منصة نشطة قبل إرسال الطلب.', 409);
    return stored(platformPlanSchema, raw)._id;
  }

  private async createInvitedOwner(
    tx: JourneyTx,
    tenantId: string,
    userId: string,
    now: Date,
  ): Promise<string> {
    const definitions = DEFAULT_TENANT_ROLES;
    const codes = [...new Set(definitions.flatMap((role) => role.permissionCodes))];
    const permissions = await collection(tx, 'tenant_permissions')
      .find({ code: { $in: codes } }, { session: tx.session })
      .toArray();
    const permissionByCode = new Map(
      permissions.map((permission) => [permission.code, permission]),
    );
    if (permissionByCode.size !== codes.length)
      fail('CUSTOMER_TENANT_ROLES_UNAVAILABLE', 'تعذر تهيئة صلاحيات العيادة.', 503);

    const roles = definitions.map((definition) =>
      tenantRoleSchema.parse({
        _id: newStableId(),
        ...documentTimestamps(now),
        schemaVersion: 1,
        tenantId,
        code: definition.code,
        name: definition.name,
        description: definition.description,
        isSystemRole: true,
      }),
    );
    const owner = roles.find((role) => role.code === 'OWNER');
    if (!owner) fail('CUSTOMER_TENANT_ROLES_UNAVAILABLE', 'تعذر إنشاء دور مالك العيادة.', 503);

    await collection(tx, 'tenant_roles').insertMany(roles, { session: tx.session });
    const rolePermissions = definitions.flatMap((definition) => {
      const role = roles.find((candidate) => candidate.code === definition.code)!;
      return definition.permissionCodes.map((code) => {
        const permission = permissionByCode.get(code);
        if (!permission)
          fail('CUSTOMER_TENANT_ROLES_UNAVAILABLE', 'تعذر تهيئة صلاحيات العيادة.', 503);
        return tenantRolePermissionSchema.parse({
          _id: stableAssignmentId(role._id, permission._id),
          tenantRoleId: role._id,
          tenantPermissionId: permission._id,
          assignedAt: now,
        });
      });
    });
    if (rolePermissions.length)
      await collection(tx, 'tenant_role_permissions').insertMany(rolePermissions, {
        session: tx.session,
      });

    const membership = tenantMembershipSchema.parse({
      _id: newStableId(),
      ...documentTimestamps(now),
      schemaVersion: 1,
      tenantId,
      platformUserId: userId,
      status: 'INVITED',
      statusChangedAt: now,
      activatedAt: null,
      suspendedAt: null,
      removedAt: null,
    });
    await collection(tx, 'tenant_memberships').insertOne(membership, { session: tx.session });
    const ownerAssignment = tenantMembershipRoleSchema.parse({
      _id: stableAssignmentId(membership._id, owner._id),
      tenantId,
      membershipId: membership._id,
      tenantRoleId: owner._id,
      assignedAt: now,
    });
    await collection(tx, 'tenant_membership_roles').insertOne(ownerAssignment, {
      session: tx.session,
    });
    return membership._id;
  }

  async recordActivationAudits(
    tx: JourneyTx,
    actor: AuthenticatedPlatformUser,
    order: Order,
    account: Account,
    subscriptionId: string,
    now: Date,
    tenantActivated: boolean,
    membershipActivated: boolean,
    subscriptionActivated: boolean,
  ): Promise<void> {
    const tenant = order.tenantId;
    if (!tenant) return;
    if (tenantActivated) {
      await this.recordAudit(
        tx,
        actor,
        PlatformAuditEventType.TENANT_STATUS_CHANGED,
        tenant,
        null,
        { status: 'ACTIVE', source: 'customer-journey', orderId: order._id },
        now,
      );
    }
    if (membershipActivated) {
      const membership = await collection(tx, 'tenant_memberships').findOne(
        { tenantId: tenant, platformUserId: account.userId },
        { session: tx.session, projection: { _id: 1 } },
      );
      if (membership) {
        await this.recordAudit(
          tx,
          actor,
          PlatformAuditEventType.TENANT_MEMBERSHIP_ACTIVATED,
          tenant,
          account.userId,
          { membershipId: membership._id, source: 'customer-journey', orderId: order._id },
          now,
        );
      }
    }
    if (subscriptionActivated)
      await this.recordAudit(
        tx,
        actor,
        PlatformAuditEventType.SUBSCRIPTION_ACTIVATED,
        tenant,
        account.userId,
        { subscriptionId, source: 'customer-journey', orderId: order._id },
        now,
      );
  }

  private async recordAudit(
    tx: JourneyTx,
    actor: AuthenticatedPlatformUser,
    eventType: PlatformAuditEventType,
    tenantId: string,
    subjectUserId: string | null,
    metadata: Record<string, string | number | boolean | null>,
    occurredAt = new Date(),
  ): Promise<void> {
    const record = platformAuditLogSchema.parse({
      _id: newStableId(),
      eventType,
      actorUserId: actor.userId,
      subjectUserId,
      subjectTenantId: tenantId,
      sessionId: actor.sessionId,
      requestId: typeof metadata.orderId === 'string' ? `customer-order:${metadata.orderId}` : null,
      ipAddress: null,
      userAgent: null,
      occurredAt,
      metadata,
    }) as PlatformAuditLogDocument;
    await collection(tx, 'platform_audit_logs').insertOne(record, { session: tx.session });
  }
}

function storageFailureDiagnostic(error: unknown): {
  errorType: string;
  errorCode?: string | number;
  storageStage?: string;
} {
  if (error instanceof TenantStorageUnavailableError && error.diagnostic) {
    return {
      errorType: error.diagnostic.errorType,
      errorCode: error.diagnostic.errorCode,
      storageStage: error.diagnostic.stage,
    };
  }
  const errorType =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,63}$/u.test(error.name)
      ? error.name
      : 'UnknownError';
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (
      typeof response === 'object' &&
      response !== null &&
      'code' in response &&
      typeof response.code === 'string' &&
      /^[A-Z0-9_-]{1,64}$/u.test(response.code)
    ) {
      return { errorType, errorCode: response.code };
    }
  }
  if (error instanceof Error && 'code' in error) {
    const code = (error as Error & { code?: unknown }).code;
    if (
      (typeof code === 'string' && /^[A-Z0-9_-]{1,32}$/u.test(code)) ||
      (typeof code === 'number' && Number.isSafeInteger(code))
    ) {
      return { errorType, errorCode: code };
    }
  }
  return { errorType };
}
