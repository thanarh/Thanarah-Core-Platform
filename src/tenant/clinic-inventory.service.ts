import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BranchStatus, FacilityStatus } from '../common/domain-enums';
import type { TrustedTenantContext } from './tenant-context.contract';
import { TENANT_STORAGE_RESOLVER } from './tenant-storage.resolver';
import type { TenantStorageResolver } from './tenant-storage.contract';
import {
  CLINIC_INVENTORY_STORAGE,
  type ClinicInventoryStorage,
  type InventoryMutationResult,
} from './clinic-inventory.storage';
import type { TenantStaffEffectiveScope } from '../persistence/platform-persistence.ports';
import { TenantStaffScopeService } from './tenant-staff-scope.service';
import { FacilityService } from './facility.service';
import { BranchService } from './branch.service';
import {
  ClinicInventoryConflictError,
  ClinicInventoryInputError,
  ClinicInventoryNotFoundError,
  ClinicInventoryScopeForbiddenError,
} from '../health-os/clinic-inventory.errors';
import type {
  ClinicInventoryBatch,
  ClinicInventoryItem,
  ClinicInventoryMovement,
  ClinicInventoryTransfer,
  ClinicPurchaseOrder,
  ClinicPurchaseOrderHistoryEvent,
  ClinicSupplier,
} from '../health-os/clinic-inventory.model';
import type {
  CreateInventoryTransferInput,
  CreatePurchaseOrderInput,
  InventoryBatchInput,
  InventoryBatchUpdateInput,
  InventoryAvailabilityQuery,
  InventoryItemStatusInput,
  InventoryListQuery,
  InventoryLocationQuery,
  InventoryMovementInput,
  InventoryTransferTransitionInput,
  PurchaseOrderTransitionInput,
  ReceivePurchaseOrderInput,
  SupplierInput,
  SupplierStatusInput,
  UpsertInventoryItemInput,
} from '../health-os/clinic-inventory.dto';

const MAX_LIST = 200;
const EXPIRY_WINDOW_DAYS = 90;

@Injectable()
export class ClinicInventoryService {
  constructor(
    @Inject(CLINIC_INVENTORY_STORAGE) private readonly storage: ClinicInventoryStorage,
    @Inject(TENANT_STORAGE_RESOLVER) private readonly storageResolver: TenantStorageResolver,
    private readonly staffScopes: TenantStaffScopeService,
    private readonly facilities: FacilityService,
    private readonly branches: BranchService,
  ) {}

  async listInventory(context: TrustedTenantContext, query: InventoryListQuery) {
    const location = await this.location(context, query);
    const route = await this.storageResolver.resolve(context);
    const [items, batches, movements, overview] = await Promise.all([
      this.storage.listItems(context, route),
      this.storage.listBatches(context, route, location.facilityId, location.branchId),
      this.storage.listMovements(context, route, location.facilityId, location.branchId, MAX_LIST),
      this.storage.overview(
        context,
        route,
        location.facilityId,
        location.branchId,
        new Date().toISOString(),
      ),
    ]);
    const itemById = new Map(items.map((item) => [item.id, item]));
    const now = Date.now();
    return {
      ...location,
      items: batches
        .map((batch) => ({
          ...batch,
          item: itemById.get(batch.itemId) ?? null,
          alerts: this.alerts(batch, now),
        }))
        .filter((batch) => {
          const item = batch.item;
          return Boolean(
            item &&
            (!query.kind || item.kind === query.kind) &&
            (!query.search ||
              `${item.name} ${item.sku} ${item.genericName ?? ''}`
                .toLowerCase()
                .includes(query.search.toLowerCase())),
          );
        }),
      catalog: items.filter((item) => item.active),
      movements,
      overview,
    };
  }

