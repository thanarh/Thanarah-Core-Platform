export type ClinicInventoryItemKind = 'MEDICATION' | 'GENERAL_SUPPLY';
export type ClinicInventoryAlert = 'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRING_SOON' | 'EXPIRED';
export type ClinicInventoryMovementKind =
  'RECEIPT' | 'ISSUE' | 'RETURN' | 'ADJUSTMENT' | 'TRANSFER_OUT' | 'TRANSFER_IN';
export type ClinicPurchaseOrderStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'READY_TO_PURCHASE'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CANCELLED';
export type ClinicInventoryTransferStatus = 'DRAFT' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';

export interface ClinicInventoryItem {
  id: string;
  tenantId: string;
  sku: string;
  name: string;
  kind: ClinicInventoryItemKind;
  genericName: string | null;
  unitOfMeasure: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  version: number;
}

export interface ClinicInventoryBatch {
  id: string;
  tenantId: string;
  itemId: string;
  facilityId: string;
  branchId: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
  quantityOnHand: number;
  reorderLevel: number;
  unitCostSar: number;
  updatedBy: string;
  updatedAt: string;
  version: number;
}

export interface ClinicInventoryMovement {
  id: string;
  tenantId: string;
  itemId: string;
  batchId: string;
  facilityId: string;
  branchId: string | null;
  kind: ClinicInventoryMovementKind;
  quantity: number;
  reason: string;
  referenceType: 'PURCHASE_ORDER' | 'TRANSFER' | 'MANUAL';
  referenceId: string | null;
  actorUserId: string;
  occurredAt: string;
}

export interface ClinicSupplier {
  id: string;
  tenantId: string;
  name: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  version: number;
}

export interface ClinicPurchaseOrderLine {
  id: string;
  itemId: string;
  itemName: string;
  sku: string;
  unitOfMeasure: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitCostSar: number;
}

export interface ClinicPurchaseOrderHistoryEvent {
  id: string;
  action:
    | 'CREATED'
    | 'SUBMITTED'
    | 'APPROVED'
    | 'REJECTED'
    | 'READY_TO_PURCHASE'
    | 'RECEIVED'
    | 'CANCELLED';
  actorUserId: string;
  occurredAt: string;
  reason: string | null;
}

export interface ClinicPurchaseOrder {
  id: string;
  tenantId: string;
  supplierId: string;
  supplierName: string;
  facilityId: string;
  branchId: string | null;
  status: ClinicPurchaseOrderStatus;
  lines: ClinicPurchaseOrderLine[];
  totalCostSar: number;
  reviewReason: string | null;
  history: ClinicPurchaseOrderHistoryEvent[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface ClinicInventoryTransferLine {
  itemId: string;
  batchId: string;
  itemName: string;
  batchNumber: string | null;
  expiryDate: string | null;
  quantity: number;
  unitCostSar: number;
}

export interface ClinicInventoryTransferHistoryEvent {
  id: string;
  action: 'CREATED' | 'DISPATCHED' | 'RECEIVED' | 'CANCELLED';
  actorUserId: string;
  occurredAt: string;
}

export interface ClinicInventoryTransfer {
  id: string;
  tenantId: string;
  sourceFacilityId: string;
  sourceBranchId: string | null;
  destinationFacilityId: string;
  destinationBranchId: string | null;
  status: ClinicInventoryTransferStatus;
  lines: ClinicInventoryTransferLine[];
  history: ClinicInventoryTransferHistoryEvent[];
  reason: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface ClinicInventoryOverview {
  itemCount: number;
  lowStockBatchCount: number;
  expiredBatchCount: number;
  expiringSoonBatchCount: number;
  totalUnits: number;
}
