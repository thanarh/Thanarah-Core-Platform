// Authenticated DEVELOPMENT fixture check. --customer-hub also saves/restores
// one synthetic website tagline through the ordinary editor UI.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile, mkdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { assertTarget } = require('./seed-demo-development.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  assertTarget(process.env);
  const origin = `https://${process.env.REPLIT_DEV_DOMAIN}`;
  assert.ok(new URL(origin).hostname.endsWith('.replit.dev'));
  const profile = await mkdtemp(join(tmpdir(), 'thanarah-demo-browser-'));
  let browser;
  let socket;
  const pending = new Map();
  const networkRequests = new Map();
  const networkObservations = [];
  let sequence = 0;
  try {
    browser = spawn(process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium', [
      '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
      '--disable-background-networking', '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { detached: true, stdio: 'ignore' });
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
      if (!port) await delay(100);
    }
    assert.ok(port, 'Chromium must start');
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(new Error('Browser connection failed'));
    });
    socket.onmessage = event => {
      const message = JSON.parse(String(event.data));
      if (message.method && !message.id) {
        const params = message.params || {};
        if (message.method === 'Network.requestWillBeSent' &&
            new URL(params.request.url).pathname.startsWith('/api/v1/')) {
          networkRequests.set(params.requestId, {
            path: new URL(params.request.url).pathname
              .replace(/\/[0-9a-f-]{36}(?=\/|$)/giu, '/:id'),
            method: params.request.method,
            resourceType: params.type || 'Other',
            startedAt: params.timestamp,
          });
        } else if (message.method === 'Network.responseReceived') {
          const request = networkRequests.get(params.requestId);
          if (request) {
            networkObservations.push({
              ...request,
              status: Math.round(params.response.status),
              durationMs: Math.max(0, Math.round(
                (params.timestamp - request.startedAt) * 1000,
              )),
            });
            networkRequests.delete(params.requestId);
          }
        } else if (message.method === 'Network.loadingFailed') {
          const request = networkRequests.get(params.requestId);
          if (request) {
            networkObservations.push({
              ...request,
              status: null,
              error: params.errorText || 'Network request failed',
              durationMs: Math.max(0, Math.round(
                (params.timestamp - request.startedAt) * 1000,
              )),
            });
            networkRequests.delete(params.requestId);
          }
        }
        return;
      }
      const callbacks = pending.get(message.id);
      if (callbacks) {
        pending.delete(message.id);
        if (message.error) callbacks.reject(new Error('Browser command failed'));
        else callbacks.resolve(message.result);
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Browser command timed out')); }, 60000);
      pending.set(id, {
        resolve: result => { clearTimeout(timer); resolve(result); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      assert.ok(!result.exceptionDetails, 'Browser evaluation must succeed');
      return result.result.value;
    };
    await send('Network.enable');
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366, height: 900, deviceScaleFactor: 1, mobile: false,
    });
    // Let Chromium receive the real login cookie, including its preview partition.
    // Manually installing an unpartitioned cookie would leave a stale duplicate
    // when the first refresh response rotates it into a partitioned cookie.
    await send('Page.navigate', { url: `${origin}/health` });
    for (let i = 0; i < 100; i++) {
      try {
        if (await evaluate(`location.origin === ${JSON.stringify(origin)} &&
          location.pathname === '/health' && document.readyState === 'complete'`)) break;
      } catch {}
      await delay(100);
    }
    if (!process.argv.includes('--customer-landing')) {
      const demoEmail = process.argv.includes('--receptionist-dashboard')
        ? 'demo-reception@example.test'
        : process.argv.includes('--clinic-dashboard')
          ? 'demo-doctor@example.test'
          : 'demo-owner@example.test';
      const loginStatus = await evaluate(`fetch('/api/v1/auth/login', {
      method: 'POST', credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: ${JSON.stringify(demoEmail)},
        password: ${JSON.stringify(process.env.BOOTSTRAP_PASSWORD)}
      })
    }).then(response => response.status)`);
      assert.equal(loginStatus, 200, 'Demo clinic staff login must succeed');
    }
    async function visit(path, expected, options = {}) {
      const networkObservationStart = networkObservations.length;
      if (!options.alreadyNavigated) await send('Page.navigate', { url: `${origin}${path}` });
      let found = false;
      for (let i = 0; i < 120; i++) {
        try {
          found = await evaluate(`location.pathname === ${JSON.stringify(path)} && ${expected}`);
        } catch {
          // Navigation briefly replaces the JavaScript execution context.
          found = false;
        }
        if (found) break;
        await delay(500);
      }
      if (!found) {
        console.log(JSON.stringify({ demoPageDiagnostic: await evaluate(`({
          path: location.pathname,
          headings: Array.from(document.querySelectorAll('h1,h2')).map(el => el.textContent),
          alerts: Array.from(document.querySelectorAll('[role="alert"]')).map(el => el.textContent),
          hasFrame: !!document.querySelector('.app-frame'),
          appointmentPageReady: location.pathname === '/appointments/' &&
            !!document.querySelector('.app-frame'),
          demoClinicVisible: document.body.innerText.includes('عيادة ثنارة التجريبية'),
          hasLogin: !!document.querySelector('input[type="password"]'),
          patientHistoryState: {
            panel: !!document.querySelector('.patient-history-panel'),
            entries: document.querySelectorAll('.profile-history-entry').length,
            empty: !!document.querySelector('.profile-history-empty'),
            accessNotice: !!document.querySelector('.profile-history-notice'),
            error: !!document.querySelector('.profile-history-error'),
            loading: !!document.querySelector('.profile-history-loading'),
          }
        })`) }));
      }
      assert.ok(found, `Seeded demo content must render on ${path}`);
      await delay(150);
      if (Number.isInteger(options.expectedRefreshCount)) {
        const refreshCount = await evaluate(`performance.getEntriesByType('resource')
          .filter(entry => new URL(entry.name).pathname === '/api/v1/auth/refresh').length`);
        if (refreshCount !== options.expectedRefreshCount) {
          const diagnostic = await evaluate(`(async () => {
            const tabId = sessionStorage.getItem('thanarah:session-tab-id');
            const audience = location.pathname.startsWith('/patient-portal/')
              ? 'patient-portal' : location.pathname.startsWith('/platform-user-setup/')
                ? 'account-setup' : 'workspace';
            const assetStatus = await fetch('/assets/thanarah-session-worker.js')
              .then(response => response.status).catch(() => 0);
            const cached = tabId && typeof SharedWorker === 'function'
              ? await new Promise(resolve => {
                const shared = new SharedWorker('/assets/thanarah-session-worker.js', {
                  name: 'thanarah-session-' + audience + '-' + tabId
                });
                const timeout = setTimeout(() => resolve('timeout'), 500);
                shared.port.onmessage = event => {
                  clearTimeout(timeout);
                  resolve(typeof event.data.accessToken === 'string');
                };
                shared.port.start();
                shared.port.postMessage({ requestId: 'diagnostic', type: 'get' });
              })
              : false;
            return {
              sharedWorkerType: typeof SharedWorker,
              tabIdPresent: Boolean(tabId),
              assetStatus,
              cachedTokenPresent: cached === true,
              workerResponded: cached !== 'timeout'
            };
          })()`);
          console.log(JSON.stringify({ sessionWorkerDiagnostic: diagnostic }));
        }
        assert.equal(
          refreshCount,
          options.expectedRefreshCount,
          `Only the first clinic page should refresh the session in this tab (${path})`,
        );
      }
      if (process.argv.includes('--timings')) {
        const timing = await evaluate(`(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          return {
            path: location.pathname,
            navigationMs: nav ? Math.round(nav.loadEventEnd - nav.startTime) : null,
            api: performance.getEntriesByType('resource')
              .filter(entry => new URL(entry.name).pathname.startsWith('/api/v1/'))
              .map(entry => ({
                path: new URL(entry.name).pathname,
                startMs: Math.round(entry.startTime),
                durationMs: Math.round(entry.duration),
              })),
          };
        })()`);
        timing.apiResponses = networkObservations.slice(networkObservationStart);
        const expectedProbeDenials = timing.apiResponses.filter(entry =>
          entry.path === '/api/v1/internal/session' &&
          [401, 403, 404].includes(entry.status),
        ).length;
        timing.errorCounts = {
          http4xx: timing.apiResponses.filter(
            entry => entry.status !== null && entry.status >= 400 && entry.status < 500,
          ).length,
          expectedProbeDenials,
          unexpected4xx: timing.apiResponses.filter(
            entry => entry.status !== null && entry.status >= 400 && entry.status < 500,
          ).length - expectedProbeDenials,
          http5xx: timing.apiResponses.filter(
            entry => entry.status !== null && entry.status >= 500,
          ).length,
          networkFailures: timing.apiResponses.filter(entry => entry.status === null).length,
        };
        if (options.expectedRefreshCount !== undefined) {
          timing.refreshRequestCount = timing.api.filter(
            entry => entry.path === '/api/v1/auth/refresh',
          ).length;
          timing.workspaceRequestCount = timing.api.filter(
            entry => entry.path === '/api/v1/session/tenants',
          ).length;
        }
        console.log(JSON.stringify({ browserPageTiming: timing }));
        if (options.requireParallelCustomerBootstrap) {
          const customerMe = timing.api.find(entry => entry.path === '/api/v1/customer/me');
          const workspaces = timing.api.find(entry => entry.path === '/api/v1/session/tenants');
          assert.ok(customerMe && workspaces, 'Customer data and authorized workspaces must load');
          assert.ok(Math.abs(customerMe.startMs - workspaces.startMs) < 250,
            'Customer profile and authorized workspaces should load in parallel');
        }
        if (options.requireParallelPatientLoad) {
          const workspaceRequest = timing.api.find(entry => entry.path === '/api/v1/session/tenants');
          const patientRequest = timing.api.find(entry => /\/patients$/u.test(entry.path));
          assert.ok(workspaceRequest && patientRequest, 'Both authorized reads must still run');
          assert.ok(Math.abs(workspaceRequest.startMs - patientRequest.startMs) < 250,
            'Warm patient and workspace requests must overlap');
        }
      }
    }
    async function captureCustomer(name) {
      const dir = 'generated-artifacts/customer-demo';
      await mkdir(dir, { recursive: true });
      const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      await writeFile(join(dir, `${name}.jpg`), Buffer.from(image.data, 'base64'));
    }
    if (process.argv.includes('--customer-order-entry')) {
      await visit('/customer/', `!!document.querySelector('.customer-systems[aria-busy="false"]') &&
        document.querySelector('.customer-systems')?.innerText.includes('عيادة ثنارة التجريبية')`);
      const control = await evaluate(`(() => {
        const openOrder = document.getElementById('open-current-order') ||
          document.querySelector('#customer-journey-next[data-journey-action="open-order"]');
        const newOrder = document.getElementById('new-order') ||
          document.querySelector('#customer-journey-next[data-journey-action="new-order"]');
        const button = openOrder || newOrder;
        if (!button || button.disabled)
          return { found: !!button, disabled: !!button?.disabled };
        button.click();
        return { found: true, disabled: false, flow: openOrder ? 'existing-order' : 'new-order' };
      })()`);
      assert.ok(control.found && !control.disabled, 'The demo owner must have an order entry path');
      const expected = control.flow === 'existing-order'
        ? `!!document.querySelector('#order-view h2')?.innerText.includes('تفاصيل الطلب')`
        : `!!document.querySelector('.customer-order-create')`;
      await visit('/customer/', expected,
        { alreadyNavigated: true });
      const notice = await evaluate(`document.querySelector('#order-view .customer-payment-note')?.innerText ||
        document.querySelector('.customer-order-create .customer-preliminary-note')?.innerText || ''`);
      assert.ok(notice.includes('الدفع بالبطاقة وTabby وTamara'),
        'The customer order path must state that card and installment providers are unavailable');
      const noChargeAtCreation = notice.includes('لا يتم تحصيل أي مبلغ عند إنشاء الطلب');
      const safeTransferInstruction = notice.includes('لا تحوّل مبلغًا حتى يظهر اشتراك مفعّل');
      const subscriptionInstructions = notice.includes('بوابة الاشتراك');
      assert.ok(noChargeAtCreation || subscriptionInstructions,
        'The customer must see whether payment is due or where active-subscription instructions live');
      console.log(JSON.stringify({
        customerOrderEntryVerified: true,
        noChargeAtCreation,
        unavailablePaymentMethodsClear: true,
        safeTransferInstructionShown: safeTransferInstruction,
        activeSubscriptionInstructionsShown: subscriptionInstructions,
        openedFlow: control.flow,
        orderSubmitted: false,
      }));
      return;
    }
    if (process.argv.includes('--customer-landing')) {
      await visit('/', `!!document.querySelector('[data-thanarah-auth="login"]')`);
      await evaluate(`document.querySelector('[data-thanarah-auth="login"]').click()`);
      await visit('/', `!!document.querySelector('dialog[open] #thanarah-auth-form [name="password"]')`,
        { alreadyNavigated: true });
      await evaluate(`(() => {
        const form = document.querySelector('dialog[open] #thanarah-auth-form');
        form.querySelector('[name="email"]').value = 'demo-owner@example.test';
        form.querySelector('[name="password"]').value = ${JSON.stringify(process.env.BOOTSTRAP_PASSWORD)};
        form.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true}));
      })()`);
      await visit('/customer/', `!!document.querySelector('.customer-systems[aria-busy="false"]') &&
        document.querySelector('.customer-systems')?.innerText.includes('عيادة ثنارة التجريبية')`,
      { alreadyNavigated: true });
      await captureCustomer('customer-desktop');
      await send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 1, mobile: true,
      });
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
        'Customer dashboard must fit a phone');
      await captureCustomer('customer-mobile');
      console.log(JSON.stringify({ publicSignInVerified: true, customerLandingVerified: true,
        mobileDashboardFits: true, actualFormUsed: true }));
      return;
    }
    if (process.argv.includes('--customer-hub')) {
      await visit('/customer/', `!!document.querySelector('.customer-systems[aria-busy="false"]') &&
        document.querySelector('.customer-systems')?.innerText.includes('عيادة ثنارة التجريبية') &&
        document.querySelector('.customer-systems')?.innerText.includes('خطة عرض تجريبية')`,
      { requireParallelCustomerBootstrap: process.argv.includes('--timings') });
      assert.ok(await evaluate(`!!document.querySelector('.customer-systems a[href="/appointments/"]') &&
        !!document.querySelector('.customer-systems a[href="/website-builder/"]')`),
      'Customer hub must expose both the clinic and its website editor');
      assert.equal(await evaluate(`document.querySelectorAll('.customer-systems [role="alert"]').length`),
        0, 'Customer hub metadata must load without API errors');
      await captureCustomer('customer-desktop');
      await send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 1, mobile: true,
      });
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
        'Customer dashboard must fit a phone');
      await captureCustomer('customer-mobile');
      await evaluate(`document.querySelector('.customer-systems a[href="/website-builder/"]').click()`);
      await visit('/website-builder/', `document.getElementById('site-name')?.value === 'عيادة ثنارة التجريبية' &&
        document.querySelector('.save-state')?.innerText.includes('كل التعديلات محفوظة')`,
      { alreadyNavigated: true });
      await captureCustomer('website-editor-mobile');
      const originalTagline = await evaluate(`document.getElementById('site-tagline').value`);
      const testTagline = `حفظ تجريبي ${Date.now()} — بيانات اصطناعية`;
      async function editTagline(text) {
        await evaluate(`(() => {
          const input = document.getElementById('site-tagline');
          input.value = ${JSON.stringify(text)};
          input.dispatchEvent(new Event('input', {bubbles:true}));
          input.dispatchEvent(new Event('change', {bubbles:true}));
        })()`);
        assert.ok(await evaluate(`!document.querySelector('[data-action="save"]').disabled`),
          'Editing a field must enable Save');
        await evaluate(`document.querySelector('[data-action="save"]').click()`);
        await visit('/website-builder/', `document.querySelector('.save-state')?.innerText === 'كل التعديلات محفوظة' &&
          document.getElementById('site-tagline')?.value === ${JSON.stringify(text)}`,
        { alreadyNavigated: true });
      }
      await editTagline(testTagline);
      await visit('/website-builder/', `document.getElementById('site-tagline')?.value === ${JSON.stringify(testTagline)}`);
      // Restore exactly the original field through the same version-checked save path.
      await editTagline(originalTagline);
      await visit('/website-builder/', `document.getElementById('site-tagline')?.value === ${JSON.stringify(originalTagline)}`);
      await visit('/clinical-work/', `!!document.querySelector('.cw-shell') &&
        document.body.innerText.includes('دواء اصطناعي للعرض فقط')`);
      await captureCustomer('clinical-work-mobile');
      console.log(JSON.stringify({
        customerHubVerified: true, clinicAndEditorLinksVisible: true,
        websiteSaveSurvivedReload: true, originalTaglineRestored: true,
        syntheticClinicalOrderVisible: true,
      }));
    }
    if (!process.argv.includes('--clinic-dashboard') &&
        !process.argv.includes('--receptionist-dashboard')) {
      await visit('/patients/', `document.body.innerText.includes('DEMO-001') &&
        document.body.innerText.includes('عيادة ثنارة التجريبية')`, {
        expectedRefreshCount: process.argv.includes('--customer-hub') ? 0 : 1,
        requireParallelPatientLoad: process.argv.includes('--customer-hub'),
      });
      // Let the batched shell observer settle after the route's final render.
      await delay(200);
      assert.equal(await evaluate('document.querySelectorAll("#thanarah-generated-workspace-nav").length'),
        0, 'The native patient sidebar must replace the temporary navigation');
      assert.equal(await evaluate('document.querySelectorAll(".side-nav .nav-item[aria-current=\\"page\\"], .side-nav a[href=\\"/patients/\\"]").length'),
        1, 'The current patient destination must not be duplicated');
    }
    async function capture(name) {
      const dir = 'generated-artifacts/workspace-repair';
      await mkdir(dir, { recursive: true });
      await evaluate('window.scrollTo(0, 0)');
      await delay(100);
      const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      await writeFile(join(dir, `${name}.jpg`), Buffer.from(image.data, 'base64'));
    }
    if (process.argv.includes('--receptionist-dashboard')) {
      await visit('/appointments/', `!!document.querySelector(".app-frame")`);
      const workspace = await evaluate(`window.ThanarahApi.listWorkspaces().then(response => {
        const items = Array.isArray(response.items) ? response.items : [];
        return items.find(item => item.displayName === 'عيادة ثنارة التجريبية') || null;
      })`);
      assert.ok(workspace, 'Reception must open its authorized clinic workspace');
      assert.ok(workspace.permissionCodes.includes('tenant.appointments.read') &&
        workspace.permissionCodes.includes('tenant.patients.read'),
      'Reception must retain appointment and basic patient access');
      assert.ok(!workspace.permissionCodes.some(code =>
        /^tenant\.(encounters|treatment-plans|prescriptions|labs|imaging|insurance|finance)\./u.test(code)),
      'Reception must not receive clinical-order or finance permissions');

      const appointmentAction = await evaluate(`(() => {
        const button = document.querySelector('#app [data-action="view-appointments"]') ||
          Array.from(document.querySelectorAll('#app .overview-link'))
            .find(item => item.innerText.includes('المواعيد'));
        if (!button) return false;
        button.click();
        return true;
      })()`);
      assert.ok(appointmentAction,
        'Reception must have a visible route from the clinic dashboard to appointments');
      await visit('/appointments/', `!!document.querySelector('.appointments-table tbody tr') &&
        document.body.innerText.includes('المواعيد')`, { alreadyNavigated: true });
      assert.ok(await evaluate(`Array.from(document.querySelectorAll('.appointments-table tbody tr'))
        .some(row => row.innerText.includes('المركز الطبي التجريبي'))`),
      'The receptionist appointment list must show appointments in the authorized clinic');
      assert.ok(await evaluate(`!document.querySelector('[data-action="view-policy"]') &&
        !!document.querySelector('.appointments-table')`),
      'Reception must see appointments without clinic policy controls');

      await visit('/patients/', `document.body.innerText.includes('DEMO-001') &&
        document.body.innerText.includes('عيادة ثنارة التجريبية')`);
      const patientRecordId = await evaluate(`(() => {
        const row = Array.from(document.querySelectorAll('.patients-table tbody tr'))
          .find(item => item.innerText.includes('DEMO-001'));
        return row?.querySelector('[data-action="open-patient"]')?.dataset.id || '';
      })()`);
      assert.ok(patientRecordId, 'The receptionist must be able to open the basic patient file');
      await send('Page.navigate', {
        url: `${origin}/patients/?patientId=${encodeURIComponent(patientRecordId)}`,
      });
      await visit('/patients/', `!!document.querySelector('.profile-hero') &&
        !!document.querySelector('.detail-grid') &&
        (!document.querySelector('.patient-history-panel') ||
          !!document.querySelector('.patient-history-panel .profile-history-notice')) &&
        document.querySelectorAll('.profile-history-entry').length === 0`, { alreadyNavigated: true });
      const patientRequests = await evaluate(`performance.getEntriesByType('resource')
        .map(entry => new URL(entry.name).pathname)
        .filter(path => path.startsWith('/api/v1/tenants/'))`);
      assert.ok(!patientRequests.some(path =>
        (path.includes('/patients/') && path.includes('/encounters')) ||
        (path.includes('/clinical-work/patients/') && path.endsWith('/orders'))),
      'Reception patient profile must not request visits, diagnoses, notes, or clinical orders');
      assert.ok(await evaluate(`!document.body.innerText.includes('التشخيصات') &&
        !document.body.innerText.includes('الزيارات والتوثيق')`),
      'Reception patient profile must not display clinical history content');

      await send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 1, mobile: true,
      });
      await evaluate(`window.ThanarahLocale.setLocale('en')`);
      await delay(250);
      assert.ok(await evaluate(`document.documentElement.lang === 'en' &&
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        !!document.querySelector('.profile-hero') &&
        document.querySelector('.page-heading h1')?.innerText === 'Patient Data' &&
         (!document.querySelector('.patient-history-panel') ||
          !!document.querySelector('.patient-history-panel .profile-history-notice')) &&
         document.querySelectorAll('.profile-history-entry').length === 0`),
      'The receptionist patient profile must remain translated, private, and phone-friendly in English');
      await evaluate(`window.ThanarahLocale.setLocale('ar')`);
      await delay(250);
      assert.ok(await evaluate(`document.documentElement.lang === 'ar' &&
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        !!document.querySelector('.profile-hero') &&
        document.querySelector('.page-heading h1')?.innerText === 'بيانات المريض' &&
         (!document.querySelector('.patient-history-panel') ||
          !!document.querySelector('.patient-history-panel .profile-history-notice')) &&
         document.querySelectorAll('.profile-history-entry').length === 0`),
      'The receptionist patient profile must remain private and phone-friendly in Arabic');

      await visit('/appointments/', `!!document.querySelector('.app-frame') &&
        document.body.innerText.includes('المواعيد')`);
      const mobileAppointmentAction = await evaluate(`(() => {
        const button = document.querySelector('#app [data-action="view-appointments"]') ||
          Array.from(document.querySelectorAll('#app .overview-link'))
            .find(item => item.innerText.includes('المواعيد'));
        if (!button) return false;
        button.click();
        return true;
      })()`);
      assert.ok(mobileAppointmentAction,
        'Reception must be able to open the appointment list on a phone');
      await visit('/appointments/', `!!document.querySelector('.appointments-table') &&
        document.querySelector('.page-heading h1')?.innerText === 'المواعيد'`,
      { alreadyNavigated: true });
      await evaluate(`window.ThanarahLocale.setLocale('en')`);
      await delay(250);
      assert.ok(await evaluate(`document.documentElement.lang === 'en' &&
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        document.querySelector('.page-heading h1')?.innerText === 'Appointments' &&
        !!document.querySelector('.appointments-table')`),
      'The English receptionist appointment list must fit a phone');
      await evaluate(`window.ThanarahLocale.setLocale('ar')`);
      await delay(250);
      assert.ok(await evaluate(`document.documentElement.lang === 'ar' &&
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        document.querySelector('.page-heading h1')?.innerText === 'المواعيد' &&
        !!document.querySelector('.appointments-table')`),
      'The Arabic receptionist appointment list must fit a phone');
      console.log(JSON.stringify({
        receptionistDashboardVerified: true,
        authorizedClinicOpened: true,
        appointmentsVisible: true,
        basicPatientProfileVisible: true,
        clinicalHistoryRequests: 0,
        clinicalHistoryDisplayed: false,
        arabicAndEnglishVerified: true,
        mobileWidth: 402,
        appointmentChangesSubmitted: false,
        recordsChanged: false,
      }));
      return;
    }
    if (process.argv.includes('--clinic-dashboard')) {
      const agendaReadySelector = '.clinic-day-agenda .clinic-agenda-list, .clinic-day-agenda .clinic-agenda-empty, .clinic-day-agenda .clinic-agenda-error';
      await visit('/appointments/', `!!document.querySelector('.clinic-day-agenda') &&
        document.body.innerText.includes('عيادة ثنارة التجريبية') &&
        !!document.querySelector('${agendaReadySelector}') &&
        !document.querySelector('.clinic-day-agenda .clinic-agenda-loading')`);
      assert.equal(await evaluate(`document.querySelectorAll('#app [data-locale-toggle]').length`),
        1, 'The clinic workspace must show only one language control');
      const agendaReady = await evaluate(`!!document.querySelector(
        '.clinic-day-agenda .clinic-agenda-list, .clinic-day-agenda .clinic-agenda-empty, .clinic-day-agenda .clinic-agenda-error'
      ) && !document.querySelector('.clinic-day-agenda .clinic-agenda-loading')`);
      assert.ok(agendaReady, 'The daily agenda must finish in a list, empty, or explicit policy/error state');
      const agendaAccess = await evaluate(`(() => {
        const label = document.querySelector('.clinic-agenda-facility-name')?.innerText.trim() || '';
        const selector = document.querySelector('#overview-facility');
        return {
          facilityAvailable: !!selector?.options.length ||
            (!!label && label !== 'لا توجد منشأة متاحة ضمن صلاحياتك'),
          facilityLabelHidden: label === 'لا توجد منشأة متاحة ضمن صلاحياتك',
          hasTimezonePolicy: !!document.querySelector('.clinic-agenda-policy'),
          appointmentRows: document.querySelectorAll('.clinic-agenda-row').length,
          patientLinks: document.querySelectorAll('.clinic-agenda-row .clinic-agenda-patient-link').length,
          explicitEmptyState: !!document.querySelector('.clinic-agenda-empty'),
          explicitErrorState: !!document.querySelector('.clinic-agenda-error'),
        };
      })()`);
      assert.ok(agendaAccess.facilityAvailable,
        'The demo doctor must have an authorized clinic facility for the daily agenda');
      assert.ok(agendaAccess.appointmentRows > 0,
        'The doctor dashboard must show an upcoming scheduled appointment today');
      assert.ok(agendaAccess.patientLinks > 0,
        'An appointment card must provide an authorized patient profile link');
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
        'Clinic dashboard must fit the desktop viewport');
      await capture('clinic-dashboard-desktop');

      const agendaPatientHref = await evaluate(`(() => {
        const row = Array.from(document.querySelectorAll('.clinic-agenda-row'))
          .find(item => item.innerText.includes('مريض تجريبي 5'));
        return row?.querySelector('.clinic-agenda-patient-link')?.getAttribute('href') || '';
      })()`);
      assert.match(agendaPatientHref, /^\/patients\/\?patientId=[0-9a-f-]+$/iu,
        'The synthetic agenda appointment must link to its patient profile');
      await send('Page.navigate', { url: `${origin}${agendaPatientHref}` });
      await visit('/patients/', `!!document.querySelector('.patient-history-panel') &&
        document.body.innerText.includes('DEMO-005')`, { alreadyNavigated: true });
      assert.equal(await evaluate(`new URLSearchParams(location.search).get('patientId')`),
        decodeURIComponent(new URL(agendaPatientHref, origin).searchParams.get('patientId')),
        'The patient profile opened from the appointment card must match its link');

      await visit('/patients/', `document.body.innerText.includes('DEMO-001') &&
        document.body.innerText.includes('عيادة ثنارة التجريبية')`);
      const patientId = await evaluate(`(() => {
        const row = Array.from(document.querySelectorAll('.patients-table tbody tr'))
          .find(item => item.innerText.includes('DEMO-001'));
        return row?.querySelector('[data-action="open-patient"]')?.dataset.id || '';
      })()`);
      assert.ok(patientId, 'The synthetic DEMO-001 patient must be present in the directory');
      await send('Page.navigate', {
        url: `${origin}/patients/?patientId=${encodeURIComponent(patientId)}`,
      });
      await visit('/patients/', `!!document.querySelector('.patient-history-panel') &&
        (!!document.querySelector('.profile-history-entry') ||
          !!document.querySelector('.profile-history-empty')) &&
        !document.querySelector('.profile-history-notice')`, { alreadyNavigated: true });
      assert.equal(await evaluate(`document.querySelectorAll('#app [data-locale-toggle]').length`),
        1, 'The patient workspace must show only one language control');
      assert.ok(await evaluate(`document.body.innerText.includes('الزيارات والتوثيق')`),
        'Authorized patient history must render on the patient profile');
      await capture('patient-profile-desktop');
      const patientHistoryRecordsPresent = await evaluate(
        `!!document.querySelector('.profile-history-entry')`,
      );
      await evaluate(`window.ThanarahLocale.setLocale('en')`);
      await delay(250);
      const patientEnglishState = await evaluate(`({
        language: document.documentElement.lang,
        dictionaryLoaded: window.ThanarahTranslations?.['/patients/']?.['الزيارات والتوثيق'] === 'Visits and notes',
        historyTitleTranslated: document.querySelector('.patient-history-panel h2')?.innerText === 'Visits and notes',
        historyLabelTranslated: document.body.innerText.includes('Clinical history'),
      })`);
      if (patientEnglishState.language !== 'en' || !patientEnglishState.dictionaryLoaded ||
          !patientEnglishState.historyTitleTranslated)
        console.log(JSON.stringify({ patientEnglishState }));
      assert.ok(patientEnglishState.language === 'en' &&
        patientEnglishState.dictionaryLoaded && patientEnglishState.historyTitleTranslated,
      'Patient history must translate to English');
      await send('Emulation.setDeviceMetricsOverride', {
        width: 402, height: 874, deviceScaleFactor: 1, mobile: true,
      });
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
        'Patient profile and clinical history must fit a phone');
      await capture('patient-profile-mobile');

      await visit('/appointments/', `!!document.querySelector('.clinic-day-agenda') &&
        document.body.innerText.includes('Upcoming clinic appointments')`);
      assert.ok(await evaluate(`document.documentElement.lang === 'en' &&
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        !document.querySelector('.clinic-day-agenda').innerText.includes('No-show')`),
      'The clinic agenda must stay translated, responsive, and free of unsupported appointment states');
      await evaluate(`window.ThanarahLocale.setLocale('ar')`);
      await delay(250);
      assert.ok(await evaluate(`document.documentElement.lang === 'ar' &&
        document.body.innerText.includes('مواعيد العيادة القادمة')`),
      'The clinic agenda must switch back to Arabic');
      await capture('clinic-dashboard-mobile');
      console.log(JSON.stringify({
        clinicDashboardVerified: true,
        facilityDayQueueResolved: true,
        agendaAccess,
        patientDeepLinkOpened: true,
        appointmentCardPatientLinkOpened: true,
        patientHistoryVisible: true,
        patientHistoryRecordsPresent,
        arabicAndEnglishVerified: true,
        mobileWidth: 402,
        patientId: 'DEMO-001',
        appointmentsSubmitted: false,
        recordsChanged: false,
      }));
      return;
    }
    if (process.argv.includes('--capture-design') || process.argv.includes('--capture-refined')) {
      const html = await evaluate(`(() => {
        const copy = document.documentElement.cloneNode(true);
        copy.querySelectorAll('script, .thanarah-auth, input[type="password"]').forEach(el => el.remove());
        copy.querySelectorAll('link[rel="stylesheet"], style').forEach(el => el.remove());
        const style = document.createElement('style');
        style.textContent = Array.from(document.styleSheets).map(sheet => {
          try { return Array.from(sheet.cssRules).map(rule => rule.cssText).join('\\n'); }
          catch { return ''; }
        }).join('\\n');
        copy.querySelector('head').appendChild(style);
        return '<!doctype html>' + copy.outerHTML;
      })()`);
      const dir = 'artifacts/mockup-sandbox/public/preview/workspace-repair';
      await mkdir(dir, { recursive: true });
      const name = process.argv.includes('--capture-refined') ? 'Refined' : 'Current';
      await writeFile(join(dir, `${name}.html`), html);
      await capture(`patients-${name.toLowerCase()}-desktop`);
      console.log(JSON.stringify({ extractedUi: name }));
    }
    await send('Emulation.setDeviceMetricsOverride', {
      width: 402, height: 874, deviceScaleFactor: 1, mobile: true,
    });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
      'Demo patient list must fit on mobile');
    if (process.argv.includes('--capture-refined')) await capture('patients-refined-mobile');
    await visit('/appointments/', `!!document.querySelector('.app-frame') &&
      document.body.innerText.includes('عيادة ثنارة التجريبية')`, { expectedRefreshCount: 0 });
    await visit('/patients/', `document.body.innerText.includes('DEMO-001') &&
      document.body.innerText.includes('عيادة ثنارة التجريبية')`, {
      expectedRefreshCount: 0,
      requireParallelPatientLoad: true,
    });
    if (process.argv.includes('--capture-refined')) await capture('appointments-refined-mobile');
    console.log(JSON.stringify({ demoUiVerified: true, ownerSignedIn: true,
      syntheticPatientsVisible: true, clinicWorkspaceVisible: true, mobileWidth: 402 }));
  } finally {
    if (socket) socket.close();
    if (browser?.pid) {
      try { process.kill(-browser.pid, 'SIGTERM'); } catch {}
      await Promise.race([
        new Promise(resolve => browser.once('exit', resolve)),
        delay(3000),
      ]);
      try { process.kill(-browser.pid, 'SIGKILL'); } catch {}
    }
    await rm(profile, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(JSON.stringify({ demoUiVerified: false,
    safeReason: error.code === 'ERR_ASSERTION' ? error.message : 'Browser check failed; no credentials printed' }));
  process.exitCode = 1;
});