  async listAvailability(context: TrustedTenantContext, query: InventoryAvailabilityQuery) {
    const location = await this.location(context, query);
    const route = await this.storageResolver.resolve(context);
    const [items, batches] = await Promise.all([
      this.storage.listItems(context, route),
      this.storage.listBatches(context, route, location.facilityId, location.branchId),
    ]);
    const totals = new Map<string, number>();
    for (const batch of batches) {
      totals.set(batch.itemId, (totals.get(batch.itemId) ?? 0) + batch.quantityOnHand);
    }
    return {
      ...location,
      items: items
        .filter(
          (item) =>
            item.active &&
            (!query.search ||
              `${item.name} ${item.sku} ${item.genericName ?? ''}`
                .toLowerCase()
                .includes(query.search.toLowerCase())),
        )
        .map((item) => ({
          itemId: item.id,
          name: item.name,
          kind: item.kind,
          unitOfMeasure: item.unitOfMeasure,
          quantityAvailable: totals.get(item.id) ?? 0,
          availability: (totals.get(item.id) ?? 0) > 0 ? 'AVAILABLE' : 'OUT_OF_STOCK',
        })),
    };
  }

  async listCatalog(context: TrustedTenantContext) {
    const route = await this.storageResolver.resolve(context);
    const items = await this.storage.listItems(context, route);
    return {
      items: items
        .filter((item) => item.active)
        .map(({ id, sku, name, kind, genericName, unitOfMeasure }) => ({
          id,
          sku,
          name,
          kind,
          genericName,
          unitOfMeasure,
        })),
    };
  }

  async listLocations(context: TrustedTenantContext) {
    const scope = await this.staffScopes.resolveMembershipScope(context);
    const allFacilities = await this.facilities.list(context, {
      status: FacilityStatus.ACTIVE,
      limit: 100,
      offset: 0,
    });
    const facilityIds = scope ? new Set(scope.facilities.map(({ id }) => id)) : null;
    const branchScope = scope ? new Set(scope.branches.map(({ id }) => id)) : null;
    const items: Array<{
      facilityId: string;
      facilityName: string;
      branchId: string | null;
      branchName: string | null;
    }> = [];
    for (const facility of allFacilities.items) {
      const facilityAssigned = facilityIds?.has(facility.id) ?? true;
      if (facilityAssigned) {
        items.push({
          facilityId: facility.id,
          facilityName: facility.name,
          branchId: null,
          branchName: null,
        });
      }
      const branches = await this.branches.list(context, facility.id, {
        status: BranchStatus.ACTIVE,
        limit: 100,
        offset: 0,
      });
      for (const branch of branches.items) {
        if (facilityAssigned || branchScope?.has(branch.id)) {
          items.push({
            facilityId: facility.id,
            facilityName: facility.name,
            branchId: branch.id,
            branchName: branch.name,
          });
        }
      }
    }
    return { items };
  }

  async createItem(
    context: TrustedTenantContext,
    input: UpsertInventoryItemInput,
  ): Promise<ClinicInventoryItem> {
    const route = await this.storageResolver.resolve(context);
    const now = new Date().toISOString();
    const item: ClinicInventoryItem = {
      id: randomUUID(),
      tenantId: context.tenantId,
      sku: input.sku,
      name: input.name,
      kind: input.kind,
      genericName: input.genericName?.trim() || null,
      unitOfMeasure: input.unitOfMeasure,
      active: true,
      createdBy: context.platformUserId,
      createdAt: now,
      updatedBy: context.platformUserId,
      updatedAt: now,
      version: 1,
    };
    const saved = await this.storage.saveItem(context, route, item);
    if (!saved) throw new ClinicInventoryConflictError('CLINIC_INVENTORY_SKU_EXISTS');
    return saved;
  }

  async setItemStatus(
    context: TrustedTenantContext,
    itemId: string,
    input: InventoryItemStatusInput,
  ): Promise<ClinicInventoryItem> {
    const route = await this.storageResolver.resolve(context);
    return this.unwrap(
      await this.storage.updateItem(
        context,
        route,
        itemId,
        input.expectedVersion,
        input.active,
        context.platformUserId,
        new Date().toISOString(),
      ),
    );
  }

