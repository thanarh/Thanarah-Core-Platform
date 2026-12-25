import { TenantStatus } from '../common/domain-enums';
import { z } from 'zod';
import { RESERVED_CLINIC_SUBDOMAINS } from './clinic-subdomain';

export function normalizeTenantSlug(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeTenantName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
}

const tenantSlugSchema = z
  .string()
  .transform(normalizeTenantSlug)
  .pipe(
    z
      .string()
      .min(3)
      .max(63)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .refine((slug) => !RESERVED_CLINIC_SUBDOMAINS.has(slug), {
        message: 'This clinic slug is reserved for platform routing',
      }),
  );

const tenantNameSchema = z.string().transform(normalizeTenantName).pipe(z.string().min(1).max(191));

export const createTenantSchema = z
  .object({
    slug: tenantSlugSchema,
    legalName: tenantNameSchema,
    displayName: tenantNameSchema.optional(),
    clinicAdminPhone: z.string().trim().min(7).max(40),
    clinicAdminEmail: z.string().trim().email().max(254).optional(),
    clinicLogoUrl: z
      .string()
      .regex(/^\/assets\/clinic-logos\/[a-z0-9][a-z0-9_-]*\.(?:png|webp|jpe?g|svg)$/iu)
      .optional(),
  })
  .strict();

export const changeTenantStatusSchema = z
  .object({
    status: z.nativeEnum(TenantStatus),
  })
  .strict();

export const listTenantsQuerySchema = z
  .object({
    status: z.nativeEnum(TenantStatus).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export const tenantIdSchema = z.string().uuid();

export type CreateTenantInput = z.infer<typeof createTenantSchema>;
export type ChangeTenantStatusInput = z.infer<typeof changeTenantStatusSchema>;
export type ListTenantsQuery = z.infer<typeof listTenantsQuerySchema>;
