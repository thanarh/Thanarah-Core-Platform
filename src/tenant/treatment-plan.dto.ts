import { z } from 'zod';

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value));
const optionalText = (max: number) =>
  text(max)
    .transform((value) => (value.length ? value : null))
    .optional();

const createPhase = z
  .object({
    serviceId: uuid,
    plannedFor: dateOnly,
    followUpAt: dateOnly.nullable().optional(),
    notes: optionalText(1_000),
    approvalRequired: z.boolean().default(true),
  })
  .strict()
  .refine((value) => !value.followUpAt || value.followUpAt >= value.plannedFor);

export const createTreatmentPlanSchema = z
  .object({
    encounterId: uuid,
    title: text(120).pipe(z.string().min(1)),
    notes: optionalText(2_000),
    phases: z.array(createPhase).min(1).max(30),
  })
  .strict()
  .refine((value) => new TextEncoder().encode(JSON.stringify(value)).byteLength <= 24_000);

export const updateTreatmentPlanPhaseSchema = z
  .object({
    expectedVersion: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    plannedFor: dateOnly.optional(),
    followUpAt: dateOnly.nullable().optional(),
    notes: optionalText(1_000),
    encounterId: uuid.nullable().optional(),
    encounterServiceId: uuid.nullable().optional(),
    invoiceIds: z.array(uuid).max(20).optional(),
  })
  .strict()
  .refine(
    (value) =>
      Object.keys(value).some((key) => key !== 'expectedVersion') &&
      new TextEncoder().encode(JSON.stringify(value)).byteLength <= 12_000,
  );

export const transitionTreatmentPlanPhaseSchema = z
  .object({
    expectedVersion: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    action: z.enum(['APPROVE', 'DECLINE', 'START', 'COMPLETE', 'CANCEL']),
    reason: text(500).optional(),
  })
  .strict()
  .refine(
    (value) =>
      (value.action !== 'DECLINE' && value.action !== 'CANCEL') || Boolean(value.reason?.trim()),
  );

export const cancelTreatmentPlanSchema = z
  .object({
    expectedVersion: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    reason: text(500).pipe(z.string().min(2)),
  })
  .strict();

export const treatmentPlanIdSchema = uuid;
export const treatmentPlanPhaseIdSchema = uuid;

export const listTreatmentPlansQuerySchema = z
  .object({
    patientId: uuid.optional(),
    encounterId: uuid.optional(),
    status: z.enum(['DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export type CreateTreatmentPlanInput = z.infer<typeof createTreatmentPlanSchema>;
export type UpdateTreatmentPlanPhaseInput = z.infer<typeof updateTreatmentPlanPhaseSchema>;
export type TransitionTreatmentPlanPhaseInput = z.infer<typeof transitionTreatmentPlanPhaseSchema>;
export type CancelTreatmentPlanInput = z.infer<typeof cancelTreatmentPlanSchema>;
export type ListTreatmentPlansQuery = z.infer<typeof listTreatmentPlansQuerySchema>;