  async createBatch(
    context: TrustedTenantContext,
    input: InventoryBatchInput,
  ): Promise<ClinicInventoryBatch> {
    const location = await this.location(context, input);
    const route = await this.storageResolver.resolve(context);
    const item = (await this.storage.listItems(context, route)).find(
      (candidate) => candidate.id === input.itemId && candidate.active,
    );
    if (!item) throw new ClinicInventoryNotFoundError();
    this.validateBatchForKind(item.kind, input.batchNumber, input.expiryDate ?? null);
    const now = new Date().toISOString();
    const batch: ClinicInventoryBatch = {
      id: randomUUID(),
      tenantId: context.tenantId,
      itemId: input.itemId,
      facilityId: location.facilityId,
      branchId: location.branchId,
      batchNumber: input.batchNumber?.trim() || null,
      expiryDate: input.expiryDate ?? null,
      quantityOnHand: input.quantityOnHand,
      reorderLevel: input.reorderLevel,
      unitCostSar: input.unitCostSar,
      updatedBy: context.platformUserId,
      updatedAt: now,
      version: 1,
    };
    const saved = await this.storage.saveBatch(context, route, batch);
    if (!saved) throw new ClinicInventoryConflictError('CLINIC_INVENTORY_BATCH_EXISTS');
    return saved;
  }

  async updateBatch(
    context: TrustedTenantContext,
    batchId: string,
    input: InventoryBatchUpdateInput,
  ): Promise<ClinicInventoryBatch> {
    const route = await this.storageResolver.resolve(context);
    const current = await this.storage.findBatch(context, route, batchId);
    if (!current) throw new ClinicInventoryNotFoundError();
    await this.location(context, { facilityId: current.facilityId, branchId: current.branchId });
    const result = await this.storage.updateBatch(context, route, batchId, input.expectedVersion, {
      reorderLevel: input.reorderLevel,
      updatedBy: context.platformUserId,
      updatedAt: new Date().toISOString(),
    });
    return this.unwrap(result);
  }

  async recordMovement(
    context: TrustedTenantContext,
    input: InventoryMovementInput,
  ): Promise<ClinicInventoryBatch> {
    if (
      (input.kind === 'ADJUSTMENT' && !input.adjustmentDirection) ||
      (input.kind !== 'ADJUSTMENT' && input.adjustmentDirection)
    ) {
      throw new ClinicInventoryInputError();
    }
    const route = await this.storageResolver.resolve(context);
    const batch = await this.storage.findBatch(context, route, input.batchId);
    if (!batch) throw new ClinicInventoryNotFoundError();
    await this.location(context, { facilityId: batch.facilityId, branchId: batch.branchId });
    const delta = input.kind === 'ISSUE' ? -input.quantity : input.quantity;
    const actualDelta =
      input.kind === 'ADJUSTMENT' && input.adjustmentDirection === 'DECREASE'
        ? -input.quantity
        : delta;
    if (
      batch.expiryDate &&
      isExpired(batch.expiryDate) &&
      (input.kind === 'ISSUE' ||
        input.kind === 'RETURN' ||
        (input.kind === 'ADJUSTMENT' && input.adjustmentDirection === 'INCREASE'))
    ) {
      throw new ClinicInventoryConflictError('CLINIC_INVENTORY_BATCH_EXPIRED');
    }
    const movement: ClinicInventoryMovement = {
      id: randomUUID(),
      tenantId: context.tenantId,
      itemId: batch.itemId,
      batchId: batch.id,
      facilityId: batch.facilityId,
      branchId: batch.branchId,
      kind: input.kind,
      quantity: actualDelta,
      reason: input.reason,
      referenceType: 'MANUAL',
      referenceId: null,
      actorUserId: context.platformUserId,
      occurredAt: new Date().toISOString(),
    };
    const result = await this.storage.recordMovement(
      context,
      route,
      batch.id,
      input.expectedVersion,
      movement,
      actualDelta,
    );
    return this.unwrap(result);
  }

