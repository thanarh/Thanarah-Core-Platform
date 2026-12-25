import {
  CanActivate,
  BadRequestException,
  ExecutionContext,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AuthenticationError } from '../auth/errors/auth.errors';
import { TenantContextInvalidError, TenantContextRequiredError } from './tenant-context.contract';
import {
  TenantPermissionDeniedError,
  TenantPermissionRequirementMissingError,
} from './tenant-authorization.errors';
import { TenantAuthorizationService } from './tenant-authorization.service';
import type { TenantPermissionCode } from './tenant-authorization.constants';
import { TENANT_REQUIRED_PERMISSIONS } from './tenant-require-permissions.decorator';
import { isTrustedPlatformSuperAdminTenantContext } from './tenant-context.contract';
import { PlatformAuditService } from '../platform-security/platform-audit.service';

@Injectable()
export class TenantAuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: TenantAuthorizationService,
    @Optional() @Inject(PlatformAuditService) private readonly audit?: PlatformAuditService,
  ) {}

  async canActivate(executionContext: ExecutionContext): Promise<boolean> {
    const request = executionContext.switchToHttp().getRequest<FastifyRequest>();
    const authenticatedPlatformUser = request.authenticatedPlatformUser;
    if (!authenticatedPlatformUser) {
      throw new AuthenticationError('AUTH_TOKEN_MISSING', 'Authorization token is required');
    }
    if (typeof authenticatedPlatformUser.userId !== 'string') {
      throw new AuthenticationError('AUTH_TOKEN_INVALID', 'Authorization token is invalid');
    }

    const trustedTenantContext = request.trustedTenantContext;
    if (!trustedTenantContext) throw new TenantContextRequiredError();

    const routeTenantId = (request.params as Record<string, unknown> | undefined)?.tenantId;
    if (
      typeof trustedTenantContext.tenantId !== 'string' ||
      typeof trustedTenantContext.platformUserId !== 'string' ||
      typeof routeTenantId !== 'string' ||
      routeTenantId.toLowerCase() !== trustedTenantContext.tenantId.toLowerCase() ||
      authenticatedPlatformUser.userId.toLowerCase() !==
        trustedTenantContext.platformUserId.toLowerCase()
    ) {
      throw new TenantContextInvalidError();
    }

    const requiredPermissions = this.reflector.getAllAndOverride<TenantPermissionCode[]>(
      TENANT_REQUIRED_PERMISSIONS,
      [executionContext.getHandler(), executionContext.getClass()],
    );
    if (!requiredPermissions?.length) throw new TenantPermissionRequirementMissingError();

    for (const permissionCode of requiredPermissions) {
      await this.authorization.authorize(trustedTenantContext, permissionCode);
    }
    if (isTrustedPlatformSuperAdminTenantContext(trustedTenantContext)) {
      await this.auditPlatformClinicalAccess(request, trustedTenantContext);
    }
    return true;
  }

  private async auditPlatformClinicalAccess(
    request: FastifyRequest,
    context: NonNullable<FastifyRequest['trustedTenantContext']>,
  ): Promise<void> {
    const path = request.url.split('?')[0] || '';
    const pathSegments = path.split('/').filter(Boolean);
    const resource = pathSegments[4];
    const subresource = resource === 'health-os' ? pathSegments[5] : undefined;
    const resourceType = this.clinicalResourceType(resource, subresource, pathSegments[6]);
    if (!resourceType) return;
    if (request.method.toUpperCase() === 'DELETE') {
      throw new TenantPermissionDeniedError();
    }
    if (!this.audit) throw new ServiceUnavailableException('Clinical access audit is unavailable.');
    const params = request.params as Record<string, unknown> | undefined;
    const resourceId =
      params?.patientId ??
      params?.encounterId ??
      params?.appointmentId ??
      params?.invoiceId ??
      params?.transferId ??
      params?.orderId;
    const method = request.method.toUpperCase();
    const action = /\/export(?:\/|$)/u.test(path)
      ? 'EXPORT'
      : /\/print(?:\/|$)/u.test(path)
        ? 'PRINT'
        : method === 'GET'
          ? resourceId
            ? 'VIEW'
            : 'SEARCH'
          : /\/(?:deactivate|archive)(?:\/|$)/u.test(path)
            ? 'ARCHIVE'
            : /\/(?:activate|restore)(?:\/|$)/u.test(path)
              ? 'RESTORE'
              : 'EDIT';
    const body = request.body;
    const bodyReason =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).reason
        : undefined;
    const headerReason = request.headers['x-clinical-access-reason'];
    const reason =
      typeof bodyReason === 'string'
        ? bodyReason
        : typeof headerReason === 'string'
          ? headerReason
          : method === 'GET'
            ? 'Platform SUPER_ADMIN clinical view'
            : '';
    if (method !== 'GET' && !reason.trim()) {
      throw new BadRequestException({
        code: 'CLINICAL_ACCESS_REASON_REQUIRED',
        message: 'A reason is required for platform SUPER_ADMIN clinical changes.',
      });
    }
    const userAgent = request.headers['user-agent'];
    await this.audit.recordClinicSensitiveAction({
      action,
      resourceType,
      ...(typeof resourceId === 'string' ? { resourceId } : {}),
      actorUserId: context.platformUserId,
      subjectTenantId: context.tenantId,
      ...(request.authenticatedPlatformUser?.sessionId
        ? { sessionId: request.authenticatedPlatformUser.sessionId }
        : {}),
      ...(typeof request.id === 'string' ? { requestId: request.id } : {}),
      ...(typeof request.ip === 'string' ? { ipAddress: request.ip } : {}),
      ...(typeof userAgent === 'string' ? { userAgent } : {}),
      reason,
    });
  }

  private clinicalResourceType(
    resource: string | undefined,
    subresource?: string,
    nestedResource?: string,
  ):
    | 'PATIENT'
    | 'ENCOUNTER'
    | 'APPOINTMENT'
    | 'INVOICE'
    | 'REPORT'
    | 'INVENTORY'
    | 'INSURANCE_CLAIM'
    | null {
    if (resource === 'patients') return 'PATIENT';
    if (
      ['encounters', 'treatment-plans', 'prescriptions', 'labs', 'imaging'].includes(resource || '')
    )
      return 'ENCOUNTER';
    if (resource === 'appointments') return 'APPOINTMENT';
    if (resource === 'finance') return 'INVOICE';
    if (resource === 'clinic-operations') return 'INVENTORY';
    if (resource === 'insurance') return 'INSURANCE_CLAIM';
    if (resource === 'health-os') {
      if (
        ['patients', 'allergies', 'vitals', 'medication-safety', 'fhir'].includes(subresource || '')
      )
        return 'PATIENT';
      if (
        [
          'encounters',
          'treatment-plans',
          'prescriptions',
          'labs',
          'imaging',
          'lab-intelligence',
        ].includes(subresource || '')
      )
        return 'ENCOUNTER';
      if (subresource === 'hms') return nestedResource === 'beds' ? 'INVENTORY' : 'ENCOUNTER';
      if (subresource === 'rcm') return 'INSURANCE_CLAIM';
      if (subresource === 'analytics') return 'REPORT';
      return null;
    }
    if (['reports', 'analytics'].includes(resource || '')) return 'REPORT';
    return null;
  }
}
