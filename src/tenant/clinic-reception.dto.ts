import { z } from 'zod';
import { appointmentIdSchema, appointmentLocalDateSchema } from './appointment.dto';
import {
  AppointmentReceptionStatus,
  ClinicOperationalResourceStatus,
  ClinicOperationalResourceType,
} from './clinic-reception.model';

const resourceNameSchema = z
  .string()
  .transform((value) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim())
  .pipe(z.string().min(1).max(80))
  .refine((value) => !/<\/?[a-z][^>]*>/iu.test(value), {
    message: 'Resource name must contain plain text',
  });

export const listReceptionQueueSchema = z
  .object({
    facilityId: appointmentIdSchema,
    branchId: appointmentIdSchema.optional(),
    fromDate: appointmentLocalDateSchema,
    toDate: appointmentLocalDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(100),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
  .refine((query) => !query.toDate || query.fromDate <= query.toDate, {
    message: 'fromDate must not be later than toDate',
    path: ['toDate'],
  });

export const listOperationalResourcesSchema = z
  .object({
    facilityId: appointmentIdSchema,
    branchId: appointmentIdSchema.optional(),
  })
  .strict();

export const createOperationalResourceSchema = z
  .object({
    facilityId: appointmentIdSchema,
    branchId: appointmentIdSchema.nullable().optional(),
    name: resourceNameSchema,
    type: z.enum([
      ClinicOperationalResourceType.ROOM,
      ClinicOperationalResourceType.CHAIR,
      ClinicOperationalResourceType.EQUIPMENT,
    ]),
  })
  .strict();

export const updateOperationalResourceSchema = z
  .object({
    expectedVersion: z.coerce.number().int().min(1),
    name: resourceNameSchema.optional(),
    status: z
      .enum([ClinicOperationalResourceStatus.ACTIVE, ClinicOperationalResourceStatus.INACTIVE])
      .optional(),
  })
  .strict()
  .refine((input) => input.name !== undefined || input.status !== undefined);

export const updateAppointmentReceptionSchema = z
  .object({
    status: z
      .enum([
        AppointmentReceptionStatus.WAITING,
        AppointmentReceptionStatus.CALLED,
        AppointmentReceptionStatus.IN_ROOM,
        AppointmentReceptionStatus.COMPLETED,
        AppointmentReceptionStatus.LEFT,
      ])
      .optional(),
    resourceId: appointmentIdSchema.nullable().optional(),
  })
  .strict()
  .refine((input) => input.status !== undefined || input.resourceId !== undefined);

export type ListReceptionQueueQuery = z.infer<typeof listReceptionQueueSchema>;
export type ListOperationalResourcesQuery = z.infer<typeof listOperationalResourcesSchema>;
export type CreateOperationalResourceInput = z.infer<typeof createOperationalResourceSchema>;
export type UpdateOperationalResourceInput = z.infer<typeof updateOperationalResourceSchema>;
export type UpdateAppointmentReceptionInput = z.infer<
  typeof updateAppointmentReceptionSchema
>;
