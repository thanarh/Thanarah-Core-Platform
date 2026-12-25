import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedPlatformUser } from '../src/auth/auth.types';
import { PatientPortalService } from '../src/tenant/patient-portal.service';
import type { PatientPortalClaim, PatientRecord } from '../src/tenant/patient.model';

const tenantId = '11111111-1111-4111-8111-111111111111';
const userId = '33333333-3333-4333-8333-333333333333';
const patientId = '66666666-6666-4666-8666-666666666666';
const operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const actor: AuthenticatedPlatformUser = {
  userId,
  sessionId: '44444444-4444-4444-8444-444444444444',
  tokenVersion: 1,
  platformRoleIds: [],
};

const patient: PatientRecord = {
  id: patientId,
  patientNumber: 'PAT-000001',
  firstName: 'Synthetic',
  middleName: null,
  lastName: 'Patient',
  preferredName: null,
  dateOfBirth: null,
  gender: null,
  phone: '0501234567',
  email: 'patient@example.test',
  nationalId: null,
  address: null,
  status: 'ACTIVE',
  createdAt: new Date('2026-11-01T00:00:00.000Z'),
  updatedAt: new Date('2026-11-01T00:00:00.000Z'),
};

function fixture(matches: PatientRecord[] = [patient]) {
  let currentClaim: PatientPortalClaim | null = null;
  const patients = {
    findPortalCandidates: vi
      .fn()
      .mockImplementation(async () =>
        matches.map((entry) => ({ ...entry, portalClaim: currentClaim })),
      ),
    startPortalClaim: vi
      .fn()
      .mockImplementation(
        async (
          _context: unknown,
          _patientId: string,
          _email: string,
          claim: PatientPortalClaim,
        ) => {
          currentClaim = claim;
          return claim;
        },
      ),
    verifyPortalClaim: vi.fn().mockResolvedValue('linked'),
    findPatientByPortalUser: vi.fn().mockResolvedValue(patient),
  };
  const platformUsers = {
    findEmailById: vi.fn().mockResolvedValue(' Patient@Example.test '),
  };
  const tenants = {
    findById: vi.fn().mockResolvedValue({ id: tenantId, status: 'ACTIVE' }),
  };
  const finance = {
    listPatientInvoices: vi.fn().mockResolvedValue([]),
    getPatientPortalPaymentSettings: vi
      .fn()
      .mockResolvedValue({ currencyCode: 'SAR', bankTransfer: null }),
  };
  const audit = { recordAudit: vi.fn().mockResolvedValue(undefined) };
  const ai = {
    runPatientPortalAssistant: vi.fn().mockResolvedValue({
      text: 'The clinic opens at nine.',
      sources: [{ id: 'source-1', title: 'Opening hours' }],
    }),
  };
  const config = {
    isDevelopment: true,
    qiroxWhatsappOtpEnabled: true,
    qiroxWhatsappOtpApiUrl:
      'https://qiroxstudio.online/api/v1/projects/aaaaaaaaaaaaaaaaaaaaaaaa/whatsapp',
    qiroxWhatsappOtpApiKey: 'synthetic-qirox-api-key',
    whatsappOtpHmacSecret: 's'.repeat(40),
  };
  const histories = new Map<string, unknown>();
  const limits = {
    findOne: async ({ _id }: { _id: string }) => histories.get(_id),
    replaceOne: async ({ _id }: { _id: string }, value: unknown) => histories.set(_id, value),
  };
  const manager = {
    getDatabase: async () => ({ collection: () => limits }),
    withTransaction: async (fn: () => Promise<boolean>) => fn(),
  };
  const service = new PatientPortalService(
    patients as never,
    platformUsers as never,
    tenants as never,
    finance as never,
    audit as never,
    config as never,
    ai as never,
    undefined,
    manager as never,
  );
  return { service, patients, platformUsers, finance, audit, config, ai };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PatientPortalService', () => {
  it('sends a synthetic OTP only to the matched record phone and links after verification', async () => {
    const { service, patients, audit } = fixture();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ requestId: 'synthetic-queue-1' }), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await service.startClaim(
      tenantId,
      { operationId, consentAccepted: true },
      actor,
    );

    expect(response).toMatchObject({ status: 'CHECK_PHONE', challengeId: operationId });
    expect(response.message).not.toContain(patient.phone);
    expect(response.message).not.toContain(patient.email);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = new Headers(request.headers);
    const payload = JSON.parse(String(request.body)) as {
      recipient: { phone: string; name: string };
      platformName: string;
      clientName: string;
      code: string;
      message: string;
    };
    expect(headers.get('authorization')).toBe('Bearer synthetic-qirox-api-key');
    expect(headers.get('idempotency-key')).toBe(operationId);
    expect(request.redirect).toBe('error');
    expect(payload.recipient.phone).toBe('+966501234567');
    expect(payload.recipient.name).toBe('مراجع');
    expect(payload.platformName).toBe('ثنارة');
    expect(payload.clientName).toBe('بوابة المريض');
    expect(payload.message).not.toContain(patient.firstName);
    const code = payload.code;
    expect(code).toMatch(/^\d{6}$/u);
    expect(payload.message).toContain(code);
    await service.startClaim(tenantId, { operationId, consentAccepted: true }, actor);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(patients.startPortalClaim).toHaveBeenCalledOnce();

    await expect(
      service.verifyClaim(tenantId, { challengeId: operationId, code: code! }, actor),
    ).resolves.toEqual({ verified: true });
    expect(patients.verifyPortalClaim).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, platformUserId: userId }),
      patientId,
      operationId,
      expect.stringMatching(/^[a-f0-9]{96}$/u),
      expect.any(Date),
    );
    expect(audit.recordAudit).toHaveBeenCalledOnce();
  });

  it('returns the same generic response and sends nothing when the account email does not match', async () => {
    const { service, patients } = fixture([]);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await service.startClaim(
      tenantId,
      { operationId, consentAccepted: true },
      actor,
    );

    expect(response).toMatchObject({ status: 'CHECK_PHONE', challengeId: operationId });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(patients.startPortalClaim).not.toHaveBeenCalled();
  });

  it('returns the same generic response when an email matches more than one patient', async () => {
    const { service, patients } = fixture([
      patient,
      { ...patient, id: '77777777-7777-4777-8777-777777777777' },
    ]);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await service.startClaim(
      tenantId,
      { operationId, consentAccepted: true },
      actor,
    );

    expect(response).toEqual({
      status: 'CHECK_PHONE',
      challengeId: operationId,
      expiresInSeconds: 300,
      message:
        'إذا كان البريد مطابقًا لسجل العيادة، فسيُرسل رمز إلى الجوال المسجل. إن لم يصلك، تواصل مع العيادة.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(patients.startPortalClaim).not.toHaveBeenCalled();
  });

  it('rejects reuse of a verification challenge after the patient link already exists', async () => {
    const { service, patients } = fixture();
    patients.verifyPortalClaim.mockResolvedValue('already-linked');

    await expect(
      service.verifyClaim(tenantId, { challengeId: operationId, code: '123456' }, actor),
    ).rejects.toMatchObject({
      response: {
        code: 'PATIENT_PORTAL_VERIFICATION_FAILED',
        message: 'تعذر التحقق من الرمز. ابدأ طلبًا جديدًا أو تواصل مع العيادة.',
      },
    });
  });

  it('fails closed when the approved message channel is not configured', async () => {
    const fixtureState = fixture();
    fixtureState.config.qiroxWhatsappOtpApiKey = '';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fixtureState.service.startClaim(tenantId, { operationId, consentAccepted: true }, actor),
    ).rejects.toMatchObject({ response: { code: 'PATIENT_OTP_UNAVAILABLE' } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fixtureState.patients.startPortalClaim).not.toHaveBeenCalled();
  });

  it('reports a generic channel error when QIROX rejects OTP delivery', async () => {
    const { service } = fixture();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      service.startClaim(tenantId, { operationId, consentAccepted: true }, actor),
    ).rejects.toMatchObject({ response: { code: 'PATIENT_OTP_UNAVAILABLE' } });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('reports a generic channel error when QIROX OTP delivery times out', async () => {
    const { service, patients } = fixture();
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      service.startClaim(tenantId, { operationId, consentAccepted: true }, actor),
    ).rejects.toMatchObject({ response: { code: 'PATIENT_OTP_UNAVAILABLE' } });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(patients.startPortalClaim).toHaveBeenCalledOnce();
  });

  it('does not send when QIROX OTP is enabled outside development', async () => {
    const fixtureState = fixture();
    fixtureState.config.isDevelopment = false;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fixtureState.service.startClaim(tenantId, { operationId, consentAccepted: true }, actor),
    ).rejects.toMatchObject({ response: { code: 'PATIENT_OTP_UNAVAILABLE' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires the verified portal link and passes no patient record to the assistant', async () => {
    const { service, patients, ai } = fixture();
    await expect(
      service.askAssistant(
        tenantId,
        { prompt: 'What are your opening hours?', consentAccepted: true },
        actor,
      ),
    ).resolves.toEqual({
      text: 'The clinic opens at nine.',
      sources: [{ id: 'source-1', title: 'Opening hours' }],
    });

    expect(patients.findPatientByPortalUser).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, platformUserId: userId }),
    );
    expect(ai.runPatientPortalAssistant).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, platformUserId: userId }),
      { prompt: 'What are your opening hours?' },
      userId,
    );
    expect(ai.runPatientPortalAssistant.mock.calls[0]?.[1]).not.toHaveProperty('patient');

    patients.findPatientByPortalUser.mockResolvedValueOnce(null);
    await expect(
      service.askAssistant(
        tenantId,
        { prompt: 'What are your opening hours?', consentAccepted: true },
        actor,
      ),
    ).rejects.toMatchObject({
      response: { code: 'PATIENT_PORTAL_LINK_REQUIRED' },
    });
    expect(ai.runPatientPortalAssistant).toHaveBeenCalledOnce();
  });
});
