// Development-only timing probe; never prints login responses or credentials.
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { assertTarget } = require('./seed-demo-development.cjs');
(async () => {
  assertTarget(process.env);
  const origin = `https://${process.env.REPLIT_DEV_DOMAIN}`;
  assert.ok(new URL(origin).hostname.endsWith('.replit.dev'));
  async function timed(path, options) {
    const start = performance.now();
    const response = await fetch(origin + path, {
      ...options, signal: AbortSignal.timeout(90000),
    });
    assert.equal(response.status, 200, `Timing request failed: ${path}`);
    const value = await response.json();
    return { value, ms: Math.round(performance.now() - start) };
  }
  const login = await timed('/api/v1/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'demo-owner@example.test', password: process.env.BOOTSTRAP_PASSWORD }),
  });
  const headers = { authorization: `Bearer ${login.value.accessToken}` };
  const workspaces = await timed('/api/v1/session/tenants', { headers });
  const workspace = workspaces.value.items.find(item => item.slug === 'thanarah-demo-clinic');
  assert.ok(workspace);
  const patients = await timed(`/api/v1/tenants/${workspace.tenantId}/patients?limit=50&offset=0`, {
    headers: { ...headers, 'x-tenant-id': workspace.tenantId },
  });
  console.log(JSON.stringify({ loginMs: login.ms, workspaceMs: workspaces.ms, patientsMs: patients.ms }));
})().catch(() => {
  console.error('Development timing probe failed; no credentials printed');
  process.exitCode = 1;
});
