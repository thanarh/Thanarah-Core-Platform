import { afterEach, describe, expect, it, vi } from 'vitest';
import { RenderCustomDomainClient } from '../src/health-os/render-custom-domain.client';

const domain = {
  id: 'cd-test',
  name: 'clinic.example.test',
  domainType: 'subdomain',
  publicSuffix: 'onrender.com',
  redirectForName: null,
  verificationStatus: 'unverified',
  createdAt: '2026-12-24T00:00:00.000Z',
};
const service = {
  id: 'srv-synthetic',
  serviceDetails: { url: 'https://thanarah-core.onrender.com' },
};
function response(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
function client(apiKey = 'synthetic-api-key') {
  return new RenderCustomDomainClient({
    renderApiKey: apiKey,
    renderServiceId: 'srv-synthetic',
  } as never);
}

describe('Render custom-domain integration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('adds a domain once and retries Render verification without recreating it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(200, service))
      .mockResolvedValueOnce(response(404, { message: 'not found' }))
      .mockResolvedValueOnce(response(201, [domain]))
      .mockResolvedValueOnce(response(200, [domain]))
      .mockResolvedValueOnce(response(200, service))
      .mockResolvedValueOnce(response(200, domain))
      .mockResolvedValueOnce(response(200, { ...domain, verificationStatus: 'verified' }));
    vi.stubGlobal('fetch', fetchMock);

    const render = client();
    const firstAttempt = await render.attachAndVerify('clinic.example.test');
    const secondAttempt = await render.attachAndVerify('clinic.example.test');

    expect(firstAttempt).toMatchObject({
      status: 'PENDING_DNS',
      domainId: 'cd-test',
      serviceHostname: 'thanarah-core.onrender.com',
      errorCode: null,
    });
    expect(secondAttempt).toMatchObject({
      status: 'VERIFIED',
      domainId: 'cd-test',
      serviceHostname: 'thanarah-core.onrender.com',
    });
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'https://api.render.com/v1/services/srv-synthetic/custom-domains',
    );
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      name: 'clinic.example.test',
    });
    for (const [, options] of fetchMock.mock.calls) {
      expect(options).toMatchObject({
        redirect: 'error',
        headers: { Authorization: 'Bearer synthetic-api-key' },
      });
    }
  });

  it('does not call Render until both server-side settings are configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await client('').attachAndVerify('clinic.example.test');

    expect(result).toEqual({
      status: 'NOT_CONFIGURED',
      domainId: null,
      serviceHostname: null,
      errorCode: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not expose provider response bodies when Render rejects a request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(response(402, { message: 'billing details here' })),
    );

    const result = await client().attachAndVerify('clinic.example.test');

    expect(result).toMatchObject({
      status: 'ERROR',
      errorCode: 'RENDER_BILLING_REQUIRED',
    });
    expect(JSON.stringify(result)).not.toContain('billing details here');
  });
});
