import { PlatformAuditEventType } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import type { PlatformAuditService } from '../src/platform-security/platform-audit.service';
import {
  createTrustedPlatformSuperAdminTenantContext,
  type TrustedTenantContext,
} from '../src/tenant/tenant-context.contract';
import {
  PatientIdInvalidError,
  PatientInputValidationError,
  PatientLifecycleConflictError,
  PatientNotFoundError,
  PatientNumberConflictError,
  PatientPossibleDuplicateError,
} from '../src/tenant/patient.errors';
import { TenantPermissionDeniedError } from '../src/tenant/tenant-authorization.errors';
import { PatientStatus, type PatientRecord } from '../src/tenant/patient.model';
import { PatientService } from '../src/tenant/patient.service';
import { TenantContextInvalidError } from '../src/tenant/tenant-context.contract';

const tenantId = '11111111-1111-4111-8111-111111111111';
const otherTenantId = '99999999-9999-4999-8999-999999999999';
const membershipId = '22222222-2222-4222-8222-222222222222';
const platformUserId = '33333333-3333-4333-8333-333333333333';
const patientId = '44444444-4444-4444-8444-444444444444';
const timestamp = new Date('2026-10-07T10:00:00.000Z');
const context = { tenantId, membershipId, platformUserId } as TrustedTenantContext;
const actor = {
  userId: platformUserId,
  sessionId: '55555555-5555-4555-8555-555555555555',
  tokenVersion: 1,
  platformRoleIds: ['PLATFORM_ADMIN'],
} as AuthenticatedPlatformUser;
const requestContext = {
  requestId: 'patient-request-27',
  ipAddress: '127.0.0.1',
  userAgent: 'patient-service-test',
};

