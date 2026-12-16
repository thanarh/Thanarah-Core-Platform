import { Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import { ConfigService } from '../config/config.service';
import type {
  AdjustPharmacyStockInput,
  AnalyzeLabValuesInput,
  CreateAllergyInput,
  CreateInsuranceClaimInput,
  CreatePurchaseOrderInput,
  CreateTriageInput,
  CreateVitalsInput,
  MedicationSafetyCheckInput,
  UpdateBedStatusInput,
  UpdateInsuranceClaimStatusInput,
  UpsertBedInput,
  UpsertPharmacyItemInput,
} from './health-os.dto';

export interface PatientAllergyRecord {
  id: string;
  tenantId: string;
  patientId: string;
  allergen: string;
  category: 'DRUG' | 'FOOD' | 'ENVIRONMENT' | 'OTHER';
  reaction: string;
  severity: 'MILD' | 'MODERATE' | 'SEVERE' | 'LIFE_THREATENING';
  status: 'ACTIVE' | 'RESOLVED';
  notes: string | null;
  recordedBy: string;
  createdAt: string;
}

export interface PatientVitalFlag {
  metric: string;
  level: 'HIGH' | 'LOW' | 'CRITICAL';
  messageAr: string;
  messageEn: string;
}

export interface PatientVitalsRecord {
  id: string;
  tenantId: string;
  patientId: string;
  encounterId: string | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  heartRate: number | null;
  temperatureC: number | null;
  spo2: number | null;
  respiratoryRate: number | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  flags: PatientVitalFlag[];
  notes: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface MedicationSafetyAlert {
  type: 'ALLERGY_CONFLICT' | 'DUPLICATE_THERAPY' | 'DRUG_INTERACTION';
  severity: 'CRITICAL' | 'MAJOR' | 'MODERATE';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
}

export interface MedicationSafetyResult {
  patientId: string;
  proposedMedication: string;
  overallStatus: 'CRITICAL' | 'MAJOR' | 'MODERATE' | 'SAFE';
  alerts: MedicationSafetyAlert[];
  disclaimerAr: string;
  disclaimerEn: string;
  checkedAt: string;
}

export interface LabIntelligenceFinding {
  testName: string;
  value: string;
  numericValue: number | null;
  unit: string | null;
  referenceRange: string | null;
  status: 'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL' | 'UNPARSED';
  noteAr: string;
  noteEn: string;
}

export interface PharmacyInventoryItem {
  id: string;
  tenantId: string;
  sku: string;
  medicationName: string;
  genericName: string | null;
  batchNumber: string;
  expiryDate: string;
  quantityOnHand: number;
  reorderLevel: number;
  unitPriceSar: number;
  alerts: Array<'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRING_SOON' | 'EXPIRED'>;
  updatedBy: string;
  updatedAt: string;
}

export interface TimelineEntry {
  id: string;
  occurredAt: string;
  category: 'VITALS' | 'ALLERGY' | 'APPOINTMENT' | 'ENCOUNTER' | 'LAB' | 'IMAGING' | 'PRESCRIPTION' | 'INSURANCE';
  title: string;
  summary: string;
  status: string;
  source: string;
}

const ALLERGY_CLASSES: Array<{ group: string; keywords: string[] }> = [
  {
    group: 'Penicillin / Beta-Lactam',
    keywords: ['penicillin', 'amoxicillin', 'augmentin', 'ampicillin', 'بنسلين', 'اموكسيسيلين', 'اوغمنتين'],
  },
  {
    group: 'NSAIDs / Aspirin',
    keywords: ['nsaid', 'ibuprofen', 'diclofenac', 'voltaren', 'naproxen', 'aspirin', 'ايبوبروفين', 'فولتارين', 'اسبرين', 'بروفين'],
  },
  {
    group: 'Sulfonamides',
    keywords: ['sulfa', 'sulfamethoxazole', 'bactrim', 'سلفا'],
  },
  {
    group: 'Macrolides',
    keywords: ['azithromycin', 'clarithromycin', 'erythromycin', 'ازيثرومايسين'],
  },
];

const INTERACTION_RULES: Array<{
  a: string[];
  b: string[];
  severity: 'CRITICAL' | 'MAJOR' | 'MODERATE';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
}> = [
  {
    a: ['warfarin', 'وارفارين'],
    b: ['aspirin', 'ibuprofen', 'diclofenac', 'naproxen', 'voltaren', 'اسبرين', 'بروفين', 'فولتارين'],
    severity: 'CRITICAL',
    titleAr: 'خطر نزيف شديد (مضاد تخثر + مسكن التهاب)',
    titleEn: 'Major bleeding risk (Anticoagulant + NSAID/Aspirin)',
    detailAr: 'الجمع بين الوارفارين ومضادات الالتهاب غير الستيرويدية أو الأسبرين يرفع خطر النزيف الهضمي بشكل حرج.',
    detailEn: 'Combining warfarin with NSAIDs or aspirin significantly elevates GI and systemic bleeding risk.',
  },
  {
    a: ['sildenafil', 'tadalafil', 'سيلدينافيل'],
    b: ['nitroglycerin', 'isosorbide', 'نتروجليسرين'],
    severity: 'CRITICAL',
    titleAr: 'هبوط ضغط دم حاد (نترات + مثبطات PDE5)',
    titleEn: 'Severe hypotension risk (Nitrates + PDE5 inhibitors)',
    detailAr: 'يُمنع الجمع بين النترات ومثبطات PDE5 بسبب خطر هبوط الضغط الحاد المهدد للحياة.',
    detailEn: 'Concurrent nitrates and PDE5 inhibitors are contraindicated due to severe hypotension.',
  },
  {
    a: ['ssri', 'fluoxetine', 'sertraline', 'escitalopram', 'سيرترالين', 'فلوكستين'],
    b: ['tramadol', 'ترامادول'],
    severity: 'MAJOR',
    titleAr: 'خطر متلازمة السيروتونين والتشنجات',
    titleEn: 'Serotonin syndrome & seizure risk',
    detailAr: 'الجمع بين الترامادول ومثبطات امتصاص السيروتونين يرفع خطر متلازمة السيروتونين.',
    detailEn: 'Co-administration of tramadol with SSRIs increases serotonin syndrome and seizure risk.',
  },
  {
    a: ['atorvastatin', 'simvastatin', 'اتورفاستاتين', 'سيمفاستاتين'],
    b: ['clarithromycin', 'erythromycin', 'كلاريثروميسين'],
    severity: 'MAJOR',
    titleAr: 'خطر انحلال العضلات (ستاتين + ماكرولايد)',
    titleEn: 'Myopathy / rhabdomyolysis risk (Statin + Macrolide)',
    detailAr: 'المضاد الحيوي يثبط أيض الستاتين ويرفع مستواه في الدم؛ يُنصح ببديل آمن أو إيقاف مؤقت بعد تقييم الطبيب.',
    detailEn: 'Macrolides inhibit CYP3A4 statin metabolism, increasing myopathy risk.',
  },
];

function norm(value: string): string {
  return value.trim().toLowerCase();
}

export function evaluateVitalFlags(input: CreateVitalsInput): PatientVitalFlag[] {
  const flags: PatientVitalFlag[] = [];
  if (input.systolicBp !== undefined) {
    if (input.systolicBp >= 180) {
      flags.push({
        metric: 'systolicBp',
        level: 'CRITICAL',
        messageAr: `ضغط انقباضي حرج (${input.systolicBp} mmHg)`,
        messageEn: `Hypertensive crisis systolic BP (${input.systolicBp} mmHg)`,
      });
    } else if (input.systolicBp >= 140) {
      flags.push({
        metric: 'systolicBp',
        level: 'HIGH',
        messageAr: `ارتفاع ضغط انقباضي (${input.systolicBp} mmHg)`,
        messageEn: `Elevated systolic BP (${input.systolicBp} mmHg)`,
      });
    } else if (input.systolicBp < 90) {
      flags.push({
        metric: 'systolicBp',
        level: 'CRITICAL',
        messageAr: `هبوط ضغط انقباضي (${input.systolicBp} mmHg)`,
        messageEn: `Hypotension systolic BP (${input.systolicBp} mmHg)`,
      });
    }
  }
  if (input.spo2 !== undefined) {
    if (input.spo2 < 90) {
      flags.push({
        metric: 'spo2',
        level: 'CRITICAL',
        messageAr: `انخفاض أكسجين حرج (${input.spo2}%)`,
        messageEn: `Critical hypoxia SpO2 (${input.spo2}%)`,
      });
    } else if (input.spo2 < 95) {
      flags.push({
        metric: 'spo2',
        level: 'LOW',
        messageAr: `انخفاض أكسجين الدم (${input.spo2}%)`,
        messageEn: `Low SpO2 (${input.spo2}%)`,
      });
    }
  }
  if (input.temperatureC !== undefined) {
    if (input.temperatureC >= 39.5) {
      flags.push({
        metric: 'temperatureC',
        level: 'CRITICAL',
        messageAr: `حمى شديدة (${input.temperatureC}°C)`,
        messageEn: `High-grade fever (${input.temperatureC}°C)`,
      });
    } else if (input.temperatureC >= 38.0) {
      flags.push({
        metric: 'temperatureC',
        level: 'HIGH',
        messageAr: `ارتفاع حرارة (${input.temperatureC}°C)`,
        messageEn: `Fever (${input.temperatureC}°C)`,
      });
    }
  }
  if (input.heartRate !== undefined) {
    if (input.heartRate > 120 || input.heartRate < 45) {
      flags.push({
        metric: 'heartRate',
        level: 'CRITICAL',
        messageAr: `اضطراب نبض حرج (${input.heartRate} bpm)`,
        messageEn: `Critical heart rate (${input.heartRate} bpm)`,
      });
    } else if (input.heartRate > 100 || input.heartRate < 55) {
      flags.push({
        metric: 'heartRate',
        level: input.heartRate > 100 ? 'HIGH' : 'LOW',
        messageAr: `نبض خارج النطاق المعتاد (${input.heartRate} bpm)`,
        messageEn: `Abnormal heart rate (${input.heartRate} bpm)`,
      });
    }
  }
  return flags;
}

export function analyzeLabResultItems(
  items: AnalyzeLabValuesInput['results'],
): {
  findings: LabIntelligenceFinding[];
  criticalCount: number;
  abnormalCount: number;
  disclaimerAr: string;
  disclaimerEn: string;
} {
  const findings: LabIntelligenceFinding[] = items.map((item) => {
    const rawNum = Number.parseFloat(item.value.replace(/,/gu, ''));
    const numericValue = Number.isFinite(rawNum) ? rawNum : null;
    const testLower = norm(item.testName);
    const range = (item.referenceRange || '').trim();

    if (numericValue === null) {
      return {
        testName: item.testName,
        value: item.value,
        numericValue: null,
        unit: item.unit ?? null,
        referenceRange: item.referenceRange ?? null,
        status: 'UNPARSED',
        noteAr: 'قيمة نصية تتطلب مراجعة الطبيب المختص.',
        noteEn: 'Non-numeric result; requires clinician review.',
      };
    }

    // Critical safety thresholds
    if (
      (testLower.includes('potassium') || testLower.includes('بوتاسيوم') || testLower === 'k') &&
      (numericValue >= 6.0 || numericValue <= 2.8)
    ) {
      return {
        testName: item.testName,
        value: item.value,
        numericValue,
        unit: item.unit ?? null,
        referenceRange: item.referenceRange ?? null,
        status: 'CRITICAL',
        noteAr: 'نتيجة بوتاسيوم حرجة — تتطلب إشعاراً فورياً للطبيب المعالج.',
        noteEn: 'Critical potassium level — immediate physician notification required.',
      };
    }
    if (
      (testLower.includes('glucose') || testLower.includes('سكر') || testLower.includes('fbs')) &&
      (numericValue >= 400 || numericValue <= 50)
    ) {
      return {
        testName: item.testName,
        value: item.value,
        numericValue,
        unit: item.unit ?? null,
        referenceRange: item.referenceRange ?? null,
        status: 'CRITICAL',
        noteAr: 'نتيجة سكر دم حرجة — تتطلب تقييماً عاجلاً.',
        noteEn: 'Critical blood glucose value — urgent clinical evaluation needed.',
      };
    }
    if (
      (testLower.includes('hemoglobin') || testLower.includes('hgb') || testLower.includes('هيموجلوبين')) &&
      numericValue < 7.0
    ) {
      return {
        testName: item.testName,
        value: item.value,
        numericValue,
        unit: item.unit ?? null,
        referenceRange: item.referenceRange ?? null,
        status: 'CRITICAL',
        noteAr: 'انخفاض حرج في الهيموجلوبين — يتطلب متابعة فورية.',
        noteEn: 'Critically low hemoglobin — immediate follow-up required.',
      };
    }

    // Parse reference range (e.g. "70-100", "< 5.7", "> 40")
    const rangeMatch = range.match(/(-?\d+(?:\.\d+)?)\s*[-–to]+\s*(-?\d+(?:\.\d+)?)/iu);
    if (rangeMatch) {
      const low = Number.parseFloat(rangeMatch[1]);
      const high = Number.parseFloat(rangeMatch[2]);
      if (numericValue < low) {
        return {
          testName: item.testName,
          value: item.value,
          numericValue,
          unit: item.unit ?? null,
          referenceRange: item.referenceRange ?? null,
          status: 'LOW',
          noteAr: `أقل من النطاق المرجعي (${low}–${high}).`,
          noteEn: `Below reference range (${low}–${high}).`,
        };
      }
      if (numericValue > high) {
        return {
          testName: item.testName,
          value: item.value,
          numericValue,
          unit: item.unit ?? null,
          referenceRange: item.referenceRange ?? null,
          status: 'HIGH',
          noteAr: `أعلى من النطاق المرجعي (${low}–${high}).`,
          noteEn: `Above reference range (${low}–${high}).`,
        };
      }
      return {
        testName: item.testName,
        value: item.value,
        numericValue,
        unit: item.unit ?? null,
        referenceRange: item.referenceRange ?? null,
        status: 'NORMAL',
        noteAr: 'ضمن النطاق المرجعي المعتمد.',
        noteEn: 'Within reference range.',
      };
    }

    const ltMatch = range.match(/^<\s*=?\s*(-?\d+(?:\.\d+)?)/u);
    if (ltMatch) {
      const maxVal = Number.parseFloat(ltMatch[1]);
      const isHigh = numericValue >= maxVal;
      return {
        testName: item.testName,
        value: item.value,
        numericValue,
        unit: item.unit ?? null,
        referenceRange: item.referenceRange ?? null,
        status: isHigh ? 'HIGH' : 'NORMAL',
        noteAr: isHigh ? `أعلى من الحد المرجعي (${range}).` : 'ضمن النطاق المرجعي المعتمد.',
        noteEn: isHigh ? `Exceeds reference upper bound (${range}).` : 'Within reference range.',
      };
    }

    return {
      testName: item.testName,
      value: item.value,
      numericValue,
      unit: item.unit ?? null,
      referenceRange: item.referenceRange ?? null,
      status: 'NORMAL',
      noteAr: 'تم تسجيل القيمة؛ يُرجى مراجعة النطاق المرجعي للمختبر.',
      noteEn: 'Value recorded; verify against laboratory reference interval.',
    };
  });

  const criticalCount = findings.filter((f) => f.status === 'CRITICAL').length;
  const abnormalCount = findings.filter((f) => f.status === 'HIGH' || f.status === 'LOW').length;

  return {
    findings,
    criticalCount,
    abnormalCount,
    disclaimerAr: 'تحليل مساعد للفرز السريع ولا يُعد تشخيصاً طبياً دون اعتماد الطبيب المختص.',
    disclaimerEn: 'Automated triage aid only; does not constitute a medical diagnosis without clinician sign-off.',
  };
}

function computePharmacyAlerts(
  quantityOnHand: number,
  reorderLevel: number,
  expiryDate: string,
): Array<'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRING_SOON' | 'EXPIRED'> {
  const alerts: Array<'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRING_SOON' | 'EXPIRED'> = [];
  if (quantityOnHand <= 0) alerts.push('OUT_OF_STOCK');
  else if (quantityOnHand <= reorderLevel) alerts.push('LOW_STOCK');

  const exp = new Date(`${expiryDate}T00:00:00Z`).getTime();
  const now = Date.now();
  if (Number.isFinite(exp)) {
    const daysLeft = (exp - now) / (1000 * 60 * 60 * 24);
    if (daysLeft <= 0) alerts.push('EXPIRED');
    else if (daysLeft <= 90) alerts.push('EXPIRING_SOON');
  }
  return alerts;
}

@Injectable()
export class HealthOsService {
  private readonly logger = new Logger(HealthOsService.name);

  constructor(
    @Optional() @Inject(PlatformMongoClientManager) private readonly mongo?: PlatformMongoClientManager,
    @Optional() @Inject(ConfigService) private readonly config?: ConfigService,
  ) {}

  async listAllergies(context: TrustedTenantContext, patientId: string): Promise<PatientAllergyRecord[]> {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<PatientAllergyRecord & { _id: string }>('tenant_patient_allergies')
      .find({ tenantId: context.tenantId, patientId })
      .sort({ createdAt: -1 })
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }: PatientAllergyRecord & { _id: string }) => rest);
  }

  async addAllergy(context: TrustedTenantContext, input: CreateAllergyInput): Promise<PatientAllergyRecord> {
    const record: PatientAllergyRecord = {
      id: randomUUID(),
      tenantId: context.tenantId,
      patientId: input.patientId,
      allergen: input.allergen,
      category: input.category,
      reaction: input.reaction,
      severity: input.severity,
      status: 'ACTIVE',
      notes: input.notes ?? null,
      recordedBy: context.platformUserId,
      createdAt: new Date().toISOString(),
    };
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      await db
        .collection<PatientAllergyRecord & { _id: string }>('tenant_patient_allergies')
        .insertOne({ _id: record.id, ...record });
    }
    return record;
  }

  async listVitals(context: TrustedTenantContext, patientId: string, limit = 25): Promise<PatientVitalsRecord[]> {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<PatientVitalsRecord & { _id: string }>('tenant_patient_vitals')
      .find({ tenantId: context.tenantId, patientId })
      .sort({ recordedAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }: PatientVitalsRecord & { _id: string }) => rest);
  }

  async recordVitals(context: TrustedTenantContext, input: CreateVitalsInput): Promise<PatientVitalsRecord> {
    const bmi =
      input.weightKg !== undefined && input.heightCm !== undefined && input.heightCm > 0
        ? Number((input.weightKg / Math.pow(input.heightCm / 100, 2)).toFixed(1))
        : null;

    const record: PatientVitalsRecord = {
      id: randomUUID(),
      tenantId: context.tenantId,
      patientId: input.patientId,
      encounterId: input.encounterId ?? null,
      systolicBp: input.systolicBp ?? null,
      diastolicBp: input.diastolicBp ?? null,
      heartRate: input.heartRate ?? null,
      temperatureC: input.temperatureC ?? null,
      spo2: input.spo2 ?? null,
      respiratoryRate: input.respiratoryRate ?? null,
      weightKg: input.weightKg ?? null,
      heightCm: input.heightCm ?? null,
      bmi,
      flags: evaluateVitalFlags(input),
      notes: input.notes ?? null,
      recordedBy: context.platformUserId,
      recordedAt: new Date().toISOString(),
    };
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      await db
        .collection<PatientVitalsRecord & { _id: string }>('tenant_patient_vitals')
        .insertOne({ _id: record.id, ...record });
    }
    return record;
  }

  async checkMedicationSafety(
    context: TrustedTenantContext,
    input: MedicationSafetyCheckInput,
  ): Promise<MedicationSafetyResult> {
    const alerts: MedicationSafetyAlert[] = [];
    const proposedNorm = norm(input.proposedMedication);

    const allergies = await this.listAllergies(context, input.patientId);
    const activeAllergies = allergies.filter((a) => a.status === 'ACTIVE');

    for (const allergy of activeAllergies) {
      const algNorm = norm(allergy.allergen);
      let matchedClass: string | null = null;
      for (const cls of ALLERGY_CLASSES) {
        const algIn = cls.keywords.some((kw) => algNorm.includes(kw));
        const medIn = cls.keywords.some((kw) => proposedNorm.includes(kw));
        if (algIn && medIn) {
          matchedClass = cls.group;
          break;
        }
      }
      if (proposedNorm.includes(algNorm) || algNorm.includes(proposedNorm) || matchedClass) {
        alerts.push({
          type: 'ALLERGY_CONFLICT',
          severity: allergy.severity === 'LIFE_THREATENING' || allergy.severity === 'SEVERE' ? 'CRITICAL' : 'MAJOR',
          titleAr: `تعارض حساسية دوائية: ${allergy.allergen}`,
          titleEn: `Drug allergy conflict: ${allergy.allergen}`,
          detailAr: matchedClass
            ? `الدواء المقترح ينتمي لمجموعة (${matchedClass}) المرتبطة بحساسية مسجلة للمريض (${allergy.reaction}).`
            : `توجد حساسية موثقة تجاه ${allergy.allergen} (التفاعل: ${allergy.reaction}).`,
          detailEn: matchedClass
            ? `Proposed medication shares class (${matchedClass}) with documented allergy (${allergy.reaction}).`
            : `Documented allergy to ${allergy.allergen} (reaction: ${allergy.reaction}).`,
        });
      }
    }

    // Check active prescriptions in this tenant for duplicate therapy & drug-drug interactions
    const activeMeds: string[] = [];
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      const orders = await db
        .collection<{
          kind?: string;
          status?: string;
          details?: { medicationName?: string };
        }>('clinical_work_orders')
        .find({
          _tenantId: context.tenantId,
          patientId: input.patientId,
          kind: 'PRESCRIPTION',
          status: { $in: ['DRAFT', 'SIGNED', 'DISPENSED'] },
        })
        .limit(40)
        .toArray();
      for (const order of orders) {
        const name = order.details?.medicationName;
        if (name) activeMeds.push(name);
      }
    }

    for (const currentMed of activeMeds) {
      const curNorm = norm(currentMed);
      if (curNorm === proposedNorm || curNorm.includes(proposedNorm) || proposedNorm.includes(curNorm)) {
        alerts.push({
          type: 'DUPLICATE_THERAPY',
          severity: 'MODERATE',
          titleAr: `تكرار دوائي محتمل: ${currentMed}`,
          titleEn: `Potential duplicate therapy: ${currentMed}`,
          detailAr: `يوجد دواء مشابه مسجّل حالياً في وصفات المريض (${currentMed}).`,
          detailEn: `Patient already has a similar active prescription (${currentMed}).`,
        });
      }
      for (const rule of INTERACTION_RULES) {
        const matchAB =
          rule.a.some((kw) => proposedNorm.includes(kw)) && rule.b.some((kw) => curNorm.includes(kw));
        const matchBA =
          rule.b.some((kw) => proposedNorm.includes(kw)) && rule.a.some((kw) => curNorm.includes(kw));
        if (matchAB || matchBA) {
          alerts.push({
            type: 'DRUG_INTERACTION',
            severity: rule.severity,
            titleAr: rule.titleAr,
            titleEn: rule.titleEn,
            detailAr: `${rule.detailAr} (تداخل مع: ${currentMed})`,
            detailEn: `${rule.detailEn} (Interacts with: ${currentMed})`,
          });
        }
      }
    }

    const overallStatus: MedicationSafetyResult['overallStatus'] = alerts.some(
      (a) => a.severity === 'CRITICAL',
    )
      ? 'CRITICAL'
      : alerts.some((a) => a.severity === 'MAJOR')
        ? 'MAJOR'
        : alerts.length > 0
          ? 'MODERATE'
          : 'SAFE';

    return {
      patientId: input.patientId,
      proposedMedication: input.proposedMedication,
      overallStatus,
      alerts,
      disclaimerAr: 'طبقة سلامة الدواء أداة دعم قرار سريري؛ القرار النهائي للصرف يعود للطبيب أو الصيدلي المختص.',
      disclaimerEn: 'Medication Safety Layer is a clinical decision support aid; final verification rests with the licensed clinician/pharmacist.',
      checkedAt: new Date().toISOString(),
    };
  }

  async getPatientTimeline(context: TrustedTenantContext, patientId: string): Promise<{
    patient: Record<string, unknown> | null;
    allergies: PatientAllergyRecord[];
    latestVitals: PatientVitalsRecord | null;
    vitalsCount: number;
    timeline: TimelineEntry[];
  }> {
    const allergies = await this.listAllergies(context, patientId);
    const vitals = await this.listVitals(context, patientId, 15);
    const timeline: TimelineEntry[] = [];
    let patient: Record<string, unknown> | null = null;

    for (const a of allergies) {
      timeline.push({
        id: a.id,
        occurredAt: a.createdAt,
        category: 'ALLERGY',
        title: `حساسية: ${a.allergen}`,
        summary: `${a.reaction} (${a.severity})`,
        status: a.status,
        source: 'EHR Allergies',
      });
    }
    for (const v of vitals) {
      const parts: string[] = [];
      if (v.systolicBp && v.diastolicBp) parts.push(`BP ${v.systolicBp}/${v.diastolicBp}`);
      if (v.heartRate) parts.push(`HR ${v.heartRate}`);
      if (v.temperatureC) parts.push(`Temp ${v.temperatureC}°C`);
      if (v.spo2) parts.push(`SpO2 ${v.spo2}%`);
      if (v.bmi) parts.push(`BMI ${v.bmi}`);
      timeline.push({
        id: v.id,
        occurredAt: v.recordedAt,
        category: 'VITALS',
        title: 'قياسات حيوية',
        summary: parts.join(' · ') || 'قياسات مسجلة',
        status: v.flags.length > 0 ? 'FLAGGED' : 'NORMAL',
        source: 'Vitals Monitor',
      });
    }

    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      const pat = await db.collection('patients').findOne({ _tenantId: context.tenantId, _id: patientId as never });
      if (pat) {
        patient = {
          id: String(pat._id),
          patientNumber: pat.patientNumber ?? null,
          firstName: pat.firstName ?? null,
          lastName: pat.lastName ?? null,
          phone: pat.phone ?? null,
          gender: pat.gender ?? null,
          dateOfBirth: pat.dateOfBirth ?? null,
        };
      }

      const [appts, orders] = await Promise.all([
        db
          .collection('appointments')
          .find({ _tenantId: context.tenantId, patientId })
          .sort({ startAt: -1 })
          .limit(15)
          .toArray(),
        db
          .collection('clinical_work_orders')
          .find({ _tenantId: context.tenantId, patientId })
          .sort({ createdAt: -1 })
          .limit(20)
          .toArray(),
      ]);

      for (const ap of appts) {
        timeline.push({
          id: String(ap._id),
          occurredAt: ap.startAt ? new Date(ap.startAt as string).toISOString() : new Date().toISOString(),
          category: 'APPOINTMENT',
          title: 'موعد عيادة',
          summary: String(ap.reason || ap.status || 'موعد مجدول'),
          status: String(ap.status || 'SCHEDULED'),
          source: 'Scheduling',
        });
      }
      for (const ord of orders) {
        const kind = String(ord.kind || 'LAB') as TimelineEntry['category'];
        const det = (ord.details || {}) as Record<string, unknown>;
        const title =
          kind === 'PRESCRIPTION'
            ? `وصفة: ${String(det.medicationName || '')}`
            : kind === 'IMAGING'
              ? `أشعة: ${String(det.modality || '')} (${String(det.bodyRegion || '')})`
              : kind === 'INSURANCE'
                ? `موافقة تأمين: ${String(det.payerName || '')}`
                : 'طلب مختبر';
        timeline.push({
          id: String(ord._id),
          occurredAt: ord.createdAt ? new Date(ord.createdAt as string).toISOString() : new Date().toISOString(),
          category: kind,
          title,
          summary: String(ord.status || 'ORDERED'),
          status: String(ord.status || 'ORDERED'),
          source: 'Clinical Orders',
        });
      }
    }

    timeline.sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    return {
      patient,
      allergies,
      latestVitals: vitals[0] ?? null,
      vitalsCount: vitals.length,
      timeline: timeline.slice(0, 50),
    };
  }

  async listPharmacyInventory(context: TrustedTenantContext): Promise<PharmacyInventoryItem[]> {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<PharmacyInventoryItem & { _id: string }>('tenant_pharmacy_inventory')
      .find({ tenantId: context.tenantId })
      .sort({ medicationName: 1 })
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }: PharmacyInventoryItem & { _id: string }) => ({
      ...rest,
      alerts: computePharmacyAlerts(rest.quantityOnHand, rest.reorderLevel, rest.expiryDate),
    }));
  }

  async upsertPharmacyItem(
    context: TrustedTenantContext,
    input: UpsertPharmacyItemInput,
  ): Promise<PharmacyInventoryItem> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const alerts = computePharmacyAlerts(input.quantityOnHand, input.reorderLevel, input.expiryDate);

    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      const col = db.collection<PharmacyInventoryItem & { _id: string }>('tenant_pharmacy_inventory');
      const existing = await col.findOne({
        tenantId: context.tenantId,
        sku: input.sku,
        batchNumber: input.batchNumber,
      });
      if (existing) {
        const updated: PharmacyInventoryItem = {
          ...existing,
          medicationName: input.medicationName,
          genericName: input.genericName ?? null,
          expiryDate: input.expiryDate,
          quantityOnHand: input.quantityOnHand,
          reorderLevel: input.reorderLevel,
          unitPriceSar: input.unitPriceSar,
          alerts,
          updatedBy: context.platformUserId,
          updatedAt: now,
        };
        await col.updateOne({ _id: existing._id }, { $set: updated });
        return updated;
      }
      const created: PharmacyInventoryItem = {
        id,
        tenantId: context.tenantId,
        sku: input.sku,
        medicationName: input.medicationName,
        genericName: input.genericName ?? null,
        batchNumber: input.batchNumber,
        expiryDate: input.expiryDate,
        quantityOnHand: input.quantityOnHand,
        reorderLevel: input.reorderLevel,
        unitPriceSar: input.unitPriceSar,
        alerts,
        updatedBy: context.platformUserId,
        updatedAt: now,
      };
      await col.insertOne({ _id: id, ...created });
      return created;
    }

    return {
      id,
      tenantId: context.tenantId,
      sku: input.sku,
      medicationName: input.medicationName,
      genericName: input.genericName ?? null,
      batchNumber: input.batchNumber,
      expiryDate: input.expiryDate,
      quantityOnHand: input.quantityOnHand,
      reorderLevel: input.reorderLevel,
      unitPriceSar: input.unitPriceSar,
      alerts,
      updatedBy: context.platformUserId,
      updatedAt: now,
    };
  }

  async adjustPharmacyStock(
    context: TrustedTenantContext,
    itemId: string,
    input: AdjustPharmacyStockInput,
  ): Promise<PharmacyInventoryItem> {
    if (!this.mongo) throw new NotFoundException('Pharmacy item not found');
    const db = await this.mongo.getDatabase();
    const col = db.collection<PharmacyInventoryItem & { _id: string }>('tenant_pharmacy_inventory');
    const existing = await col.findOne({ _id: itemId, tenantId: context.tenantId });
    if (!existing) throw new NotFoundException('Pharmacy item not found');
    const nextQty = Math.max(0, existing.quantityOnHand + input.delta);
    const alerts = computePharmacyAlerts(nextQty, existing.reorderLevel, existing.expiryDate);
    const now = new Date().toISOString();
    await col.updateOne(
      { _id: itemId, tenantId: context.tenantId },
      { $set: { quantityOnHand: nextQty, alerts, updatedBy: context.platformUserId, updatedAt: now } },
    );
    const { _id: _ignored, ...rest } = existing;
    return { ...rest, quantityOnHand: nextQty, alerts, updatedBy: context.platformUserId, updatedAt: now };
  }

  async generateCopilotSummary(context: TrustedTenantContext, patientId: string): Promise<{
    patientId: string;
    mode: 'LIVE_OPENAI' | 'LOCAL_STRUCTURED';
    summaryAr: string;
    checklistAr: string[];
    disclaimerAr: string;
    generatedAt: string;
  }> {
    const data = await this.getPatientTimeline(context, patientId);
    const disclaimerAr = 'ملخص مساعد للتحضير قبل الزيارة فقط، وليس تشخيصاً طبياً؛ المراجعة والاعتماد للطبيب المختص.';

    const allergyText = data.allergies.length
      ? data.allergies.map((a) => `${a.allergen} (${a.severity})`).join('، ')
      : 'لا توجد حساسيات مسجلة';
    const vitalsText = data.latestVitals
      ? `ضغط ${data.latestVitals.systolicBp ?? '—'}/${data.latestVitals.diastolicBp ?? '—'}، نبض ${data.latestVitals.heartRate ?? '—'}، حرارة ${data.latestVitals.temperatureC ?? '—'}، أكسجين ${data.latestVitals.spo2 ?? '—'}%`
      : 'لا توجد قياسات حيوية مسجلة بعد';

    const apiKey = this.config?.openaiApiKey;
    if (apiKey) {
      try {
        const model = this.config?.openaiModel || 'gpt-6.1-sol';
        const baseUrl = 'https://api.openai.com/v1';
        const resp = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 320,
            messages: [
              {
                role: 'system',
                content:
                  'أنت مساعد سريري تحضيري للطبيب داخل منصة ثنارة Health OS. قدّم ملخصاً مقتضباً بالعربية من 3 جمل فقط حول حالة الملف (دون إعطاء تشخيص قاطع) وقائمة تحقق من 3 نقاط للطبيب قبل بدء الزيارة.',
              },
              {
                role: 'user',
                content: `الحساسيات: ${allergyText}\nآخر القياسات الحيوية: ${vitalsText}\nعدد أحداث الخط الزمني: ${data.timeline.length}\nأحدث الأحداث: ${data.timeline
                  .slice(0, 6)
                  .map((t) => `${t.category}: ${t.title} (${t.summary})`)
                  .join(' | ')}`,
              },
            ],
          }),
        });
        if (resp.ok) {
          const json = (await resp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = json.choices?.[0]?.message?.content?.trim();
          if (content) {
            return {
              patientId,
              mode: 'LIVE_OPENAI',
              summaryAr: content,
              checklistAr: [
                'مراجعة الحساسية المسجلة قبل وصف أي دواء جديد',
                'التحقق من أحدث القياسات الحيوية والتنبيهات السريرية',
                'متابعة أي نتائج مختبر أو أشعة غير معتمدة',
              ],
              disclaimerAr,
              generatedAt: new Date().toISOString(),
            };
          }
        }
      } catch (err) {
        this.logger.warn(`Copilot OpenAI fallback: ${String(err)}`);
      }
    }

    return {
      patientId,
      mode: 'LOCAL_STRUCTURED',
      summaryAr: `ملخص تحضيري للملف: الحساسيات المسجلة (${allergyText}) · آخر القياسات (${vitalsText}) · إجمالي الأحداث في الخط الزمني: ${data.timeline.length}.`,
      checklistAr: [
        'التحقق من الحساسيات الدوائية قبل تحرير أي وصفة',
        'مراجعة العلامات الحيوية المسجلة وتحديثها عند الحاجة',
        'مراجعة طلبات المختبر والأشعة المفتوحة',
      ],
      disclaimerAr,
      generatedAt: new Date().toISOString(),
    };
  }

  // ==================== HMS: EMERGENCY TRIAGE & BEDS ====================

  async listTriageQueue(context: TrustedTenantContext) {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<Record<string, unknown>>('tenant_hms_triage')
      .find({ tenantId: context.tenantId })
      .sort({ ctasLevel: 1, arrivedAt: 1 })
      .limit(100)
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }) => rest);
  }

  async createTriageCase(context: TrustedTenantContext, input: CreateTriageInput) {
    const labels: Record<number, string> = {
      1: 'إنعاش فوري (CTAS 1)',
      2: 'طارئ جداً (CTAS 2)',
      3: 'عاجل (CTAS 3)',
      4: 'أقل استعجالاً (CTAS 4)',
      5: 'غير عاجل (CTAS 5)',
    };
    const record = {
      id: randomUUID(),
      tenantId: context.tenantId,
      patientId: input.patientId,
      chiefComplaint: input.chiefComplaint,
      ctasLevel: input.ctasLevel,
      ctasLabelAr: labels[input.ctasLevel] || `CTAS ${input.ctasLevel}`,
      arrivalMode: input.arrivalMode,
      status: 'WAITING',
      notes: input.notes ?? null,
      triagedBy: context.platformUserId,
      arrivedAt: new Date().toISOString(),
    };
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      await db.collection('tenant_hms_triage').insertOne({ _id: record.id as never, ...record });
    }
    return record;
  }

  async listBeds(context: TrustedTenantContext) {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<Record<string, unknown>>('tenant_hms_beds')
      .find({ tenantId: context.tenantId })
      .sort({ wardName: 1, roomNumber: 1, bedCode: 1 })
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }) => rest);
  }

  async upsertBed(context: TrustedTenantContext, input: UpsertBedInput) {
    const id = randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      tenantId: context.tenantId,
      wardName: input.wardName,
      roomNumber: input.roomNumber,
      bedCode: input.bedCode,
      bedType: input.bedType,
      status: 'AVAILABLE' as const,
      patientId: null as string | null,
      updatedAt: now,
    };
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      const col = db.collection('tenant_hms_beds');
      const existing = await col.findOne({ tenantId: context.tenantId, bedCode: input.bedCode });
      if (existing) {
        await col.updateOne(
          { _id: existing._id },
          { $set: { wardName: input.wardName, roomNumber: input.roomNumber, bedType: input.bedType, updatedAt: now } },
        );
        return { ...existing, id: String(existing._id), wardName: input.wardName, roomNumber: input.roomNumber, bedType: input.bedType, updatedAt: now };
      }
      await col.insertOne({ _id: id as never, ...record });
    }
    return record;
  }

  async updateBedStatus(context: TrustedTenantContext, bedId: string, input: UpdateBedStatusInput) {
    if (!this.mongo) throw new NotFoundException('Bed not found');
    const db = await this.mongo.getDatabase();
    const col = db.collection('tenant_hms_beds');
    const existing = await col.findOne({ _id: bedId as never, tenantId: context.tenantId });
    if (!existing) throw new NotFoundException('Bed not found');
    const now = new Date().toISOString();
    const nextPatientId = input.status === 'OCCUPIED' ? (input.patientId ?? existing.patientId ?? null) : null;
    await col.updateOne(
      { _id: bedId as never, tenantId: context.tenantId },
      { $set: { status: input.status, patientId: nextPatientId, updatedAt: now } },
    );
    return { ...existing, id: String(existing._id), status: input.status, patientId: nextPatientId, updatedAt: now };
  }

  // ==================== RCM: INSURANCE CLAIMS & PROCUREMENT ====================

  async listInsuranceClaims(context: TrustedTenantContext) {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<Record<string, unknown>>('tenant_rcm_claims')
      .find({ tenantId: context.tenantId })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }) => rest);
  }

  async createInsuranceClaim(context: TrustedTenantContext, input: CreateInsuranceClaimInput) {
    const id = randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      tenantId: context.tenantId,
      patientId: input.patientId,
      payerName: input.payerName,
      policyNumber: input.policyNumber,
      serviceSummary: input.serviceSummary,
      claimedAmountSar: input.claimedAmountSar,
      approvedAmountSar: null as number | null,
      icd10Code: input.icd10Code ?? null,
      status: 'SUBMITTED' as const,
      payerNote: null as string | null,
      createdBy: context.platformUserId,
      createdAt: now,
      updatedAt: now,
    };
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      await db.collection('tenant_rcm_claims').insertOne({ _id: id as never, ...record });
    }
    return record;
  }

  async updateInsuranceClaimStatus(
    context: TrustedTenantContext,
    claimId: string,
    input: UpdateInsuranceClaimStatusInput,
  ) {
    if (!this.mongo) throw new NotFoundException('Claim not found');
    const db = await this.mongo.getDatabase();
    const col = db.collection('tenant_rcm_claims');
    const existing = await col.findOne({ _id: claimId as never, tenantId: context.tenantId });
    if (!existing) throw new NotFoundException('Claim not found');
    const now = new Date().toISOString();
    await col.updateOne(
      { _id: claimId as never, tenantId: context.tenantId },
      {
        $set: {
          status: input.status,
          approvedAmountSar: input.approvedAmountSar ?? existing.approvedAmountSar ?? null,
          payerNote: input.payerNote ?? existing.payerNote ?? null,
          updatedAt: now,
        },
      },
    );
    return {
      ...existing,
      id: String(existing._id),
      status: input.status,
      approvedAmountSar: input.approvedAmountSar ?? existing.approvedAmountSar ?? null,
      payerNote: input.payerNote ?? existing.payerNote ?? null,
      updatedAt: now,
    };
  }

  async listPurchaseOrders(context: TrustedTenantContext) {
    if (!this.mongo) return [];
    const db = await this.mongo.getDatabase();
    const docs = await db
      .collection<Record<string, unknown>>('tenant_rcm_purchase_orders')
      .find({ tenantId: context.tenantId })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    return docs.map(({ _id: _ignored, ...rest }) => rest);
  }

  async createPurchaseOrder(context: TrustedTenantContext, input: CreatePurchaseOrderInput) {
    const id = randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      tenantId: context.tenantId,
      supplierName: input.supplierName,
      itemSummary: input.itemSummary,
      quantity: input.quantity,
      totalCostSar: input.totalCostSar,
      status: 'ORDERED',
      createdBy: context.platformUserId,
      createdAt: now,
    };
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      await db.collection('tenant_rcm_purchase_orders').insertOne({ _id: id as never, ...record });
    }
    return record;
  }

  // ==================== INTEROPERABILITY: FHIR R4 BUNDLE ====================

  async exportFhirPatientBundle(context: TrustedTenantContext, patientId: string) {
    const data = await this.getPatientTimeline(context, patientId);
    const vitals = await this.listVitals(context, patientId, 10);
    const entries: Array<{ resource: Record<string, unknown> }> = [];

    if (data.patient) {
      entries.push({
        resource: {
          resourceType: 'Patient',
          id: patientId,
          identifier: [{ system: 'https://thanarah.sa/mrn', value: String(data.patient.patientNumber || patientId) }],
          name: [{ family: String(data.patient.lastName || ''), given: [String(data.patient.firstName || '')] }],
          telecom: data.patient.phone ? [{ system: 'phone', value: String(data.patient.phone) }] : [],
        },
      });
    }
    for (const a of data.allergies) {
      entries.push({
        resource: {
          resourceType: 'AllergyIntolerance',
          id: a.id,
          clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical', code: a.status.toLowerCase() }] },
          code: { text: a.allergen },
          patient: { reference: `Patient/${patientId}` },
          reaction: [{ description: a.reaction, severity: a.severity.toLowerCase() }],
        },
      });
    }
    for (const v of vitals) {
      if (v.systolicBp !== null) {
        entries.push({
          resource: {
            resourceType: 'Observation',
            id: `${v.id}-bp`,
            status: 'final',
            code: { coding: [{ system: 'http://loinc.org', code: '85354-9', display: 'Blood pressure panel' }] },
            subject: { reference: `Patient/${patientId}` },
            effectiveDateTime: v.recordedAt,
            component: [
              { code: { text: 'Systolic BP' }, valueQuantity: { value: v.systolicBp, unit: 'mmHg' } },
              ...(v.diastolicBp !== null ? [{ code: { text: 'Diastolic BP' }, valueQuantity: { value: v.diastolicBp, unit: 'mmHg' } }] : []),
            ],
          },
        });
      }
    }

    return {
      resourceType: 'Bundle',
      id: randomUUID(),
      type: 'collection',
      timestamp: new Date().toISOString(),
      meta: { profile: ['http://hl7.org/fhir/StructureDefinition/Bundle'], tag: [{ system: 'https://thanarah.sa/tenant', code: context.tenantId }] },
      total: entries.length,
      entry: entries,
    };
  }

  // ==================== POPULATION HEALTH & ANALYTICS ====================

  async getAnalyticsOverview(context: TrustedTenantContext) {
    if (!this.mongo) {
      return {
        tenantId: context.tenantId,
        patientsCount: 0,
        activeTriageCount: 0,
        bedsTotal: 0,
        bedsOccupied: 0,
        bedOccupancyRatePct: 0,
        pharmacyItemsCount: 0,
        pharmacyAlertCount: 0,
        claimsTotal: 0,
        claimsApprovedCount: 0,
        claimsApprovalRatePct: 0,
        voiceCallsCount: 0,
        generatedAt: new Date().toISOString(),
      };
    }
    const db = await this.mongo.getDatabase();
    const [
      patientsCount,
      activeTriageCount,
      beds,
      pharmacy,
      claims,
      voiceCallsCount,
    ] = await Promise.all([
      db.collection('patients').countDocuments({ _tenantId: context.tenantId }),
      db.collection('tenant_hms_triage').countDocuments({ tenantId: context.tenantId, status: 'WAITING' }),
      this.listBeds(context),
      this.listPharmacyInventory(context),
      this.listInsuranceClaims(context),
      db.collection('tenant_voice_call_logs').countDocuments({ tenantId: context.tenantId }),
    ]);

    const bedsTotal = beds.length;
    const bedsOccupied = beds.filter((b) => b.status === 'OCCUPIED').length;
    const bedOccupancyRatePct = bedsTotal ? Math.round((bedsOccupied / bedsTotal) * 100) : 0;
    const pharmacyAlertCount = pharmacy.filter((p) => (p.alerts || []).length > 0).length;
    const claimsTotal = claims.length;
    const claimsApprovedCount = claims.filter((c) => c.status === 'APPROVED').length;
    const claimsApprovalRatePct = claimsTotal ? Math.round((claimsApprovedCount / claimsTotal) * 100) : 0;

    return {
      tenantId: context.tenantId,
      patientsCount,
      activeTriageCount,
      bedsTotal,
      bedsOccupied,
      bedOccupancyRatePct,
      pharmacyItemsCount: pharmacy.length,
      pharmacyAlertCount,
      claimsTotal,
      claimsApprovedCount,
      claimsApprovalRatePct,
      voiceCallsCount,
      generatedAt: new Date().toISOString(),
    };
  }
}