  async listSuppliers(context: TrustedTenantContext): Promise<ClinicSupplier[]> {
    const route = await this.storageResolver.resolve(context);
    return this.storage.listSuppliers(context, route);
  }

  async createSupplier(
    context: TrustedTenantContext,
    input: SupplierInput,
  ): Promise<ClinicSupplier> {
    const route = await this.storageResolver.resolve(context);
    const now = new Date().toISOString();
    const supplier: ClinicSupplier = {
      id: randomUUID(),
      tenantId: context.tenantId,
      name: input.name,
      active: true,
      createdBy: context.platformUserId,
      createdAt: now,
      updatedBy: context.platformUserId,
      updatedAt: now,
      version: 1,
    };
    const saved = await this.storage.saveSupplier(context, route, supplier);
    if (!saved) throw new ClinicInventoryConflictError('CLINIC_SUPPLIER_EXISTS');
    return saved;
  }

  async setSupplierStatus(
    context: TrustedTenantContext,
    supplierId: string,
    input: SupplierStatusInput,
  ): Promise<ClinicSupplier> {
    const route = await this.storageResolver.resolve(context);
    return this.unwrap(
      await this.storage.updateSupplier(
        context,
        route,
        supplierId,
        input.expectedVersion,
        input.active,
        context.platformUserId,
        new Date().toISOString(),
      ),
    );
  }

