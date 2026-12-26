import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  documentTimestamps,
  platformPlanSchema,
} from '../src/platform-mongo/platform-mongo.models';
import { DEFAULT_TENANT_ROLES } from '../src/tenant/tenant-authorization.constants';
import { defaultCatalog, type Account, type Order } from '../src/customer-journey/journey.model';
import { JourneyProvisioning } from '../src/customer-journey/journey.provisioning';
import type { OperationsError } from '../src/internal-operations/operations.errors';
import { TenantStorageNotConfiguredError } from '../src/tenant/tenant-storage.errors';
import type { TenantStorageProvisioningService } from '../src/tenant/tenant-storage-provisioning.service';

function makeDb(planKey = 'MAIN') {
  const planId = randomUUID();
  const plan = platformPlanSchema.parse({
    _id: planId,
    ...documentTimestamps(),
    schemaVersion: 1,
    key: planKey,
    name: 'Synthetic plan',
    description: null,
    status: 'ACTIVE',
    statusChangedAt: new Date(),
  });
  const codes = [...new Set(DEFAULT_TENANT_ROLES.flatMap((role) => role.permissionCodes))];
  const tables: Record<string, Record<string, unknown>[]> = {
    platform_plans: [plan],
    tenant_permissions: codes.map((code) => ({ _id: randomUUID(), code })),
  };
  const matches = (row: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([key, value]) => {
      if (
        typeof value === 'object' &&
        value !== null &&
        '$in' in value &&
        Array.isArray((value as { $in: unknown[] }).$in)
      )
        return (value as { $in: unknown[] }).$in.includes(row[key]);
      return row[key] === value;
    });
  const db = {
    collection(name: string) {
      const rows = (tables[name] ??= []);
      return {
        findOne: async (filter: Record<string, unknown>) =>
          rows.find((row) => matches(row, filter)) ?? null,
        find: (filter: Record<string, unknown>) => ({
          toArray: async () => rows.filter((row) => matches(row, filter)),
        }),
        insertOne: async (row: Record<string, unknown>) => {
          rows.push(row);
          return { acknowledged: true };
        },
        insertMany: async (documents: Record<string, unknown>[]) => {
          rows.push(...documents);
          return { acknowledged: true };
        },
      };
    },
  };
  return { db, planId, tables };
}

describe('automatic clinic setup from a customer order', () => {
  it('creates a suspended clinic, invited owner, and suspended subscription without billing', async () => {
    const { db, planId, tables } = makeDb();
    const storage = { provision: vi.fn(async () => ({ status: 'READY' })) };
    const provisioning = new JourneyProvisioning(
      storage as unknown as TenantStorageProvisioningService,
    );
    const packageSnapshot = defaultCatalog().draft.packages.find((item) => item.code === 'Main')!;
    const account = {
      _id: randomUUID(),
      userId: randomUUID(),
      email: 'customer@example.test',
      fullName: 'Synthetic customer',
      profile: {
        legalName: 'Synthetic Clinic LLC',
        displayName: 'Synthetic Clinic',
        registrationNumber: 'TEST-REG',
        taxNumber: 'TEST-VAT',
        city: 'Riyadh',
        address: 'Synthetic clinic address',
        contactName: 'Test owner',
        phoneE164: '+966500000001',
      },
      version: 1,
      phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
      createdAt: new Date(),
      updatedAt: new Date(),
    } satisfies Account;
    const order = {
      _id: randomUUID(),
      customerId: account._id,
      version: 1,
      preliminary: true,
      purpose: 'NEW',
      packageCode: 'Main',
      packageSnapshot,
      requirements: [],
      termsVersion: 1,
      termsText: 'Synthetic preliminary terms for testing only.',
      finalTerms: null,
      profile: { ...account.profile!, legalName: 'Outdated legal name' },
      status: 'DRAFT',
      open: true,
      managerId: null,
      clientId: null,
      tenantId: null,
      subscriptionId: null,
      parentOrderId: null,
      reason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      approvedBy: null,
      activatedBy: null,
      deliveredAt: null,
    } satisfies Order;
    const tx = { db, session: {} };
    const actor = {
      userId: randomUUID(),
      sessionId: randomUUID(),
      tokenVersion: 0,
      platformRoleIds: [],
    };

    const pending = await provisioning.createPendingClinic(tx as never, order, account, actor);
    const tenant = tables.tenants[0];
    const subscription = tables.subscriptions[0];
    const membership = tables.tenant_memberships[0];
    const ownerRole = tables.tenant_roles.find((role) => role.code === 'OWNER');

    expect(pending).toMatchObject({
      tenantId: tenant._id,
      subscriptionId: subscription._id,
      packageSnapshot: { planId },
    });
    expect(tenant).toMatchObject({ legalName: account.profile!.legalName, status: 'SUSPENDED' });
    expect(subscription).toMatchObject({
      tenantId: tenant._id,
      planId,
      status: 'SUSPENDED',
      endsAt: null,
    });
    expect(membership).toMatchObject({
      tenantId: tenant._id,
      platformUserId: account.userId,
      status: 'INVITED',
    });
    expect(tables.tenant_membership_roles[0]).toMatchObject({
      tenantId: tenant._id,
      membershipId: membership._id,
      tenantRoleId: ownerRole?._id,
    });
    expect(tables.facilities).toEqual([
      expect.objectContaining({ tenantId: tenant._id, name: 'Synthetic Clinic', status: 'ACTIVE' }),
    ]);
    expect(tables.facility_scheduling_policies).toEqual([
      expect.objectContaining({ tenantId: tenant._id, timeZone: 'Asia/Riyadh', status: 'ACTIVE' }),
    ]);
    expect(tables.customer_invoices).toBeUndefined();
    expect(storage.provision).not.toHaveBeenCalled();

    const requestId = randomUUID();
    await provisioning.provisionStorage(String(tenant._id), actor, requestId);
    expect(storage.provision).toHaveBeenCalledWith(String(tenant._id), actor, { requestId });
  });

  it('reports missing storage configuration separately from a retryable storage failure', async () => {
    const storage = {
      provision: vi.fn().mockRejectedValue(new TenantStorageNotConfiguredError()),
    };
    const provisioning = new JourneyProvisioning(
      storage as unknown as TenantStorageProvisioningService,
    );

    await expect(
      provisioning.provisionStorage(randomUUID(), {
        userId: randomUUID(),
        sessionId: randomUUID(),
        tokenVersion: 0,
        platformRoleIds: [],
      }),
    ).rejects.toMatchObject<Partial<OperationsError>>({
      code: 'CUSTOMER_STORAGE_NOT_CONFIGURED',
      status: 503,
    });
  });
});
