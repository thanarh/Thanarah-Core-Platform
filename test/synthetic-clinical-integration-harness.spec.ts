import { describe, expect, it } from 'vitest';
import {
  SyntheticClinicalIntegrationConflictError,
  SyntheticClinicalIntegrationHarness,
  UnsafeSyntheticClinicalIntegrationRequestError,
  type SyntheticClinicalIntegrationKind,
  type SyntheticClinicalIntegrationRequest,
} from './support/synthetic-clinical-integration-harness';

const tenantA = 'synthetic-tenant:clinic-a' as const;
const tenantB = 'synthetic-tenant:clinic-b' as const;

function request(
  kind: SyntheticClinicalIntegrationKind,
  tenantRef: SyntheticClinicalIntegrationRequest['tenantRef'] = tenantA,
  suffix = kind.toLowerCase(),
): SyntheticClinicalIntegrationRequest {
  const common = {
    tenantRef,
    requestRef: `synthetic-request:${suffix}` as const,
    idempotencyKey: `synthetic-key:${suffix}` as const,
    kind,
  };
  if (kind === 'INSURANCE') {
    return { ...common, payload: { payerCode: 'TEST-PAYER', serviceCode: 'TEST-SERVICE' } };
  }
  if (kind === 'LAB') {
    return { ...common, payload: { testCode: 'TEST-CBC', specimenCode: 'TEST-BLOOD' } };
  }
  return { ...common, payload: { modality: 'XRAY', bodyRegion: 'TEST-REGION' } };
}

describe('SyntheticClinicalIntegrationHarness', () => {
  it('simulates safe acknowledgements for insurance, laboratory, and imaging', async () => {
    const harness = new SyntheticClinicalIntegrationHarness();

    for (const kind of ['INSURANCE', 'LAB', 'IMAGING'] as const) {
      const result = await harness.submit(request(kind));
      expect(result).toMatchObject({
        kind,
        status: 'ACKNOWLEDGED',
        attempts: 1,
        safeErrorCode: null,
      });
      expect(result.providerRef).toMatch(/^synthetic-provider:/u);
    }
  });

  it('retries a synthetic timeout once without creating duplicate acknowledgements', async () => {
    const harness = new SyntheticClinicalIntegrationHarness();
    const fixture = request('LAB');

    const timeout = await harness.submit(fixture, 'TIMEOUT');
    const accepted = await harness.submit(fixture, 'ACCEPT');
    const duplicate = await harness.submit(fixture, 'ACCEPT');

    expect(timeout).toMatchObject({
      status: 'RETRYABLE_FAILURE',
      attempts: 1,
      safeErrorCode: 'SYNTHETIC_TIMEOUT',
      providerRef: null,
    });
    expect(accepted).toMatchObject({
      status: 'ACKNOWLEDGED',
      attempts: 2,
      safeErrorCode: null,
    });
    expect(duplicate).toEqual(accepted);
    expect(harness.listForTenant(tenantA)).toHaveLength(1);
  });

  it('routes a synthetic provider rejection to the manual workflow', async () => {
    const harness = new SyntheticClinicalIntegrationHarness();
    const fixture = request('IMAGING');

    const rejected = await harness.submit(fixture, 'REJECT');
    const duplicate = await harness.submit(fixture, 'ACCEPT');

    expect(rejected).toMatchObject({
      status: 'MANUAL_REQUIRED',
      attempts: 1,
      safeErrorCode: 'SYNTHETIC_REJECTED',
      providerRef: null,
    });
    expect(duplicate).toEqual(rejected);
  });

  it('keeps request history isolated by synthetic tenant reference', async () => {
    const harness = new SyntheticClinicalIntegrationHarness();

    await harness.submit(request('INSURANCE', tenantA, 'shared-ref'));
    await harness.submit(request('INSURANCE', tenantB, 'shared-ref'));

    expect(harness.listForTenant(tenantA)).toHaveLength(1);
    expect(harness.listForTenant(tenantB)).toHaveLength(1);
    expect(harness.listForTenant(tenantA)[0].tenantRef).toBe(tenantA);
    expect(harness.listForTenant(tenantB)[0].tenantRef).toBe(tenantB);
  });

  it('rejects patient-bearing or non-fixture payloads without recording them', async () => {
    const harness = new SyntheticClinicalIntegrationHarness();
    const unsafe = {
      ...request('LAB'),
      payload: {
        testCode: 'CBC',
        specimenCode: 'Blood',
        patientName: 'Synthetic Patient',
      },
    } as unknown as SyntheticClinicalIntegrationRequest;

    await expect(harness.submit(unsafe)).rejects.toBeInstanceOf(
      UnsafeSyntheticClinicalIntegrationRequestError,
    );
    expect(harness.listForTenant(tenantA)).toEqual([]);
  });

  it('rejects reuse of an idempotency key with a different synthetic request', async () => {
    const harness = new SyntheticClinicalIntegrationHarness();
    await harness.submit(request('LAB'));

    const altered = {
      ...request('LAB'),
      requestRef: 'synthetic-request:changed',
    } as const;
    await expect(
      harness.submit(altered as SyntheticClinicalIntegrationRequest),
    ).rejects.toBeInstanceOf(SyntheticClinicalIntegrationConflictError);
  });
});
