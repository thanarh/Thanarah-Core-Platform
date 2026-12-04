import type { TrustedTenantContext, TrustedTenantStorageContext } from './tenant-context.contract';

declare const tenantStoragePlacementIdBrand: unique symbol;

/** Opaque registry-owned placement reference, not a database name or URI. */
export type TenantStoragePlacementId = string & {
  readonly [tenantStoragePlacementIdBrand]: true;
};

/**
 * Validated storage target returned only by the trusted server-side registry.
 * It avoids re-reading the same target while a repository resolves its route.
 */
export interface TenantStorageResolvedTarget {
  readonly id: string;
  readonly tenantId: string;
  readonly provider: 'MONGODB';
  readonly connectionReference: string;
  readonly databaseName: string;
  readonly status: 'ACTIVE';
  readonly isPrimary: true;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TenantStoragePlacement {
  readonly placementId: TenantStoragePlacementId;
  readonly resolvedTarget?: TenantStorageResolvedTarget;
}

export type NonEmptyReadonlyArray<T> = readonly [T, ...T[]];

/**
 * A resolved tenant can span multiple placements. An empty route is invalid
 * for an operation and must fail closed rather than fall back to global data.
 */
export interface TenantStorageRoute {
  readonly placements: NonEmptyReadonlyArray<TenantStoragePlacement>;
}

/** Server-side placement metadata lookup; never accepts a database name from a caller. */
export interface TenantDatabaseRegistry {
  getPlacements(context: TrustedTenantStorageContext): Promise<readonly TenantStoragePlacement[]>;
}

/** Resolves a non-empty route from trusted context through registry/policy infrastructure. */
export interface TenantStorageResolver {
  resolve(context: TrustedTenantStorageContext): Promise<TenantStorageRoute>;
}

/**
 * Generic tenant-owned repositories require explicit trusted scope for every
 * operation. Implementations must constrain queries to context.tenantId and
 * must not accept an independent tenant selector or use an unscoped fallback.
 * Add operations here only when they preserve that requirement.
 */
export interface TenantScopedRepository<TEntity, TEntityId = string> {
  findById(context: TrustedTenantContext, id: TEntityId): Promise<TEntity | null>;
}
