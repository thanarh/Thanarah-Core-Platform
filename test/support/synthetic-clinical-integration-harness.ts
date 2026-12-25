export type SyntheticClinicalIntegrationKind = 'INSURANCE' | 'LAB' | 'IMAGING';

export type SyntheticClinicalIntegrationStatus =
  'ACKNOWLEDGED' | 'RETRYABLE_FAILURE' | 'MANUAL_REQUIRED';

export type SyntheticClinicalIntegrationOutcome = 'ACCEPT' | 'TIMEOUT' | 'REJECT';

export type SyntheticClinicalIntegrationPayload =
  | { payerCode: 'TEST-PAYER'; serviceCode: 'TEST-SERVICE' }
  | { testCode: 'TEST-CBC'; specimenCode: 'TEST-BLOOD' }
  | { modality: 'XRAY'; bodyRegion: 'TEST-REGION' };

export interface SyntheticClinicalIntegrationRequest {
  tenantRef: `synthetic-tenant:${string}`;
  requestRef: `synthetic-request:${string}`;
  idempotencyKey: `synthetic-key:${string}`;
  kind: SyntheticClinicalIntegrationKind;
  payload: SyntheticClinicalIntegrationPayload;
}

export interface SyntheticClinicalIntegrationResult {
  tenantRef: SyntheticClinicalIntegrationRequest['tenantRef'];
  requestRef: SyntheticClinicalIntegrationRequest['requestRef'];
  kind: SyntheticClinicalIntegrationKind;
  status: SyntheticClinicalIntegrationStatus;
  attempts: number;
  providerRef: string | null;
  safeErrorCode: 'SYNTHETIC_TIMEOUT' | 'SYNTHETIC_REJECTED' | null;
}

interface StoredSyntheticRequest {
  fingerprint: string;
  result: SyntheticClinicalIntegrationResult;
}

export class UnsafeSyntheticClinicalIntegrationRequestError extends Error {
  constructor() {
    super('Only fixed synthetic clinical integration fixtures are accepted.');
    this.name = 'UnsafeSyntheticClinicalIntegrationRequestError';
  }
}

export class SyntheticClinicalIntegrationConflictError extends Error {
  constructor() {
    super('The synthetic integration idempotency key was reused with different input.');
    this.name = 'SyntheticClinicalIntegrationConflictError';
  }
}

/**
 * Test-only provider simulator. It has no HTTP client, credentials, or production
 * registration; its input schema intentionally cannot represent patient data.
 */
export class SyntheticClinicalIntegrationHarness {
  private readonly requests = new Map<string, StoredSyntheticRequest>();

  async submit(
    request: SyntheticClinicalIntegrationRequest,
    outcome: SyntheticClinicalIntegrationOutcome = 'ACCEPT',
  ): Promise<SyntheticClinicalIntegrationResult> {
    assertSyntheticRequest(request);
    const key = [request.tenantRef, request.kind, request.idempotencyKey].join(':');
    const fingerprint = JSON.stringify({
      requestRef: request.requestRef,
      kind: request.kind,
      payload: request.payload,
    });
    const stored = this.requests.get(key);

    if (stored && stored.fingerprint !== fingerprint) {
      throw new SyntheticClinicalIntegrationConflictError();
    }
    if (stored && stored.result.status !== 'RETRYABLE_FAILURE') {
      return structuredClone(stored.result);
    }

    const attempts = (stored?.result.attempts ?? 0) + 1;
    const result: SyntheticClinicalIntegrationResult =
      outcome === 'ACCEPT'
        ? {
            tenantRef: request.tenantRef,
            requestRef: request.requestRef,
            kind: request.kind,
            status: 'ACKNOWLEDGED',
            attempts,
            providerRef: `synthetic-provider:${request.kind.toLowerCase()}:${attempts}`,
            safeErrorCode: null,
          }
        : outcome === 'TIMEOUT'
          ? {
              tenantRef: request.tenantRef,
              requestRef: request.requestRef,
              kind: request.kind,
              status: 'RETRYABLE_FAILURE',
              attempts,
              providerRef: null,
              safeErrorCode: 'SYNTHETIC_TIMEOUT',
            }
          : {
              tenantRef: request.tenantRef,
              requestRef: request.requestRef,
              kind: request.kind,
              status: 'MANUAL_REQUIRED',
              attempts,
              providerRef: null,
              safeErrorCode: 'SYNTHETIC_REJECTED',
            };

    this.requests.set(key, { fingerprint, result });
    return structuredClone(result);
  }

  listForTenant(
    tenantRef: SyntheticClinicalIntegrationRequest['tenantRef'],
  ): SyntheticClinicalIntegrationResult[] {
    if (!isSyntheticTenantRef(tenantRef)) {
      throw new UnsafeSyntheticClinicalIntegrationRequestError();
    }
    return [...this.requests.values()]
      .map(({ result }) => result)
      .filter((result) => result.tenantRef === tenantRef)
      .map((result) => structuredClone(result));
  }
}

function assertSyntheticRequest(
  request: SyntheticClinicalIntegrationRequest,
): asserts request is SyntheticClinicalIntegrationRequest {
  if (
    !request ||
    !isExactObject(request, ['tenantRef', 'requestRef', 'idempotencyKey', 'kind', 'payload']) ||
    !isSyntheticTenantRef(request.tenantRef) ||
    typeof request.requestRef !== 'string' ||
    !/^synthetic-request:[a-z0-9-]{1,64}$/u.test(request.requestRef) ||
    typeof request.idempotencyKey !== 'string' ||
    !/^synthetic-key:[a-z0-9-]{1,64}$/u.test(request.idempotencyKey) ||
    !isSupportedPayload(request.kind, request.payload)
  ) {
    throw new UnsafeSyntheticClinicalIntegrationRequestError();
  }
}

function isSyntheticTenantRef(value: unknown): value is `synthetic-tenant:${string}` {
  return typeof value === 'string' && /^synthetic-tenant:[a-z0-9-]{1,64}$/u.test(value);
}

function isSupportedPayload(
  kind: unknown,
  payload: unknown,
): payload is SyntheticClinicalIntegrationPayload {
  if (kind === 'INSURANCE') {
    return (
      isExactObject(payload, ['payerCode', 'serviceCode']) &&
      payload.payerCode === 'TEST-PAYER' &&
      payload.serviceCode === 'TEST-SERVICE'
    );
  }
  if (kind === 'LAB') {
    return (
      isExactObject(payload, ['testCode', 'specimenCode']) &&
      payload.testCode === 'TEST-CBC' &&
      payload.specimenCode === 'TEST-BLOOD'
    );
  }
  if (kind === 'IMAGING') {
    return (
      isExactObject(payload, ['modality', 'bodyRegion']) &&
      payload.modality === 'XRAY' &&
      payload.bodyRegion === 'TEST-REGION'
    );
  }
  return false;
}

function isExactObject(value: unknown, expectedKeys: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === expectedKeys.length && expectedKeys.every((key) => Object.hasOwn(value, key))
  );
}
