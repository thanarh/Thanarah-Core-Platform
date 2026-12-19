import { z } from 'zod';

const uuid = z.string().uuid();

export const inventoryLocationSchema = z.object({
  facilityId: uuid,
  branchId: uuid.nullable().optional(),
});

export const inventoryListQuerySchema = inventoryLocationSchema.extend({
  kind: z.enum(['MEDICATION', 'GENERAL_SUPPLY']).optional(),
  search: z.string().trim().max(120).optional(),
});

export const inventoryAvailabilityQuerySchema = inventoryLocationSchema.extend({
  search: z.string().trim().max(120).optional(),
});

export const upsertInventoryItemSchema = z.object({
  sku: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(180),
  kind: z.enum(['MEDICATION', 'GENERAL_SUPPLY']),
  genericName: z.string().trim().max(180).optional(),
  unitOfMeasure: z.string().trim().min(1).max(32),
});

export const inventoryItemStatusSchema = z.object({
  active: z.boolean(),
  expectedVersion: z.number().int().positive(),
});

export const inventoryMovementActionSchema = z.object({
  batchId: uuid,
  adjustmentDirection: z.enum(['INCREASE', 'DECREASE']).optional(),
  quantity: z.number().int().positive().max(100_000),
  reason: z.string().trim().min(2).max(240),
  expectedVersion: z.number().int().positive(),
});

export const inventoryBatchSchema = inventoryLocationSchema.extend({
  itemId: uuid,
  batchNumber: z.string().trim().max(80).optional(),
  expiryDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .nullable()
    .optional(),
  quantityOnHand: z.literal(0),
  reorderLevel: z.number().int().min(0).max(100_000),
  unitCostSar: z.number().min(0).max(1_000_000),
});

export const inventoryBatchUpdateSchema = z.object({
  reorderLevel: z.number().int().min(0).max(100_000),
  expectedVersion: z.number().int().positive(),
});

export const supplierSchema = z.object({
  name: z.string().trim().min(2).max(160),
});

export const supplierStatusSchema = z.object({
  active: z.boolean(),
  expectedVersion: z.number().int().positive(),
});

export const createPurchaseOrderSchema = inventoryLocationSchema.extend({
  supplierId: uuid,
  lines: z
    .array(
      z.object({
        itemId: uuid,
        quantity: z.number().int().positive().max(100_000),
        unitCostSar: z.number().min(0).max(1_000_000),
      }),
    )
    .min(1)
    .max(100),
});

export const purchaseOrderVersionSchema = z.object({
  expectedVersion: z.number().int().positive(),
});

export const purchaseOrderCancelSchema = purchaseOrderVersionSchema.extend({
  reason: z.string().trim().max(240).optional(),
});

export const purchaseOrderReviewSchema = purchaseOrderCancelSchema.extend({
  action: z.enum(['APPROVE', 'REJECT']),
});

export const purchaseOrderTransitionSchema = purchaseOrderCancelSchema.extend({
  action: z.enum(['SUBMIT', 'APPROVE', 'REJECT', 'READY_TO_PURCHASE', 'CANCEL']),
});

export const receivePurchaseOrderSchema = z.object({
  expectedVersion: z.number().int().positive(),
  lines: z
    .array(
      z.object({
        lineId: uuid,
        quantity: z.number().int().positive().max(100_000),
        batchNumber: z.string().trim().max(80).optional(),
        expiryDate: z
          .string()
          .trim()
          .regex(/^\d{4}-\d{2}-\d{2}$/u)
          .nullable()
          .optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const createInventoryTransferSchema = z.object({
  sourceFacilityId: uuid,
  sourceBranchId: uuid.nullable().optional(),
  destinationFacilityId: uuid,
  destinationBranchId: uuid.nullable().optional(),
  lines: z
    .array(
      z.object({
        batchId: uuid,
        quantity: z.number().int().positive().max(100_000),
      }),
    )
    .min(1)
    .max(100),
  reason: z.string().trim().min(2).max(240),
});

export const inventoryTransferTransitionSchema = z.object({
  action: z.enum(['DISPATCH', 'RECEIVE', 'CANCEL']),
  expectedVersion: z.number().int().positive(),
});

export type InventoryLocationQuery = z.infer<typeof inventoryLocationSchema>;
export type InventoryListQuery = z.infer<typeof inventoryListQuerySchema>;
export type InventoryAvailabilityQuery = z.infer<typeof inventoryAvailabilityQuerySchema>;
export type UpsertInventoryItemInput = z.infer<typeof upsertInventoryItemSchema>;
export type InventoryItemStatusInput = z.infer<typeof inventoryItemStatusSchema>;
export type InventoryMovementActionInput = z.infer<typeof inventoryMovementActionSchema>;
export type InventoryMovementInput = InventoryMovementActionInput & {
  kind: 'ISSUE' | 'RETURN' | 'ADJUSTMENT';
};
export type InventoryBatchInput = z.infer<typeof inventoryBatchSchema>;
export type InventoryBatchUpdateInput = z.infer<typeof inventoryBatchUpdateSchema>;
export type SupplierInput = z.infer<typeof supplierSchema>;
export type SupplierStatusInput = z.infer<typeof supplierStatusSchema>;
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;
export type PurchaseOrderTransitionInput = z.infer<typeof purchaseOrderTransitionSchema>;
export type ReceivePurchaseOrderInput = z.infer<typeof receivePurchaseOrderSchema>;
export type CreateInventoryTransferInput = z.infer<typeof createInventoryTransferSchema>;
export type InventoryTransferTransitionInput = z.infer<typeof inventoryTransferTransitionSchema>;
