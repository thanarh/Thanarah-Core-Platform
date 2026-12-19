import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  ClinicInventoryBatch,
  ClinicInventoryItem,
  ClinicInventoryMovement,
  ClinicInventoryTransfer,
  ClinicInventoryOverview,
  ClinicPurchaseOrder,
  ClinicSupplier,
} from '../health-os/clinic-inventory.model';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import { TenantStorageNotConfiguredError } from './tenant-storage.errors';

export const CLINIC_INVENTORY_STORAGE = Symbol('CLINIC_INVENTORY_STORAGE');

export type InventoryMutationResult<T> =
  { kind: 'updated'; value: T } | { kind: 'not-found' } | { kind: 'conflict' };

export interface ClinicInventoryStorage {
  listItems(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<ClinicInventoryItem[]>;
  saveItem(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    item: ClinicInventoryItem,
  ): Promise<ClinicInventoryItem | null>;
  updateItem(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    itemId: string,
    expectedVersion: number,
    active: boolean,
    actorUserId: string,
    at: string,
  ): Promise<InventoryMutationResult<ClinicInventoryItem>>;
  listBatches(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
  ): Promise<ClinicInventoryBatch[]>;
  findBatch(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batchId: string,
  ): Promise<ClinicInventoryBatch | null>;
  saveBatch(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batch: ClinicInventoryBatch,
  ): Promise<ClinicInventoryBatch | null>;
  updateBatch(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batchId: string,
    expectedVersion: number,
    update: Partial<ClinicInventoryBatch>,
  ): Promise<InventoryMutationResult<ClinicInventoryBatch>>;
  recordMovement(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batchId: string,
    expectedVersion: number,
    movement: ClinicInventoryMovement,
    quantityDelta: number,
  ): Promise<InventoryMutationResult<ClinicInventoryBatch>>;
  listMovements(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicInventoryMovement[]>;
  overview(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    at: string,
  ): Promise<ClinicInventoryOverview>;
  listSuppliers(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<ClinicSupplier[]>;
  saveSupplier(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    supplier: ClinicSupplier,
  ): Promise<ClinicSupplier | null>;
  updateSupplier(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    supplierId: string,
    expectedVersion: number,
    active: boolean,
    actorUserId: string,
    at: string,
  ): Promise<InventoryMutationResult<ClinicSupplier>>;
  createPurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
  ): Promise<ClinicPurchaseOrder | null>;
  listPurchaseOrders(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicPurchaseOrder[]>;
  findPurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    orderId: string,
  ): Promise<ClinicPurchaseOrder | null>;
  updatePurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
    expectedVersion: number,
  ): Promise<InventoryMutationResult<ClinicPurchaseOrder>>;
  receivePurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
    expectedVersion: number,
    batches: ClinicInventoryBatch[],
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicPurchaseOrder>>;
  createTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
  ): Promise<ClinicInventoryTransfer | null>;
  dispatchTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
    sourceExpectedVersions: Array<{ batchId: string; version: number }>,
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>>;
  findTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transferId: string,
  ): Promise<ClinicInventoryTransfer | null>;
  listTransfers(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicInventoryTransfer[]>;
  updateTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>>;
  receiveTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
    batches: ClinicInventoryBatch[],
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>>;
}

@Injectable()
export class InMemoryClinicInventoryStorage implements ClinicInventoryStorage {
  private readonly items = new Map<string, ClinicInventoryItem>();
  private readonly batches = new Map<string, ClinicInventoryBatch>();
  private readonly movements = new Map<string, ClinicInventoryMovement>();
  private readonly suppliers = new Map<string, ClinicSupplier>();
  private readonly orders = new Map<string, ClinicPurchaseOrder>();
  private readonly transfers = new Map<string, ClinicInventoryTransfer>();
  private tail: Promise<void> = Promise.resolve();

