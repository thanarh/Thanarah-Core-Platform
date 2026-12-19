import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { BranchStatus, FacilityStatus } from '../src/common/domain-enums';
import { ZodValidationPipe } from '../src/common/pipes/zod-validation.pipe';
import { ClinicInventoryController } from '../src/health-os/clinic-inventory.controller';
import {
  purchaseOrderCancelSchema,
  purchaseOrderReviewSchema,
  purchaseOrderVersionSchema,
} from '../src/health-os/clinic-inventory.dto';
import {
  ClinicInventoryConflictError,
  ClinicInventoryInputError,
  ClinicInventoryNotFoundError,
  ClinicInventoryScopeForbiddenError,
} from '../src/health-os/clinic-inventory.errors';
import { ClinicInventoryService } from '../src/tenant/clinic-inventory.service';
import {
  InMemoryClinicInventoryStorage,
  UnconfiguredClinicInventoryStorage,
} from '../src/tenant/clinic-inventory.storage';
import {
  DEFAULT_TENANT_ROLES,
  TENANT_PERMISSION_CODES,
} from '../src/tenant/tenant-authorization.constants';
import type { TrustedTenantContext } from '../src/tenant/tenant-context.contract';
import { TenantStorageNotConfiguredError } from '../src/tenant/tenant-storage.errors';
import type { TenantStorageRoute } from '../src/tenant/tenant-storage.contract';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';
const FACILITY_1 = '33333333-3333-4333-8333-333333333333';
const BRANCH_1 = '44444444-4444-4444-8444-444444444444';
const BRANCH_2 = '55555555-5555-4555-8555-555555555555';
const USER_A = '66666666-6666-4666-8666-666666666666';
const USER_B = '77777777-7777-4777-8777-777777777777';
const MEMBERSHIP_A = '88888888-8888-4888-8888-888888888888';
const MEMBERSHIP_B = '99999999-9999-4999-8999-999999999999';

function contextFor(tenantId: string, userId: string, membershipId: string): TrustedTenantContext {
  return {
    tenantId,
    platformUserId: userId,
    membershipId,
  };
}

function createHarness(options?: {
  scope?: {
    facilities: Array<{ id: string; name: string }>;
    branches: Array<{ id: string; name: string; facilityId: string; facilityName: string }>;
  } | null;
}) {
  const storage = new InMemoryClinicInventoryStorage();
  const route: TenantStorageRoute = {
    tenantId: TENANT_A,
    placements: [{ targetId: 'target-1', alias: 'primary', role: 'PRIMARY' }],
  };
  const storageResolver = {
    resolve: async (ctx: TrustedTenantContext): Promise<TenantStorageRoute> => ({
      ...route,
      tenantId: ctx.tenantId,
    }),
  };
  const staffScopes = {
    resolveMembershipScope: async () => (options?.scope === undefined ? null : options.scope),
  };
  const facilities = {
    list: async () => ({
      items: [{ id: FACILITY_1, name: 'Main Clinic', status: FacilityStatus.ACTIVE }],
    }),
    findById: async (_ctx: TrustedTenantContext, id: string) => {
      if (id !== FACILITY_1) throw new ClinicInventoryNotFoundError();
      return { id: FACILITY_1, name: 'Main Clinic', status: FacilityStatus.ACTIVE };
    },
  };
  const branches = {
    list: async () => ({
      items: [
        { id: BRANCH_1, facilityId: FACILITY_1, name: 'Riyadh North', status: BranchStatus.ACTIVE },
        { id: BRANCH_2, facilityId: FACILITY_1, name: 'Riyadh South', status: BranchStatus.ACTIVE },
      ],
    }),
    findById: async (_ctx: TrustedTenantContext, facilityId: string, branchId: string) => {
      const match = [
        { id: BRANCH_1, facilityId: FACILITY_1, name: 'Riyadh North', status: BranchStatus.ACTIVE },
        { id: BRANCH_2, facilityId: FACILITY_1, name: 'Riyadh South', status: BranchStatus.ACTIVE },
      ].find((row) => row.facilityId === facilityId && row.id === branchId);
      if (!match) throw new ClinicInventoryNotFoundError();
      return match;
    },
  };
  const service = new ClinicInventoryService(
    storage,
    storageResolver as never,
    staffScopes as never,
    facilities as never,
    branches as never,
  );
  return { service, storage };
}

