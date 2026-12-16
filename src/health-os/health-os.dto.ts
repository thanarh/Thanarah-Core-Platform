import { z } from 'zod';

export const createAllergySchema = z.object({
  patientId: z.string().trim().min(1).max(128),
  allergen: z.string().trim().min(2).max(160),
  category: z.enum(['DRUG', 'FOOD', 'ENVIRONMENT', 'OTHER']).default('DRUG'),
  reaction: z.string().trim().min(2).max(300),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING']).default('MODERATE'),
  notes: z.string().trim().max(500).optional(),
});

export type CreateAllergyInput = z.infer<typeof createAllergySchema>;

export const createVitalsSchema = z.object({
  patientId: z.string().trim().min(1).max(128),
  encounterId: z.string().trim().max(128).optional(),
  systolicBp: z.number().min(40).max(300).optional(),
  diastolicBp: z.number().min(20).max(200).optional(),
  heartRate: z.number().min(20).max(260).optional(),
  temperatureC: z.number().min(30).max(44).optional(),
  spo2: z.number().min(50).max(100).optional(),
  respiratoryRate: z.number().min(4).max(80).optional(),
  weightKg: z.number().min(0.5).max(400).optional(),
  heightCm: z.number().min(30).max(260).optional(),
  notes: z.string().trim().max(500).optional(),
});

export type CreateVitalsInput = z.infer<typeof createVitalsSchema>;

export const medicationSafetyCheckSchema = z.object({
  patientId: z.string().trim().min(1).max(128),
  proposedMedication: z.string().trim().min(2).max(160),
  dose: z.string().trim().max(80).optional(),
});

export type MedicationSafetyCheckInput = z.infer<typeof medicationSafetyCheckSchema>;

export const upsertPharmacyItemSchema = z.object({
  sku: z.string().trim().min(2).max(64),
  medicationName: z.string().trim().min(2).max(180),
  genericName: z.string().trim().max(180).optional(),
  batchNumber: z.string().trim().min(1).max(80),
  expiryDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/u, 'Use YYYY-MM-DD format'),
  quantityOnHand: z.number().int().min(0).max(1_000_000),
  reorderLevel: z.number().int().min(0).max(100_000).default(20),
  unitPriceSar: z.number().min(0).max(1_000_000).default(0),
});

export type UpsertPharmacyItemInput = z.infer<typeof upsertPharmacyItemSchema>;

export const adjustPharmacyStockSchema = z.object({
  delta: z.number().int().min(-100_000).max(100_000),
  reason: z.string().trim().min(2).max(240),
});

export type AdjustPharmacyStockInput = z.infer<typeof adjustPharmacyStockSchema>;

export const analyzeLabValuesSchema = z.object({
  results: z
    .array(
      z.object({
        testName: z.string().trim().min(1).max(160),
        value: z.string().trim().min(1).max(60),
        unit: z.string().trim().max(40).nullable().optional(),
        referenceRange: z.string().trim().max(80).nullable().optional(),
      }),
    )
    .min(1)
    .max(50),
});

export type AnalyzeLabValuesInput = z.infer<typeof analyzeLabValuesSchema>;

export const createTriageSchema = z.object({
  patientId: z.string().trim().min(1).max(128),
  chiefComplaint: z.string().trim().min(2).max(400),
  ctasLevel: z.number().int().min(1).max(5),
  arrivalMode: z.enum(['WALK_IN', 'AMBULANCE', 'REFERRAL']).default('WALK_IN'),
  notes: z.string().trim().max(500).optional(),
});

export type CreateTriageInput = z.infer<typeof createTriageSchema>;

export const upsertBedSchema = z.object({
  wardName: z.string().trim().min(2).max(120),
  roomNumber: z.string().trim().min(1).max(40),
  bedCode: z.string().trim().min(1).max(40),
  bedType: z.enum(['GENERAL', 'ICU', 'ER', 'PEDIATRIC', 'MATERNITY', 'VIP']).default('GENERAL'),
});

export type UpsertBedInput = z.infer<typeof upsertBedSchema>;

export const updateBedStatusSchema = z.object({
  status: z.enum(['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE']),
  patientId: z.string().trim().max(128).nullable().optional(),
});

export type UpdateBedStatusInput = z.infer<typeof updateBedStatusSchema>;

export const createInsuranceClaimSchema = z.object({
  patientId: z.string().trim().min(1).max(128),
  payerName: z.string().trim().min(2).max(160),
  policyNumber: z.string().trim().min(2).max(80),
  serviceSummary: z.string().trim().min(2).max(300),
  claimedAmountSar: z.number().positive().max(10_000_000),
  icd10Code: z.string().trim().max(24).optional(),
});

export type CreateInsuranceClaimInput = z.infer<typeof createInsuranceClaimSchema>;

export const updateInsuranceClaimStatusSchema = z.object({
  status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'DENIED', 'APPEALED']),
  approvedAmountSar: z.number().min(0).max(10_000_000).optional(),
  payerNote: z.string().trim().max(400).optional(),
});

export type UpdateInsuranceClaimStatusInput = z.infer<typeof updateInsuranceClaimStatusSchema>;

export const createPurchaseOrderSchema = z.object({
  supplierName: z.string().trim().min(2).max(160),
  itemSummary: z.string().trim().min(2).max(300),
  quantity: z.number().int().positive().max(1_000_000),
  totalCostSar: z.number().min(0).max(10_000_000),
});

export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

export const provisionStandaloneClinicSchema = z.object({
  clinicNameAr: z.string().trim().min(2).max(160).optional(),
  clinicPhone: z.string().trim().min(7).max(30),
  adminEmail: z.string().trim().email().optional(),
  desiredSlug: z.string().trim().min(2).max(48).optional(),
  customDomain: z.string().trim().max(160).optional(),
});

export type ProvisionStandaloneClinicInput = z.infer<typeof provisionStandaloneClinicSchema>;

export const bindCustomDomainSchema = z.object({
  customDomain: z.string().trim().min(4).max(160),
});

export type BindCustomDomainInput = z.infer<typeof bindCustomDomainSchema>;