  async listItems(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
  ): Promise<ClinicInventoryItem[]> {
    return [...this.items.values()].filter((item) => item.tenantId === context.tenantId).map(clone);
  }
  async saveItem(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    item: ClinicInventoryItem,
  ): Promise<ClinicInventoryItem | null> {
    if (
      [...this.items.values()].some(
        (row) =>
          row.tenantId === item.tenantId &&
          row.sku.toLowerCase() === item.sku.toLowerCase() &&
          row.id !== item.id,
      )
    )
      return null;
    this.items.set(item.id, clone(item));
    return clone(item);
  }
  async updateItem(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
    version: number,
    active: boolean,
    actor: string,
    at: string,
  ): Promise<InventoryMutationResult<ClinicInventoryItem>> {
    const current = this.items.get(id);
    if (!current || current.tenantId !== context.tenantId) return { kind: 'not-found' };
    if (current.version !== version) return { kind: 'conflict' };
    const next = { ...current, active, updatedBy: actor, updatedAt: at, version: version + 1 };
    this.items.set(id, next);
    return { kind: 'updated', value: clone(next) };
  }
  async listBatches(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
  ): Promise<ClinicInventoryBatch[]> {
    return [...this.batches.values()]
      .filter(
        (row) =>
          row.tenantId === context.tenantId &&
          row.facilityId === facilityId &&
          row.branchId === branchId,
      )
      .map(clone);
  }
  async findBatch(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    batchId: string,
  ): Promise<ClinicInventoryBatch | null> {
    const batch = this.batches.get(batchId);
    return batch?.tenantId === context.tenantId ? clone(batch) : null;
  }
  async saveBatch(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    batch: ClinicInventoryBatch,
  ): Promise<ClinicInventoryBatch | null> {
    const duplicate = batch.batchNumber
      ? [...this.batches.values()].find(
          (row) =>
            row.tenantId === batch.tenantId &&
            row.facilityId === batch.facilityId &&
            row.branchId === batch.branchId &&
            row.itemId === batch.itemId &&
            row.batchNumber === batch.batchNumber &&
            row.expiryDate === batch.expiryDate,
        )
      : null;
    if (duplicate) return null;
    this.batches.set(batch.id, clone(batch));
    return clone(batch);
  }
  async updateBatch(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
    version: number,
    patch: Partial<ClinicInventoryBatch>,
  ): Promise<InventoryMutationResult<ClinicInventoryBatch>> {
    const row = this.batches.get(id);
    if (!row || row.tenantId !== context.tenantId) return { kind: 'not-found' };
    if (row.version !== version) return { kind: 'conflict' };
    const next = { ...row, ...patch, version: version + 1 };
    this.batches.set(id, next);
    return { kind: 'updated', value: clone(next) };
  }
  async recordMovement(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    batchId: string,
    version: number,
    movement: ClinicInventoryMovement,
    delta: number,
  ): Promise<InventoryMutationResult<ClinicInventoryBatch>> {
    return this.serial(async () => {
      const batch = this.batches.get(batchId);
      if (!batch || batch.tenantId !== context.tenantId) return { kind: 'not-found' };
      if (batch.version !== version || batch.quantityOnHand + delta < 0)
        return { kind: 'conflict' };
      const next = {
        ...batch,
        quantityOnHand: batch.quantityOnHand + delta,
        updatedBy: movement.actorUserId,
        updatedAt: movement.occurredAt,
        version: version + 1,
      };
      this.batches.set(batchId, next);
      this.movements.set(movement.id, clone(movement));
      return { kind: 'updated', value: clone(next) };
    });
  }
  async listMovements(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicInventoryMovement[]> {
    return [...this.movements.values()]
      .filter(
        (row) =>
          row.tenantId === context.tenantId &&
          row.facilityId === facilityId &&
          row.branchId === branchId,
      )
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, limit)
      .map(clone);
  }
  async overview(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    at: string,
  ): Promise<ClinicInventoryOverview> {
    const batches = await this.listBatches(context, route, facilityId, branchId);
    const now = new Date(at).getTime();
    const expiryWindow = now + 90 * 86_400_000;
    const ids = new Set(
      batches.filter((batch) => batch.quantityOnHand > 0).map((batch) => batch.itemId),
    );
    return {
      itemCount: ids.size,
      lowStockBatchCount: batches.filter((batch) => batch.quantityOnHand <= batch.reorderLevel)
        .length,
      expiredBatchCount: batches.filter(
        (batch) =>
          batch.expiryDate &&
          new Date(`${batch.expiryDate}T00:00:00Z`).getTime() + 86_400_000 <= now,
      ).length,
      expiringSoonBatchCount: batches.filter(
        (batch) =>
          batch.expiryDate &&
          new Date(`${batch.expiryDate}T00:00:00Z`).getTime() + 86_400_000 > now &&
          new Date(`${batch.expiryDate}T00:00:00Z`).getTime() + 86_400_000 <= expiryWindow,
      ).length,
      totalUnits: batches.reduce((sum, batch) => sum + batch.quantityOnHand, 0),
    };
  }
  async listSuppliers(context: TrustedTenantContext): Promise<ClinicSupplier[]> {
    return [...this.suppliers.values()]
      .filter((row) => row.tenantId === context.tenantId)
      .map(clone);
  }
  async saveSupplier(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    supplier: ClinicSupplier,
  ): Promise<ClinicSupplier | null> {
    if (
      [...this.suppliers.values()].some(
        (row) =>
          row.tenantId === supplier.tenantId &&
          row.name.toLowerCase() === supplier.name.toLowerCase() &&
          row.id !== supplier.id,
      )
    )
      return null;
    this.suppliers.set(supplier.id, clone(supplier));
    return clone(supplier);
  }
  async updateSupplier(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
    version: number,
    active: boolean,
    actor: string,
    at: string,
  ): Promise<InventoryMutationResult<ClinicSupplier>> {
    const current = this.suppliers.get(id);
    if (!current || current.tenantId !== context.tenantId) return { kind: 'not-found' };
    if (current.version !== version) return { kind: 'conflict' };
    const next = { ...current, active, updatedBy: actor, updatedAt: at, version: version + 1 };
    this.suppliers.set(id, next);
    return { kind: 'updated', value: clone(next) };
  }
  async createPurchaseOrder(
    _context: TrustedTenantContext,
    _route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
  ): Promise<ClinicPurchaseOrder | null> {
    this.orders.set(order.id, clone(order));
    return clone(order);
  }
  async listPurchaseOrders(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicPurchaseOrder[]> {
    return [...this.orders.values()]
      .filter(
        (row) =>
          row.tenantId === context.tenantId &&
          row.facilityId === facilityId &&
          row.branchId === branchId,
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(clone);
  }
  async findPurchaseOrder(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicPurchaseOrder | null> {
    const row = this.orders.get(id);
    return row?.tenantId === context.tenantId ? clone(row) : null;
  }
  async updatePurchaseOrder(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
    version: number,
  ): Promise<InventoryMutationResult<ClinicPurchaseOrder>> {
    const current = this.orders.get(order.id);
    if (!current || current.tenantId !== context.tenantId) return { kind: 'not-found' };
    if (current.version !== version) return { kind: 'conflict' };
    const next = { ...order, version: version + 1 };
    this.orders.set(order.id, clone(next));
    return { kind: 'updated', value: clone(next) };
  }
  async receivePurchaseOrder(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
    version: number,
    batches: ClinicInventoryBatch[],
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicPurchaseOrder>> {
    return this.serial(async () => {
      const current = this.orders.get(order.id);
      if (!current || current.tenantId !== context.tenantId) return { kind: 'not-found' };
      if (current.version !== version) return { kind: 'conflict' };
      const next = { ...order, version: version + 1 };
      const actualBatchIds = new Map<string, string>();
      for (const batch of batches) {
        const existing = batch.batchNumber
          ? [...this.batches.values()].find(
              (row) =>
                row.tenantId === context.tenantId &&
                row.facilityId === batch.facilityId &&
                row.branchId === batch.branchId &&
                row.itemId === batch.itemId &&
                row.batchNumber === batch.batchNumber &&
                row.expiryDate === batch.expiryDate,
            )
          : null;
        if (existing) {
          this.batches.set(existing.id, {
            ...existing,
            quantityOnHand: existing.quantityOnHand + batch.quantityOnHand,
            version: existing.version + 1,
            updatedBy: batch.updatedBy,
            updatedAt: batch.updatedAt,
          });
          actualBatchIds.set(batch.id, existing.id);
        } else {
          this.batches.set(batch.id, clone(batch));
          actualBatchIds.set(batch.id, batch.id);
        }
      }
      for (const movement of movements)
        this.movements.set(
          movement.id,
          clone({ ...movement, batchId: actualBatchIds.get(movement.batchId) ?? movement.batchId }),
        );
      this.orders.set(order.id, clone(next));
      return { kind: 'updated', value: clone(next) };
    });
  }
  async createTransfer(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
  ): Promise<ClinicInventoryTransfer | null> {
    if (this.transfers.has(transfer.id)) return null;
    this.transfers.set(transfer.id, clone(transfer));
    return clone(transfer);
  }
  async dispatchTransfer(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
    versions: Array<{ batchId: string; version: number }>,
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    return this.serial(async () => {
      const currentTransfer = this.transfers.get(transfer.id);
      if (!currentTransfer || currentTransfer.tenantId !== context.tenantId)
        return { kind: 'not-found' };
      if (currentTransfer.version !== expectedVersion) return { kind: 'conflict' };
      const sourceBatches = transfer.lines.map((line) => this.batches.get(line.batchId));
      if (sourceBatches.some((batch) => !batch || batch.tenantId !== context.tenantId))
        return { kind: 'not-found' };
      if (
        sourceBatches.some((batch) => {
          const expected = versions.find((entry) => entry.batchId === batch?.id)?.version;
          const line = transfer.lines.find((entry) => entry.batchId === batch?.id);
          return (
            !batch || batch.version !== expected || batch.quantityOnHand < (line?.quantity ?? 0)
          );
        })
      )
        return { kind: 'conflict' };
      for (const batch of sourceBatches) {
        if (!batch) continue;
        const line = transfer.lines.find((entry) => entry.batchId === batch.id);
        this.batches.set(batch.id, {
          ...batch,
          quantityOnHand: batch.quantityOnHand - (line?.quantity ?? 0),
          version: batch.version + 1,
          updatedAt: transfer.updatedAt,
          updatedBy: transfer.createdBy,
        });
      }
      for (const movement of movements) this.movements.set(movement.id, clone(movement));
      const next = { ...transfer, version: expectedVersion + 1 };
      this.transfers.set(transfer.id, clone(next));
      return { kind: 'updated', value: clone(next) };
    });
  }
  async findTransfer(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicInventoryTransfer | null> {
    const row = this.transfers.get(id);
    return row?.tenantId === context.tenantId ? clone(row) : null;
  }
  async listTransfers(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicInventoryTransfer[]> {
    return [...this.transfers.values()]
      .filter(
        (row) =>
          row.tenantId === context.tenantId &&
          ((row.sourceFacilityId === facilityId && row.sourceBranchId === branchId) ||
            (row.destinationFacilityId === facilityId && row.destinationBranchId === branchId)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(clone);
  }
  async updateTransfer(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    version: number,
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    const current = this.transfers.get(transfer.id);
    if (!current || current.tenantId !== context.tenantId) return { kind: 'not-found' };
    if (current.version !== version) return { kind: 'conflict' };
    const next = { ...transfer, version: version + 1 };
    this.transfers.set(transfer.id, clone(next));
    return { kind: 'updated', value: clone(next) };
  }
  async receiveTransfer(
    context: TrustedTenantContext,
    _route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    version: number,
    batches: ClinicInventoryBatch[],
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    return this.serial(async () => {
      const current = this.transfers.get(transfer.id);
      if (!current || current.tenantId !== context.tenantId) return { kind: 'not-found' };
      if (current.version !== version) return { kind: 'conflict' };
      const actualBatchIds = new Map<string, string>();
      for (const batch of batches) {
        const existing = batch.batchNumber
          ? [...this.batches.values()].find(
              (row) =>
                row.tenantId === context.tenantId &&
                row.facilityId === batch.facilityId &&
                row.branchId === batch.branchId &&
                row.itemId === batch.itemId &&
                row.batchNumber === batch.batchNumber &&
                row.expiryDate === batch.expiryDate,
            )
          : null;
        if (existing) {
          this.batches.set(existing.id, {
            ...existing,
            quantityOnHand: existing.quantityOnHand + batch.quantityOnHand,
            version: existing.version + 1,
            updatedBy: batch.updatedBy,
            updatedAt: batch.updatedAt,
          });
          actualBatchIds.set(batch.id, existing.id);
        } else {
          this.batches.set(batch.id, clone(batch));
          actualBatchIds.set(batch.id, batch.id);
        }
      }
      for (const movement of movements)
        this.movements.set(
          movement.id,
          clone({ ...movement, batchId: actualBatchIds.get(movement.batchId) ?? movement.batchId }),
        );
      const next = { ...transfer, version: version + 1 };
      this.transfers.set(transfer.id, clone(next));
      return { kind: 'updated', value: clone(next) };
    });
  }
  private async serial<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }
}

@Injectable()
export class UnconfiguredClinicInventoryStorage implements ClinicInventoryStorage {
  private unavailable<T>(): Promise<T> {
    return Promise.reject(new TenantStorageNotConfiguredError());
  }
  listItems(): Promise<ClinicInventoryItem[]> {
    return this.unavailable();
  }
  saveItem(): Promise<ClinicInventoryItem | null> {
    return this.unavailable();
  }
  updateItem(): Promise<InventoryMutationResult<ClinicInventoryItem>> {
    return this.unavailable();
  }
  listBatches(): Promise<ClinicInventoryBatch[]> {
    return this.unavailable();
  }
  findBatch(): Promise<ClinicInventoryBatch | null> {
    return this.unavailable();
  }
  saveBatch(): Promise<ClinicInventoryBatch | null> {
    return this.unavailable();
  }
  updateBatch(): Promise<InventoryMutationResult<ClinicInventoryBatch>> {
    return this.unavailable();
  }
  recordMovement(): Promise<InventoryMutationResult<ClinicInventoryBatch>> {
    return this.unavailable();
  }
  listMovements(): Promise<ClinicInventoryMovement[]> {
    return this.unavailable();
  }
  overview(): Promise<ClinicInventoryOverview> {
    return this.unavailable();
  }
  listSuppliers(): Promise<ClinicSupplier[]> {
    return this.unavailable();
  }
  saveSupplier(): Promise<ClinicSupplier | null> {
    return this.unavailable();
  }
  updateSupplier(): Promise<InventoryMutationResult<ClinicSupplier>> {
    return this.unavailable();
  }
  createPurchaseOrder(): Promise<ClinicPurchaseOrder | null> {
    return this.unavailable();
  }
  listPurchaseOrders(): Promise<ClinicPurchaseOrder[]> {
    return this.unavailable();
  }
  findPurchaseOrder(): Promise<ClinicPurchaseOrder | null> {
    return this.unavailable();
  }
  updatePurchaseOrder(): Promise<InventoryMutationResult<ClinicPurchaseOrder>> {
    return this.unavailable();
  }
  receivePurchaseOrder(): Promise<InventoryMutationResult<ClinicPurchaseOrder>> {
    return this.unavailable();
  }
  createTransfer(): Promise<ClinicInventoryTransfer | null> {
    return this.unavailable();
  }
  dispatchTransfer(): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    return this.unavailable();
  }
  findTransfer(): Promise<ClinicInventoryTransfer | null> {
    return this.unavailable();
  }
  listTransfers(): Promise<ClinicInventoryTransfer[]> {
    return this.unavailable();
  }
  updateTransfer(): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    return this.unavailable();
  }
  receiveTransfer(): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    return this.unavailable();
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function newInventoryRecordId(): string {
  return randomUUID();
}
