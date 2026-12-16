import { describe, expect, it } from 'vitest';
import {
  analyzeLabResultItems,
  evaluateVitalFlags,
  HealthOsService,
} from '../src/health-os/health-os.service';

describe('Thanarah Health OS — EHR Vitals, Medication Safety, Lab Intelligence & Pharmacy', () => {
  it('flags critical hypertensive BP, hypoxia SpO2, and high fever accurately', () => {
    const flags = evaluateVitalFlags({
      patientId: 'p-1',
      systolicBp: 186,
      diastolicBp: 110,
      spo2: 88,
      temperatureC: 39.8,
      heartRate: 132,
    });
    expect(flags.filter((f) => f.level === 'CRITICAL').length).toBe(4);
  });

  it('detects critical Potassium, high Glucose, and normal Hemoglobin via Lab Result Intelligence', () => {
    const analysis = analyzeLabResultItems([
      { testName: 'Potassium (K)', value: '6.4', unit: 'mmol/L', referenceRange: '3.5-5.1' },
      { testName: 'Fasting Glucose', value: '148', unit: 'mg/dL', referenceRange: '70-99' },
      { testName: 'Hemoglobin', value: '13.8', unit: 'g/dL', referenceRange: '12.0-16.0' },
    ]);
    expect(analysis.criticalCount).toBe(1);
    expect(analysis.abnormalCount).toBe(1);
    expect(analysis.findings[0].status).toBe('CRITICAL');
    expect(analysis.findings[1].status).toBe('HIGH');
    expect(analysis.findings[2].status).toBe('NORMAL');
    expect(analysis.disclaimerAr).toContain('ولا يُعد تشخيصاً طبياً');
  });

  it('detects cross-reactive Penicillin allergy when proposing Amoxicillin', async () => {
    const svc = new HealthOsService();
    // Override listAllergies for isolated unit verification
    svc.listAllergies = async () => [
      {
        id: 'alg-1',
        tenantId: 't-1',
        patientId: 'p-1',
        allergen: 'Penicillin',
        category: 'DRUG',
        reaction: 'Anaphylaxis',
        severity: 'LIFE_THREATENING',
        status: 'ACTIVE',
        notes: null,
        recordedBy: 'u-1',
        createdAt: new Date().toISOString(),
      },
    ];

    const res = await svc.checkMedicationSafety(
      { tenantId: 't-1', platformUserId: 'u-1', membershipId: 'm-1' } as never,
      { patientId: 'p-1', proposedMedication: 'Amoxicillin 500mg' },
    );
    expect(res.overallStatus).toBe('CRITICAL');
    expect(res.alerts.some((a) => a.type === 'ALLERGY_CONFLICT')).toBe(true);
  });

  it('computes BMI and returns structured local copilot summary cleanly', async () => {
    const svc = new HealthOsService();
    const ctx = { tenantId: 't-1', platformUserId: 'u-1', membershipId: 'm-1' } as never;
    const vitals = await svc.recordVitals(ctx, {
      patientId: 'p-1',
      weightKg: 80,
      heightCm: 180,
      systolicBp: 120,
      diastolicBp: 80,
    });
    expect(vitals.bmi).toBe(24.7);
    expect(vitals.flags).toEqual([]);

    const copilot = await svc.generateCopilotSummary(ctx, 'p-1');
    expect(copilot.patientId).toBe('p-1');
    expect(copilot.checklistAr.length).toBeGreaterThanOrEqual(3);
  });

  it('flags low-stock and expired pharmacy batches accurately', async () => {
    const svc = new HealthOsService();
    const ctx = { tenantId: 't-1', platformUserId: 'u-1', membershipId: 'm-1' } as never;
    const item = await svc.upsertPharmacyItem(ctx, {
      sku: 'MED-99',
      medicationName: 'Amoxicillin 500mg',
      batchNumber: 'B-OLD',
      expiryDate: '2025-01-01',
      quantityOnHand: 5,
      reorderLevel: 20,
      unitPriceSar: 32,
    });
    expect(item.alerts).toContain('LOW_STOCK');
    expect(item.alerts).toContain('EXPIRED');
  });
});
