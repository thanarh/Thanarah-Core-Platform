import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';

declare const tenantIdBrand: unique symbol;
declare const tenantMembershipIdBrand: unique symbol;
declare const validatedTenantMembershipBrand: unique symbol;
declare const trustedTenantContextBrand: unique symbol;
declare const trustedPatientPortalContextBrand: unique symbol;
const trustedPlatformSuperAdminTenantContextBrand: unique symbol = Symbol(
  'trustedPlatformSuperAdminTenantContext',
);
const trustedPublicClinicWebsiteContextBrand: unique symbol = Symbol(
  'trustedPublicClinicWebsiteContext',
);

export type TenantId = string & { readonly [tenantIdBrand]: true };
export type TenantMembershipId = string & { readonly [tenantMembershipIdBrand]: true };

/**
 * A server-validated membership. Its opaque brand prevents request-shaped
 * objects from being passed directly to the tenant-context factory.
 */
export interface ValidatedTenantMembership {
  readonly tenantId: TenantId;
  readonly membershipId: TenantMembershipId;
  readonly platformUserId: string;
  readonly [validatedTenantMembershipBrand]: true;
}

/**
 * Ordinary tenant users must validate membership against trusted platform
 * data. tenantIdCandidate is only a selector, never proof of access.
 */
export interface TenantMembershipValidator {
  validateMembership(input: {
    readonly authenticatedPlatformUser: AuthenticatedPlatformUser;
    readonly tenantIdCandidate: string;
  }): Promise<ValidatedTenantMembership>;
}

/**
 * Opaque server-side tenant scope. Membership-backed users and the separately
 * marked platform-support context keep their identities distinct.
 */
export interface TrustedTenantMembershipContext {
  readonly tenantId: TenantId;
  readonly membershipId: TenantMembershipId;
  readonly platformUserId: string;
  readonly [trustedTenantContextBrand]: true;
}

export interface TrustedPlatformSuperAdminTenantContext {
  readonly tenantId: TenantId;
  readonly membershipId: null;
  readonly platformUserId: string;
  readonly platformSuperAdminAccess: true;
  readonly [trustedPlatformSuperAdminTenantContextBrand]: true;
  readonly [trustedTenantContextBrand]: true;
}

export type TrustedTenantContext =
  TrustedTenantMembershipContext | TrustedPlatformSuperAdminTenantContext;

/** A route-selected tenant scope created only after server-side SUPER_ADMIN validation. */
export function createTrustedPlatformSuperAdminTenantContext(
  tenantId: string,
  platformUserId: string,
): TrustedPlatformSuperAdminTenantContext {
  if (
    typeof tenantId !== 'string' ||
    !tenantContextUuidPattern.test(tenantId) ||
    typeof platformUserId !== 'string' ||
    !tenantContextUuidPattern.test(platformUserId)
  ) {
    throw new TenantContextInvalidError();
  }
  return Object.freeze({
    tenantId: tenantId as TenantId,
    membershipId: null,
    platformUserId,
    platformSuperAdminAccess: true as const,
    [trustedPlatformSuperAdminTenantContextBrand]: true as const,
  }) as TrustedPlatformSuperAdminTenantContext;
}

export function isTrustedPlatformSuperAdminTenantContext(
  value: unknown,
): value is TrustedPlatformSuperAdminTenantContext {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const context = value as Record<PropertyKey, unknown>;
  return (
    context.platformSuperAdminAccess === true &&
    context[trustedPlatformSuperAdminTenantContextBrand] === true &&
    typeof context.tenantId === 'string' &&
    tenantContextUuidPattern.test(context.tenantId) &&
    typeof context.platformUserId === 'string' &&
    tenantContextUuidPattern.test(context.platformUserId) &&
    context.membershipId === null
  );
}

/** Actor identifier for legacy audit inputs that still use membership-shaped fields. */
export function tenantContextActorId(context: TrustedTenantContext): string {
  return context.membershipId ?? context.platformUserId;
}

export function hasValidTenantActorIdentity(context: TrustedTenantContext): boolean {
  if (isTrustedPlatformSuperAdminTenantContext(context)) return true;
  return (
    typeof context.membershipId === 'string' &&
    tenantContextUuidPattern.test(context.membershipId) &&
    tenantContextUuidPattern.test(context.platformUserId)
  );
}

