import { z } from 'zod';
import { clinicWebsiteSlugSchema } from './clinic-website.model';

export const clinicWebsiteExpectedVersionSchema = z.number().int().nonnegative();
export const clinicWebsiteSlugParamSchema = clinicWebsiteSlugSchema;
export const clinicWebsiteVersionParamSchema = z.coerce.number().int().positive();

export const saveClinicWebsiteDraftSchema = z
  .object({
    expectedVersion: clinicWebsiteExpectedVersionSchema,
    draft: z.unknown(),
  })
  .strict();

export const clinicWebsiteVersionBodySchema = z
  .object({ expectedVersion: clinicWebsiteExpectedVersionSchema })
  .strict();

const clinicWebsiteLocalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  });

export const clinicWebsiteContactInputSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    phone: z
      .string()
      .trim()
      .max(24)
      .transform((value) => value.replace(/[() -]/gu, ''))
      .refine((value) => /^(?:\+?[1-9][0-9]{7,14}|0[0-9]{8,14})$/u.test(value)),
    message: z.string().trim().min(2).max(600),
    consentAccepted: z.literal(true),
  })
  .strict();
export type ClinicWebsiteContactInput = z.infer<typeof clinicWebsiteContactInputSchema>;

export const clinicWebsiteBookingRequestInputSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    phone: z
      .string()
      .trim()
      .min(8)
      .max(24)
      .regex(/^[0-9+() -]+$/u)
      .transform((value) => value.replace(/[() -]/gu, ''))
      .refine((value) => /^(?:\+?[1-9][0-9]{7,14}|0[0-9]{8,14})$/u.test(value)),
    doctorId: z.string().uuid().optional().nullable(),
    serviceId: z.string().uuid().optional().nullable(),
    sectionId: z.string().uuid().optional().nullable(),
    branchId: z.string().uuid().optional().nullable(),
    requestedDate: clinicWebsiteLocalDateSchema.optional(),
    requestedStartsAt: z
      .string()
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .optional(),
    requestedEndsAt: z
      .string()
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .optional(),
    consentAccepted: z.literal(true),
  })
  .strict()
  .superRefine((value, context) => {
    const hasRequestedSlot =
      value.requestedDate !== undefined ||
      value.requestedStartsAt !== undefined ||
      value.requestedEndsAt !== undefined;
    if (
      hasRequestedSlot &&
      (value.requestedDate === undefined ||
        value.requestedStartsAt === undefined ||
        value.requestedEndsAt === undefined ||
        value.requestedEndsAt <= value.requestedStartsAt ||
        value.doctorId == null)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requestedStartsAt'],
        message: 'A requested time must include a date, doctor, and valid start/end range',
      });
    }
  });

export const clinicWebsiteAvailabilityQuerySchema = z
  .object({
    date: clinicWebsiteLocalDateSchema,
    sectionId: z.string().uuid().optional(),
    doctorId: z.string().uuid(),
    serviceId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
  })
  .strict();

export const clinicWebsiteBookingRequestStatusSchema = z
  .object({ status: z.enum(['CONTACTED', 'CLOSED']) })
  .strict();

export const clinicWebsiteAssistantInputSchema = z.object({
  question: z.string().trim().min(2).max(500),
});

export type ClinicWebsiteAssistantInput = z.infer<typeof clinicWebsiteAssistantInputSchema>;

export const clinicWebsiteBookingRequestIdParamSchema = z.string().uuid();

export type SaveClinicWebsiteDraftInput = z.infer<typeof saveClinicWebsiteDraftSchema>;
export type ClinicWebsiteVersionInput = z.infer<typeof clinicWebsiteVersionBodySchema>;
export type ClinicWebsiteBookingRequestInput = z.infer<
  typeof clinicWebsiteBookingRequestInputSchema
>;
export type ClinicWebsiteBookingRequestStatusInput = z.infer<
  typeof clinicWebsiteBookingRequestStatusSchema
>;
export type ClinicWebsiteAvailabilityQuery = z.infer<typeof clinicWebsiteAvailabilityQuerySchema>;
export type ClinicWebsiteBookingRequestStatus = ClinicWebsiteBookingRequestStatusInput['status'];
