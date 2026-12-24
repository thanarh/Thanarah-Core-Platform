import { z } from 'zod';

export const customerDomainProjectionSchema = z
  .object({
    tenantId: z.string().uuid(),
    customDomain: z
      .string()
      .min(4)
      .max(253)
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u),
    status: z.enum(['PENDING_DNS', 'VERIFIED']),
    verifiedAt: z.string().datetime().nullable().optional(),
    renderStatus: z.enum(['NOT_CONFIGURED', 'PENDING_DNS', 'VERIFIED', 'ERROR']).optional(),
    renderServiceHostname: z
      .string()
      .regex(/^[a-z0-9.-]+\.onrender\.com$/u)
      .nullable()
      .optional(),
  })
  .strict();

export type CustomerDomainStatus =
  | 'NOT_CONFIGURED'
  | 'PENDING_DNS'
  | 'OWNERSHIP_VERIFIED'
  | 'RENDER_NOT_CONFIGURED'
  | 'RENDER_DNS_PENDING'
  | 'RENDER_VERIFIED'
  | 'RENDER_ERROR';

export function toCustomerDomainStatus(
  ownerStatus: 'PENDING_DNS' | 'VERIFIED',
  renderStatus: 'NOT_CONFIGURED' | 'PENDING_DNS' | 'VERIFIED' | 'ERROR' | undefined,
): CustomerDomainStatus {
  if (ownerStatus === 'PENDING_DNS') return 'PENDING_DNS';
  if (renderStatus === 'PENDING_DNS') return 'RENDER_DNS_PENDING';
  if (renderStatus === 'VERIFIED') return 'RENDER_VERIFIED';
  if (renderStatus === 'ERROR') return 'RENDER_ERROR';
  return renderStatus === 'NOT_CONFIGURED' ? 'RENDER_NOT_CONFIGURED' : 'OWNERSHIP_VERIFIED';
}
