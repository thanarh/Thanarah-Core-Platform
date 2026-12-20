import { z } from 'zod';

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });

const reportRangeFields = z
  .object({
    facilityId: uuid,
    branchId: uuid.optional(),
    fromDate: localDate,
    toDate: localDate,
  })
  .strict();
type ReportRangeFields = z.infer<typeof reportRangeFields>;

function addRangeIssues(value: ReportRangeFields, context: z.RefinementCtx): void {
  const from = new Date(`${value.fromDate}T00:00:00.000Z`).getTime();
  const to = new Date(`${value.toDate}T00:00:00.000Z`).getTime();
  const dayCount = Math.round((to - from) / 86_400_000);
  if (dayCount < 0) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'fromDate must not be later than toDate',
      path: ['toDate'],
    });
  } else if (dayCount > 365) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'The report range cannot exceed 366 calendar days',
      path: ['toDate'],
    });
  }
}

export const healthOsReportQuerySchema = reportRangeFields.superRefine(addRangeIssues);
export type HealthOsReportQuery = z.infer<typeof healthOsReportQuerySchema>;

export const healthOsSearchQuerySchema = reportRangeFields
  .extend({
    query: z
      .string()
      .transform((value) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim())
      .pipe(z.string().min(2).max(100))
      .refine((value) => !/[\u0000-\u001f\u007f]/u.test(value)),
  })
  .strict()
  .superRefine(addRangeIssues);
export type HealthOsSearchQuery = z.infer<typeof healthOsSearchQuerySchema>;
