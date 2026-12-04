import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type CompanyApi = {
  login(email: string, password: string): Promise<boolean>;
  logout(): Promise<void>;
  clearSession(): void;
  request(path: string): Promise<unknown>;
  restoreSession(): Promise<boolean>;
};

type JourneyApi = {
  restoreSession(): Promise<boolean>;
};

function response(payload: unknown, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => payload,
  };
}

function loadApis(fetch: ReturnType<typeof vi.fn>) {
  const removeItem = vi.fn();
  const clearClinicSession = vi.fn();
  const window = {
    crypto: { randomUUID: () => 'synthetic-operation' },
    sessionStorage: { removeItem },
    ThanarahApi: { clearSession: clearClinicSession },
  } as {
    crypto: { randomUUID: () => string };
    CompanyApi?: CompanyApi;
    JourneyApi?: JourneyApi;
  };
  const context = {
    window,
    fetch,
    Headers,
    FormData,
    File: class File {},
    URL,
    URLSearchParams,
    setTimeout,
  };
  runInNewContext(readFileSync('public/company/api.js', 'utf8'), context);
  runInNewContext(readFileSync('public/journey/api.js', 'utf8'), context);
  if (!window.CompanyApi || !window.JourneyApi)
    throw new Error('Customer API clients failed to load.');
  return { company: window.CompanyApi, journey: window.JourneyApi, removeItem, clearClinicSession };
}

describe('customer and company session recovery', () => {
  it('forgets the previous clinic navigation identity when the customer account changes', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ accessToken: 'new-customer-token' }));
    const { company, removeItem, clearClinicSession } = loadApis(fetch);
    await company.login('customer@example.test', 'synthetic-password');
    expect(removeItem).toHaveBeenCalledWith('thanarah:session-tab-id');
    expect(clearClinicSession).toHaveBeenCalledTimes(1);
    await company.logout();
    expect(clearClinicSession).toHaveBeenCalledTimes(2);
    company.clearSession();
    expect(clearClinicSession).toHaveBeenCalledTimes(3);
  });

  it('treats an expired refresh cookie as signed out in both customer APIs', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(response({ error: { code: 'AUTH_REFRESH_EXPIRED' } }, 401));
    const { company, journey } = loadApis(fetch);

    await expect(company.restoreSession()).resolves.toBe(false);
    await expect(journey.restoreSession()).resolves.toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/auth/refresh');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(fetch.mock.calls[1]?.[0]).toBe('/api/v1/auth/refresh');
  });

  it('keeps the customer session recoverable through a temporary refresh outage', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response({ accessToken: 'first-token' }))
      .mockResolvedValueOnce(response({ error: { code: 'AUTH_TOKEN_EXPIRED' } }, 401))
      .mockResolvedValueOnce(response({ error: { code: 'AUTH_DEPENDENCY_UNAVAILABLE' } }, 503))
      .mockResolvedValueOnce(response({ error: { code: 'AUTH_TOKEN_EXPIRED' } }, 401))
      .mockResolvedValueOnce(response({ accessToken: 'recovered-token' }))
      .mockResolvedValueOnce(response({ account: { id: 'synthetic-account' } }));
    const { company } = loadApis(fetch);

    await company.login('customer@example.test', 'synthetic-password');
    await expect(company.request('/customer/me')).rejects.toMatchObject({
      status: 503,
      code: 'AUTH_DEPENDENCY_UNAVAILABLE',
      message: 'خدمة الجلسات غير متاحة مؤقتًا؛ أعد المحاولة دون فقد النموذج.',
    });
    await expect(company.request('/customer/me')).resolves.toEqual({
      account: { id: 'synthetic-account' },
    });

    expect(fetch).toHaveBeenCalledTimes(6);
    expect(
      new Headers((fetch.mock.calls[3]?.[1] as RequestInit).headers).get('authorization'),
    ).toBe('Bearer first-token');
    expect(
      new Headers((fetch.mock.calls[5]?.[1] as RequestInit).headers).get('authorization'),
    ).toBe('Bearer recovered-token');
  });
});