  async createPurchaseOrder(
    context: TrustedTenantContext,
    input: CreatePurchaseOrderInput,
  ): Promise<ClinicPurchaseOrder> {
    const location = await this.location(context, input);
    const route = await this.storageResolver.resolve(context);
    const suppliers = await this.storage.listSuppliers(context, route);
    const supplier = suppliers.find((row) => row.id === input.supplierId && row.active);
    if (!supplier) throw new ClinicInventoryNotFoundError();
    const items = await this.storage.listItems(context, route);
    const lines = input.lines.map((line) => {
      const item = items.find((row) => row.id === line.itemId && row.active);
      if (!item) throw new ClinicInventoryNotFoundError();
      return {
        id: randomUUID(),
        itemId: item.id,
        itemName: item.name,
        sku: item.sku,
        unitOfMeasure: item.unitOfMeasure,
        orderedQuantity: line.quantity,
        receivedQuantity: 0,
        unitCostSar: line.unitCostSar,
      };
    });
    const now = new Date().toISOString();
    const event = this.orderEvent('CREATED', context, now, null);
    const order: ClinicPurchaseOrder = {
      id: randomUUID(),
      tenantId: context.tenantId,
      supplierId: supplier.id,
      supplierName: supplier.name,
      facilityId: location.facilityId,
      branchId: location.branchId,
      status: 'DRAFT',
      lines,
      totalCostSar: roundCurrency(
        lines.reduce((sum, line) => sum + line.orderedQuantity * line.unitCostSar, 0),
      ),
      reviewReason: null,
      history: [event],
      createdBy: context.platformUserId,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    const saved = await this.storage.createPurchaseOrder(context, route, order);
    if (!saved) throw new ClinicInventoryConflictError();
    return saved;
  }

  async listPurchaseOrders(context: TrustedTenantContext, query: InventoryLocationQuery) {
    const location = await this.location(context, query);
    return this.storage.listPurchaseOrders(
      context,
      await this.storageResolver.resolve(context),
      location.facilityId,
      location.branchId,
      MAX_LIST,
    );
  }

  async transitionPurchaseOrder(
    context: TrustedTenantContext,
    orderId: string,
    input: PurchaseOrderTransitionInput,
  ): Promise<ClinicPurchaseOrder> {
    const route = await this.storageResolver.resolve(context);
    const current = await this.storage.findPurchaseOrder(context, route, orderId);
    if (!current) throw new ClinicInventoryNotFoundError();
    await this.location(context, { facilityId: current.facilityId, branchId: current.branchId });
    if (current.version !== input.expectedVersion) throw new ClinicInventoryConflictError();
    const nextStatus: ClinicPurchaseOrder['status'] = {
      SUBMIT: current.status === 'DRAFT' ? 'SUBMITTED' : current.status,
      APPROVE: current.status === 'SUBMITTED' ? 'APPROVED' : current.status,
      REJECT: current.status === 'SUBMITTED' ? 'REJECTED' : current.status,
      READY_TO_PURCHASE: current.status === 'APPROVED' ? 'READY_TO_PURCHASE' : current.status,
      CANCEL: ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(current.status)
        ? 'CANCELLED'
        : current.status,
    }[input.action];
    if (nextStatus === current.status) throw new ClinicInventoryConflictError();
    if (input.action === 'REJECT' && !input.reason?.trim()) throw new ClinicInventoryInputError();
    const now = new Date().toISOString();
    const action = (
      {
        SUBMIT: 'SUBMITTED',
        APPROVE: 'APPROVED',
        REJECT: 'REJECTED',
        READY_TO_PURCHASE: 'READY_TO_PURCHASE',
        CANCEL: 'CANCELLED',
      } as const
    )[input.action];
    const next: ClinicPurchaseOrder = {
      ...current,
      status: nextStatus,
      reviewReason: input.action === 'REJECT' ? input.reason!.trim() : current.reviewReason,
      updatedAt: now,
      version: current.version + 1,
      history: [
        ...current.history,
        this.orderEvent(action, context, now, input.reason?.trim() || null),
      ],
    };
    return this.unwrap(
      await this.storage.updatePurchaseOrder(context, route, next, current.version),
    );
  }

  async receivePurchaseOrder(
    context: TrustedTenantContext,
    orderId: string,
    input: ReceivePurchaseOrderInput,
  ): Promise<ClinicPurchaseOrder> {
    const route = await this.storageResolver.resolve(context);
    const current = await this.storage.findPurchaseOrder(context, route, orderId);
    if (!current) throw new ClinicInventoryNotFoundError();
    await this.location(context, { facilityId: current.facilityId, branchId: current.branchId });
    if (
      current.version !== input.expectedVersion ||
      !['READY_TO_PURCHASE', 'PARTIALLY_RECEIVED'].includes(current.status)
    ) {
      throw new ClinicInventoryConflictError();
    }
    const items = await this.storage.listItems(context, route);
    const lines = current.lines.map((line) => ({ ...line }));
    const batches: ClinicInventoryBatch[] = [];
    const movements: ClinicInventoryMovement[] = [];
    const now = new Date().toISOString();
    for (const receipt of input.lines) {
      const line = lines.find((row) => row.id === receipt.lineId);
      if (!line || line.receivedQuantity + receipt.quantity > line.orderedQuantity) {
        throw new ClinicInventoryConflictError('CLINIC_PURCHASE_RECEIPT_QUANTITY_INVALID');
      }
      const item = items.find((candidate) => candidate.id === line.itemId);
      if (!item) throw new ClinicInventoryNotFoundError();
      this.validateBatchForKind(item.kind, receipt.batchNumber, receipt.expiryDate ?? null);
      line.receivedQuantity += receipt.quantity;
      const batch: ClinicInventoryBatch = {
        id: randomUUID(),
        tenantId: context.tenantId,
        itemId: line.itemId,
        facilityId: current.facilityId,
        branchId: current.branchId,
        batchNumber: receipt.batchNumber?.trim() || null,
        expiryDate: receipt.expiryDate ?? null,
        quantityOnHand: receipt.quantity,
        reorderLevel: 0,
        unitCostSar: line.unitCostSar,
        updatedBy: context.platformUserId,
        updatedAt: now,
        version: 1,
      };
      batches.push(batch);
      movements.push({
        id: randomUUID(),
        tenantId: context.tenantId,
        itemId: line.itemId,
        batchId: batch.id,
        facilityId: current.facilityId,
        branchId: current.branchId,
        kind: 'RECEIPT',
        quantity: receipt.quantity,
        reason: `استلام أمر شراء ${current.id}`,
        referenceType: 'PURCHASE_ORDER',
        referenceId: current.id,
        actorUserId: context.platformUserId,
        occurredAt: now,
      });
    }
    const fullyReceived = lines.every((line) => line.receivedQuantity === line.orderedQuantity);
    const next: ClinicPurchaseOrder = {
      ...current,
      lines,
      status: fullyReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED',
      updatedAt: now,
      version: current.version + 1,
      history: [...current.history, this.orderEvent('RECEIVED', context, now, null)],
    };
    return this.unwrap(
      await this.storage.receivePurchaseOrder(
        context,
        route,
        next,
        current.version,
        batches,
        movements,
      ),
    );
  }

  async createTransfer(
    context: TrustedTenantContext,
    input: CreateInventoryTransferInput,
  ): Promise<ClinicInventoryTransfer> {
    const source = await this.location(context, {
      facilityId: input.sourceFacilityId,
      branchId: input.sourceBranchId ?? null,
    });
    const destination = await this.location(context, {
      facilityId: input.destinationFacilityId,
      branchId: input.destinationBranchId ?? null,
    });
    if (source.facilityId === destination.facilityId && source.branchId === destination.branchId) {
      throw new ClinicInventoryInputError();
    }
    const route = await this.storageResolver.resolve(context);
    const sourceBatches = await this.storage.listBatches(
      context,
      route,
      source.facilityId,
      source.branchId,
    );
    const items = await this.storage.listItems(context, route);
    const lines = input.lines.map((line) => {
      const batch = sourceBatches.find((row) => row.id === line.batchId);
      if (!batch || batch.quantityOnHand < line.quantity)
        throw new ClinicInventoryConflictError('CLINIC_INVENTORY_INSUFFICIENT_STOCK');
      if (batch.expiryDate && isExpired(batch.expiryDate))
        throw new ClinicInventoryConflictError('CLINIC_INVENTORY_BATCH_EXPIRED');
      const item = items.find((row) => row.id === batch.itemId);
      if (!item) throw new ClinicInventoryNotFoundError();
      return {
        itemId: item.id,
        batchId: batch.id,
        itemName: item.name,
        batchNumber: batch.batchNumber,
        expiryDate: batch.expiryDate,
        quantity: line.quantity,
        unitCostSar: batch.unitCostSar,
      };
    });
    const now = new Date().toISOString();
    const transfer: ClinicInventoryTransfer = {
      id: randomUUID(),
      tenantId: context.tenantId,
      sourceFacilityId: source.facilityId,
      sourceBranchId: source.branchId,
      destinationFacilityId: destination.facilityId,
      destinationBranchId: destination.branchId,
      status: 'DRAFT',
      lines,
      history: [this.transferEvent('CREATED', context, now)],
      reason: input.reason,
      createdBy: context.platformUserId,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    const saved = await this.storage.createTransfer(context, route, transfer);
    if (!saved) throw new ClinicInventoryConflictError();
    return saved;
  }

  async listTransfers(
    context: TrustedTenantContext,
    query: InventoryLocationQuery,
  ): Promise<ClinicInventoryTransfer[]> {
    const location = await this.location(context, query);
    return this.storage.listTransfers(
      context,
      await this.storageResolver.resolve(context),
      location.facilityId,
      location.branchId,
      MAX_LIST,
    );
  }

  async transitionTransfer(
    context: TrustedTenantContext,
    transferId: string,
    input: InventoryTransferTransitionInput,
  ): Promise<ClinicInventoryTransfer> {
    const route = await this.storageResolver.resolve(context);
    const current = await this.storage.findTransfer(context, route, transferId);
    if (!current) throw new ClinicInventoryNotFoundError();
    await this.location(
      context,
      input.action === 'RECEIVE'
        ? { facilityId: current.destinationFacilityId, branchId: current.destinationBranchId }
        : { facilityId: current.sourceFacilityId, branchId: current.sourceBranchId },
    );
    if (current.version !== input.expectedVersion) throw new ClinicInventoryConflictError();
    const now = new Date().toISOString();
    if (input.action === 'CANCEL') {
      if (current.status !== 'DRAFT') throw new ClinicInventoryConflictError();
      return this.unwrap(
        await this.storage.updateTransfer(
          context,
          route,
          {
            ...current,
            status: 'CANCELLED',
            updatedAt: now,
            history: [...current.history, this.transferEvent('CANCELLED', context, now)],
          },
          current.version,
        ),
      );
    }
    if (input.action === 'DISPATCH') {
      if (current.status !== 'DRAFT') throw new ClinicInventoryConflictError();
      const batches = await this.storage.listBatches(
        context,
        route,
        current.sourceFacilityId,
        current.sourceBranchId,
      );
      const versions = current.lines.map((line) => {
        const batch = batches.find((row) => row.id === line.batchId);
        if (!batch || batch.quantityOnHand < line.quantity)
          throw new ClinicInventoryConflictError('CLINIC_INVENTORY_INSUFFICIENT_STOCK');
        if (batch.expiryDate && isExpired(batch.expiryDate))
          throw new ClinicInventoryConflictError('CLINIC_INVENTORY_BATCH_EXPIRED');
        return { batchId: batch.id, version: batch.version };
      });
      const next: ClinicInventoryTransfer = {
        ...current,
        status: 'IN_TRANSIT',
        updatedAt: now,
        version: current.version + 1,
        history: [...current.history, this.transferEvent('DISPATCHED', context, now)],
      };
      const movements = current.lines.map((line): ClinicInventoryMovement => ({
        id: randomUUID(),
        tenantId: context.tenantId,
        itemId: line.itemId,
        batchId: line.batchId,
        facilityId: current.sourceFacilityId,
        branchId: current.sourceBranchId,
        kind: 'TRANSFER_OUT',
        quantity: -line.quantity,
        reason: current.reason,
        referenceType: 'TRANSFER',
        referenceId: current.id,
        actorUserId: context.platformUserId,
        occurredAt: now,
      }));
      return this.unwrap(
        await this.storage.dispatchTransfer(
          context,
          route,
          next,
          current.version,
          versions,
          movements,
        ),
      );
    }
    if (current.status !== 'IN_TRANSIT') throw new ClinicInventoryConflictError();
    const batches = current.lines.map((line): ClinicInventoryBatch => ({
      id: randomUUID(),
      tenantId: context.tenantId,
      itemId: line.itemId,
      facilityId: current.destinationFacilityId,
      branchId: current.destinationBranchId,
      batchNumber: line.batchNumber,
      expiryDate: line.expiryDate,
      quantityOnHand: line.quantity,
      reorderLevel: 0,
      unitCostSar: line.unitCostSar,
      updatedBy: context.platformUserId,
      updatedAt: now,
      version: 1,
    }));
    const movements = batches.map((batch): ClinicInventoryMovement => ({
      id: randomUUID(),
      tenantId: context.tenantId,
      itemId: batch.itemId,
      batchId: batch.id,
      facilityId: batch.facilityId,
      branchId: batch.branchId,
      kind: 'TRANSFER_IN',
      quantity: batch.quantityOnHand,
      reason: current.reason,
      referenceType: 'TRANSFER',
      referenceId: current.id,
      actorUserId: context.platformUserId,
      occurredAt: now,
    }));
    const next: ClinicInventoryTransfer = {
      ...current,
      status: 'RECEIVED',
      updatedAt: now,
      version: current.version + 1,
      history: [...current.history, this.transferEvent('RECEIVED', context, now)],
    };
    return this.unwrap(
      await this.storage.receiveTransfer(context, route, next, current.version, batches, movements),
    );
  }

  private async location(context: TrustedTenantContext, query: InventoryLocationQuery) {
    const facility = await this.facilities.findById(context, query.facilityId);
    if (facility.status !== FacilityStatus.ACTIVE) throw new ClinicInventoryScopeForbiddenError();
    const branchId = query.branchId ?? null;
    if (branchId) {
      const branch = await this.branches.findById(context, query.facilityId, branchId);
      if (branch.facilityId !== query.facilityId || branch.status !== BranchStatus.ACTIVE) {
        throw new ClinicInventoryScopeForbiddenError();
      }
    }
    const scope: TenantStaffEffectiveScope | null =
      await this.staffScopes.resolveMembershipScope(context);
    if (scope) {
      const hasAccess =
        scope.facilities.some(({ id }) => id === query.facilityId) ||
        (branchId !== null && scope.branches.some(({ id }) => id === branchId));
      if (!hasAccess) throw new ClinicInventoryScopeForbiddenError();
      if (!branchId && scope.facilities.length === 0) {
        throw new ClinicInventoryScopeForbiddenError();
      }
    }
    return { facilityId: query.facilityId, branchId };
  }

  private validateBatchForKind(
    kind: ClinicInventoryItem['kind'],
    batchNumber?: string | null,
    expiryDate?: string | null,
  ): void {
    if (kind === 'MEDICATION' && (!batchNumber?.trim() || !expiryDate)) {
      throw new ClinicInventoryInputError();
    }
    if (expiryDate && (!isValidDateOnly(expiryDate) || isExpired(expiryDate)))
      throw new ClinicInventoryInputError();
  }

  private alerts(batch: ClinicInventoryBatch, now: number): string[] {
    const result: string[] = [];
    if (batch.quantityOnHand <= 0) result.push('OUT_OF_STOCK');
    else if (batch.quantityOnHand <= batch.reorderLevel) result.push('LOW_STOCK');
    if (batch.expiryDate) {
      const expiry = dateTime(batch.expiryDate);
      if (expiry + 86_400_000 <= now) result.push('EXPIRED');
      else if (expiry <= now + EXPIRY_WINDOW_DAYS * 86_400_000) result.push('EXPIRING_SOON');
    }
    return result;
  }

  private orderEvent(
    action: ClinicPurchaseOrderHistoryEvent['action'],
    context: TrustedTenantContext,
    occurredAt: string,
    reason: string | null,
  ): ClinicPurchaseOrderHistoryEvent {
    return { id: randomUUID(), action, actorUserId: context.platformUserId, occurredAt, reason };
  }

  private transferEvent(
    action: ClinicInventoryTransfer['history'][number]['action'],
    context: TrustedTenantContext,
    occurredAt: string,
  ): ClinicInventoryTransfer['history'][number] {
    return { id: randomUUID(), action, actorUserId: context.platformUserId, occurredAt };
  }

  private unwrap<T>(result: InventoryMutationResult<T>): T {
    if (result.kind === 'not-found') throw new ClinicInventoryNotFoundError();
    if (result.kind === 'conflict') throw new ClinicInventoryConflictError();
    return result.value;
  }
}

function dateTime(value: string): number {
  return new Date(`${value}T00:00:00Z`).getTime();
}

function isValidDateOnly(value: string): boolean {
  const timestamp = dateTime(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function isExpired(value: string, now = Date.now()): boolean {
  return dateTime(value) + 86_400_000 <= now;
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
