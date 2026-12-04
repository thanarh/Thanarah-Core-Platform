import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync('public/appointments/api.js', 'utf8');
const workerSource = readFileSync('public/assets/thanarah-session-worker.js', 'utf8');
const validToken = `header.${Buffer.from(JSON.stringify({
  exp: Math.floor(Date.now() / 1000) + 600,
})).toString('base64url')}.signature`;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
});

interface BrowserApi {
  restoreSession(): Promise<boolean>;
  login(email: string, password: string): Promise<boolean>;
  listWorkspaces(): Promise<unknown>;
  logout(): Promise<void>;
  clearSession(): Promise<void>;
}

function browserHarness() {
  const workers = new Map<string, { onconnect?: (event: unknown) => void }>();
  const storage = new Map<string, string>();
  const fetch = vi.fn();
  const names: string[] = [];

  class SharedWorker {
    port: { onmessage?: (event: unknown) => void; start(): void; postMessage(data: unknown): void };
    constructor(_url: string, options: { name: string }) {
      names.push(options.name);
      let scope = workers.get(options.name);
      if (!scope) {
        scope = {};
        runInNewContext(workerSource, { self: scope, atob, Date, JSON, Number });
        workers.set(options.name, scope);
      }
      const clientPort = {
        onmessage: undefined as ((event: unknown) => void) | undefined,
        start() {},
        postMessage(data: unknown) { serverPort.onmessage?.({ data }); },
      };
      const serverPort = {
        onmessage: undefined as ((event: unknown) => void) | undefined,
        start() {},
        postMessage(data: unknown) { clientPort.onmessage?.({ data }); },
      };
      this.port = clientPort;
      scope.onconnect?.({ ports: [serverPort] });
    }
  }

  return {
    fetch, storage, names,
    page(pathname: string, workerSupported = true) {
      const window: Record<string, unknown> = {
        location: { pathname }, SharedWorker: workerSupported ? SharedWorker : undefined,
        sessionStorage: {
          getItem: (key: string) => storage.get(key) ?? null,
          setItem: (key: string, value: string) => storage.set(key, value),
        },
        crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
        fetch, setTimeout, clearTimeout,
      };
      runInNewContext(source, { window, Headers, URLSearchParams, Map, Date, Promise });
      return window.ThanarahApi as BrowserApi;
    },
  };
}

describe('clinic navigation session reuse', () => {
  it('reuses an in-memory token across clinic pages but still requests server workspaces', async () => {
    const browser = browserHarness();
    browser.fetch.mockResolvedValueOnce(json({ accessToken: validToken }))
      .mockResolvedValueOnce(json({ items: [] }));
    await browser.page('/patients/').restoreSession();
    const next = browser.page('/appointments/');
    await expect(next.restoreSession()).resolves.toBe(true);
    await next.listWorkspaces();
    expect(browser.fetch.mock.calls.map(call => call[0])).toEqual([
      '/api/v1/auth/refresh', '/api/v1/session/tenants',
    ]);
    expect(new Headers(browser.fetch.mock.calls[1][1].headers).get('authorization'))
      .toBe(`Bearer ${validToken}`);
    expect([...browser.storage.values()]).not.toContain(validToken);
  });

  it('falls back to the cookie refresh when SharedWorker is unavailable', async () => {
    const browser = browserHarness();
    browser.fetch.mockResolvedValueOnce(json({ accessToken: validToken }));
    await expect(browser.page('/patients/', false).restoreSession()).resolves.toBe(true);
    expect(browser.fetch.mock.calls[0][0]).toBe('/api/v1/auth/refresh');
  });

  it('does not share the clinic token with the patient portal', async () => {
    const browser = browserHarness();
    browser.fetch.mockResolvedValueOnce(json({ accessToken: validToken }))
      .mockResolvedValueOnce(json({}, 401));
    await browser.page('/patients/').restoreSession();
    await expect(browser.page('/patient-portal/').restoreSession()).resolves.toBe(false);
    expect(browser.names[0]).not.toBe(browser.names[1]);
  });

  it('clears the shared token on logout before navigating to another page', async () => {
    const browser = browserHarness();
    browser.fetch.mockResolvedValueOnce(json({ accessToken: validToken }))
      .mockResolvedValueOnce(json({}))
      .mockResolvedValueOnce(json({}, 401));
    const first = browser.page('/patients/');
    await first.restoreSession();
    await first.logout();
    await expect(browser.page('/appointments/').restoreSession()).resolves.toBe(false);
    expect(browser.fetch.mock.calls.map(call => call[0])).toEqual([
      '/api/v1/auth/refresh', '/api/v1/auth/logout', '/api/v1/auth/refresh',
    ]);
  });

  it('waits for shared-token clearing before a different account restores its cookie session', async () => {
    const browser = browserHarness();
    const nextToken = `header.${Buffer.from(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 600,
      sub: 'second-synthetic-user',
    })).toString('base64url')}.signature`;
    browser.fetch.mockResolvedValueOnce(json({ accessToken: validToken }))
      .mockResolvedValueOnce(json({ accessToken: nextToken }));
    const first = browser.page('/patients/');
    await first.restoreSession();
    await first.clearSession();
    await expect(browser.page('/appointments/').restoreSession()).resolves.toBe(true);
    expect(browser.fetch.mock.calls.map(call => call[0])).toEqual([
      '/api/v1/auth/refresh',
      '/api/v1/auth/refresh',
    ]);
    expect(new Headers(browser.fetch.mock.calls[1][1].headers).get('authorization')).toBeNull();
  });

  it('coalesces concurrent session restores into one refresh rotation', async () => {
    const browser = browserHarness();
    browser.fetch.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
      return json({ accessToken: validToken });
    });
    const api = browser.page('/patients/');
    await expect(Promise.all([api.restoreSession(), api.restoreSession()]))
      .resolves.toEqual([true, true]);
    expect(browser.fetch).toHaveBeenCalledTimes(1);
  });

  it('retains an outage as a retryable error rather than claiming credentials expired', async () => {
    const browser = browserHarness();
    browser.fetch.mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ accessToken: validToken }));
    const api = browser.page('/patients/');
    await expect(api.restoreSession()).rejects.toMatchObject({
      status: 503, code: 'AUTH_DEPENDENCY_UNAVAILABLE',
    });
    await expect(api.restoreSession()).resolves.toBe(true);
  });
});
