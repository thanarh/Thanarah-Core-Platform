import { Inject, Injectable } from '@nestjs/common';
import type { ClientSession, Collection, Db, IndexDescription } from 'mongodb';
import { randomUUID } from 'node:crypto';
import {
  TenantContextInvalidError,
  isWellFormedTrustedTenantContext,
} from './tenant-context.contract';
import type { TrustedTenantContext } from './tenant-context.contract';
import type { TenantStorageRoute } from './tenant-storage.contract';
import { TENANT_STORAGE_TARGET_RESOLVER } from './tenant-storage.registry.contract';
import type {
  TenantStorageTargetResolver,
  TenantStorageTargetRecord,
} from './tenant-storage.registry.contract';
import { TenantMongoClientManager } from './tenant-mongo-client.manager';
import {
  TenantStorageNotConfiguredError,
  TenantStorageUnavailableError,
  toTenantStorageError,
} from './tenant-storage.errors';
import type {
  ClinicInventoryBatch,
  ClinicInventoryItem,
  ClinicInventoryMovement,
  ClinicInventoryOverview,
  ClinicInventoryTransfer,
  ClinicPurchaseOrder,
  ClinicSupplier,
} from '../health-os/clinic-inventory.model';
import type { ClinicInventoryStorage, InventoryMutationResult } from './clinic-inventory.storage';

type DocumentOf<T> = T & { _id: string };

const COLLECTIONS = {
  items: 'tenant_clinic_inventory_items',
  batches: 'tenant_clinic_inventory_batches',
  movements: 'tenant_clinic_inventory_movements',
  suppliers: 'tenant_clinic_inventory_suppliers',
  orders: 'tenant_clinic_purchase_orders',
  transfers: 'tenant_clinic_inventory_transfers',
} as const;

const INVENTORY_INDEXES: Array<{
  collection: string;
  name: string;
  key: IndexDescription['key'];
  unique?: boolean;
}> = [
  {
    collection: COLLECTIONS.items,
    name: 'clinic_inventory_item_sku_unique',
    key: { tenantId: 1, normalizedSku: 1 },
    unique: true,
  },
  {
    collection: COLLECTIONS.items,
    name: 'clinic_inventory_items_kind_active',
    key: { tenantId: 1, kind: 1, active: 1, name: 1 },
  },
  {
    collection: COLLECTIONS.batches,
    name: 'clinic_inventory_batch_location_item',
    key: { tenantId: 1, facilityId: 1, branchKey: 1, itemId: 1, batchKey: 1 },
    unique: true,
  },
  {
    collection: COLLECTIONS.batches,
    name: 'clinic_inventory_batches_expiry',
    key: { tenantId: 1, facilityId: 1, branchKey: 1, expiryDate: 1 },
  },
  {
    collection: COLLECTIONS.movements,
    name: 'clinic_inventory_movements_branch_time',
    key: { tenantId: 1, facilityId: 1, branchKey: 1, occurredAt: -1 },
  },
  {
    collection: COLLECTIONS.movements,
    name: 'clinic_inventory_movements_reference',
    key: { tenantId: 1, referenceType: 1, referenceId: 1 },
  },
  {
    collection: COLLECTIONS.suppliers,
    name: 'clinic_inventory_supplier_name_unique',
    key: { tenantId: 1, normalizedName: 1 },
    unique: true,
  },
  {
    collection: COLLECTIONS.orders,
    name: 'clinic_purchase_orders_branch_time',
    key: { tenantId: 1, facilityId: 1, branchKey: 1, createdAt: -1 },
  },
  {
    collection: COLLECTIONS.transfers,
    name: 'clinic_inventory_transfers_source_time',
    key: { tenantId: 1, sourceFacilityId: 1, sourceBranchKey: 1, createdAt: -1 },
  },
];

@Injectable()
export class MongoTenantClinicInventoryStorage implements ClinicInventoryStorage {
  private readonly verifiedUntil = new Map<string, number>();