function rolePermissions(code: string): ReadonlyArray<string> {
  return DEFAULT_TENANT_ROLES.find((role) => role.code === code)?.permissionCodes ?? [];
}

describe('clinic inventory and procurement permissions', () => {
  it('enforces the approved separation across Owner, Admin, Pharmacist, Finance, and Doctor', () => {
    const owner = rolePermissions('OWNER');
    const admin = rolePermissions('ADMIN');
    const pharmacist = rolePermissions('PHARMACIST');
    const financePreparer = rolePermissions('FINANCE_PREPARER');
    const financeApprover = rolePermissions('FINANCE_APPROVER');
    const doctor = rolePermissions('DOCTOR');

    for (const code of [
      'tenant.inventory.availability.read',
      'tenant.inventory.read',
      'tenant.inventory.catalog.read',
      'tenant.inventory.manage',
      'tenant.inventory.issue',
      'tenant.inventory.return',
      'tenant.inventory.adjust',
      'tenant.inventory.transfer',
      'tenant.inventory.receive',
      'tenant.suppliers.read',
      'tenant.suppliers.manage',
      'tenant.procurement.read',
      'tenant.procurement.create',
      'tenant.procurement.review',
      'tenant.procurement.ready',
      'tenant.procurement.receive',
      'tenant.procurement.cancel',
    ]) {
      expect(TENANT_PERMISSION_CODES).toContain(code);
      expect(owner).toContain(code);
    }

    // ADMIN manages suppliers and purchase orders (create/submit/ready/cancel) but cannot review or mutate stock
    expect(admin).toContain('tenant.suppliers.manage');
    expect(admin).toContain('tenant.procurement.create');
    expect(admin).toContain('tenant.procurement.ready');
    expect(admin).toContain('tenant.procurement.cancel');
    expect(admin).toContain('tenant.inventory.catalog.read');
    expect(admin).not.toContain('tenant.procurement.review');
    expect(admin).not.toContain('tenant.inventory.manage');
    expect(admin).not.toContain('tenant.inventory.issue');
    expect(admin).not.toContain('tenant.procurement.receive');

    // PHARMACIST manages inventory, movements, transfers, and receipt; cannot review/create POs or manage suppliers
    expect(pharmacist).toContain('tenant.inventory.read');
    expect(pharmacist).toContain('tenant.inventory.manage');
    expect(pharmacist).toContain('tenant.inventory.issue');
    expect(pharmacist).toContain('tenant.inventory.return');
    expect(pharmacist).toContain('tenant.inventory.adjust');
    expect(pharmacist).toContain('tenant.inventory.transfer');
    expect(pharmacist).toContain('tenant.inventory.receive');
    expect(pharmacist).toContain('tenant.procurement.read');
    expect(pharmacist).toContain('tenant.procurement.receive');
    expect(pharmacist).not.toContain('tenant.procurement.create');
    expect(pharmacist).not.toContain('tenant.procurement.review');
    expect(pharmacist).not.toContain('tenant.suppliers.manage');

    // Finance roles read purchase orders and costs only
    for (const financeRole of [financePreparer, financeApprover]) {
      expect(financeRole).toContain('tenant.procurement.read');
      expect(financeRole).not.toContain('tenant.procurement.review');
      expect(financeRole).not.toContain('tenant.procurement.create');
      expect(financeRole).not.toContain('tenant.inventory.manage');
    }

    // DOCTOR sees availability only, without batch or cost access
    expect(doctor).toContain('tenant.inventory.availability.read');
    expect(doctor).not.toContain('tenant.inventory.read');
    expect(doctor).not.toContain('tenant.inventory.manage');
    expect(doctor).not.toContain('tenant.procurement.read');
  });
});

