import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TENANT_ROLES,
  TENANT_PERMISSION_CODES,
  TENANT_PERMISSION_DEFINITIONS,
} from '../src/tenant/tenant-authorization.constants';
import { TenantClinicalWorkflowController } from '../src/tenant/tenant-clinical-workflow.controller';
import { TenantTreatmentPlanController } from '../src/tenant/tenant-treatment-plan.controller';
import { TENANT_REQUIRED_PERMISSIONS } from '../src/tenant/tenant-require-permissions.decorator';

const clinicalPermissions = TENANT_PERMISSION_CODES.filter((code) =>
  /tenant\.(prescriptions|labs|imaging|treatment-plans)\./u.test(code),
);

function permissionsFor(code: string): readonly string[] {
  return DEFAULT_TENANT_ROLES.find((role) => role.code === code)?.permissionCodes ?? [];
}

describe('clinical workflow role permissions', () => {
  it('registers every clinical and insurance permission exactly once', () => {
    expect(new Set(TENANT_PERMISSION_CODES).size).toBe(TENANT_PERMISSION_CODES.length);
    expect(new Set(TENANT_PERMISSION_DEFINITIONS.map(({ code }) => code)).size).toBe(
      TENANT_PERMISSION_CODES.length,
    );
    expect(TENANT_PERMISSION_DEFINITIONS.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        'tenant.prescriptions.create',
        'tenant.prescriptions.sign',
        'tenant.prescriptions.dispense',
        'tenant.labs.orders.create',
        'tenant.labs.results.write',
        'tenant.imaging.orders.create',
        'tenant.imaging.reports.write',
        'tenant.insurance.submit',
        'tenant.insurance.review',
      ]),
    );
  });

  it('keeps the existing role codes and gives the owner all permissions', () => {
    expect(DEFAULT_TENANT_ROLES.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        'OWNER',
        'ADMIN',
        'MEMBER',
        'RECEPTIONIST',
        'DOCTOR',
        'NURSE',
        'FINANCE_PREPARER',
        'FINANCE_APPROVER',
      ]),
    );
    expect(permissionsFor('OWNER')).toEqual(TENANT_PERMISSION_CODES);
  });

  it('keeps clinic administration and reception out of clinical and finance approval work', () => {
    for (const roleCode of ['ADMIN', 'RECEPTIONIST']) {
      const grants = permissionsFor(roleCode);
      expect(grants).not.toEqual(expect.arrayContaining(clinicalPermissions));
      expect(grants).not.toContain('tenant.insurance.review');
      expect(grants).not.toContain('tenant.finance.review');
      expect(grants).not.toContain('tenant.finance.issue');
    }
    expect(permissionsFor('ADMIN')).not.toContain('tenant.finance.read');
  });

  it('limits doctors and nurses to their approved clinical responsibilities', () => {
    const doctor = permissionsFor('DOCTOR');
    for (const permission of [
      'tenant.prescriptions.create',
      'tenant.prescriptions.sign',
      'tenant.labs.orders.create',
      'tenant.labs.results.read',
      'tenant.imaging.orders.create',
      'tenant.imaging.reports.read',
      'tenant.treatment-plans.read',
      'tenant.treatment-plans.create',
      'tenant.treatment-plans.manage',
      'tenant.treatment-plans.approve',
    ]) {
      expect(doctor).toContain(permission);
    }
    expect(doctor).not.toContain('tenant.prescriptions.dispense');
    expect(doctor).not.toContain('tenant.labs.results.write');
    expect(doctor).not.toContain('tenant.imaging.reports.write');

    const nurse = permissionsFor('NURSE');
    for (const permission of [
      'tenant.prescriptions.read',
      'tenant.labs.orders.read',
      'tenant.labs.results.read',
      'tenant.imaging.orders.read',
      'tenant.imaging.reports.read',
      'tenant.treatment-plans.read',
    ]) {
      expect(nurse).toContain(permission);
    }
    for (const permission of [
      'tenant.prescriptions.create',
      'tenant.prescriptions.sign',
      'tenant.prescriptions.dispense',
      'tenant.labs.orders.create',
      'tenant.labs.results.write',
      'tenant.imaging.orders.create',
      'tenant.imaging.reports.write',
      'tenant.treatment-plans.create',
      'tenant.treatment-plans.manage',
      'tenant.treatment-plans.approve',
    ]) {
      expect(nurse).not.toContain(permission);
    }
  });

  it('adds restricted pharmacy, laboratory, imaging, and insurance roles', () => {
    const pharmacist = permissionsFor('PHARMACIST');
    expect(pharmacist).toContain('tenant.prescriptions.read');
    expect(pharmacist).toContain('tenant.prescriptions.dispense');
    expect(pharmacist).not.toContain('tenant.prescriptions.create');
    expect(pharmacist).not.toContain('tenant.prescriptions.sign');
    expect(pharmacist).not.toContain('tenant.labs.orders.read');
    expect(pharmacist).not.toContain('tenant.imaging.orders.read');
    expect(pharmacist).not.toContain('tenant.procurement.review');
    expect(permissionsFor('LAB_TECH')).toEqual([
      'tenant.labs.orders.read',
      'tenant.labs.results.read',
      'tenant.labs.results.write',
    ]);
    expect(permissionsFor('IMAGING_TECH')).toEqual([
      'tenant.imaging.orders.read',
      'tenant.imaging.reports.read',
      'tenant.imaging.reports.write',
    ]);

    const preparer = permissionsFor('FINANCE_PREPARER');
    expect(preparer).toContain('tenant.insurance.manage');
    expect(preparer).toContain('tenant.insurance.submit');
    expect(preparer).not.toContain('tenant.insurance.review');
    const approver = permissionsFor('FINANCE_APPROVER');
    expect(approver).toContain('tenant.insurance.review');
    expect(approver).not.toContain('tenant.insurance.manage');
  });

  it('guards each clinical workflow route with its dedicated permission', () => {
    const controller = TenantClinicalWorkflowController.prototype;
    expect(Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.patientOrders)).toEqual([
      'tenant.patients.read',
    ]);
    expect(Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.createPrescription)).toEqual(
      ['tenant.prescriptions.create', 'tenant.encounters.read'],
    );
    expect(Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.recordLabResult)).toEqual([
      'tenant.labs.results.write',
    ]);
    expect(
      Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.recordImagingReport),
    ).toEqual(['tenant.imaging.reports.write']);
    expect(
      Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.reviewInsuranceRequest),
    ).toEqual(['tenant.insurance.review']);
    expect(
      Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.createInsuranceRequest),
    ).toEqual(['tenant.insurance.manage']);
    expect(
      Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.listEligibleInsuranceEncounters),
    ).toEqual(['tenant.insurance.manage']);
    expect(
      Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.dispensePrescription),
    ).toEqual(['tenant.prescriptions.dispense']);
  });

  it('limits treatment-plan read and management grants to clinical roles', () => {
    const doctor = permissionsFor('DOCTOR');
    expect(doctor).toEqual(
      expect.arrayContaining([
        'tenant.treatment-plans.read',
        'tenant.treatment-plans.create',
        'tenant.treatment-plans.manage',
        'tenant.treatment-plans.approve',
      ]),
    );
    const nurse = permissionsFor('NURSE');
    expect(nurse).toContain('tenant.treatment-plans.read');
    expect(nurse).not.toContain('tenant.treatment-plans.create');
    expect(nurse).not.toContain('tenant.treatment-plans.manage');
    expect(nurse).not.toContain('tenant.treatment-plans.approve');
    for (const role of ['ADMIN', 'RECEPTIONIST', 'FINANCE_PREPARER', 'FINANCE_APPROVER']) {
      expect(permissionsFor(role)).not.toEqual(
        expect.arrayContaining([
          'tenant.treatment-plans.read',
          'tenant.treatment-plans.create',
          'tenant.treatment-plans.manage',
          'tenant.treatment-plans.approve',
        ]),
      );
    }
  });

  it('protects treatment-plan routes and delegates stage approval to separate permissions', () => {
    const controller = TenantTreatmentPlanController.prototype;
    expect(Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.list)).toEqual([
      'tenant.treatment-plans.read',
    ]);
    expect(Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.create)).toEqual([
      'tenant.treatment-plans.create',
      'tenant.encounters.read',
      'tenant.services.read',
    ]);
    expect(Reflect.getMetadata(TENANT_REQUIRED_PERMISSIONS, controller.transitionPhase)).toEqual([
      'tenant.treatment-plans.read',
    ]);
  });
});
