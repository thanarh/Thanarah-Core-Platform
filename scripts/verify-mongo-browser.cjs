const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Real signed-in UI smoke check, exclusively against the disposable runtime fixture. */
module.exports = async function verifyMongoBrowser({
  origin,
  mode = 'workspace',
  email,
  password,
  facilityId,
  doctorId,
  clinicalWorkActors,
  clinicalWorkPassword,
  clinicalWorkRecords,
}) {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
  assert.ok(['workspace', 'clinical-roles'].includes(mode));
  if (mode === 'workspace') assert.ok(email.endsWith('@example.test'));
  const profile = await mkdtemp(join(tmpdir(), 'thanarah-mongo-browser-'));
  const browserErrors = [];
  let browser;
  let socket;
  const pending = new Map();
  let sequence = 0;
  try {
    browser = spawn(process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium', [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
      '--disable-background-networking', '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { detached: true, stdio: 'ignore' });
    let launchError;
    browser.on('error', error => { launchError = error; });
    let port;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (launchError) throw launchError;
      try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
      if (port) break;
      await delay(100);
    }
    assert.ok(port, 'Disposable browser must start');
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = pages.find(item => item.type === 'page');
    assert.ok(page);
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Browser connection timed out')), 5000);
      socket.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Browser connection failed')); }, { once: true });
    });
    socket.addEventListener('message', event => {
      const response = JSON.parse(String(event.data));
      if (!response.id) {
        if (response.method === 'Runtime.exceptionThrown') {
          browserErrors.push(response.params.exceptionDetails.text || 'Browser JavaScript exception');
        }
        if (response.method === 'Network.responseReceived') {
          const { url, status } = response.params.response;
          const anonymousRefresh = status === 401 && /\/api\/v1\/auth\/refresh$/u.test(url);
          if (status >= 400 && !anonymousRefresh) {
            browserErrors.push(`Unexpected HTTP ${status}: ${url}`);
          }
        }
        return;
      }
      const operation = pending.get(response.id);
      if (!operation) return;
      pending.delete(response.id);
      clearTimeout(operation.timer);
      if (response.error) operation.reject(new Error(response.error.message));
      else operation.resolve(response.result);
    });
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser ${method} timed out`)); }, 10_000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error('Browser evaluation failed in synthetic fixture');
      return result.result.value;
    }
    async function waitFor(expression, label) {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate(expression)) return;
        await delay(150);
      }
      throw new Error(`${label}: ${await evaluate('document.body.innerText.slice(0, 700)')}`);
    }
    async function navigate(path) {
      await send('Page.navigate', { url: `${origin}${path}` });
      await waitFor(
        `document.readyState === "complete" && location.pathname === ${JSON.stringify(path)}`,
        `Page did not load: ${path}`,
      );
    }
    async function signInAsClinicalActor(actor) {
      assert.ok(actor?.email && clinicalWorkPassword, 'Synthetic clinical role credentials must exist');
      await evaluate(
        `(async () => {
          await window.ThanarahApi.logout().catch(() => undefined);
          return window.ThanarahApi.login(${JSON.stringify(actor.email)}, ${JSON.stringify(clinicalWorkPassword)});
        })()`,
      );
      await navigate('/clinical-work/');
      await waitFor(
        `document.querySelector('.cw-shell') && !document.querySelector('.cw-loading')`,
        'Signed-in clinical-work workspace did not load',
      );
    }
    async function click(selector, label) {
      const clicked = await evaluate(
        `(() => { const button = document.querySelector(${JSON.stringify(selector)});
          if (!button) return false; button.click(); return true; })()`,
      );
      assert.equal(clicked, true, label);
    }
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    if (mode === 'clinical-roles') {
      await navigate('/clinical-work/');
      await waitFor('!!window.ThanarahApi', 'Clinical-work API client did not load');

      await signInAsClinicalActor(clinicalWorkActors.DOCTOR);
      const doctorTabs = await evaluate(
        `Array.from(document.querySelectorAll('.cw-tab')).map((tab) => tab.dataset.tab)`,
      );
      assert.deepEqual(doctorTabs, ['prescriptions', 'labs', 'imaging']);
      assert.equal(
        await evaluate(`!!document.querySelector('[data-action="new-request"]:not(:disabled)')`),
        true,
        'Doctor must have the permitted clinical-work action',
      );

      await signInAsClinicalActor(clinicalWorkActors.CLINICAL_SUPPORT);
      await click('.cw-tab[data-tab="labs"]', 'Clinical support must be able to open laboratory work');
      await waitFor(
        `!!document.querySelector('[data-action="show-lab"]')`,
        'Lab technician must have access to recorded results',
      );
      await click('[data-action="show-lab"]', 'Lab results must open from the authorized action');
      await waitFor(
        `document.querySelector('.cw-dialog')?.innerText.includes('within test range')`,
        'Lab result details did not render',
      );
      await click('[data-action="close-dialog"]', 'Lab details must be closable');
      await click('.cw-tab[data-tab="imaging"]', 'Imaging technician must be able to open imaging work');
      await waitFor(
        `!!document.querySelector('[data-action="show-imaging"]')`,
        'Imaging technician must have access to recorded reports',
      );
      await click('[data-action="show-imaging"]', 'Imaging reports must open from the authorized action');
      await waitFor(
        `document.querySelector('.cw-dialog')?.innerText.includes('Synthetic test findings only')`,
        'Imaging report details did not render',
      );

      await signInAsClinicalActor(clinicalWorkActors.FINANCE_PREPARER);
      assert.deepEqual(
        await evaluate(`Array.from(document.querySelectorAll('.cw-tab')).map((tab) => tab.dataset.tab)`),
        ['insurance'],
      );
      await click('[data-action="new-request"]:not(:disabled)', 'Finance preparer must be able to start an insurance request');
      await waitFor(
        `document.querySelector('select[name="encounterId"] option[value="${clinicalWorkRecords.encounterId}"]')`,
        'Finance preparer must see the active visit without clinical details',
      );
      assert.equal(
        await evaluate(
          `!document.querySelector('.cw-dialog').innerText.includes('Synthetic test findings only') &&
            !document.querySelector('.cw-dialog').innerText.includes('within test range')`,
        ),
        true,
        'Finance request form must not expose clinical results',
      );

      await signInAsClinicalActor(clinicalWorkActors.FINANCE_APPROVER);
      const reviewSelector =
        `[data-action="review-insurance"][data-id="${clinicalWorkRecords.pendingInsuranceId}"]`;
      await waitFor(
        `!!document.querySelector(${JSON.stringify(reviewSelector)})`,
        'Finance approver must see the pending insurance review action',
      );
      await click(reviewSelector, 'Finance review action must open for the approver');
      await waitFor(
        `!!document.querySelector('form[data-form="dialog"]')`,
        'Finance review form did not open',
      );
      const submittedReview = await evaluate(`(() => {
        const form = document.querySelector('form[data-form="dialog"]');
        if (!form) return false;
        form.elements.decision.value = 'APPROVED';
        form.elements.reason.value = 'Synthetic browser role review';
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(submittedReview, true, 'Finance approver must be able to submit the review form');
      await waitFor(
        `!!document.querySelector('.cw-item [data-status="APPROVED"]') &&
          !document.querySelector(${JSON.stringify(reviewSelector)})`,
        'Approved insurance request must leave the pending review action',
      );

      await signInAsClinicalActor(clinicalWorkActors.RECEPTIONIST);
      await waitFor(
        `!!document.querySelector('.cw-screen') &&
          !document.querySelector('.cw-tabs') &&
          !document.querySelector('[data-action="new-request"]')`,
        'Receptionist must not see clinical-work actions',
      );
    } else {
      await send('Page.navigate', { url: `${origin}/appointments/` });
      await waitFor("!!document.querySelector('#signin-form')", 'Sign-in form did not load');
      await evaluate(`document.querySelector('#email').value=${JSON.stringify(email)};
        document.querySelector('#password').value=${JSON.stringify(password)};
        document.querySelector('#signin-form').requestSubmit(); true`);
      await waitFor(
        `!!document.querySelector('[data-action="view-appointments"]')`,
        'Signed-in workspace navigation did not load',
      );
      await evaluate(
        `document.querySelector('[data-action="view-appointments"]').click(); true`,
      );
      await waitFor(
        `!!document.querySelector('#filter-facility option[value="${facilityId}"]') &&
        !!document.querySelector('#filter-doctor option[value="${doctorId}"]')`,
        'Signed-in appointment workspace did not load MongoDB catalogs',
      );
      assert.equal(await evaluate("!!document.querySelector('#signin-form')"), false);
      await send('Page.navigate', { url: `${origin}/finance/` });
      await waitFor(
        `!!document.querySelector('[data-action="new-invoice"]:not(:disabled)')`,
        'Signed-in finance workspace did not load',
      );
      await evaluate(`document.querySelector('[data-action="new-invoice"]:not(:disabled)').click(); true`);
      await waitFor(
        `!!document.querySelector('select[name="encounterId"]')`,
        'Invoice editor did not show its completed-visit selector',
      );
      assert.equal(
        await evaluate(
          `document.querySelector('select[name="encounterId"]').closest('label').innerText.includes('ربط الزيارة المكتملة')`,
        ),
        true,
        'Finance UI must label the completed visit link clearly',
      );
      assert.equal(
        await evaluate(
          `!!document.querySelector('input[name="encounterSearch"]') && !!document.querySelector('[data-action="search-invoice-encounters"]')`,
        ),
        true,
        'Finance UI must provide name-or-number visit search',
      );
      await evaluate(`document.querySelector('input[name="encounterSearch"]').value='Synthetic Patient';
        document.querySelector('[data-action="search-invoice-encounters"]').click(); true`);
      await waitFor(
        `!!document.querySelector('select[name="encounterId"]') && !document.querySelector('select[name="encounterId"]').disabled`,
        'Completed-visit search did not return to an interactive state',
      );
    }
    assert.deepEqual(browserErrors, [], 'Signed-in role workflows must not produce browser errors');
    console.log(
      mode === 'clinical-roles'
        ? 'MONGO_BROWSER_CLINICAL_ROLES_PASSED'
        : 'MONGO_BROWSER_WORKSPACE_PASSED',
    );
  } finally {
    for (const item of pending.values()) clearTimeout(item.timer);
    if (socket) socket.close();
    if (browser?.pid) {
      try { process.kill(-browser.pid, 'SIGTERM'); } catch {}
      await delay(500);
      try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
};
