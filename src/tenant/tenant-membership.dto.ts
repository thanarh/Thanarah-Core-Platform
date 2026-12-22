import { TenantMembershipStatus } from '../common/domain-enums';
import { z } from 'zod';

export const tenantMembershipIdSchema = z.string().uuid();

export const createTenantMembershipSchema = z
  .object({
    platformUserId: z.string().uuid().optional(),
    platformUserEmail: z.string().trim().email().max(254).transform((email) => email.toLowerCase()).optional(),
  })
  .strict()
  .refine((input) => Boolean(input.platformUserId) !== Boolean(input.platformUserEmail), {
    message: 'Provide exactly one platform user ID or email.',
  });

export const listTenantMembershipsQuerySchema = z
  .object({
    status: z.nativeEnum(TenantMembershipStatus).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export type CreateTenantMembershipInput = z.infer<typeof createTenantMembershipSchema>;
export type ListTenantMembershipsQuery = z.infer<typeof listTenantMembershipsQuerySchema>;
