import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TenantAuthorizationGuard } from '../tenant/tenant-authorization.guard';
import { TenantContextGuard } from '../tenant/tenant-context.guard';
import { CurrentTenantContext } from '../tenant/tenant-current-context.decorator';
import { RequireTenantPermissions } from '../tenant/tenant-require-permissions.decorator';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import {
  createInventoryTransferSchema,
  createPurchaseOrderSchema,
  inventoryAvailabilityQuerySchema,
  inventoryBatchSchema,
  inventoryBatchUpdateSchema,
  inventoryItemStatusSchema,
  inventoryListQuerySchema,
  inventoryLocationSchema,
  inventoryMovementActionSchema,
  inventoryTransferTransitionSchema,
  purchaseOrderCancelSchema,
  purchaseOrderReviewSchema,
  purchaseOrderVersionSchema,
  receivePurchaseOrderSchema,
  supplierSchema,
  supplierStatusSchema,
  upsertInventoryItemSchema,
} from './clinic-inventory.dto';
import { ClinicInventoryService } from '../tenant/clinic-inventory.service';

@ApiTags('Clinic inventory and procurement')
@ApiBearerAuth('access-token')
@Controller(`${APP_CONSTANTS.apiVersion}/tenants/:tenantId/clinic-operations`)
@UseGuards(PlatformAuthGuard, TenantContextGuard, TenantAuthorizationGuard)
export class ClinicInventoryController {
  constructor(private readonly inventory: ClinicInventoryService) {}

  @Get('locations')
  @RequireTenantPermissions('tenant.facilities.read', 'tenant.branches.read')
  @ApiOperation({
    summary: 'List active inventory locations within assigned facility and branch scope',
  })
  listLocations(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.inventory.listLocations(context);
  }

  @Get('inventory/catalog')
  @RequireTenantPermissions('tenant.inventory.catalog.read')
  @ApiOperation({
    summary: 'Read active inventory item names and units without batches or cost details',
  })
  listCatalog(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.inventory.listCatalog(context);
  }

  @Get('inventory')
  @RequireTenantPermissions('tenant.inventory.read')
  @ApiOperation({
    summary: 'Read tenant inventory, batches, movements, and stock alerts for a scoped location',
  })
  listInventory(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(inventoryListQuerySchema)) query: Record<string, unknown>,
  ) {
    return this.inventory.listInventory(context, query as never);
  }

  @Get('inventory/availability')
  @RequireTenantPermissions('tenant.inventory.availability.read')
  @ApiOperation({ summary: 'Read availability without batch details or unit costs' })
  listAvailability(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(inventoryAvailabilityQuerySchema)) query: Record<string, unknown>,
  ) {
    return this.inventory.listAvailability(context, query as never);
  }

  @Post('inventory/items')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.inventory.manage')
  createItem(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(upsertInventoryItemSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.createItem(context, body as never);
  }

  @Patch('inventory/items/:itemId/status')
  @RequireTenantPermissions('tenant.inventory.manage')
  setItemStatus(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(inventoryItemStatusSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.setItemStatus(context, itemId, body as never);
  }

  @Post('inventory/batches')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.inventory.manage')
  createBatch(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(inventoryBatchSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.createBatch(context, body as never);
  }

  @Patch('inventory/batches/:batchId')
  @RequireTenantPermissions('tenant.inventory.manage')
  updateBatch(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('batchId') batchId: string,
    @Body(new ZodValidationPipe(inventoryBatchUpdateSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.updateBatch(context, batchId, body as never);
  }

  @Post('inventory/issue')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.inventory.issue')
  issueStock(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(inventoryMovementActionSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.recordMovement(context, { ...body, kind: 'ISSUE' } as never);
  }

  @Post('inventory/returns')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.inventory.return')
  returnStock(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(inventoryMovementActionSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.recordMovement(context, { ...body, kind: 'RETURN' } as never);
  }

  @Post('inventory/adjustments')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.inventory.adjust')
  adjustStock(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(inventoryMovementActionSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.recordMovement(context, { ...body, kind: 'ADJUSTMENT' } as never);
  }

  @Get('suppliers')
  @RequireTenantPermissions('tenant.suppliers.read')
  listSuppliers(@CurrentTenantContext() context: TrustedTenantContext) {
    return this.inventory.listSuppliers(context);
  }

  @Post('suppliers')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.suppliers.manage')
  createSupplier(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(supplierSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.createSupplier(context, body as never);
  }

  @Patch('suppliers/:supplierId/status')
  @RequireTenantPermissions('tenant.suppliers.manage')
  setSupplierStatus(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('supplierId') supplierId: string,
    @Body(new ZodValidationPipe(supplierStatusSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.setSupplierStatus(context, supplierId, body as never);
  }

  @Get('purchase-orders')
  @RequireTenantPermissions('tenant.procurement.read')
  listPurchaseOrders(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(inventoryLocationSchema)) query: Record<string, unknown>,
  ) {
    return this.inventory.listPurchaseOrders(context, query as never);
  }

  @Post('purchase-orders')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.procurement.create')
  createPurchaseOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createPurchaseOrderSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.createPurchaseOrder(context, body as never);
  }

  @Post('purchase-orders/:orderId/submit')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.procurement.create')
  submitPurchaseOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(purchaseOrderVersionSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.transitionPurchaseOrder(context, orderId, {
      ...body,
      action: 'SUBMIT',
    } as never);
  }

  @Post('purchase-orders/:orderId/review')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.procurement.review')
  reviewPurchaseOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(purchaseOrderReviewSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.transitionPurchaseOrder(context, orderId, body as never);
  }

  @Post('purchase-orders/:orderId/ready')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.procurement.ready')
  markPurchaseOrderReady(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(purchaseOrderVersionSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.transitionPurchaseOrder(context, orderId, {
      ...body,
      action: 'READY_TO_PURCHASE',
    } as never);
  }

  @Post('purchase-orders/:orderId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.procurement.cancel')
  cancelPurchaseOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(purchaseOrderCancelSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.transitionPurchaseOrder(context, orderId, {
      ...body,
      action: 'CANCEL',
    } as never);
  }

  @Post('purchase-orders/:orderId/receive')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.procurement.receive', 'tenant.inventory.receive')
  receivePurchaseOrder(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(receivePurchaseOrderSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.receivePurchaseOrder(context, orderId, body as never);
  }

  @Get('transfers')
  @RequireTenantPermissions('tenant.inventory.transfer')
  listTransfers(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Query(new ZodValidationPipe(inventoryLocationSchema)) query: Record<string, unknown>,
  ) {
    return this.inventory.listTransfers(context, query as never);
  }

  @Post('transfers')
  @HttpCode(HttpStatus.CREATED)
  @RequireTenantPermissions('tenant.inventory.transfer')
  createTransfer(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Body(new ZodValidationPipe(createInventoryTransferSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.createTransfer(context, body as never);
  }

  @Post('transfers/:transferId/transition')
  @HttpCode(HttpStatus.OK)
  @RequireTenantPermissions('tenant.inventory.transfer')
  transitionTransfer(
    @CurrentTenantContext() context: TrustedTenantContext,
    @Param('transferId') transferId: string,
    @Body(new ZodValidationPipe(inventoryTransferTransitionSchema)) body: Record<string, unknown>,
  ) {
    return this.inventory.transitionTransfer(context, transferId, body as never);
  }
}