/**
 * A narrowly scoped context for patient self-service. It is created only by
 * the patient portal after matching the authenticated account and verifying
 * control of the phone stored on that patient's tenant record.
 */
export interface TrustedPatientPortalContext {
  readonly tenantId: TenantId;
  readonly platformUserId: string;
  readonly [trustedPatientPortalContextBrand]: true;
}

/**
 * Read-only tenant scope established by resolving an actually published clinic
 * website. Appointment storage exposes only busy intervals for this scope.
 */
export interface TrustedPublicClinicWebsiteContext {
  readonly tenantId: TenantId;
  readonly websiteSlug: string;
  readonly [trustedPublicClinicWebsiteContextBrand]: true;
}

export type TrustedTenantStorageContext =
  TrustedTenantContext | TrustedPatientPortalContext | TrustedPublicClinicWebsiteContext;

const tenantContextUuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isWellFormedTrustedTenantContext(value: unknown): value is TrustedTenantContext {
  if (isTrustedPlatformSuperAdminTenantContext(value)) return true;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const context = value as Record<string, unknown>;
  return (
    typeof context.tenantId === 'string' &&
    tenantContextUuidPattern.test(context.tenantId) &&
    typeof context.membershipId === 'string' &&
    tenantContextUuidPattern.test(context.membershipId) &&
    typeof context.platformUserId === 'string' &&
    context.platformUserId.trim().length > 0
  );
}

export function isWellFormedTrustedPatientPortalContext(
  value: unknown,
): value is TrustedPatientPortalContext {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const context = value as Record<string, unknown>;
  return (
    typeof context.tenantId === 'string' &&
    tenantContextUuidPattern.test(context.tenantId) &&
    typeof context.platformUserId === 'string' &&
    context.platformUserId.trim().length > 0
  );
}

export function createTrustedPublicClinicWebsiteContext(
  tenantId: string,
  websiteSlug: string,
): TrustedPublicClinicWebsiteContext {
  if (
    typeof tenantId !== 'string' ||
    !tenantContextUuidPattern.test(tenantId) ||
    typeof websiteSlug !== 'string' ||
    !/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u.test(websiteSlug)
  ) {
    throw new TenantContextInvalidError();
  }
  return {
    tenantId: tenantId as TenantId,
    websiteSlug,
    [trustedPublicClinicWebsiteContextBrand]: true,
  };
}

export function isWellFormedTrustedPublicClinicWebsiteContext(
  value: unknown,
): value is TrustedPublicClinicWebsiteContext {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const context = value as Record<PropertyKey, unknown>;
  return (
    typeof context.tenantId === 'string' &&
    tenantContextUuidPattern.test(context.tenantId) &&
    typeof context.websiteSlug === 'string' &&
    /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/u.test(context.websiteSlug) &&
    context[trustedPublicClinicWebsiteContextBrand] === true
  );
}

export function isWellFormedTrustedTenantStorageContext(
  value: unknown,
): value is TrustedTenantStorageContext {
  return (
    isWellFormedTrustedTenantContext(value) ||
    isWellFormedTrustedPatientPortalContext(value) ||
    isWellFormedTrustedPublicClinicWebsiteContext(value)
  );
}

export interface TrustedTenantContextFactory {
  fromValidatedMembership(membership: ValidatedTenantMembership): TrustedTenantContext;
}

/** Tenant authorization is a separate decision from platform authentication. */
export interface TenantAuthorizationService {
  authorize(context: TrustedTenantContext, permissionCode: string): Promise<void>;
  /** Resolve current grants in one membership snapshot; denied candidates are audited. */
  getGrantedPermissionCodes(
    context: TrustedTenantContext,
    permissionCodes: readonly string[],
  ): Promise<string[]>;
}

export class TenantContextRequiredError extends ForbiddenException {
  constructor() {
    super({
      code: 'TENANT_CONTEXT_REQUIRED',
      message: 'A trusted tenant context is required',
    });
  }
}

export class TenantContextInvalidError extends ForbiddenException {
  constructor() {
    super({
      code: 'TENANT_CONTEXT_INVALID',
      message: 'The trusted tenant context is invalid',
    });
  }
}
