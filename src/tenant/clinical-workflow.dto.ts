import { z } from 'zod';
const shortTextSchema = z.string().trim().min(1).max(160);
const optionalTextSchema = z.string().trim().max(1000).optional();

export const clinicalWorkIdSchema = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());

export const createPrescriptionSchema = z
  .object({
    encounterId: clinicalWorkIdSchema,
    medicationName: shortTextSchema,
    strength: z.string().trim().max(80).optional(),
    dose: shortTextSchema,
    route: shortTextSchema,
    frequency: shortTextSchema,
    durationDays: z.number().int().min(1).max(365),
    quantity: z.number().positive().max(100000),
    refills: z.number().int().min(0).max(12),
    instructions: optionalTextSchema,
  })
  .strict();

export type CreatePrescriptionInput = z.infer<typeof createPrescriptionSchema>;

export const createLabOrderSchema = z
  .object({
    encounterId: clinicalWorkIdSchema,
    tests: z
      .array(
        z
          .object({
            name: shortTextSchema,
            specimen: z.string().trim().max(100).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    priority: z.enum(['ROUTINE', 'URGENT']),
  })
  .strict();

export type CreateLabOrderInput = z.infer<typeof createLabOrderSchema>;

export const createImagingOrderSchema = z
  .object({
    encounterId: clinicalWorkIdSchema,
    modality: z.enum(['XRAY', 'CT', 'MRI', 'ULTRASOUND', 'MAMMOGRAPHY', 'FLUOROSCOPY', 'OTHER']),
    bodyRegion: shortTextSchema,
    priority: z.enum(['ROUTINE', 'URGENT']),
    indication: optionalTextSchema,
  })
  .strict();

export type CreateImagingOrderInput = z.infer<typeof createImagingOrderSchema>;

export const createInsuranceRequestSchema = z
  .object({
    encounterId: clinicalWorkIdSchema,
    payerName: shortTextSchema,
    serviceDescription: z.string().trim().min(3).max(1000),
    requestNotes: optionalTextSchema,
  })
  .strict();

export type CreateInsuranceRequestInput = z.infer<typeof createInsuranceRequestSchema>;

export const recordLabResultSchema = z
  .object({
    results: z
      .array(
        z
          .object({
            testName: shortTextSchema,
            value: z.string().trim().min(1).max(200),
            unit: z.string().trim().max(40).optional(),
            referenceRange: z.string().trim().max(100).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

export type RecordLabResultInput = z.infer<typeof recordLabResultSchema>;

export const recordImagingReportSchema = z
  .object({
    findings: z.string().trim().min(1).max(4000),
    impression: z.string().trim().min(1).max(2000),
  })
  .strict();

export type RecordImagingReportInput = z.infer<typeof recordImagingReportSchema>;

export const reviewInsuranceRequestSchema = z
  .object({
    decision: z.enum(['APPROVED', 'DENIED']),
    reason: z.string().trim().min(2).max(1000),
  })
  .strict();

export type ReviewInsuranceRequestInput = z.infer<typeof reviewInsuranceRequestSchema>;

export const cancelClinicalWorkSchema = z
  .object({ reason: z.string().trim().min(2).max(500) })
  .strict();

export type CancelClinicalWorkInput = z.infer<typeof cancelClinicalWorkSchema>;

export const listClinicalWorkQuerySchema = z
  .object({
    encounterId: clinicalWorkIdSchema.optional(),
    status: z
      .enum([
        'DRAFT',
        'SIGNED',
        'DISPENSED',
        'ORDERED',
        'RESULTED',
        'REPORTED',
        'SUBMITTED',
        'APPROVED',
        'DENIED',
        'CANCELLED',
      ])
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();

export type ListClinicalWorkQuery = z.infer<typeof listClinicalWorkQuerySchema>;

export const listPatientClinicalOrdersQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(100),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();

export type ListPatientClinicalOrdersQuery = z.infer<typeof listPatientClinicalOrdersQuerySchema>;
