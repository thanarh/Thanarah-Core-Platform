import { describe, expect, it } from 'vitest';
import { buildClinicalWorkFilter } from '../src/tenant/mongo-tenant-clinical-workflow.storage';

describe('clinical-work Mongo query fence', () => {
  it('always scopes the query to the trusted tenant and assigned facility/branch', () => {
    const filter = buildClinicalWorkFilter('11111111-1111-4111-8111-111111111111', {
      kind: 'LAB',
      patientId: '77777777-7777-4777-8777-777777777777',
      encounterId: '22222222-2222-4222-8222-222222222222',
      accessScope: {
        unrestricted: false,
        facilityIds: ['33333333-3333-4333-8333-333333333333'],
        branchIds: ['44444444-4444-4444-8444-444444444444'],
      },
      limit: 25,
      offset: 0,
    });

    expect(filter).toEqual({
      $and: [
        { _tenantId: '11111111-1111-4111-8111-111111111111' },
        { kind: 'LAB' },
        { patientId: '77777777-7777-4777-8777-777777777777' },
        { encounterId: '22222222-2222-4222-8222-222222222222' },
        {
          $or: [
            { facilityId: { $in: ['33333333-3333-4333-8333-333333333333'] } },
            { branchId: { $in: ['44444444-4444-4444-8444-444444444444'] } },
          ],
        },
      ],
    });
  });

  it('returns no matches rather than exposing tenant-wide records for an empty assigned scope', () => {
    const filter = buildClinicalWorkFilter('11111111-1111-4111-8111-111111111111', {
      accessScope: { unrestricted: false, facilityIds: [], branchIds: [] },
      limit: 25,
      offset: 0,
    });

    expect(JSON.stringify(filter)).toContain('\"_id\":{\"$exists\":false}');
    expect(JSON.stringify(filter)).toContain(
      '\"_tenantId\":\"11111111-1111-4111-8111-111111111111\"',
    );
  });
});
