import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TENANT_ROLES } from '../src/tenant/tenant-authorization.constants';

interface ClinicalWorkPermissions {
  visibleTabs(permissions: readonly string[] | Set<string>): string[];
  canCreate(permissions: readonly string[] | Set<string>, tab: string): boolean;
  rowActions(kind: string, status: string, permissions: readonly string[] | Set<string>): string[];
}

const require = createRequire(import.meta.url);
const access = require('../public/clinical-work/permissions.js') as ClinicalWorkPermissions;

function grantsFor(roleCode: string): string[] {
  const role = DEFAULT_TENANT_ROLES.find((item) => item.code === roleCode);
  if (!role) throw new Error(`Unknown tenant role: ${roleCode}`);
  return [...role.permissionCodes];
}

describe('clinical-work UI permissions', () => {
  it('shows only tabs that match the built-in clinical and finance roles', () => {
    expect(access.visibleTabs(grantsFor('OWNER'))).toEqual([
      'prescriptions',
      'labs',
      'imaging',
      'insurance',
    ]);
    expect(access.visibleTabs(grantsFor('DOCTOR'))).toEqual(['prescriptions', 'labs', 'imaging']);
    expect(access.visibleTabs(grantsFor('NURSE'))).toEqual(['prescriptions', 'labs', 'imaging']);
    expect(access.visibleTabs(grantsFor('PHARMACIST'))).toEqual(['prescriptions']);
    expect(access.visibleTabs(grantsFor('LAB_TECH'))).toEqual(['labs']);
    expect(access.visibleTabs(grantsFor('IMAGING_TECH'))).toEqual(['imaging']);
    expect(access.visibleTabs(grantsFor('FINANCE_PREPARER'))).toEqual(['insurance']);
    expect(access.visibleTabs(grantsFor('FINANCE_APPROVER'))).toEqual(['insurance']);
    expect(access.visibleTabs(grantsFor('ADMIN'))).toEqual([]);
    expect(access.visibleTabs(grantsFor('RECEPTIONIST'))).toEqual([]);
  });

  it('shows creation and row actions only for the role allowed to perform them', () => {
    const doctor = grantsFor('DOCTOR');
    const nurse = grantsFor('NURSE');
    const pharmacist = grantsFor('PHARMACIST');
    const labTech = grantsFor('LAB_TECH');
    const imagingTech = grantsFor('IMAGING_TECH');
    const preparer = grantsFor('FINANCE_PREPARER');
    const approver = grantsFor('FINANCE_APPROVER');

    expect(access.canCreate(doctor, 'prescriptions')).toBe(true);
    expect(access.canCreate(doctor, 'labs')).toBe(true);
    expect(access.canCreate(doctor, 'imaging')).toBe(true);
    expect(access.canCreate(nurse, 'prescriptions')).toBe(false);
    expect(access.rowActions('PRESCRIPTION', 'DRAFT', doctor)).toEqual([
      'sign',
      'cancel-prescription',
    ]);
    expect(access.rowActions('PRESCRIPTION', 'SIGNED', pharmacist)).toEqual(['dispense']);
    expect(access.rowActions('LAB', 'ORDERED', labTech)).toEqual(['record-lab', 'show-lab']);
    expect(access.rowActions('IMAGING', 'ORDERED', imagingTech)).toEqual([
      'record-imaging',
      'show-imaging',
    ]);

    expect(access.canCreate(preparer, 'insurance')).toBe(true);
    expect(access.canCreate(approver, 'insurance')).toBe(false);
    expect(access.rowActions('INSURANCE', 'DRAFT', preparer)).toEqual([
      'submit-insurance',
      'cancel-insurance',
    ]);
    expect(access.rowActions('INSURANCE', 'SUBMITTED', approver)).toEqual(['review-insurance']);
    expect(access.rowActions('INSURANCE', 'SUBMITTED', preparer)).toEqual([]);
  });

  it('keeps reception within patient and appointment operations only', () => {
    const receptionist = grantsFor('RECEPTIONIST');

    expect(receptionist).toEqual(expect.arrayContaining([
      'tenant.patients.read',
      'tenant.patients.manage',
      'tenant.appointments.read',
      'tenant.appointments.create',
      'tenant.appointments.update',
      'tenant.appointments.reschedule',
      'tenant.appointments.cancel',
    ]));
    expect(receptionist.filter((permission) =>
      /^tenant\.(encounters|prescriptions|labs|imaging)\./u.test(permission),
    )).toEqual([]);
  });
});
