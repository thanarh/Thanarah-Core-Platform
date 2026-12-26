import { z } from 'zod';

export const studioProjectKindSchema = z.enum([
  'STORE',
  'SAAS_SYSTEM',
  'BOOKING_APP',
  'CRM_SYSTEM',
]);

export const createStudioProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'المعرّف يجب أن يحتوي أحرفاً إنجليزية صغيرة وأرقاماً وشرطات فقط.')
    .min(3)
    .max(64),
  tagline: z.string().trim().max(240).optional().default(''),
  kind: studioProjectKindSchema.default('STORE'),
  primaryColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .default('#174430'),
});

export const updateStudioProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(240).optional(),
  primaryColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  published: z.boolean().optional(),
});

export const createStudioProductSchema = z.object({
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(400).optional().default(''),
  priceSar: z.number().min(0).max(1_000_000).refine(
    value => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001,
    'أدخل السعر بدقة هللتين.',
  ),
  kind: z.enum(['PHYSICAL', 'DIGITAL', 'SERVICE', 'SUBSCRIPTION_PLAN']).default('PHYSICAL'),
  stock: z.number().int().min(0).max(100_000).optional().default(100),
});

export const createPublicStoreOrderSchema = z.object({
  requestId: z.string().uuid(),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().regex(/^\+?[\d ()-]{7,24}$/),
  notes: z.string().trim().max(300).optional().default(''),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(80),
        quantity: z.number().int().min(1).max(50),
      }),
    )
    .min(1)
    .max(20),
});

export const updateStudioOrderStatusSchema = z.object({
  status: z.enum(['NEW', 'CONFIRMED', 'FULFILLED', 'CANCELLED']),
});

export const studioProductImageSchema = z.object({ data: z.string().min(8).max(700_000).regex(/^[A-Za-z0-9+/]+={0,2}$/) }).strict();
export const updateStudioProductSchema = createStudioProductSchema.partial();
export const studioRecordSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^\+?[\d ()-]{7,24}$/),
  notes: z.string().trim().max(500).default(''),
  status: z.enum(['NEW', 'CONTACTED', 'ACTIVE', 'CLOSED']).default('NEW'),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  planId: z.string().uuid().optional(),
}).strict();
export const updateStudioRecordSchema = studioRecordSchema.partial();
export const publicStudioRequestSchema = studioRecordSchema.omit({ status: true }).extend({
  requestId: z.string().uuid(),
}).strict();
export type PublicStudioRequestInput = z.infer<typeof publicStudioRequestSchema>;
export type StudioRecordInput = z.infer<typeof studioRecordSchema>;
export type UpdateStudioRecordInput = z.infer<typeof updateStudioRecordSchema>;
export type UpdateStudioProductInput = z.infer<typeof updateStudioProductSchema>;

export const studioSlugParamSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .min(3)
  .max(64);

export type StudioProjectKind = z.infer<typeof studioProjectKindSchema>;
export type CreateStudioProjectInput = z.infer<typeof createStudioProjectSchema>;
export type UpdateStudioProjectInput = z.infer<typeof updateStudioProjectSchema>;
export type CreateStudioProductInput = z.infer<typeof createStudioProductSchema>;
export type CreatePublicStoreOrderInput = z.infer<typeof createPublicStoreOrderSchema>;
export type UpdateStudioOrderStatusInput = z.infer<typeof updateStudioOrderStatusSchema>;
