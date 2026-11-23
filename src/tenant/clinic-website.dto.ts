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
    consentAccepted: z.literal(true),
  })
  .strict();

export const clinicWebsiteBookingRequestStatusSchema = z
  .object({ status: z.enum(['CONTACTED', 'CLOSED']) })
  .strict();

export const clinicWebsiteBookingRequestIdParamSchema = z.string().uuid();

export type SaveClinicWebsiteDraftInput = z.infer<typeof saveClinicWebsiteDraftSchema>;
export type ClinicWebsiteVersionInput = z.infer<typeof clinicWebsiteVersionBodySchema>;
export type ClinicWebsiteBookingRequestInput = z.infer<
  typeof clinicWebsiteBookingRequestInputSchema
>;
export type ClinicWebsiteBookingRequestStatusInput = z.infer<
  typeof clinicWebsiteBookingRequestStatusSchema
>;
export type ClinicWebsiteBookingRequestStatus = ClinicWebsiteBookingRequestStatusInput['status'];