  constructor(
    @Inject(TENANT_STORAGE_TARGET_RESOLVER)
    private readonly targetResolver: TenantStorageTargetResolver,
    private readonly clients: TenantMongoClientManager,
  ) {}

  async ensureIndexesForTarget(target: TenantStorageTargetRecord): Promise<void> {
    try {
      const db = await this.clients.getDatabase(target);
      for (const index of INVENTORY_INDEXES) {
        await db.collection(index.collection).createIndex(index.key, {
          name: index.name,
          ...(index.unique ? { unique: true } : {}),
        });
      }
      this.verifiedUntil.delete(target.id);
    } catch (error) {
      throw toTenantStorageError(error, 'clinic_inventory_indexes');
    }
  }

  async listItems(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<ClinicInventoryItem[]> {
    const rows = await (
      await this.items(context, route)
    )
      .find({ tenantId: context.tenantId })
      .sort({ kind: 1, name: 1 })
      .toArray();
    return rows.map(stripId);
  }
  async saveItem(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    item: ClinicInventoryItem,
  ): Promise<ClinicInventoryItem | null> {
    try {
      await (
        await this.items(context, route)
      ).insertOne({ _id: item.id as never, ...item, normalizedSku: normalize(item.sku) } as never);
      return item;
    } catch (error) {
      if (isDuplicate(error)) return null;
      throw error;
    }
  }
  async updateItem(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    version: number,
    active: boolean,
    actorUserId: string,
    at: string,
  ): Promise<InventoryMutationResult<ClinicInventoryItem>> {
    const collection = await this.items(context, route);
    const result = await collection.updateOne(
      { _id: id as never, tenantId: context.tenantId, version },
      { $set: { active, updatedBy: actorUserId, updatedAt: at }, $inc: { version: 1 } },
    );
    if (!result.matchedCount) return this.missingOrConflict(collection, context.tenantId, id);
    const row = await collection.findOne({ _id: id as never, tenantId: context.tenantId });
    return row ? { kind: 'updated', value: stripId(row) } : { kind: 'not-found' };
  }
  async listBatches(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
  ): Promise<ClinicInventoryBatch[]> {
    const rows = await (
      await this.batches(context, route)
    )
      .find({ tenantId: context.tenantId, facilityId, branchKey: locationKey(branchId) })
      .sort({ expiryDate: 1, itemId: 1 })
      .toArray();
    return rows.map(stripId);
  }
  async findBatch(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batchId: string,
  ): Promise<ClinicInventoryBatch | null> {
    const row = await (
      await this.batches(context, route)
    ).findOne({ _id: batchId as never, tenantId: context.tenantId });
    return row ? stripId(row) : null;
  }
  async saveBatch(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batch: ClinicInventoryBatch,
  ): Promise<ClinicInventoryBatch | null> {
    try {
      await (
        await this.batches(context, route)
      ).insertOne({
        _id: batch.id as never,
        ...batch,
        branchKey: locationKey(batch.branchId),
        batchKey: lotKey(batch),
      } as never);
      return batch;
    } catch (error) {
      if (isDuplicate(error)) return null;
      throw error;
    }
  }
  async updateBatch(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    version: number,
    update: Partial<ClinicInventoryBatch>,
  ): Promise<InventoryMutationResult<ClinicInventoryBatch>> {
    const collection = await this.batches(context, route);
    const result = await collection.updateOne(
      { _id: id as never, tenantId: context.tenantId, version },
      { $set: update, $inc: { version: 1 } },
    );
    if (!result.matchedCount) return this.missingOrConflict(collection, context.tenantId, id);
    const row = await collection.findOne({ _id: id as never, tenantId: context.tenantId });
    return row ? { kind: 'updated', value: stripId(row) } : { kind: 'not-found' };
  }
  async recordMovement(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    batchId: string,
    expectedVersion: number,
    movement: ClinicInventoryMovement,
    quantityDelta: number,
  ): Promise<InventoryMutationResult<ClinicInventoryBatch>> {
    return this.transaction(context, route, async (db, session) => {
      const batches = db.collection<DocumentOf<ClinicInventoryBatch>>(COLLECTIONS.batches);
      const changed = await batches.updateOne(
        {
          _id: batchId as never,
          tenantId: context.tenantId,
          version: expectedVersion,
          quantityOnHand: { $gte: Math.max(0, -quantityDelta) },
        },
        {
          $inc: { quantityOnHand: quantityDelta, version: 1 },
          $set: { updatedBy: movement.actorUserId, updatedAt: movement.occurredAt },
        },
        { session },
      );
      if (!changed.matchedCount)
        return this.missingOrConflict(batches, context.tenantId, batchId, session);
      await db
        .collection(COLLECTIONS.movements)
        .insertOne(
          { _id: movement.id as never, ...movement, branchKey: locationKey(movement.branchId) },
          { session },
        );
      const updated = await batches.findOne(
        { _id: batchId as never, tenantId: context.tenantId },
        { session },
      );
      return updated ? { kind: 'updated', value: stripId(updated) } : { kind: 'not-found' };
    });
  }
  async listMovements(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicInventoryMovement[]> {
    const rows = await (
      await this.movements(context, route)
    )
      .find({ tenantId: context.tenantId, facilityId, branchKey: locationKey(branchId) })
      .sort({ occurredAt: -1 })
      .limit(limit)
      .toArray();
    return rows.map(stripId);
  }
  async overview(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    at: string,
  ): Promise<ClinicInventoryOverview> {
    const [batches] = await Promise.all([this.listBatches(context, route, facilityId, branchId)]);
    const now = new Date(at).getTime();
    const limit = now + 90 * 86_400_000;
    return {
      itemCount: new Set(
        batches.filter(({ quantityOnHand }) => quantityOnHand > 0).map(({ itemId }) => itemId),
      ).size,
      lowStockBatchCount: batches.filter(
        ({ quantityOnHand, reorderLevel }) => quantityOnHand <= reorderLevel,
      ).length,
      expiredBatchCount: batches.filter(({ expiryDate }) =>
        Boolean(expiryDate && dateTime(expiryDate) + 86_400_000 <= now),
      ).length,
      expiringSoonBatchCount: batches.filter(({ expiryDate }) =>
        Boolean(
          expiryDate &&
          dateTime(expiryDate) + 86_400_000 > now &&
          dateTime(expiryDate) + 86_400_000 <= limit,
        ),
      ).length,
      totalUnits: batches.reduce((sum, row) => sum + row.quantityOnHand, 0),
    };
  }
  async listSuppliers(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<ClinicSupplier[]> {
    const rows = await (
      await this.suppliers(context, route)
    )
      .find({ tenantId: context.tenantId })
      .sort({ name: 1 })
      .toArray();
    return rows.map(stripId);
  }
  async saveSupplier(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    supplier: ClinicSupplier,
  ): Promise<ClinicSupplier | null> {
    try {
      await (
        await this.suppliers(context, route)
      ).insertOne({
        _id: supplier.id as never,
        ...supplier,
        normalizedName: normalize(supplier.name),
      } as never);
      return supplier;
    } catch (error) {
      if (isDuplicate(error)) return null;
      throw error;
    }
  }
  async updateSupplier(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
    version: number,
    active: boolean,
    actorUserId: string,
    at: string,
  ): Promise<InventoryMutationResult<ClinicSupplier>> {
    const collection = await this.suppliers(context, route);
    const result = await collection.updateOne(
      { _id: id as never, tenantId: context.tenantId, version },
      { $set: { active, updatedBy: actorUserId, updatedAt: at }, $inc: { version: 1 } },
    );
    if (!result.matchedCount) return this.missingOrConflict(collection, context.tenantId, id);
    const row = await collection.findOne({ _id: id as never, tenantId: context.tenantId });
    return row ? { kind: 'updated', value: stripId(row) } : { kind: 'not-found' };
  }
  async createPurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
  ): Promise<ClinicPurchaseOrder | null> {
    try {
      await (
        await this.orders(context, route)
      ).insertOne({
        _id: order.id as never,
        ...order,
        branchKey: locationKey(order.branchId),
      } as never);
      return order;
    } catch (error) {
      if (isDuplicate(error)) return null;
      throw error;
    }
  }
  async listPurchaseOrders(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicPurchaseOrder[]> {
    const rows = await (
      await this.orders(context, route)
    )
      .find({ tenantId: context.tenantId, facilityId, branchKey: locationKey(branchId) })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return rows.map(stripId);
  }
  async findPurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicPurchaseOrder | null> {
    const row = await (
      await this.orders(context, route)
    ).findOne({ _id: id as never, tenantId: context.tenantId });
    return row ? stripId(row) : null;
  }
  async updatePurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
    expectedVersion: number,
  ): Promise<InventoryMutationResult<ClinicPurchaseOrder>> {
    const collection = await this.orders(context, route);
    const result = await collection.replaceOne(
      { _id: order.id as never, tenantId: context.tenantId, version: expectedVersion },
      { _id: order.id as never, ...order, branchKey: locationKey(order.branchId) } as never,
    );
    if (!result.matchedCount) return this.missingOrConflict(collection, context.tenantId, order.id);
    return { kind: 'updated', value: { ...order, version: expectedVersion + 1 } };
  }
  async receivePurchaseOrder(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    order: ClinicPurchaseOrder,
    expectedVersion: number,
    batches: ClinicInventoryBatch[],
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicPurchaseOrder>> {
    return this.transaction(context, route, async (db, session) => {
      const orders = db.collection<DocumentOf<ClinicPurchaseOrder>>(COLLECTIONS.orders);
      const result = await orders.replaceOne(
        { _id: order.id as never, tenantId: context.tenantId, version: expectedVersion },
        {
          _id: order.id as never,
          ...order,
          branchKey: locationKey(order.branchId),
          version: expectedVersion + 1,
        } as never,
        { session },
      );
      if (!result.matchedCount)
        return this.missingOrConflict(orders, context.tenantId, order.id, session);
      const actualBatchIds = new Map<string, string>();
      for (const batch of batches) {
        const current = batch.batchNumber
          ? await db.collection<DocumentOf<ClinicInventoryBatch>>(COLLECTIONS.batches).findOne(
              {
                tenantId: context.tenantId,
                facilityId: batch.facilityId,
                branchKey: locationKey(batch.branchId),
                itemId: batch.itemId,
                batchKey: lotKey(batch),
              },
              { session },
            )
          : null;
        if (current) {
          await db.collection(COLLECTIONS.batches).updateOne(
            { _id: current._id as never, tenantId: context.tenantId },
            {
              $inc: { quantityOnHand: batch.quantityOnHand, version: 1 },
              $set: { updatedBy: batch.updatedBy, updatedAt: batch.updatedAt },
            },
            { session },
          );
          actualBatchIds.set(batch.id, String(current._id));
        } else {
          await db.collection(COLLECTIONS.batches).insertOne(
            {
              _id: batch.id as never,
              ...batch,
              branchKey: locationKey(batch.branchId),
              batchKey: lotKey(batch),
            },
            { session },
          );
          actualBatchIds.set(batch.id, batch.id);
        }
      }
      for (const movement of movements) {
        const batchId = actualBatchIds.get(movement.batchId) ?? movement.batchId;
        await db.collection(COLLECTIONS.movements).insertOne(
          {
            _id: movement.id as never,
            ...movement,
            batchId,
            branchKey: locationKey(movement.branchId),
          },
          { session },
        );
      }
      return { kind: 'updated', value: { ...order, version: expectedVersion + 1 } };
    });
  }
  async createTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
  ): Promise<ClinicInventoryTransfer | null> {
    try {
      await (
        await this.transfers(context, route)
      ).insertOne({
        _id: transfer.id as never,
        ...transfer,
        sourceBranchKey: locationKey(transfer.sourceBranchId),
        destinationBranchKey: locationKey(transfer.destinationBranchId),
      } as never);
      return transfer;
    } catch (error) {
      if (isDuplicate(error)) return null;
      throw error;
    }
  }
  async dispatchTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
    sourceVersions: Array<{ batchId: string; version: number }>,
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    if (
      transfer.lines.some((line) => !sourceVersions.some((row) => row.batchId === line.batchId))
    ) {
      return { kind: 'conflict' };
    }
    try {
      return await this.transaction(context, route, async (db, session) => {
        const transfers = db.collection<DocumentOf<ClinicInventoryTransfer>>(COLLECTIONS.transfers);
        const updated = await transfers.replaceOne(
          {
            _id: transfer.id as never,
            tenantId: context.tenantId,
            version: expectedVersion,
            status: 'DRAFT',
          },
          {
            _id: transfer.id as never,
            ...transfer,
            sourceBranchKey: locationKey(transfer.sourceBranchId),
            destinationBranchKey: locationKey(transfer.destinationBranchId),
            version: expectedVersion + 1,
          } as never,
          { session },
        );
        if (!updated.matchedCount)
          return this.missingOrConflict(transfers, context.tenantId, transfer.id, session);
        for (const line of transfer.lines) {
          const version = sourceVersions.find((row) => row.batchId === line.batchId)!.version;
          const changed = await db.collection(COLLECTIONS.batches).updateOne(
            {
              _id: line.batchId as never,
              tenantId: context.tenantId,
              facilityId: transfer.sourceFacilityId,
              branchKey: locationKey(transfer.sourceBranchId),
              version,
              quantityOnHand: { $gte: line.quantity },
            },
            {
              $inc: { quantityOnHand: -line.quantity, version: 1 },
              $set: { updatedBy: transfer.createdBy, updatedAt: transfer.updatedAt },
            },
            { session },
          );
          if (!changed.matchedCount) throw new InventoryStorageConflict();
        }
        for (const movement of movements)
          await db
            .collection(COLLECTIONS.movements)
            .insertOne(
              { _id: movement.id as never, ...movement, branchKey: locationKey(movement.branchId) },
              { session },
            );
        return { kind: 'updated', value: { ...transfer, version: expectedVersion + 1 } };
      });
    } catch (error) {
      if (error instanceof InventoryStorageConflict) return { kind: 'conflict' };
      throw error;
    }
  }
  async findTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    id: string,
  ): Promise<ClinicInventoryTransfer | null> {
    const row = await (
      await this.transfers(context, route)
    ).findOne({ _id: id as never, tenantId: context.tenantId });
    return row ? stripId(row) : null;
  }
  async listTransfers(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    facilityId: string,
    branchId: string | null,
    limit: number,
  ): Promise<ClinicInventoryTransfer[]> {
    const branchKey = locationKey(branchId);
    const rows = await (
      await this.transfers(context, route)
    )
      .find({
        tenantId: context.tenantId,
        $or: [
          { sourceFacilityId: facilityId, sourceBranchKey: branchKey },
          { destinationFacilityId: facilityId, destinationBranchKey: branchKey },
        ],
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return rows.map(stripId);
  }
  async updateTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    const collection = await this.transfers(context, route);
    const result = await collection.replaceOne(
      { _id: transfer.id as never, tenantId: context.tenantId, version: expectedVersion },
      {
        _id: transfer.id as never,
        ...transfer,
        sourceBranchKey: locationKey(transfer.sourceBranchId),
        destinationBranchKey: locationKey(transfer.destinationBranchId),
        version: expectedVersion + 1,
      } as never,
    );
    if (!result.matchedCount)
      return this.missingOrConflict(collection, context.tenantId, transfer.id);
    return { kind: 'updated', value: { ...transfer, version: expectedVersion + 1 } };
  }
  async receiveTransfer(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    transfer: ClinicInventoryTransfer,
    expectedVersion: number,
    batches: ClinicInventoryBatch[],
    movements: ClinicInventoryMovement[],
  ): Promise<InventoryMutationResult<ClinicInventoryTransfer>> {
    return this.transaction(context, route, async (db, session) => {
      const transfers = db.collection<DocumentOf<ClinicInventoryTransfer>>(COLLECTIONS.transfers);
      const changed = await transfers.replaceOne(
        {
          _id: transfer.id as never,
          tenantId: context.tenantId,
          version: expectedVersion,
          status: 'IN_TRANSIT',
        },
        {
          _id: transfer.id as never,
          ...transfer,
          sourceBranchKey: locationKey(transfer.sourceBranchId),
          destinationBranchKey: locationKey(transfer.destinationBranchId),
          version: expectedVersion + 1,
        } as never,
        { session },
      );
      if (!changed.matchedCount)
        return this.missingOrConflict(transfers, context.tenantId, transfer.id, session);
      const actualBatchIds = new Map<string, string>();
      for (const batch of batches) {
        const current = batch.batchNumber
          ? await db.collection<DocumentOf<ClinicInventoryBatch>>(COLLECTIONS.batches).findOne(
              {
                tenantId: context.tenantId,
                facilityId: batch.facilityId,
                branchKey: locationKey(batch.branchId),
                itemId: batch.itemId,
                batchKey: lotKey(batch),
              },
              { session },
            )
          : null;
        if (current) {
          await db.collection(COLLECTIONS.batches).updateOne(
            { _id: current._id as never, tenantId: context.tenantId },
            {
              $inc: { quantityOnHand: batch.quantityOnHand, version: 1 },
              $set: { updatedBy: batch.updatedBy, updatedAt: batch.updatedAt },
            },
            { session },
          );
          actualBatchIds.set(batch.id, String(current._id));
        } else {
          await db.collection(COLLECTIONS.batches).insertOne(
            {
              _id: batch.id as never,
              ...batch,
              branchKey: locationKey(batch.branchId),
              batchKey: lotKey(batch),
            },
            { session },
          );
          actualBatchIds.set(batch.id, batch.id);
        }
      }
      for (const movement of movements) {
        const batchId = actualBatchIds.get(movement.batchId) ?? movement.batchId;
        await db.collection(COLLECTIONS.movements).insertOne(
          {
            _id: movement.id as never,
            ...movement,
            batchId,
            branchKey: locationKey(movement.branchId),
          },
          { session },
        );
      }
      return { kind: 'updated', value: { ...transfer, version: expectedVersion + 1 } };
    });
  }

  private async items(context: TrustedTenantContext, route: TenantStorageRoute) {
    return (await this.database(context, route)).collection<DocumentOf<ClinicInventoryItem>>(
      COLLECTIONS.items,
    );
  }
  private async batches(context: TrustedTenantContext, route: TenantStorageRoute) {
    return (await this.database(context, route)).collection<DocumentOf<ClinicInventoryBatch>>(
      COLLECTIONS.batches,
    );
  }
  private async movements(context: TrustedTenantContext, route: TenantStorageRoute) {
    return (await this.database(context, route)).collection<DocumentOf<ClinicInventoryMovement>>(
      COLLECTIONS.movements,
    );
  }
  private async suppliers(context: TrustedTenantContext, route: TenantStorageRoute) {
    return (await this.database(context, route)).collection<DocumentOf<ClinicSupplier>>(
      COLLECTIONS.suppliers,
    );
  }
  private async orders(context: TrustedTenantContext, route: TenantStorageRoute) {
    return (await this.database(context, route)).collection<DocumentOf<ClinicPurchaseOrder>>(
      COLLECTIONS.orders,
    );
  }
  private async transfers(context: TrustedTenantContext, route: TenantStorageRoute) {
    return (await this.database(context, route)).collection<DocumentOf<ClinicInventoryTransfer>>(
      COLLECTIONS.transfers,
    );
  }

  private async database(context: TrustedTenantContext, route: TenantStorageRoute): Promise<Db> {
    const target = await this.target(context, route);
    const database = await this.clients.getDatabase(target);
    await this.assertIndexes(target, database);
    return database;
  }
  private async transaction<T>(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
    operation: (db: Db, session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const target = await this.target(context, route);
    const database = await this.clients.getDatabase(target);
    await this.assertIndexes(target, database);
    return this.clients.withTransaction(target, operation);
  }
  private async assertIndexes(target: TenantStorageTargetRecord, database: Db): Promise<void> {
    const now = Date.now();
    if ((this.verifiedUntil.get(target.id) ?? 0) > now) return;
    try {
      const indexesByCollection = new Map<string, IndexDescription[]>();
      for (const definition of INVENTORY_INDEXES) {
        let indexes = indexesByCollection.get(definition.collection);
        if (!indexes) {
          indexes = await database.collection(definition.collection).indexes();
          indexesByCollection.set(definition.collection, indexes);
        }
        const found = indexes.some(
          (index) =>
            index.name === definition.name &&
            JSON.stringify(index.key) === JSON.stringify(definition.key) &&
            Boolean(index.unique) === Boolean(definition.unique),
        );
        if (!found) throw new TenantStorageUnavailableError();
      }
      this.verifiedUntil.set(target.id, now + 60_000);
    } catch {
      throw new TenantStorageUnavailableError();
    }
  }
  private async target(
    context: TrustedTenantContext,
    route: TenantStorageRoute,
  ): Promise<TenantStorageTargetRecord> {
    if (!context || !isWellFormedTrustedTenantContext(context))
      throw new TenantContextInvalidError();
    if (!route?.placements?.length) throw new TenantStorageNotConfiguredError();
    if (route.placements.length !== 1) throw new TenantStorageUnavailableError();
    const placement = route.placements[0];
    if (!placement?.placementId) throw new TenantStorageUnavailableError();
    const target = await this.targetResolver.findActivePrimaryTarget(
      context,
      placement.placementId,
    );
    if (
      !target ||
      target.tenantId.toLowerCase() !== context.tenantId.toLowerCase() ||
      target.status !== 'ACTIVE' ||
      !target.isPrimary
    ) {
      throw new TenantStorageNotConfiguredError();
    }
    return target;
  }
  private async missingOrConflict<T extends { _id: string }>(
    collection: Collection<T>,
    tenantId: string,
    id: string,
    session?: ClientSession,
  ): Promise<InventoryMutationResult<never>> {
    const existing = await collection.findOne(
      { _id: id, tenantId } as never,
      session ? { session } : undefined,
    );
    return existing ? { kind: 'conflict' } : { kind: 'not-found' };
  }
}

class InventoryStorageConflict extends Error {}

function stripId<T extends { _id: string }>(row: T): Omit<T, '_id'> {
  const copy = { ...row } as Partial<T>;
  delete copy._id;
  return copy as Omit<T, '_id'>;
}
function locationKey(branchId: string | null): string {
  return branchId ?? 'facility';
}
function lotKey(batch: Pick<ClinicInventoryBatch, 'batchNumber' | 'expiryDate'>): string {
  return batch.batchNumber
    ? `${normalize(batch.batchNumber)}:${batch.expiryDate ?? ''}`
    : randomStableLotKey();
}
function randomStableLotKey(): string {
  return randomUUID();
}
function normalize(value: string): string {
  return value.trim().normalize('NFKC').toLocaleLowerCase('en-US');
}
function dateTime(value: string): number {
  return new Date(`${value}T00:00:00Z`).getTime();
}
function isDuplicate(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}