function record(status = PatientStatus.ACTIVE): PatientRecord {
  return {
    id: patientId,
    patientNumber: 'PAT-000001',
    firstName: 'Amina',
    middleName: null,
    lastName: 'Hassan',
    preferredName: null,
    dateOfBirth: new Date('1990-06-15T00:00:00.000Z'),
    gender: null,
    phone: null,
    email: null,
    nationalId: null,
    address: null,
    status,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

describe('PatientService', () => {
  const patients = {
    create: vi.fn(),
    findPotentialDuplicates: vi.fn(),
    list: vi.fn(),
    findByPatientNumber: vi.fn(),
    findByIdForTenant: vi.fn(),
    update: vi.fn(),
    changeStatusIfCurrent: vi.fn(),
  };
  const audit = { recordAudit: vi.fn() };
  let service: PatientService;

  beforeEach(() => {
    vi.resetAllMocks();
    audit.recordAudit.mockResolvedValue(undefined);
    patients.findByPatientNumber.mockResolvedValue(null);
    patients.findPotentialDuplicates.mockResolvedValue(false);
    patients.findByIdForTenant.mockResolvedValue(record());
    service = new PatientService(
      patients as unknown as ConstructorParameters<typeof PatientService>[0],
      audit as unknown as PlatformAuditService,
    );
  });

  it('creates normalized tenant patients and audits only safe identifiers', async () => {
    patients.create.mockResolvedValue({ kind: 'changed', record: record() });
    const payload = {
      patientNumber: ' PAT-000001 ',
      firstName: '  Amina   Noor ',
      lastName: ' Hassan ',
      email: ' PERSON@EXAMPLE.COM ',
      phone: '+1 (555) 123-4567',
      dateOfBirth: '1990-06-15',
      nationalId: ' ID-9988 ',
      address: ' 12 Main Street ',
    };

    await expect(
      service.create(context, payload as never, actor, requestContext),
    ).resolves.toMatchObject({
      dateOfBirth: '1990-06-15',
      patientNumber: 'PAT-000001',
    });
    expect(patients.create).toHaveBeenCalledWith(context, {
      patientNumber: 'PAT-000001',
      firstName: 'Amina Noor',
      lastName: 'Hassan',
      email: 'person@example.com',
      phone: '+1 (555) 123-4567',
      dateOfBirth: new Date('1990-06-15T00:00:00.000Z'),
      nationalId: 'ID-9988',
      address: '12 Main Street',
    });
    expect(patients.findPotentialDuplicates).toHaveBeenCalledWith(context, {
      firstName: 'Amina Noor',
      middleName: null,
      lastName: 'Hassan',
      dateOfBirth: new Date('1990-06-15T00:00:00.000Z'),
      phone: '+1 (555) 123-4567',
      email: 'person@example.com',
    });
    expect(patients.findByPatientNumber).toHaveBeenCalledWith(context, 'PAT-000001');
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: PlatformAuditEventType.PATIENT_CREATED,
        actorUserId: platformUserId,
        sessionId: actor.sessionId,
        subjectTenantId: tenantId,
        requestId: requestContext.requestId,
        metadata: {
          targetType: 'PATIENT',
          targetId: patientId,
          action: 'created',
          status: PatientStatus.ACTIVE,
        },
      }),
    );
    const metadata = audit.recordAudit.mock.calls[0][0].metadata;
    expect(metadata).not.toHaveProperty('nationalId');
    expect(metadata).not.toHaveProperty('address');
    expect(metadata).not.toHaveProperty('email');
    expect(metadata).not.toHaveProperty('phone');
    expect(metadata).not.toHaveProperty('dateOfBirth');
    expect(metadata).not.toHaveProperty('patientNumber');
  });

  it('rejects a possible duplicate before create with a safe conflict response', async () => {
    patients.findPotentialDuplicates.mockResolvedValue(true);

    await expect(
      service.create(
        context,
        {
          patientNumber: 'PAT-NEW',
          firstName: 'Amina',
          lastName: 'Hassan',
          phone: '+1 (555) 123-4567',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(PatientPossibleDuplicateError);

    expect(patients.findByPatientNumber).toHaveBeenCalledWith(context, 'PAT-NEW');
    expect(patients.create).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(new PatientPossibleDuplicateError().getResponse()).toEqual({
      code: 'PATIENT_DUPLICATE_POSSIBLE',
      message: 'A possible matching patient already exists.',
    });
  });

  it('maps a persistence duplicate-key result to the safe conflict without auditing', async () => {
    patients.create.mockResolvedValue({ kind: 'possible-duplicate' });

    await expect(
      service.create(
        context,
        {
          patientNumber: 'PAT-NEW',
          firstName: 'Amina',
          lastName: 'Hassan',
          phone: '+1 (555) 123-4567',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(PatientPossibleDuplicateError);

    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(new PatientPossibleDuplicateError().getResponse()).toEqual({
      code: 'PATIENT_DUPLICATE_POSSIBLE',
      message: 'A possible matching patient already exists.',
    });
  });

  it('stores Date-valued birth dates at UTC day precision for atomic duplicate indexes', async () => {
    patients.create.mockResolvedValue({ kind: 'changed', record: record() });
    const inputDate = new Date('1990-06-15T14:30:00.000Z');
    const expectedDate = new Date('1990-06-15T00:00:00.000Z');

    await service.create(
      context,
      {
        patientNumber: 'PAT-DATE-NORMALIZED',
        firstName: 'Amina',
        lastName: 'Hassan',
        dateOfBirth: inputDate,
      },
      actor,
    );

    expect(patients.findPotentialDuplicates).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ dateOfBirth: expectedDate }),
    );
    expect(patients.create).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ dateOfBirth: expectedDate }),
    );
  });

  it('preserves patient-number conflict precedence before possible-duplicate checks', async () => {
    patients.findByPatientNumber.mockResolvedValueOnce(record());

    await expect(
      service.create(
        context,
        { patientNumber: 'PAT-000001', firstName: 'Amina', lastName: 'Hassan' },
        actor,
      ),
    ).rejects.toBeInstanceOf(PatientNumberConflictError);

    expect(patients.findPotentialDuplicates).not.toHaveBeenCalled();
    expect(patients.create).not.toHaveBeenCalled();
  });

  it('lists with the trusted tenant, exact-number and status filters, bounded paging, and no read audit', async () => {
    patients.list.mockResolvedValue({ items: [record(PatientStatus.INACTIVE)], total: 26 });

    const result = await service.list(context, {
      status: PatientStatus.INACTIVE,
      patientNumber: 'PAT-000001',
      search: '  Ａｍｉｎａ   Hassan  ',
      limit: 20,
      offset: 5,
    });

    expect(result).toMatchObject({
      items: [{ status: PatientStatus.INACTIVE }],
      limit: 20,
      offset: 5,
      total: 26,
      hasNext: true,
    });
    expect(result.items[0]).toEqual({
      id: patientId,
      patientNumber: 'PAT-000001',
      firstName: 'Amina',
      middleName: null,
      lastName: 'Hassan',
      preferredName: null,
      phone: null,
      email: null,
      status: PatientStatus.INACTIVE,
    });
    for (const sensitiveOrDetailField of [
      'nationalId',
      'address',
      'dateOfBirth',
      'gender',
      'createdAt',
      'updatedAt',
    ]) {
      expect(result.items[0]).not.toHaveProperty(sensitiveOrDetailField);
    }
    expect(patients.list).toHaveBeenCalledWith(context, {
      status: PatientStatus.INACTIVE,
      patientNumber: 'PAT-000001',
      search: 'Amina Hassan',
      limit: 20,
      offset: 5,
    });
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('allows the marked platform-support context to read only its selected tenant patients', async () => {
    const platformContext = createTrustedPlatformSuperAdminTenantContext(tenantId, platformUserId);
    patients.list.mockResolvedValue({ items: [record()], total: 1 });

    await expect(service.list(platformContext, { limit: 20, offset: 0 })).resolves.toMatchObject({
      total: 1,
    });

    expect(patients.list).toHaveBeenCalledWith(platformContext, {
      limit: 20,
      offset: 0,
    }, true);
    expect(patients.list.mock.calls[0][0].tenantId).toBe(tenantId);
  });

  it('hides archived patients from clinic members and denies archived-only searches', async () => {
    await expect(
      service.list(context, { status: PatientStatus.ARCHIVED, limit: 20, offset: 0 }),
    ).rejects.toBeInstanceOf(TenantPermissionDeniedError);
    expect(patients.list).not.toHaveBeenCalled();
  });

  it('keeps matching patient results available beyond the first hundred rows', async () => {
    const page = Array.from({ length: 20 }, () => record());
    patients.list.mockResolvedValue({ items: page, total: 240 });

    const firstPage = await service.list(context, {
      search: 'Amina Hassan',
      limit: 20,
      offset: 0,
    });
    const laterPage = await service.list(context, {
      search: 'Amina Hassan',
      limit: 20,
      offset: 100,
    });

    expect(firstPage).toMatchObject({ total: 240, offset: 0, hasNext: true });
    expect(laterPage).toMatchObject({ total: 240, offset: 100, hasNext: true });
    expect(laterPage.items).toHaveLength(20);
    expect(patients.list).toHaveBeenLastCalledWith(context, {
      search: 'Amina Hassan',
      limit: 20,
      offset: 100,
    });
  });

  it('treats an empty normalized search as no filter', async () => {
    patients.list.mockResolvedValue({ items: [], total: 0 });

    await service.list(context, { search: ' \t  ', limit: 20, offset: 0 });

    expect(patients.list).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ search: undefined, limit: 20, offset: 0 }),
    );
  });

  it('accepts the maximum established limit and offset', async () => {
    patients.list.mockResolvedValue({ items: [], total: 0 });

    await expect(service.list(context, { limit: 100, offset: 100_000 })).resolves.toMatchObject({
      items: [],
      limit: 100,
      offset: 100_000,
      total: 0,
      hasNext: false,
    });
    expect(patients.list).toHaveBeenCalledWith(context, { limit: 100, offset: 100_000 });
  });

  it('rejects invalid filters, status values, and unsafe pagination', async () => {
    for (const query of [
      { status: 'UNKNOWN', limit: 20, offset: 0 },
      { patientNumber: ' ', limit: 20, offset: 0 },
      { search: 'x'.repeat(101), limit: 20, offset: 0 },
      { search: ' '.repeat(101), limit: 20, offset: 0 },
      { search: { $regex: '.*' }, limit: 20, offset: 0 },
      { filter: { $where: 'true' }, limit: 20, offset: 0 },
      { sort: 'patientNumber', limit: 20, offset: 0 },
      { projection: 'nationalId', limit: 20, offset: 0 },
      { limit: 0, offset: 0 },
      { limit: 101, offset: 0 },
      { limit: 'not-a-number', offset: 0 },
      { limit: 20, offset: -1 },
      { limit: 20, offset: '' },
      { limit: 20, offset: 100_001 },
      { limit: 20, offset: 0, tenantId: otherTenantId },
    ]) {
      await expect(service.list(context, query as never)).rejects.toBeInstanceOf(
        PatientInputValidationError,
      );
    }
    expect(patients.list).not.toHaveBeenCalled();
  });

  it('performs exact tenant-scoped patient-number lookup without auditing reads', async () => {
    patients.findByPatientNumber.mockResolvedValueOnce(record()).mockResolvedValueOnce(null);

    await expect(service.findByPatientNumber(context, ' PAT-000001 ')).resolves.toMatchObject({
      id: patientId,
      patientNumber: 'PAT-000001',
      dateOfBirth: '1990-06-15',
    });
    await expect(service.findByPatientNumber(context, 'PAT-MISSING')).rejects.toBeInstanceOf(
      PatientNotFoundError,
    );
    await expect(service.findByPatientNumber(context, '  ')).rejects.toBeInstanceOf(
      PatientInputValidationError,
    );
    expect(patients.findByPatientNumber).toHaveBeenNthCalledWith(1, context, 'PAT-000001');
    expect(patients.findByPatientNumber).toHaveBeenNthCalledWith(2, context, 'PAT-MISSING');
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('reads only a patient returned for the trusted tenant', async () => {
    patients.findByIdForTenant.mockResolvedValueOnce(record()).mockResolvedValueOnce(null);

    await expect(service.findById(context, patientId)).resolves.toMatchObject({
      id: patientId,
      dateOfBirth: '1990-06-15',
    });
    await expect(service.findById(context, patientId)).rejects.toBeInstanceOf(PatientNotFoundError);
    expect(patients.findByIdForTenant).toHaveBeenNthCalledWith(1, context, patientId);
    expect(patients.findByIdForTenant).toHaveBeenNthCalledWith(2, context, patientId);
  });

  it('updates partial values and clears nullable fields while auditing field names only', async () => {
    patients.update.mockResolvedValue({ kind: 'changed', record: { ...record(), phone: null } });

    await expect(
      service.update(
        context,
        patientId,
        { phone: null, nationalId: null } as never,
        actor,
        requestContext,
      ),
    ).resolves.toMatchObject({ phone: null });
    expect(patients.update).toHaveBeenCalledWith(context, patientId, {
      phone: null,
      nationalId: null,
    });
    expect(patients.findPotentialDuplicates).toHaveBeenCalledWith(
      context,
      expect.objectContaining({ phone: null, firstName: 'Amina', lastName: 'Hassan' }),
      patientId,
    );
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: PlatformAuditEventType.PATIENT_UPDATED,
        subjectTenantId: tenantId,
        metadata: {
          targetType: 'PATIENT',
          targetId: patientId,
          action: 'updated',
          changedFields: 'phone,nationalId',
        },
      }),
    );
  });

  it('blocks an update matching another patient and excludes the current patient from the check', async () => {
    patients.findPotentialDuplicates.mockResolvedValue(true);

    await expect(
      service.update(context, patientId, { phone: '+966500000000' }, actor),
    ).rejects.toBeInstanceOf(PatientPossibleDuplicateError);

    expect(patients.findPotentialDuplicates).toHaveBeenCalledWith(
      context,
      expect.objectContaining({
        firstName: 'Amina',
        middleName: null,
        lastName: 'Hassan',
        phone: '+966500000000',
      }),
      patientId,
    );
    expect(patients.update).not.toHaveBeenCalled();
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('skips duplicate checks for unrelated updates', async () => {
    patients.update.mockResolvedValue({
      kind: 'changed',
      record: { ...record(), address: 'New address' },
    });

    await expect(
      service.update(context, patientId, { address: 'New address' }, actor),
    ).resolves.toMatchObject({ address: 'New address' });

    expect(patients.findByIdForTenant).not.toHaveBeenCalled();
    expect(patients.findPotentialDuplicates).not.toHaveBeenCalled();
  });

  it('rejects required-field, email, phone, date, HTML address, and protected-field errors', async () => {
    const invalidPayloads = [
      {},
      { patientNumber: 'PAT-1', firstName: '', lastName: 'Valid' },
      { patientNumber: 'PAT-1', firstName: 'Valid', lastName: 'Valid', email: 'not-an-email' },
      { patientNumber: 'PAT-1', firstName: 'Valid', lastName: 'Valid', phone: 'call me' },
      {
        patientNumber: 'PAT-1',
        firstName: { $where: 'true' },
        lastName: 'Valid',
      },
      { patientNumber: 'PAT-1', firstName: 'Valid', lastName: 'Valid', dateOfBirth: '2026-99-99' },
      {
        patientNumber: 'PAT-1',
        firstName: 'Valid',
        lastName: 'Valid',
        address: '<script>bad</script>',
      },
      { patientNumber: 'PAT-1', firstName: 'x'.repeat(192), lastName: 'Valid' },
      { patientNumber: 'PAT-1', firstName: 'Valid', lastName: 'Valid', status: 'INACTIVE' },
      {
        patientNumber: 'PAT-1',
        firstName: 'Valid',
        lastName: 'Valid',
        tenantId: otherTenantId,
      },
    ];
    for (const payload of invalidPayloads) {
      await expect(service.create(context, payload as never, actor)).rejects.toBeInstanceOf(
        PatientInputValidationError,
      );
    }

    await expect(service.update(context, patientId, {} as never, actor)).rejects.toBeInstanceOf(
      PatientInputValidationError,
    );
    await expect(
      service.update(context, patientId, { status: PatientStatus.INACTIVE } as never, actor),
    ).rejects.toBeInstanceOf(PatientInputValidationError);
    await expect(
      service.update(context, patientId, { phone: { $ne: null } } as never, actor),
    ).rejects.toBeInstanceOf(PatientInputValidationError);
    expect(patients.create).not.toHaveBeenCalled();
    expect(patients.update).not.toHaveBeenCalled();
    expect(patients.findPotentialDuplicates).not.toHaveBeenCalled();
  });

  it('rejects future birth dates and maps tenant-scoped patient-number conflicts', async () => {
    const futureDate = new Date();
    futureDate.setUTCDate(futureDate.getUTCDate() + 2);
    const futureDateOnly = futureDate.toISOString().slice(0, 10);
    await expect(
      service.create(
        context,
        {
          patientNumber: 'PAT-1',
          firstName: 'Valid',
          lastName: 'Valid',
          dateOfBirth: futureDateOnly,
        } as never,
        actor,
      ),
    ).rejects.toBeInstanceOf(PatientInputValidationError);

    patients.create.mockResolvedValue({ kind: 'patient-number-conflict' });
    await expect(
      service.create(
        context,
        { patientNumber: 'PAT-1', firstName: 'Valid', lastName: 'Valid' },
        actor,
      ),
    ).rejects.toBeInstanceOf(PatientNumberConflictError);
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('audits explicit reversible ACTIVE/INACTIVE transitions', async () => {
    patients.findByIdForTenant.mockResolvedValueOnce(record(PatientStatus.ACTIVE));
    patients.changeStatusIfCurrent.mockResolvedValue({
      kind: 'changed',
      record: record(PatientStatus.INACTIVE),
    });

    await expect(
      service.deactivate(context, patientId, actor, requestContext),
    ).resolves.toMatchObject({
      status: PatientStatus.INACTIVE,
    });
    expect(patients.changeStatusIfCurrent).toHaveBeenCalledWith(
      context,
      patientId,
      PatientStatus.ACTIVE,
      PatientStatus.INACTIVE,
      expect.any(Date),
    );
    expect(audit.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: PlatformAuditEventType.PATIENT_STATUS_CHANGED,
        subjectTenantId: tenantId,
        metadata: {
          targetType: 'PATIENT',
          targetId: patientId,
          action: 'deactivated',
          fromStatus: PatientStatus.ACTIVE,
          toStatus: PatientStatus.INACTIVE,
        },
      }),
    );
  });

  it('allows only platform support to reversibly archive and restore patient records', async () => {
    const supportContext = createTrustedPlatformSuperAdminTenantContext(tenantId, platformUserId);
    const archivedAt = new Date('2026-10-09T12:00:00.000Z');
    patients.findByIdForTenant.mockResolvedValueOnce(record(PatientStatus.ACTIVE));
    patients.changeStatusIfCurrent.mockResolvedValueOnce({
      kind: 'changed',
      record: {
        ...record(PatientStatus.ARCHIVED),
        archivedAt,
        archivedFromStatus: PatientStatus.ACTIVE,
      },
    });

    await expect(
      service.archive(supportContext, patientId, actor, requestContext),
    ).resolves.toMatchObject({
      status: PatientStatus.ARCHIVED,
      archivedAt,
      archivedFromStatus: PatientStatus.ACTIVE,
    });
    expect(patients.changeStatusIfCurrent).toHaveBeenCalledWith(
      supportContext,
      patientId,
      PatientStatus.ACTIVE,
      PatientStatus.ARCHIVED,
      expect.any(Date),
      { archivedAt: expect.any(Date), archivedFromStatus: PatientStatus.ACTIVE },
    );

    patients.findByIdForTenant.mockResolvedValueOnce({
      ...record(PatientStatus.ARCHIVED),
      archivedAt,
      archivedFromStatus: PatientStatus.ACTIVE,
    });
    patients.changeStatusIfCurrent.mockResolvedValueOnce({
      kind: 'changed',
      record: { ...record(PatientStatus.ACTIVE), archivedAt: null, archivedFromStatus: null },
    });
    await expect(
      service.restore(supportContext, patientId, actor, requestContext),
    ).resolves.toMatchObject({
      status: PatientStatus.ACTIVE,
      archivedAt: null,
      archivedFromStatus: null,
    });
    expect(patients.changeStatusIfCurrent).toHaveBeenLastCalledWith(
      supportContext,
      patientId,
      PatientStatus.ARCHIVED,
      PatientStatus.ACTIVE,
      expect.any(Date),
      { archivedAt: null, archivedFromStatus: null },
    );

    await expect(service.archive(context, patientId, actor)).rejects.toBeInstanceOf(
      TenantPermissionDeniedError,
    );
  });

  it('does not audit no-op lifecycle changes and reports concurrent status conflicts', async () => {
    patients.findByIdForTenant
      .mockResolvedValueOnce(record(PatientStatus.ACTIVE))
      .mockResolvedValueOnce(record(PatientStatus.ACTIVE))
      .mockResolvedValueOnce(record(PatientStatus.ACTIVE));
    patients.changeStatusIfCurrent.mockResolvedValue({ kind: 'not-changed' });

    await expect(service.activate(context, patientId, actor)).resolves.toMatchObject({
      status: PatientStatus.ACTIVE,
    });
    await expect(service.deactivate(context, patientId, actor)).rejects.toBeInstanceOf(
      PatientLifecycleConflictError,
    );
    expect(audit.recordAudit).not.toHaveBeenCalled();
  });

  it('rejects malformed identifiers and mismatched actors before repository access', async () => {
    await expect(service.findById(context, 'not-a-uuid')).rejects.toBeInstanceOf(
      PatientIdInvalidError,
    );
    await expect(
      service.create(
        context,
        { patientNumber: 'PAT-1', firstName: 'A', lastName: 'B' },
        {
          ...actor,
          userId: otherTenantId,
        },
      ),
    ).rejects.toBeInstanceOf(TenantContextInvalidError);
    expect(patients.findByIdForTenant).not.toHaveBeenCalled();
    expect(patients.create).not.toHaveBeenCalled();
  });
});