describe('ClinicInventoryService', () => {
  it('validates medication lot/expiry rules, calendar dates, and hides batches/costs from doctor availability', async () => {
    const { service } = createHarness();
    const ctx = contextFor(TENANT_A, USER_A, MEMBERSHIP_A);

    const med = await service.createItem(ctx, {
      sku: 'MED-500',
      name: 'Paracetamol 500mg',
      kind: 'MEDICATION',
      unitOfMeasure: 'box',
    });
    const supply = await service.createItem(ctx, {
      sku: 'SUP-001',
      name: 'Sterile Gloves',
      kind: 'GENERAL_SUPPLY',
      unitOfMeasure: 'pack',
    });

    // Medication without batch or with impossible calendar date is rejected
    await expect(
      service.createBatch(ctx, {
        facilityId: FACILITY_1,
        branchId: BRANCH_1,
        itemId: med.id,
        quantityOnHand: 0,
        reorderLevel: 5,
        unitCostSar: 12.5,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryInputError);

    await expect(
      service.createBatch(ctx, {
        facilityId: FACILITY_1,
        branchId: BRANCH_1,
        itemId: med.id,
        batchNumber: 'LOT-BAD',
        expiryDate: '2028-02-30',
        quantityOnHand: 0,
        reorderLevel: 5,
        unitCostSar: 12.5,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryInputError);

    // General supply allows optional batch/expiry
    const supplyBatch = await service.createBatch(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
      itemId: supply.id,
      quantityOnHand: 0,
      reorderLevel: 10,
      unitCostSar: 25,
    });
    await service.recordMovement(ctx, {
      batchId: supplyBatch.id,
      kind: 'ADJUSTMENT',
      adjustmentDirection: 'INCREASE',
      quantity: 30,
      reason: 'Opening count verification',
      expectedVersion: supplyBatch.version,
    });

    const availability = await service.listAvailability(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
    });
    expect(availability.items).toHaveLength(2);
    const gloves = availability.items.find((row) => row.itemId === supply.id);
    expect(gloves).toEqual({
      itemId: supply.id,
      name: 'Sterile Gloves',
      kind: 'GENERAL_SUPPLY',
      unitOfMeasure: 'pack',
      quantityAvailable: 30,
      availability: 'AVAILABLE',
    });
    expect(gloves).not.toHaveProperty('unitCostSar');
    expect(gloves).not.toHaveProperty('batchNumber');
    expect(gloves).not.toHaveProperty('expiryDate');
  });

  it('enforces tenant isolation and branch scope restrictions', async () => {
    const { service } = createHarness({
      scope: {
        facilities: [],
        branches: [
          {
            id: BRANCH_1,
            name: 'Riyadh North',
            facilityId: FACILITY_1,
            facilityName: 'Main Clinic',
          },
        ],
      },
    });
    const ctxA = contextFor(TENANT_A, USER_A, MEMBERSHIP_A);
    const ctxB = contextFor(TENANT_B, USER_B, MEMBERSHIP_B);

    const locations = await service.listLocations(ctxA);
    expect(locations.items).toEqual([
      {
        facilityId: FACILITY_1,
        facilityName: 'Main Clinic',
        branchId: BRANCH_1,
        branchName: 'Riyadh North',
      },
    ]);

    // Branch 2 is forbidden for staff scoped to Branch 1
    await expect(
      service.listInventory(ctxA, { facilityId: FACILITY_1, branchId: BRANCH_2 }),
    ).rejects.toBeInstanceOf(ClinicInventoryScopeForbiddenError);

    // Facility-level (branchId: null) is also forbidden when staff only has branch scope
    await expect(
      service.listInventory(ctxA, { facilityId: FACILITY_1, branchId: null }),
    ).rejects.toBeInstanceOf(ClinicInventoryScopeForbiddenError);

    // Tenant A's item and supplier are invisible to Tenant B
    const itemA = await service.createItem(ctxA, {
      sku: 'ISO-1',
      name: 'Alcohol Swabs',
      kind: 'GENERAL_SUPPLY',
      unitOfMeasure: 'box',
    });
    const supplierA = await service.createSupplier(ctxA, { name: 'Al-Riyadh Medical' });

    const inventoryB = await service.listInventory(ctxB, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
    });
    expect(inventoryB.catalog).toEqual([]);
    const suppliersB = await service.listSuppliers(ctxB);
    expect(suppliersB).toEqual([]);

    await expect(
      service.setItemStatus(ctxB, itemA.id, { active: false, expectedVersion: itemA.version }),
    ).rejects.toBeInstanceOf(ClinicInventoryNotFoundError);
    await expect(
      service.setSupplierStatus(ctxB, supplierA.id, {
        active: false,
        expectedVersion: supplierA.version,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryNotFoundError);
  });

  it('runs the purchase-order lifecycle, partial/full receipt, stock movements, and inter-branch transfer', async () => {
    const { service } = createHarness();
    const ctx = contextFor(TENANT_A, USER_A, MEMBERSHIP_A);

    const med = await service.createItem(ctx, {
      sku: 'AMOX-500',
      name: 'Amoxicillin 500mg',
      kind: 'MEDICATION',
      unitOfMeasure: 'box',
    });
    const supplier = await service.createSupplier(ctx, { name: 'Saudi Pharma Supply' });

    const draft = await service.createPurchaseOrder(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
      supplierId: supplier.id,
      lines: [{ itemId: med.id, quantity: 20, unitCostSar: 15.5 }],
    });
    expect(draft.status).toBe('DRAFT');
    expect(draft.totalCostSar).toBe(310);

    // Cannot approve directly from DRAFT
    await expect(
      service.transitionPurchaseOrder(ctx, draft.id, {
        action: 'APPROVE',
        expectedVersion: draft.version,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryConflictError);

    const submitted = await service.transitionPurchaseOrder(ctx, draft.id, {
      action: 'SUBMIT',
      expectedVersion: draft.version,
    });
    // Reject requires a reason
    await expect(
      service.transitionPurchaseOrder(ctx, submitted.id, {
        action: 'REJECT',
        expectedVersion: submitted.version,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryInputError);

    const approved = await service.transitionPurchaseOrder(ctx, submitted.id, {
      action: 'APPROVE',
      expectedVersion: submitted.version,
    });
    const ready = await service.transitionPurchaseOrder(ctx, approved.id, {
      action: 'READY_TO_PURCHASE',
      expectedVersion: approved.version,
    });

    // Cannot cancel once READY_TO_PURCHASE
    await expect(
      service.transitionPurchaseOrder(ctx, ready.id, {
        action: 'CANCEL',
        expectedVersion: ready.version,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryConflictError);

    const lineId = ready.lines[0].id;
    const partial = await service.receivePurchaseOrder(ctx, ready.id, {
      expectedVersion: ready.version,
      lines: [{ lineId, quantity: 12, batchNumber: 'LOT-2028-A', expiryDate: '2028-06-30' }],
    });
    expect(partial.status).toBe('PARTIALLY_RECEIVED');

    // Over-receiving is rejected
    await expect(
      service.receivePurchaseOrder(ctx, partial.id, {
        expectedVersion: partial.version,
        lines: [{ lineId, quantity: 9, batchNumber: 'LOT-2028-A', expiryDate: '2028-06-30' }],
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryConflictError);

    // Remaining receipt merges into the same lot
    const completed = await service.receivePurchaseOrder(ctx, partial.id, {
      expectedVersion: partial.version,
      lines: [{ lineId, quantity: 8, batchNumber: 'LOT-2028-A', expiryDate: '2028-06-30' }],
    });
    expect(completed.status).toBe('RECEIVED');

    const branch1Before = await service.listInventory(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
    });
    expect(branch1Before.items).toHaveLength(1);
    const batch = branch1Before.items[0];
    expect(batch.quantityOnHand).toBe(20);

    // Issue 5 units, verify optimistic concurrency rejects stale version
    const afterIssue = await service.recordMovement(ctx, {
      batchId: batch.id,
      kind: 'ISSUE',
      quantity: 5,
      reason: 'Dispensed for clinic visit',
      expectedVersion: batch.version,
    });
    expect(afterIssue.quantityOnHand).toBe(15);

    await expect(
      service.recordMovement(ctx, {
        batchId: batch.id,
        kind: 'ISSUE',
        quantity: 1,
        reason: 'Stale version attempt',
        expectedVersion: batch.version,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryConflictError);

    // Direction on non-adjustment is rejected
    await expect(
      service.recordMovement(ctx, {
        batchId: batch.id,
        kind: 'ISSUE',
        adjustmentDirection: 'DECREASE',
        quantity: 1,
        reason: 'Invalid direction',
        expectedVersion: afterIssue.version,
      }),
    ).rejects.toBeInstanceOf(ClinicInventoryInputError);

    // Transfer 6 units from Branch 1 to Branch 2
    const transfer = await service.createTransfer(ctx, {
      sourceFacilityId: FACILITY_1,
      sourceBranchId: BRANCH_1,
      destinationFacilityId: FACILITY_1,
      destinationBranchId: BRANCH_2,
      lines: [{ batchId: batch.id, quantity: 6 }],
      reason: 'Rebalance stock to south branch',
    });
    const inTransit = await service.transitionTransfer(ctx, transfer.id, {
      action: 'DISPATCH',
      expectedVersion: transfer.version,
    });
    expect(inTransit.status).toBe('IN_TRANSIT');

    const received = await service.transitionTransfer(ctx, inTransit.id, {
      action: 'RECEIVE',
      expectedVersion: inTransit.version,
    });
    expect(received.status).toBe('RECEIVED');

    const branch1After = await service.listInventory(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
    });
    const branch2After = await service.listInventory(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_2,
    });
    expect(branch1After.overview.totalUnits).toBe(9);
    expect(branch2After.overview.totalUnits).toBe(6);
    expect(branch2After.items[0].unitCostSar).toBe(15.5);
    expect(branch1After.movements.some((m) => m.kind === 'TRANSFER_OUT' && m.quantity === -6)).toBe(
      true,
    );
    expect(branch2After.movements.some((m) => m.kind === 'TRANSFER_IN' && m.quantity === 6)).toBe(
      true,
    );
  });

  it('validates purchase-order controller DTO contracts and blocks non-review actions on /review', async () => {
    const { service } = createHarness();
    const controller = new ClinicInventoryController(service);
    const ctx = contextFor(TENANT_A, USER_A, MEMBERSHIP_A);

    const med = await service.createItem(ctx, {
      sku: 'CTRL-1',
      name: 'Ibuprofen 400mg',
      kind: 'MEDICATION',
      unitOfMeasure: 'box',
    });
    const supplier = await service.createSupplier(ctx, { name: 'Central Med Depot' });
    const draft = await service.createPurchaseOrder(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
      supplierId: supplier.id,
      lines: [{ itemId: med.id, quantity: 10, unitCostSar: 8 }],
    });

    const versionPipe = new ZodValidationPipe(purchaseOrderVersionSchema);
    const reviewPipe = new ZodValidationPipe(purchaseOrderReviewSchema);
    const cancelPipe = new ZodValidationPipe(purchaseOrderCancelSchema);

    // UI payload for /submit omits action and must pass validation
    const submitBody = versionPipe.transform({ expectedVersion: draft.version }) as Record<
      string,
      unknown
    >;
    const submitted = await controller.submitPurchaseOrder(ctx, draft.id, submitBody);
    expect(submitted.status).toBe('SUBMITTED');

    // /review must reject SUBMIT, READY_TO_PURCHASE, and CANCEL
    for (const forbiddenAction of ['SUBMIT', 'READY_TO_PURCHASE', 'CANCEL']) {
      expect(() =>
        reviewPipe.transform({ action: forbiddenAction, expectedVersion: submitted.version }),
      ).toThrow(BadRequestException);
    }

    // /review accepts APPROVE
    const approveBody = reviewPipe.transform({
      action: 'APPROVE',
      expectedVersion: submitted.version,
    }) as Record<string, unknown>;
    const approved = await controller.reviewPurchaseOrder(ctx, submitted.id, approveBody);
    expect(approved.status).toBe('APPROVED');

    // UI payload for /ready omits action and must pass validation
    const readyBody = versionPipe.transform({ expectedVersion: approved.version }) as Record<
      string,
      unknown
    >;
    const ready = await controller.markPurchaseOrderReady(ctx, approved.id, readyBody);
    expect(ready.status).toBe('READY_TO_PURCHASE');

    // UI payload for /cancel omits action and accepts optional reason
    const secondDraft = await service.createPurchaseOrder(ctx, {
      facilityId: FACILITY_1,
      branchId: BRANCH_1,
      supplierId: supplier.id,
      lines: [{ itemId: med.id, quantity: 5, unitCostSar: 8 }],
    });
    const cancelBody = cancelPipe.transform({
      expectedVersion: secondDraft.version,
      reason: 'Duplicate request',
    }) as Record<string, unknown>;
    const cancelled = await controller.cancelPurchaseOrder(ctx, secondDraft.id, cancelBody);
    expect(cancelled.status).toBe('CANCELLED');
  });

  it('fails closed when inventory storage is unconfigured', async () => {
    const unconfigured = new UnconfiguredClinicInventoryStorage();
    await expect(unconfigured.listItems()).rejects.toBeInstanceOf(TenantStorageNotConfiguredError);
  });
});
