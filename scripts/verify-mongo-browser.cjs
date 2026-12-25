const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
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
  facilityId,
  doctorId,
  ownerRefreshCookieHeader,
  financeRefreshCookieHeader,
  platformRefreshCookieHeader,
  expectedTenantName,
  clinicWebsiteSlug,
  expectedSiteName,
  clinicWebsiteSelection,
  clinicWebsiteTenantId,
  clinicWebsiteBookingReference,
  clinicalWorkActors,
  clinicalWorkRecords,
  companyOperationsActors,
  projectBrowserActors,
  projectBrowserRecords,
  customerJourneyActors,
  customerJourneyRecords,
  customerJourneyPrepareTenant,
  customerJourneyLoginActor,
  customerJourneyOtpSecret,
  patientPortalActors,
  patientPortalRecords,
  patientPortalOtpSecret,
  patientPortalOperationId,
  patientPortalChangeEmail,
  createClinicFixture,
  clinicAdminLoginPath,
  clinicAdminPhone,
  clinicAdminTemporaryPassword,
  clinicAdminNewPassword,
  clinicTenantId,
}) {
  const parsedOrigin = new URL(origin);
  const isLoopbackOrigin =
    parsedOrigin.protocol === 'http:' &&
    parsedOrigin.hostname === '127.0.0.1' &&
    /^\d+$/u.test(parsedOrigin.port);
  const isReplitDevelopmentOrigin =
    parsedOrigin.protocol === 'https:' &&
    parsedOrigin.hostname.endsWith('.replit.dev') &&
    !parsedOrigin.port;
  assert.ok(
    isLoopbackOrigin || isReplitDevelopmentOrigin,
    'Browser checks may only use loopback or an HTTPS Replit development URL',
  );
  assert.ok(
    ['workspace', 'clinical-roles', 'public-site', 'public-booking', 'website-builder', 'platform-admin', 'clinic-admin-onboarding', 'health-os-login', 'company-operations', 'customer-projects', 'customer-journey', 'patient-portal'].includes(
      mode,
    ),
  );
  if (mode === 'workspace') assert.ok(email.endsWith('@example.test'));
  if (mode === 'platform-admin') {
    assert.ok(email.endsWith('@example.test'));
    assert.ok(platformRefreshCookieHeader);
    assert.ok(expectedTenantName);
    if (createClinicFixture) {
      assert.match(createClinicFixture.slug, /^[a-z0-9-]+$/u);
      assert.ok(createClinicFixture.clinicAdminEmail.endsWith('@example.test'));
      assert.match(createClinicFixture.clinicAdminPhone, /^\+9665\d{8}$/u);
    }
  }
  if (mode === 'clinic-admin-onboarding') {
    assert.equal(clinicAdminLoginPath, '/appointments/');
    assert.ok(clinicAdminPhone?.startsWith('+9665'));
    assert.ok(clinicAdminTemporaryPassword?.length >= 12);
    assert.ok(clinicAdminNewPassword?.length >= 12);
    assert.ok(clinicTenantId);
  }
  if (mode === 'company-operations') {
    for (const role of ['ceo', 'cto', 'director']) {
      const actor = companyOperationsActors?.[role];
      assert.ok(actor?.email?.endsWith('@example.test'), `Synthetic ${role} email must be available`);
      assert.ok(typeof actor.password === 'string' && actor.password.length >= 12, `Synthetic ${role} login must be available`);
    }
    assert.ok(companyOperationsActors?.root?.email?.endsWith('@example.test'));
    assert.ok(typeof companyOperationsActors.root.password === 'string');
    assert.ok(companyOperationsActors?.observer?.email?.endsWith('@example.test'));
    assert.ok(typeof companyOperationsActors.observer.password === 'string');
    assert.ok(companyOperationsActors.observer.name);
    assert.ok(companyOperationsActors?.invitee?.email?.endsWith('@example.test'));
    assert.ok(typeof companyOperationsActors.invitee.password === 'string');
    assert.ok(companyOperationsActors.invitee.name);
  }
  if (mode === 'customer-projects') {
    for (const role of ['customer', 'cto', 'manager', 'reviewer', 'customerService']) {
      const actor = projectBrowserActors?.[role];
      assert.ok(actor?.email?.endsWith('@example.test'), `Synthetic ${role} email must be available`);
      assert.ok(actor.refreshCookie, `Synthetic ${role} refresh cookie must be available`);
    }
    assert.ok(projectBrowserRecords?.projectId);
    assert.ok(projectBrowserRecords?.projectName);
    assert.ok(projectBrowserRecords?.changeTitle);
  }
  if (mode === 'customer-journey') {
    for (const role of ['manager', 'reviewer']) {
      const actor = customerJourneyActors?.[role];
      assert.ok(actor?.email?.endsWith('@example.test'), `Synthetic ${role} email must be available`);
      assert.ok(actor.refreshCookie, `Synthetic ${role} refresh cookie must be available`);
    }
    assert.ok(customerJourneyActors?.customer?.email?.endsWith('@example.test'));
    assert.ok(customerJourneyActors?.customer?.password);
    assert.ok(customerJourneyRecords?.managerId);
    assert.equal(typeof customerJourneyPrepareTenant, 'function');
    assert.equal(typeof customerJourneyLoginActor, 'function');
    assert.ok(customerJourneyOtpSecret?.length >= 32);
  }
  if (mode === 'patient-portal') {
    for (const role of ['alpha', 'beta']) {
      const actor = patientPortalActors?.[role];
      assert.ok(actor?.email?.endsWith('@example.test'), `Synthetic ${role} account must exist`);
      assert.ok(actor?.refreshCookie, `Synthetic ${role} session cookie must exist`);
      assert.ok(actor?.userId, `Synthetic ${role} user ID must exist`);
    }
    for (const key of [
      'tenantAId',
      'tenantBId',
      'patientAId',
      'invoiceAId',
      'invoiceAOtherPatientId',
      'invoiceBId',
    ]) {
      assert.ok(patientPortalRecords?.[key], `Synthetic patient-portal ${key} must exist`);
    }
    assert.ok(patientPortalOtpSecret?.length >= 32);
    assert.ok(patientPortalOperationId);
    assert.equal(typeof patientPortalChangeEmail, 'function');
  }
  if (mode === 'public-site' || mode === 'public-booking') assert.ok(clinicWebsiteSlug);
  if (mode === 'public-site') assert.ok(expectedSiteName);
  if (mode === 'public-booking') {
    assert.ok(clinicWebsiteSelection?.date && clinicWebsiteSelection?.startsAt);
  }
  if (mode === 'website-builder') {
    assert.ok(ownerRefreshCookieHeader);
    assert.ok(clinicWebsiteSlug);
    assert.ok(clinicWebsiteTenantId);
    assert.ok(clinicWebsiteBookingReference);
  }
  const profile = await mkdtemp(join(tmpdir(), 'thanarah-mongo-browser-'));
  const browserErrors = [];
  let browserResult;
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
          const expectedProjectRoleFallback =
            ['customer-projects', 'customer-journey'].includes(mode) &&
            ((status >= 401 && status <= 403 && /\/api\/v1\/internal\/session$/u.test(url)) ||
              (status >= 401 && status <= 404 && /\/api\/v1\/customer\/me$/u.test(url)));
          const expectedWebsiteDraftConflict =
            mode === 'website-builder' &&
            status === 409 &&
            /\/clinic-website\/draft$/u.test(new URL(url).pathname);
          const expectedUnauthenticatedClinicLookup =
            ['clinic-admin-onboarding', 'health-os-login'].includes(mode) &&
            status === 401 &&
            new URL(url).pathname === '/api/v1/session/tenants';
          const patientPortalPath = `/api/v1/patient-portal/tenants/`;
          const path = new URL(url).pathname;
          const expectedPatientPortalDenial =
            mode === 'patient-portal' &&
            ((status === 400 && path.endsWith('/claim/verify')) ||
              (status === 403 &&
                (path === `${patientPortalPath}${patientPortalRecords.tenantAId}/invoices` ||
                  path === `${patientPortalPath}${patientPortalRecords.tenantBId}/invoices`)) ||
              (status === 404 &&
                path.startsWith(`${patientPortalPath}${patientPortalRecords.tenantAId}/invoices/`) &&
                [patientPortalRecords.invoiceAOtherPatientId, patientPortalRecords.invoiceBId]
                  .some((invoiceId) => path.endsWith(`/${invoiceId}`))));
          if (
            status >= 400 &&
            !anonymousRefresh &&
            !expectedProjectRoleFallback &&
            !expectedWebsiteDraftConflict &&
            !expectedUnauthenticatedClinicLookup &&
            !expectedPatientPortalDenial
          ) {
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
      const destination = new URL(path, origin);
      await waitFor(
        `document.readyState === "complete" &&
          location.pathname === ${JSON.stringify(destination.pathname)} &&
          location.search === ${JSON.stringify(destination.search)}`,
        `Page did not load: ${path}`,
      );
    }
    async function installRefreshCookie(setCookieHeader) {
      assert.equal(typeof setCookieHeader, 'string', 'Synthetic refresh cookie must be available');
      const parts = setCookieHeader.split(';').map((part) => part.trim());
      const cookiePair = parts.shift();
      const separator = cookiePair?.indexOf('=') ?? -1;
      assert.ok(separator > 0, 'Synthetic refresh cookie must be valid');
      const attributes = new Map(
        parts.map((part) => {
          const index = part.indexOf('=');
          return index < 0
            ? [part.toLowerCase(), '']
            : [part.slice(0, index).toLowerCase(), part.slice(index + 1)];
        }),
      );
      const sameSite = attributes.get('samesite');
      const cookie = await send('Network.setCookie', {
        name: cookiePair.slice(0, separator),
        value: cookiePair.slice(separator + 1),
        url: origin,
        path: attributes.get('path') || '/',
        httpOnly: attributes.has('httponly'),
        secure: attributes.has('secure'),
        ...(sameSite
          ? { sameSite: sameSite[0].toUpperCase() + sameSite.slice(1).toLowerCase() }
          : {}),
      });
      assert.equal(cookie.success, true, 'Synthetic refresh cookie must install in the isolated browser');
    }
    async function signInAsClinicalActor(actor, expectedTabs) {
      assert.ok(actor?.email && actor.refreshCookie, 'Synthetic clinical role session must exist');
      await evaluate('window.ThanarahApi.clearSession()');
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous isolated role page did not unload',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(actor.refreshCookie);
      await navigate(`/clinical-work/?testRole=${encodeURIComponent(actor.userId)}`);
      await waitFor(
        `document.querySelector('.cw-shell') && !document.querySelector('.cw-loading')`,
        'Signed-in clinical-work workspace did not load',
      );
      const visibleTabs = await evaluate(
        `Array.from(document.querySelectorAll('.cw-tab')).map((tab) => tab.dataset.tab)`,
      );
      if (JSON.stringify(visibleTabs) !== JSON.stringify(expectedTabs)) {
        const workspacePermissions = await evaluate(
          `(async () => {
            try {
              const result = await window.ThanarahApi.listWorkspaces();
              const rows = Array.isArray(result) ? result : Array.isArray(result?.items) ? result.items : [];
              return rows.map((row) => ({
                tenantId: row.tenantId,
                permissionCodes: Array.isArray(row.permissionCodes) ? row.permissionCodes : [],
              }));
            } catch (error) {
              return { error: { name: error?.name, status: error?.status, code: error?.code } };
            }
          })()`,
        );
        throw new Error(
          `Signed-in clinical-work role showed tabs ${JSON.stringify(visibleTabs)}; ` +
          `authorized workspace permissions were ${JSON.stringify(workspacePermissions)}`,
        );
      }
      assert.deepEqual(
        visibleTabs,
        expectedTabs,
        `Signed-in clinical-work role showed unexpected tabs: ${JSON.stringify(visibleTabs)}`,
      );
    }
    async function signInAsProjectActor(actor, label) {
      assert.ok(actor?.email && actor.refreshCookie, `${label} synthetic session must exist`);
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous project role page did not unload',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(actor.refreshCookie);
      await navigate('/projects/');
    }
    async function signInAsCompanyOperationsActor(actor, role) {
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous company role page did not unload',
      );
      await send('Network.clearBrowserCookies');
      await navigate('/company/');
      await waitFor(
        `!!document.querySelector('#login-form')`,
        `${role.toUpperCase()} company login form did not load`,
      );
      const submitted = await evaluate(`(() => {
        const form = document.querySelector('#login-form');
        if (!form) return false;
        form.elements.email.value = ${JSON.stringify(actor.email)};
        form.elements.password.value = ${JSON.stringify(actor.password)};
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(submitted, true, `Synthetic ${role.toUpperCase()} login form must submit`);
      const roleLabel = {
        ceo: 'الرئيس التنفيذي',
        cto: 'الرئيس التقني',
        director: 'المدير التنفيذي العام',
      }[role];
      const dashboardTitle = {
        ceo: 'نظرة الرئيس التنفيذي',
        cto: 'نظرة الرئيس التقني',
        director: 'نظرة المدير التنفيذي العام',
      }[role];
      await waitFor(
        `!!document.querySelector('.sidebar') &&
          document.querySelector('.profile-role.ar')?.innerText.includes(${JSON.stringify(roleLabel)}) &&
          document.body.innerText.includes(${JSON.stringify(dashboardTitle)})`,
        `${role.toUpperCase()} company dashboard did not load after sign-in`,
      );
      const session = await evaluate('window.CompanyApi.session()');
      const roleCode = {
        ceo: 'CEO',
        cto: 'CTO',
        director: 'GENERAL_DIRECTOR',
      }[role];
      const dashboardPermission = `dashboard.${role}`;
      assert.ok(session.roles?.includes(roleCode), `${role.toUpperCase()} session must show its company role`);
      assert.ok(session.permissions?.includes(dashboardPermission), `${role.toUpperCase()} session must include its own dashboard permission`);
      const nav = await evaluate(
        `Array.from(document.querySelectorAll('.nav-link[data-nav]')).map((link) => link.dataset.nav)`,
      );
      if (role === 'ceo') {
        for (const view of ['overview-ceo', 'overview-cto', 'overview-director', 'finance', 'audit']) {
          assert.ok(nav.includes(view), `CEO navigation must include ${view}`);
        }
        assert.equal(
          await evaluate(`document.body.innerText.includes('لمحة مالية')`),
          true,
          'CEO dashboard must show its authorized finance summary',
        );
      } else if (role === 'cto') {
        for (const view of ['overview-cto', 'hierarchy', 'employees', 'requests']) {
          assert.ok(nav.includes(view), `CTO navigation must include ${view}`);
        }
        for (const view of ['overview-ceo', 'overview-director', 'finance', 'audit', 'contracts', 'clients', 'policies', 'accounts', 'journals', 'accruals']) {
          assert.equal(nav.includes(view), false, `CTO navigation must hide ${view}`);
        }
        assert.equal(
          await evaluate(`document.body.innerText.includes('لمحة مالية')`),
          false,
          'CTO dashboard must not show finance details',
        );
        await evaluate(`location.hash = '#/overview-ceo'; true`);
        await waitFor(
          `document.body.innerText.includes('نظرة الرئيس التقني')`,
          'CTO must remain in the authorized dashboard after a restricted hash change',
        );
      } else {
        for (const view of ['overview-director', 'hierarchy', 'employees', 'clients', 'requests']) {
          assert.ok(nav.includes(view), `General director navigation must include ${view}`);
        }
        for (const view of ['overview-ceo', 'overview-cto', 'contracts', 'accounts', 'journals', 'policies', 'accruals', 'finance', 'audit']) {
          assert.equal(nav.includes(view), false, `General director navigation must hide ${view}`);
        }
        await evaluate(`location.hash = '#/overview-ceo'; true`);
        await waitFor(
          `document.body.innerText.includes('نظرة المدير التنفيذي العام')`,
          'General director must remain in the authorized dashboard after a restricted hash change',
        );
        await click('[data-nav="employees"]', 'General director employee navigation must work');
        await waitFor(
          `document.querySelectorAll('[data-edit][data-kind="employees"]').length > 0`,
          'General director employee list must show permitted edit actions',
        );
        assert.equal(
          await evaluate(`!!document.querySelector('[data-create="roles"]')`),
          false,
          'General director must not be offered custom-role creation without access.manage',
        );
        await click(
          '[data-edit][data-kind="employees"]',
          'General director employee edit action must open',
        );
        await waitFor(
          `!!document.querySelector('.modal-backdrop #record-form') &&
            document.querySelector('.modal-backdrop').innerText.includes('access.manage')`,
          'Employee editor must explain the separate access permission',
        );
        for (const field of ['roleIds', 'userId']) {
          assert.equal(
            await evaluate(
              `!!document.querySelector('.modal-backdrop #record-form [name="${field}"]')`,
            ),
            false,
            `General director employee editor must hide ${field} without access.manage`,
          );
        }
      }
    }
    async function verifyCompanyRoleAdministration(rootActor, observerActor, inviteeActor) {
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous company role page did not unload',
      );
      await send('Network.clearBrowserCookies');
      await navigate('/company/');
      await waitFor(`!!document.querySelector('#login-form')`, 'Platform root company login form did not load');
      const rootSubmitted = await evaluate(`(() => {
        const form = document.querySelector('#login-form');
        if (!form) return false;
        form.elements.email.value = ${JSON.stringify(rootActor.email)};
        form.elements.password.value = ${JSON.stringify(rootActor.password)};
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(rootSubmitted, true, 'Platform root company login form must submit');
      await waitFor(
        `!!document.querySelector('.sidebar') && document.body.innerText.includes('مسؤول المنصة')`,
        'Platform root did not enter company operations',
      );
      const rootSession = await evaluate('window.CompanyApi.session()');
      assert.equal(rootSession.isRoot, true, 'Platform administrator must resolve as company root');
      assert.ok(rootSession.permissions?.includes('access.manage'), 'Platform root must retain access management');
      await click('[data-nav="employees"]', 'Platform root employee navigation must work');
      await waitFor(
        `!!document.querySelector('[data-create="roles"]')`,
        'Platform root must be offered custom-role creation',
      );
      const roleName = 'Synthetic requests reader';
      await click('[data-create="roles"]', 'Platform root custom-role form must open');
      await waitFor(`!!document.querySelector('#record-form')`, 'Custom-role form did not open');
      const roleSubmitted = await evaluate(`(() => {
        const form = document.querySelector('#record-form');
        if (!form) return false;
        form.elements.name.value = ${JSON.stringify(roleName)};
        form.elements.status.value = 'ACTIVE';
        const permission = form.querySelector('[name="permissions"][value="requests.read"]');
        if (!permission) return false;
        permission.checked = true;
        permission.dispatchEvent(new Event('change', { bubbles: true }));
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(roleSubmitted, true, 'Platform root must create a requests-only custom role');
      await waitFor(
        `!document.querySelector('#record-form') && document.body.innerText.includes(${JSON.stringify(roleName)})`,
        'The custom role was not saved and displayed',
      );
      const employeeEditOpened = await evaluate(`(() => {
        const row = [...document.querySelectorAll('tbody tr')].find((candidate) =>
          candidate.innerText.includes(${JSON.stringify(observerActor.name)}),
        );
        const button = row?.querySelector('[data-edit][data-kind="employees"]');
        if (!button) return false;
        button.click();
        return true;
      })()`);
      assert.equal(employeeEditOpened, true, 'Platform root must open the synthetic employee editor');
      await waitFor(`!!document.querySelector('#record-form [name="roleIds"]')`, 'Root employee editor must expose role assignments');
      const assigned = await evaluate(`(() => {
        const form = document.querySelector('#record-form');
        const input = [...form.querySelectorAll('[name="roleIds"]')].find((candidate) =>
          candidate.closest('label')?.innerText.includes(${JSON.stringify(roleName)}),
        );
        if (!input) return false;
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(assigned, true, 'Platform root must assign the selected custom role');
      await waitFor(
        `!document.querySelector('#record-form') &&
          document.body.innerText.includes('تم حفظ السجل بنجاح') &&
          [...document.querySelectorAll('tbody tr')].some(row =>
            row.innerText.includes(${JSON.stringify(inviteeActor.name)}) &&
            !!row.querySelector('[data-invite-employee]')
          )`,
        'The refreshed employee list did not show the invite action after the role assignment',
      );

      const inviteOpened = await evaluate(`(() => {
        const row = [...document.querySelectorAll('tbody tr')].find((candidate) =>
          candidate.innerText.includes(${JSON.stringify(inviteeActor.name)}),
        );
        const button = row?.querySelector('[data-invite-employee]');
        if (!button) return false;
        button.click();
        return true;
      })()`);
      assert.equal(inviteOpened, true, 'Platform root must be offered the invite action for an active unlinked employee');
      await waitFor(`!!document.querySelector('#employee-invite-form')`, 'Employee invitation form must open');
      await evaluate(`(() => {
        const form = document.querySelector('#employee-invite-form');
        form.elements.email.value = ${JSON.stringify(inviteeActor.email)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('#employee-invite-link')`,
        'The employee invite link must appear after issue',
      );
      const inviteUrl = await evaluate(`document.querySelector('#employee-invite-link').value`);
      const parsedInviteUrl = new URL(inviteUrl);
      assert.equal(parsedInviteUrl.pathname, '/company/invite/');
      assert.ok(parsedInviteUrl.hash.length >= 33, 'Invite token must be in the URL fragment');

      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Root invitation page did not unload before invite acceptance',
      );
      await send('Network.clearBrowserCookies');
      await navigate(`/company/invite/${parsedInviteUrl.hash}`);
      await waitFor(
        `!!document.querySelector('#setup-form') && !document.querySelector('#setup-form').hidden &&
          location.hash === ''`,
        'Employee invitation page must validate the fragment and remove the bearer token from the address bar',
      );
      await evaluate(`(() => {
        const form = document.querySelector('#setup-form');
        form.elements.password.value = ${JSON.stringify(inviteeActor.password)};
        form.elements.confirmPassword.value = ${JSON.stringify(inviteeActor.password)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `document.querySelector('#setup-status')?.innerText.includes('تم تفعيل الحساب وربطه')`,
        'Invite acceptance did not activate the account and link the employee',
      );
      await signInAsCompanyOperationsActor(inviteeActor, 'cto');
      const invitedSession = await evaluate('window.CompanyApi.session()');
      assert.equal(invitedSession.isRoot, false, 'Invited employee must not receive platform-root status');
      assert.deepEqual(invitedSession.roles, ['CTO'], 'Invited account must receive only its assigned company role');
      assert.ok(invitedSession.permissions.includes('dashboard.cto'));
      assert.equal(invitedSession.permissions.includes('access.manage'), false);

      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Platform root company page did not unload before observer sign-in',
      );
      await send('Network.clearBrowserCookies');
      await navigate('/company/');
      await waitFor(`!!document.querySelector('#login-form')`, 'Observer company login form did not load');
      const observerSubmitted = await evaluate(`(() => {
        const form = document.querySelector('#login-form');
        if (!form) return false;
        form.elements.email.value = ${JSON.stringify(observerActor.email)};
        form.elements.password.value = ${JSON.stringify(observerActor.password)};
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(observerSubmitted, true, 'Synthetic observer company login form must submit');
      await waitFor(
        `!!document.querySelector('.sidebar') && document.body.innerText.includes('الطلبات الداخلية')`,
        'The custom role did not grant the observer its requests workspace',
      );
      const observerSession = await evaluate('window.CompanyApi.session()');
      assert.deepEqual(observerSession.permissions, ['requests.read']);
      const observerNav = await evaluate(
        `Array.from(document.querySelectorAll('.nav-link[data-nav]')).map((link) => link.dataset.nav)`,
      );
      assert.deepEqual(observerNav, ['requests'], 'The custom role must reveal only its authorized navigation');
      assert.equal(observerSession.roles?.length, 1, 'The observer must receive only the assigned custom role');
    }
    async function signInAsJourneyStaff(role, label) {
      const actor = await customerJourneyLoginActor(role);
      assert.ok(actor?.email && actor.refreshCookie, `${label} synthetic staff session must exist`);
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous customer journey role page did not unload',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(actor.refreshCookie);
      await navigate('/customer-admin/');
      await waitFor(
        `!!document.querySelector('#workspace') &&
          !!document.querySelector('.service-nav [data-tab="orders"]')`,
        `${label} customer service workspace did not load`,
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
    if (mode === 'public-site') {
      await navigate(`/clinic-sites/?slug=${encodeURIComponent(clinicWebsiteSlug)}`);
      await waitFor(
        `document.body.innerText.includes(${JSON.stringify(expectedSiteName)})`,
        'Independent visitor did not see the expected published clinic website',
      );
    } else if (mode === 'public-booking') {
      await navigate(`/clinic-sites/?slug=${encodeURIComponent(clinicWebsiteSlug)}`);
      if (expectedSiteName) {
        await waitFor(
          `document.body.innerText.includes(${JSON.stringify(expectedSiteName)})`,
          'Independent visitor did not see the expected published clinic identity',
        );
      }
      await waitFor(
        `!!document.querySelector('form[data-booking-form]')`,
        'Published clinic website did not render its booking request form',
      );
      const selected = JSON.stringify(clinicWebsiteSelection);
      await evaluate(`(() => {
        const selection = ${selected};
        const form = document.querySelector('form[data-booking-form]');
        if (!form || form.dataset.sectionId !== selection.sectionId) return false;
        for (const [name, value] of Object.entries({
          doctorId: selection.doctorId,
          serviceId: selection.serviceId,
          requestedDate: selection.date
        })) {
          const control = form.elements.namedItem(name);
          if (!control) return false;
          control.value = value;
          control.dispatchEvent(new Event('change', { bubbles: true }));
        }
        const load = form.querySelector('[data-load-availability]');
        if (!load) return false;
        load.click();
        return true;
      })()`);
      await waitFor(
        `Array.from(document.querySelector('form[data-booking-form]')?.elements.namedItem('requestedSlot')?.options || [])
          .some(option => option.value === ${JSON.stringify(clinicWebsiteSelection.startsAt)})`,
        'Public booking UI did not show the server-validated preferred time',
      );
      const submitted = await evaluate(`(() => {
        const form = document.querySelector('form[data-booking-form]');
        if (!form) return false;
        form.elements.requestedSlot.value = ${JSON.stringify(clinicWebsiteSelection.startsAt)};
        form.elements.fullName.value = 'Synthetic Browser Visitor';
        form.elements.phone.value = '0500000001';
        form.elements.consentAccepted.checked = true;
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(submitted, true, 'Public visitor must be able to submit the booking request');
      await waitFor(
        `document.querySelector('.site-booking-confirmation')?.innerText.includes('وصل طلبك')`,
        'Public website did not confirm the booking request',
      );
      assert.equal(
        await evaluate(
          `document.querySelector('.site-booking-confirmation')?.innerText.includes('غير مؤكد') &&
            document.querySelector('.site-booking-confirmation')?.innerText.includes('لا يحجز الوقت')`,
        ),
        true,
        'Public confirmation must say the preference is unconfirmed and does not reserve the time',
      );
    } else if (mode === 'website-builder') {
      await navigate('/website-builder/');
      await installRefreshCookie(ownerRefreshCookieHeader);
      await navigate('/website-builder/?testSession=website-booking-queue');
      await waitFor(
        `!!document.querySelector('[data-view="requests"]')`,
        'Clinic website editor did not load its request queue tab',
      );
      await click('[data-view="requests"]', 'Authorized clinic owner must open website booking requests');
      await waitFor(
        `Array.from(document.querySelectorAll('.booking-request-card')).some((card) =>
          card.innerText.includes(${JSON.stringify(clinicWebsiteBookingReference)}) &&
          card.innerText.includes('الوقت المفضل غير المؤكد') &&
          card.innerText.includes('Asia/Riyadh'))`,
        'Clinic owner did not see the preferred local time in the request queue',
      );

      await click('[data-view="setup"]', 'Clinic owner must open website identity and templates');
      await waitFor(
        `!!document.querySelector('[data-template]') &&
          !!document.querySelector('#preview-device .site-render')`,
        'Website editor did not load its identity and private draft preview',
      );
      const originalTemplate = await evaluate(
        `document.querySelector('[data-template][aria-pressed="true"]')?.dataset.template || ''`,
      );
      assert.ok(originalTemplate, 'One clinic website template must be selected');
      await click('[data-template="editorial"]', 'Clinic owner must be able to select a template');
      await waitFor(
        `document.querySelector('#preview-device .site-render')?.dataset.template === 'editorial'`,
        'Selecting a template must update the private preview',
      );
      await click('[data-action="undo"]', 'Template changes must support undo');
      await waitFor(
        `document.querySelector('#preview-device .site-render')?.dataset.template === ${JSON.stringify(originalTemplate)}`,
        'Undo must restore the previous template in the preview',
      );
      await click('[data-action="redo"]', 'Template changes must support redo');
      await waitFor(
        `document.querySelector('#preview-device .site-render')?.dataset.template === 'editorial'`,
        'Redo must reapply the selected template',
      );
      await click('[data-action="undo"]', 'The template test must leave the draft unchanged');

      await click('[data-view="pages"]', 'Clinic owner must open page and section editing');
      await waitFor(
        `document.querySelectorAll('.section-card').length >= 3`,
        'The restored clinic draft must load its configured sections',
      );
      const orderExpression = `Array.from(document.querySelectorAll('.section-card')).map(card => card.dataset.sectionId)`;
      const originalOrder = await evaluate(orderExpression);
      const dragResult = await evaluate(`(() => {
        const cards = Array.from(document.querySelectorAll('.section-card'));
        if (cards.length < 2) return null;
        const before = cards.map(card => card.dataset.sectionId);
        cards[0].dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }));
        cards[1].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
        cards[1].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true }));
        document.getElementById('app').dispatchEvent(new DragEvent('dragend', { bubbles: true }));
        return {
          before,
          after: Array.from(document.querySelectorAll('.section-card')).map(card => card.dataset.sectionId)
        };
      })()`);
      assert.ok(dragResult, 'The editor must expose draggable sections');
      assert.notDeepEqual(dragResult.after, dragResult.before, 'Dropping a section must change its order');
      await click('[data-action="undo"]', 'Section reordering must support undo');
      assert.deepEqual(await evaluate(orderExpression), originalOrder, 'Undo must restore section order');
      await click('[data-action="redo"]', 'Section reordering must support redo');
      assert.deepEqual(await evaluate(orderExpression), dragResult.after, 'Redo must restore the reordered sections');
      await click('[data-action="undo"]', 'The drag test must leave the original order in place');

      await evaluate(`(() => {
        const handle = document.querySelector('.section-card .drag-handle');
        if (!handle) return false;
        handle.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true
        }));
        return true;
      })()`).then(result => assert.equal(result, true, 'Keyboard section reordering must be available'));
      const keyboardOrder = await evaluate(orderExpression);
      assert.notDeepEqual(keyboardOrder, originalOrder, 'Alt+ArrowDown must reorder the selected section');
      await click('[data-action="undo"]', 'Keyboard section reordering must support undo');
      assert.deepEqual(await evaluate(orderExpression), originalOrder, 'Undo must restore the keyboard-reordered sections');

      await send('Emulation.setDeviceMetricsOverride', {
        width: 402,
        height: 874,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await click('[data-device="phone"]', 'Clinic owner must be able to inspect a phone preview');
      await waitFor(
        `document.querySelector('.preview-device')?.classList.contains('phone')`,
        'The preview must switch to its phone-sized frame',
      );
      await send('Emulation.clearDeviceMetricsOverride');
      await click('[data-device="desktop"]', 'Clinic owner must be able to return to desktop preview');

      await evaluate(`window.prompt = () => 'صفحة الأطباء'; true`);
      await click('[data-action="add-page"]', 'Clinic owner must be able to add a page');
      await waitFor(
        `document.querySelector('.page-row.active .page-select strong')?.textContent === 'صفحة الأطباء'`,
        'The editor must create a page with an Arabic title',
      );
      const pageSlug = await evaluate(
        `document.querySelector('.page-row.active .page-select small')?.textContent.replace(/^\\//u, '') || ''`,
      );
      assert.match(pageSlug, /[\u0600-\u06ff]/u, 'Arabic page titles must produce usable Arabic slugs');
      await evaluate(`(() => {
        const select = document.getElementById('new-section-type');
        if (!select) return false;
        select.value = 'richText';
        return true;
      })()`).then(result => assert.equal(result, true, 'The page must support adding a content section'));
      await click('[data-action="add-section"]', 'Clinic owner must be able to add a content section');
      const editedPage = await evaluate(`(() => {
        const title = document.querySelector('.section-card [data-content="title"]');
        const text = document.querySelector('.section-card [data-content="text"]');
        if (!title || !text) return false;
        title.value = 'نبذة عن الأطباء';
        title.dispatchEvent(new Event('input', { bubbles: true }));
        text.value = 'معلومات معتمدة من مساحة العيادة.';
        text.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      assert.equal(editedPage, true, 'Page section content must be editable');
      await waitFor(
        `document.querySelector('#preview-device')?.innerText.includes('نبذة عن الأطباء') &&
          document.querySelector('#preview-device')?.innerText.includes('معلومات معتمدة')`,
        'Editing a section must update the live draft preview',
      );
      await click('[data-action="save"]', 'Clinic owner must be able to save the Arabic page draft');
      await waitFor(
        `document.querySelector('.save-state')?.textContent.includes('كل التعديلات محفوظة')`,
        'The edited Arabic page must save without losing its content',
      );
      const persistedArabicPage = await evaluate(
        `window.ThanarahApi.getClinicWebsite(${JSON.stringify(clinicWebsiteTenantId)})
          .then(website => website.draft.pages.some(page => page.title === 'صفحة الأطباء' &&
            page.slug === ${JSON.stringify(pageSlug)} &&
            page.sections.some(section => section.content.title === 'نبذة عن الأطباء')))`,
      );
      assert.equal(persistedArabicPage, true, 'The Arabic page and section must persist in the clinic draft');
      const publicSnapshot = await evaluate(
        `fetch('/api/v1/public/clinic-sites/${encodeURIComponent(clinicWebsiteSlug)}')
          .then(response => response.json())
          .then(site => ({
            brandName: site.publishedVersion.draft.brand.name,
            includesDraftPage: site.publishedVersion.draft.pages.some(page => page.title === 'صفحة الأطباء')
          }))`,
      );
      assert.deepEqual(publicSnapshot, {
        brandName: 'Synthetic Clinic Website First',
        includesDraftPage: false,
      }, 'Saving the editor draft must not expose it on the public website');

      await click('[data-view="setup"]', 'The clinic owner must return to the identity editor before resolving the conflict');
      const changedLocally = await evaluate(`(() => {
        const input = document.getElementById('site-tagline');
        if (!input) return false;
        input.value = 'مسودتي المحلية المحفوظة';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      assert.equal(changedLocally, true, 'The first editor must retain a local draft after another editor saves');
      const concurrentUpdate = await evaluate(
        `window.ThanarahApi.getClinicWebsite(${JSON.stringify(clinicWebsiteTenantId)})
          .then(async website => {
            const remoteDraft = JSON.parse(JSON.stringify(website.draft));
            remoteDraft.brand.accentColor = '#546372';
            const saved = await window.ThanarahApi.saveClinicWebsiteDraft(${JSON.stringify(clinicWebsiteTenantId)}, {
              expectedVersion: website.currentVersion,
              draft: remoteDraft
            });
            return { expectedVersion: website.currentVersion, currentVersion: saved.currentVersion };
          })`,
      );
      assert.equal(
        concurrentUpdate.currentVersion,
        concurrentUpdate.expectedVersion + 1,
        'A concurrent editor must advance the server draft version',
      );
      const conflictHarnessInstalled = await evaluate(`(() => {
        const api = window.ThanarahApi;
        const save = api.saveClinicWebsiteDraft.bind(api);
        let forceConflictOnce = true;
        window.__clinicWebsiteSaveCalls = 0;
        api.saveClinicWebsiteDraft = async (tenantId, input) => {
          window.__clinicWebsiteSaveCalls += 1;
          if (!forceConflictOnce) return save(tenantId, input);
          forceConflictOnce = false;
          try {
            return await save(tenantId, {
              ...input,
              expectedVersion: ${JSON.stringify(concurrentUpdate.expectedVersion)}
            });
          } catch (error) {
            window.__clinicWebsiteConflictResult = {
              status: error.status ?? null,
              code: error.code ?? null
            };
            throw error;
          }
        };
        return true;
      })()`);
      assert.equal(conflictHarnessInstalled, true, 'The browser test must force one genuinely stale save');
      const saveButtonReady = await evaluate(`(() => {
        const button = document.querySelector('[data-action="save"]');
        return { exists: !!button, disabled: button?.disabled ?? null };
      })()`);
      assert.deepEqual(saveButtonReady, { exists: true, disabled: false }, 'The local draft save action must be enabled');
      await click('[data-action="save"]', 'The stale local draft must report a version conflict');
      let conflictVisible = false;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        conflictVisible = await evaluate(
          `!!document.querySelector('.main > .notice[role="alert"] [data-action="conflict-retry"]')`,
        );
        if (conflictVisible) break;
        await delay(150);
      }
      const conflictSnapshot = await evaluate(`(() => {
        const banner = document.querySelector('.main > .notice[role="alert"]');
        const cached = JSON.parse(localStorage.getItem(
          'thanarah:clinic-website-draft:' + ${JSON.stringify(clinicWebsiteTenantId)}
        ) || 'null');
        return {
          localTagline: document.getElementById('site-tagline')?.value || '',
          cachedTagline: cached?.draft?.brand?.tagline || '',
          cachedExpectedVersion: cached?.expectedVersion ?? null,
          warning: banner?.textContent || '',
          overwriteLabel: banner?.querySelector('[data-action="conflict-retry"]')?.textContent || '',
          reloadLabel: banner?.querySelector('[data-action="conflict-reload"]')?.textContent || '',
          conflictStatus: window.__clinicWebsiteConflictResult?.status ?? null,
          conflictCode: window.__clinicWebsiteConflictResult?.code || '',
          saveCalls: window.__clinicWebsiteSaveCalls ?? 0,
          saveState: document.querySelector('.save-state')?.textContent || '',
          saveDisabled: document.querySelector('[data-action="save"]')?.disabled ?? null
        };
      })()`);
      assert.equal(
        conflictVisible,
        true,
        `A stale draft save must show explicit conflict recovery choices: ${JSON.stringify(conflictSnapshot)}`,
      );
      assert.equal(conflictSnapshot.localTagline, 'مسودتي المحلية المحفوظة');
      assert.equal(conflictSnapshot.cachedTagline, 'مسودتي المحلية المحفوظة');
      assert.equal(conflictSnapshot.cachedExpectedVersion, concurrentUpdate.expectedVersion);
      assert.match(conflictSnapshot.warning, /سيحفظ مسودتك فوق أحدث تغييرات الخادم/u);
      assert.match(conflictSnapshot.warning, /سيستبدل تعديلاتك المحلية/u);
      assert.equal(conflictSnapshot.overwriteLabel, 'استبدال نسخة الخادم بمسودتي');
      assert.equal(conflictSnapshot.reloadLabel, 'تحميل نسخة الخادم والتخلّي عن التعديلات');
      assert.equal(conflictSnapshot.conflictStatus, 409, 'The local save must be rejected as a real stale-version conflict');
      assert.equal(conflictSnapshot.conflictCode, 'CLINIC_WEBSITE_VERSION_CONFLICT');
      await click(
        '[data-action="conflict-retry"]',
        'The editor must let the owner explicitly replace the server draft after warning',
      );
      await waitFor(
        `!document.querySelector('[data-action="conflict-retry"]') &&
          document.querySelector('.save-state')?.textContent.includes('كل التعديلات محفوظة')`,
        'Confirming replacement must save the recovered local draft',
      );
      const recoveredConflictDraft = await evaluate(
        `window.ThanarahApi.getClinicWebsite(${JSON.stringify(clinicWebsiteTenantId)})
          .then(website => website.draft.brand.tagline)`,
      );
      assert.equal(
        recoveredConflictDraft,
        'مسودتي المحلية المحفوظة',
        'Explicit conflict recovery must persist the locally recovered draft',
      );
      console.log('MONGO_BROWSER_WEBSITE_EDITOR_PASSED');
    } else if (mode === 'clinic-admin-onboarding') {
      await send('Page.navigate', { url: `${origin}${clinicAdminLoginPath}` });
      await waitFor(
        `document.readyState === "complete" && location.pathname === "/appointments/"`,
        'The clinic administrator link did not open the clinic workspace sign-in page',
      );
      await waitFor(
        `!!document.querySelector('dialog.thanarah-auth[open] #thanarah-auth-form')`,
        'The clinic administrator sign-in dialog did not open',
      );
      await click(
        'dialog.thanarah-auth button[data-auth-method="phone"]',
        'Clinic administrator must be able to select mobile sign-in',
      );
      const submittedTemporaryLogin = await evaluate(`(() => {
        const form = document.querySelector('dialog.thanarah-auth #thanarah-auth-form');
        const phone = form?.querySelector('#ta-phone');
        const password = form?.querySelector('#ta-password');
        if (!form || !phone || !password) return false;
        phone.value = ${JSON.stringify(clinicAdminPhone)};
        phone.dispatchEvent(new Event('input', { bubbles: true }));
        password.value = ${JSON.stringify(clinicAdminTemporaryPassword)};
        password.dispatchEvent(new Event('input', { bubbles: true }));
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(submittedTemporaryLogin, true, 'Synthetic clinic admin sign-in form must submit');
      await waitFor(
        `!!document.querySelector('dialog.thanarah-auth[open] #ta-new-password') &&
          document.querySelector('dialog.thanarah-auth')?.innerText.includes('غيّر كلمة المرور المؤقتة')`,
        'First login must require the clinic administrator to change the temporary password',
      );
      const submittedPasswordChange = await evaluate(`(() => {
        const form = document.querySelector('dialog.thanarah-auth #thanarah-auth-form');
        const next = form?.querySelector('#ta-new-password');
        const confirm = form?.querySelector('#ta-confirm-password');
        if (!form || !next || !confirm) return false;
        next.value = ${JSON.stringify(clinicAdminNewPassword)};
        next.dispatchEvent(new Event('input', { bubbles: true }));
        confirm.value = ${JSON.stringify(clinicAdminNewPassword)};
        confirm.dispatchEvent(new Event('input', { bubbles: true }));
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(submittedPasswordChange, true, 'The first-login password change form must submit');
      await waitFor(
        `!!document.querySelector('dialog.thanarah-auth[open] #ta-phone') &&
          document.querySelector('dialog.thanarah-auth')?.innerText.includes('تم تغيير كلمة المرور')`,
        'The UI must confirm the password change and request a fresh sign-in',
      );
      const submittedNewLogin = await evaluate(`(() => {
        const form = document.querySelector('dialog.thanarah-auth #thanarah-auth-form');
        const phone = form?.querySelector('#ta-phone');
        const password = form?.querySelector('#ta-password');
        if (!form || !phone || !password) return false;
        phone.value = ${JSON.stringify(clinicAdminPhone)};
        phone.dispatchEvent(new Event('input', { bubbles: true }));
        password.value = ${JSON.stringify(clinicAdminNewPassword)};
        password.dispatchEvent(new Event('input', { bubbles: true }));
        form.requestSubmit();
        return true;
      })()`);
      assert.equal(submittedNewLogin, true, 'Clinic administrator must be able to sign in with the new password');
      await waitFor(
        `!document.querySelector('dialog.thanarah-auth')?.open &&
          !!document.querySelector('#app .app-frame')`,
        'The clinic workspace did not load after the administrator signed in again',
      );
      const workspaces = await evaluate(`(async () => {
        const result = await window.ThanarahApi.listWorkspaces();
        const rows = Array.isArray(result) ? result : Array.isArray(result?.items) ? result.items : [];
        return rows.map(row => ({ tenantId: row.tenantId, displayName: row.displayName || row.tenantName }));
      })()`);
      assert.ok(
        workspaces.some((workspace) => workspace.tenantId === clinicTenantId),
        'The new clinic administrator must receive the created clinic workspace',
      );
      await navigate('/health-os/');
      await waitFor(
        `!!document.querySelector('#health-os-app .hos-head') &&
          document.querySelector('#health-os-app')?.innerText.includes('Health OS')`,
        'Health OS did not render for the newly provisioned clinic administrator',
      );
      const healthOsTabs = await evaluate(
        `Array.from(document.querySelectorAll('#health-os-app .hos-tab')).map(tab => tab.textContent.trim())`,
      );
      assert.ok(healthOsTabs.length > 0, 'Health OS must render its authenticated clinic workspace tabs');
      console.log('MONGO_BROWSER_CLINIC_ADMIN_ONBOARDING_PASSED');
    } else if (mode === 'health-os-login') {
      await navigate('/health-os/');
      await waitFor(
        `!!document.querySelector('#health-os-app [data-open-auth]')`,
        'Unauthenticated Health OS must show its sign-in action',
      );
      await click(
        '#health-os-app [data-open-auth]',
        'Unauthenticated Health OS sign-in action must open authentication',
      );
      await waitFor(
        `!!document.querySelector('dialog.thanarah-auth[open] #thanarah-auth-form')`,
        'The Health OS sign-in action must open an editable login form',
      );
      assert.equal(
        await evaluate(
          `!document.querySelector('dialog.thanarah-auth')?.innerText.includes('أنت داخل مساحة عمل')`,
        ),
        true,
        'An unauthenticated Health OS visitor must not be treated as an existing signed-in user',
      );
      console.log('MONGO_BROWSER_HEALTH_OS_LOGIN_PASSED');
    } else if (mode === 'platform-admin') {
      await send('Emulation.setDeviceMetricsOverride', {
        width: 402,
        height: 874,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await navigate('/platform-setup/?testSession=platform-admin');
      await waitFor(
        `!!document.querySelector('form[data-form="platform-login"]')`,
        'Platform sign-in form did not load',
      );
      await installRefreshCookie(platformRefreshCookieHeader);
      await navigate('/platform-setup/?testSession=platform-admin');
      await waitFor(
        `!!document.querySelector('.app-frame.platform-workspace.platform-page-overview') &&
          document.querySelector('.pw-quick-list')?.innerText.includes('العيادات والعملاء') &&
          document.querySelector('.pw-quick-list')?.innerText.includes('الاشتراكات')`,
        'Platform overview did not load clinics and subscriptions for the administrator',
      );
      assert.equal(
        await evaluate(
          `document.querySelectorAll('header.thanarah-shell-header').length === 1 &&
            !document.querySelector('#app .topbar') &&
            document.querySelector('.thanarah-shell-header .thanarah-platform-nav-toggle')?.hidden === false`,
        ),
        true,
        'Platform navigation and language must share one authenticated header',
      );
      assert.equal(
        await evaluate(
          `!document.querySelector('.platform-workspace')?.innerText.includes('Synthetic Patient')`,
        ),
        true,
        'Platform overview must not expose clinic patient records',
      );
      assert.equal(
        await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'),
        true,
        'Platform overview must not overflow horizontally on mobile',
      );

      await click('.thanarah-platform-nav-toggle', 'Platform administrator must have a mobile navigation toggle');
      await waitFor(
        `document.body.classList.contains('platform-nav-open') &&
          document.querySelector('.thanarah-platform-nav-toggle')?.getAttribute('aria-expanded') === 'true'`,
        'Platform mobile navigation did not open accessibly',
      );
      await click('.side-nav .nav-item[href="#/clinics"]', 'Platform administrator must open the clinic directory');
      await waitFor(
        `document.querySelector('.platform-page-clinics')?.innerText.includes(${JSON.stringify(expectedTenantName)})`,
        'Platform clinic directory did not show the synthetic clinic',
      );
      await click('.side-nav .nav-item[href="#/subscriptions"]', 'Platform administrator must open subscriptions');
      await waitFor(
        `!!document.querySelector('.platform-page-subscriptions') &&
          document.querySelector('.platform-page-subscriptions')?.innerText.includes('سجل الاشتراكات')`,
        'Platform subscription page did not load',
      );
      const apiTimings = await evaluate(
        `performance.getEntriesByType('resource')
          .filter(entry => entry.name.includes('/api/v1/'))
          .map(entry => ({ path: new URL(entry.name).pathname, ms: Math.round(entry.duration) }))`,
      );
      console.log(`MONGO_BROWSER_PLATFORM_ADMIN_TIMINGS ${JSON.stringify(apiTimings)}`);
      if (createClinicFixture) {
        await click(
          '.side-nav .nav-item[href="#/clinics"]',
          'Platform administrator must open clinic creation',
        );
        await waitFor(
          `!!document.querySelector('.platform-page-clinics .pw-create-panel')`,
          'Clinic creation form did not load',
        );
        await click(
          '.pw-create-panel > summary',
          'Platform administrator must expand the clinic creation form',
        );
        const created = await evaluate(`(() => {
          const form = document.querySelector('form[data-form="tenant"]');
          if (!form) return false;
          const values = ${JSON.stringify(createClinicFixture)};
          for (const [name, value] of Object.entries({
            slug: values.slug,
            legalName: values.clinicName,
            displayName: values.clinicName,
            clinicAdminPhone: values.clinicAdminPhone,
            clinicAdminEmail: values.clinicAdminEmail
          })) {
            const input = form.elements.namedItem(name);
            if (!input) return false;
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          form.requestSubmit();
          return true;
        })()`);
        assert.equal(created, true, 'Platform clinic creation form must submit synthetic data');
        await waitFor(
          `Array.from(document.querySelectorAll('.platform-page h2'))
            .some(heading => heading.textContent.includes('تم تجهيز حساب المسؤول ومسودة الموقع'))`,
          'Platform setup did not show the one-time clinic administrator credentials',
        );
        browserResult = await evaluate(`(() => {
          const launchCard = Array.from(document.querySelectorAll('.platform-card'))
            .find(card => Array.from(card.querySelectorAll('h2'))
              .some(heading => heading.textContent.includes('تم تجهيز حساب المسؤول ومسودة الموقع')));
          if (!launchCard) return null;
          const value = label => {
            const row = Array.from(launchCard.querySelectorAll('p'))
              .find(paragraph => paragraph.textContent.trim().startsWith(label));
            return row?.querySelector('code')?.textContent.trim() || '';
          };
          const links = Array.from(launchCard.querySelectorAll('a'));
          const siteLink = links.find(link => new URL(link.href).pathname === '/clinic-sites/');
          const adminLink = links.find(link => new URL(link.href).pathname === '/appointments/');
          const detailParts = location.hash.split('/');
          return {
            tenantId: decodeURIComponent(detailParts[2] || ''),
            clinicPhone: value('الجوال:'),
            temporaryPassword: value('كلمة المرور المؤقتة:'),
            siteUrl: siteLink?.href || '',
            adminLoginUrl: adminLink?.href || ''
          };
        })()`);
        assert.ok(browserResult?.tenantId, 'Created clinic identifier must be present in the detail route');
        assert.equal(browserResult.clinicPhone, createClinicFixture.clinicAdminPhone);
        assert.ok(browserResult.temporaryPassword.length >= 12);
        assert.equal(browserResult.siteUrl, '');
        assert.equal(new URL(browserResult.adminLoginUrl).pathname, '/appointments/');
        try {
          await waitFor(
            `!!document.querySelector('.platform-storage-card [data-action="provision-storage"]')`,
            'A new clinic must expose its explicit development storage setup action',
          );
        } catch {
          throw new Error(
            'The synthetic clinic did not expose its storage setup action; one-time credentials were withheld.',
          );
        }
        await evaluate('window.confirm = () => true');
        await click(
          '.platform-storage-card [data-action="provision-storage"]',
          'Platform administrator must provision the isolated synthetic clinic storage target',
        );
        try {
          await waitFor(
            `document.querySelector('.platform-storage-card .platform-status')?.textContent.includes('جاهز')`,
            'The synthetic clinic storage target did not become ready',
          );
        } catch {
          throw new Error(
            'Synthetic clinic storage did not become ready; one-time credentials were withheld.',
          );
        }
      }
    } else if (mode === 'customer-journey') {
      const customer = customerJourneyActors.customer;
      const profile = {
        legalName: 'Synthetic Browser Clinic',
        displayName: 'Synthetic Browser Clinic',
        registrationNumber: 'TEST-BROWSER-ONLY',
        taxNumber: 'TEST-ONLY',
        city: 'Test city',
        address: 'Synthetic browser test address',
        contactName: 'Synthetic contact',
        phoneE164: '+966500000001',
      };

      await navigate('/customer/?mode=register');
      await waitFor(
        `!!document.querySelector('#auth-form input[name="email"]')`,
        'Customer registration form did not load',
      );
      await evaluate(`(() => {
        const form = document.querySelector('#auth-form');
        form.elements.fullName.value = 'Synthetic Browser Customer';
        form.elements.email.value = ${JSON.stringify(customer.email)};
        form.elements.password.value = ${JSON.stringify(customer.password)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('#profile-form') &&
          document.querySelector('.customer-dashboard-summary')`,
        'Customer registration did not open the signed-in portal',
      );

      await evaluate(`(() => {
        const profile = ${JSON.stringify(profile)};
        const form = document.querySelector('#profile-form');
        for (const [key, value] of Object.entries(profile)) form.elements[key].value = value;
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `window.JourneyApi.me().then(data =>
          data.account.profile?.legalName === ${JSON.stringify(profile.legalName)} &&
          data.account.phoneVerification?.status === 'UNVERIFIED')`,
        'Customer profile did not save before phone verification',
      );
      const customerMe = await evaluate('window.JourneyApi.me()');
      assert.ok(customerMe?.account?.userId, 'The registered customer identity must be present');

      await evaluate(`(() => {
        const original = window.fetch.bind(window);
        window.fetch = async (...args) => {
          const response = await original(...args);
          const url = new URL(typeof args[0] === 'string' ? args[0] : args[0].url, location.href);
          if (url.pathname === '/api/v1/customer/whatsapp/send') {
            window.__syntheticOtpChallenge = await response.clone().json();
          }
          return response;
        };
        const consent = document.querySelector('#wa-consent');
        consent.checked = true;
        consent.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#whatsapp').click();
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('#wa-verify-form') &&
          !!window.__syntheticOtpChallenge?.challengeId`,
        'The isolated WhatsApp queue did not produce a verification challenge',
      );
      const challenge = await evaluate('window.__syntheticOtpChallenge');
      const otp = String(
        createHmac('sha256', customerJourneyOtpSecret)
          .update(
            `thanarah:customer-whatsapp-otp:v1:${customerMe.account.userId}:${challenge.challengeId}:${profile.phoneE164}`,
          )
          .digest()
          .readUInt32BE(0) % 1_000_000,
      ).padStart(6, '0');
      await evaluate(`(() => {
        const form = document.querySelector('#wa-verify-form');
        form.elements.code.value = ${JSON.stringify(otp)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `window.JourneyApi.me().then(data =>
          data.account.phoneVerification?.status === 'VERIFIED' &&
          data.account.phoneVerification?.phoneE164 === ${JSON.stringify(profile.phoneE164)})`,
        'The actual OTP challenge did not verify the customer phone',
      );

      const clinic = await customerJourneyPrepareTenant({
        userId: customerMe.account.userId,
        profile,
      });
      Object.assign(customerJourneyRecords, clinic);

      await click('#new-order', 'Customer must be able to start a request from the portal');
      await waitFor(
        `!!document.querySelector('#create-order input[name="packageCode"]')`,
        'Published packages did not appear in the customer request form',
      );
      await evaluate(`document.querySelector('#create-order').requestSubmit(); true`);
      await waitFor(
        `!!document.querySelector('#upload-doc') &&
          !!document.querySelector('#terms-check')`,
        'Customer package selection did not create an editable request',
      );
      const customerOrderId = await evaluate(
        `window.JourneyApi.me().then(data => data.orders[0]?._id || null)`,
      );
      assert.ok(customerOrderId, 'The customer UI must persist its new request');
      customerJourneyRecords.orderId = customerOrderId;

      const fileInstalled = await evaluate(`(() => {
        const input = document.querySelector('#upload-receipt');
        const transfer = new DataTransfer();
        transfer.items.add(new File(
          ['%PDF-1.4\\nSynthetic browser document only.\\n%%EOF'],
          'synthetic-license.pdf',
          { type: 'application/pdf' },
        ));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#upload-doc').requestSubmit();
        return true;
      })()`);
      assert.equal(fileInstalled, true, 'The browser must attach the synthetic required document');
      await waitFor(
        `window.JourneyApi.order(${JSON.stringify(customerOrderId)}).then(data =>
          data.documents?.some(document => document.status === 'PENDING'))`,
        'Customer document upload did not persist',
      );
      await evaluate(`(() => {
        document.querySelector('#terms-check').checked = true;
        document.querySelector('#submit-order').click();
        return true;
      })()`);
      await waitFor(
        `window.JourneyApi.order(${JSON.stringify(customerOrderId)}).then(data =>
          data.order.status === 'SUBMITTED')`,
        'Customer request did not reach the review queue',
      );

      await signInAsJourneyStaff('reviewer', 'Reviewer');
      await waitFor(
        `!!document.querySelector('.queue-order-card [data-id="${customerOrderId}"]')`,
        'Reviewer did not see the submitted customer request',
      );
      await click(
        `.queue-order-card [data-id="${customerOrderId}"]`,
        'Reviewer must be able to open the submitted request',
      );
      await waitFor(
        `!!document.querySelector('#admin-detail #action-form') &&
          !!document.querySelector('#admin-detail [data-review][data-decision="APPROVED"]')`,
        'Reviewer did not receive document and request review actions',
      );

      await evaluate(`(() => {
        const form = document.querySelector('#admin-detail #action-form');
        form.elements.action.value = 'assign';
        form.elements.reason.value = 'Synthetic browser assignment';
        form.elements.managerId.value = ${JSON.stringify(customerJourneyRecords.managerId)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `window.JourneyApi.adminOrder(${JSON.stringify(customerOrderId)}).then(data =>
          data.order.managerId === ${JSON.stringify(customerJourneyRecords.managerId)})`,
        'Reviewer assignment did not persist',
      );

      await signInAsJourneyStaff('manager', 'Account manager');
      await waitFor(
        `!!document.querySelector('.queue-order-card [data-id="${customerOrderId}"]')`,
        'The assigned manager did not see the request in their queue',
      );
      await click(
        `.queue-order-card [data-id="${customerOrderId}"]`,
        'Assigned manager must be able to open the customer request',
      );
      await waitFor(
        `document.querySelector('#admin-detail')?.innerText.includes('Synthetic Browser Clinic')`,
        'Assigned manager request details did not finish loading',
      );
      const managerAccess = await evaluate(`({
        customerVisible: document.querySelector('#admin-detail')?.innerText.includes('Synthetic Browser Clinic') || false,
        hasReviewActions: !!document.querySelector('#admin-detail [data-review]'),
        hasActivationForm: !!document.querySelector('#admin-detail #action-form')
      })`);
      assert.equal(managerAccess.customerVisible, true, 'Assigned manager must see the assigned request');
      assert.equal(managerAccess.hasReviewActions, false, 'Account manager must not receive review authority');
      assert.equal(managerAccess.hasActivationForm, false, 'Account manager must not receive activation authority');

      await signInAsJourneyStaff('reviewer', 'Reviewer');
      await waitFor(
        `!!document.querySelector('#queue-filter')`,
        'Reviewer order queue did not load after returning',
      );
      await evaluate(`(() => {
        const filter = document.querySelector('#queue-filter');
        filter.value = 'all';
        filter.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('.queue-order-card [data-id="${customerOrderId}"]')`,
        'Reviewer could not return to the customer request',
      );
      await click(
        `.queue-order-card [data-id="${customerOrderId}"]`,
        'Reviewer must reopen the customer request',
      );
      await waitFor(
        `!!document.querySelector('#admin-detail [data-review][data-decision="APPROVED"]')`,
        'Reviewer document approval action did not load',
      );
      await click(
        '#admin-detail [data-review][data-decision="APPROVED"]',
        'Reviewer must be able to approve the current synthetic document',
      );
      await waitFor(
        `window.JourneyApi.adminOrder(${JSON.stringify(customerOrderId)}).then(data =>
          data.documents?.some(document => document.status === 'APPROVED'))`,
        'Reviewer document decision did not persist',
      );
      await waitFor(
        `!!document.querySelector('#admin-detail #action-form')`,
        'Activation must remain available after optional document review',
      );
      const activationInputs = await evaluate(`(() => {
        const form = document.querySelector('#admin-detail #action-form');
        return {
          clinicSelector: !!form?.elements.namedItem('tenantId'),
          subscriptionSelector: !!form?.elements.namedItem('subscriptionId'),
          automaticSetupNotice: document.querySelector('#admin-detail')?.innerText
            .includes('العيادة والاشتراك مرتبطان بالطلب تلقائيًا') || false
        };
      })()`);
      assert.deepEqual(
        activationInputs,
        { clinicSelector: false, subscriptionSelector: false, automaticSetupNotice: true },
        'Activation must use the clinic and subscription already linked to the submitted request',
      );
      await evaluate(`(() => {
        const form = document.querySelector('#admin-detail #action-form');
        form.elements.action.value = 'activate';
        form.elements.reason.value = 'Synthetic tenant setup verified by browser acceptance';
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `window.JourneyApi.adminOrder(${JSON.stringify(customerOrderId)}).then(data =>
          data.order.status === 'DELIVERED')`,
        'Reviewer activation did not provision and deliver the account with its linked clinic and subscription',
      );

      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Reviewer page did not unload before customer return',
      );
      await send('Network.clearBrowserCookies');
      await navigate('/customer/?mode=login');
      await waitFor(
        `!!document.querySelector('#auth-form input[name="email"]')`,
        'Customer login form did not load for account handoff',
      );
      await evaluate(`(() => {
        const form = document.querySelector('#auth-form');
        form.elements.email.value = ${JSON.stringify(customer.email)};
        form.elements.password.value = ${JSON.stringify(customer.password)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('.customer-dashboard-summary')`,
        'Customer could not log back in to review the activated account',
      );
      await click(
        `[data-open="${customerOrderId}"]`,
        'Customer must be able to reopen the activated request',
      );
      await waitFor(
        `!!document.querySelector('.customer-delivery-welcome') &&
          document.querySelector('#order-view')?.innerText.includes('حساب عيادتك جاهز')`,
        'Customer account summary and direct clinic links did not load',
      );
      const handoff = await evaluate(`(() => {
        const welcome = document.querySelector('.customer-delivery-welcome');
        const summary = welcome?.querySelector('.customer-delivery-summary');
        return {
          clinicWorkspace: !!welcome?.querySelector('a[href="/appointments/"]'),
          subscriptionAndDuration: Boolean(summary?.innerText.includes('حالة الاشتراك') &&
            summary.innerText.includes('مدة الاشتراك')),
          noExtraReceiptStep: !document.querySelector('#acknowledge'),
        };
      })()`);
      assert.deepEqual(
        handoff,
        { clinicWorkspace: true, subscriptionAndDuration: true, noExtraReceiptStep: true },
        'Account handoff must be ready immediately without an extra customer confirmation',
      );
      console.log(
        'CUSTOMER_JOURNEY_BROWSER_STEPS_PASSED registration, synthetic OTP verification, request, document review, assignment, activation, and direct clinic handoff',
      );
    } else if (mode === 'patient-portal') {
      const actor = patientPortalActors.alpha;
      const records = patientPortalRecords;
      const operationId = patientPortalOperationId;
      const portalPath = `/patient-portal/?tenantId=${encodeURIComponent(records.tenantAId)}`;

      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous browser page did not unload before patient sign-in',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(actor.refreshCookie);
      await navigate(portalPath);
      await waitFor(
        `!!document.querySelector('form[data-form="claim"]')`,
        'Unlinked patient must see the generic record-claim page',
      );
      assert.equal(
        await evaluate(`!document.body.innerText.includes(${JSON.stringify(actor.email)}) &&
          !document.body.innerText.includes('0501234567') &&
          !document.body.innerText.includes(${JSON.stringify(records.invoiceAId)})`),
        true,
        'The patient claim screen must not expose account, phone, or invoice identity',
      );
      assert.equal(
        await evaluate(`(() => {
          Object.defineProperty(window.crypto, 'randomUUID', {
            configurable: true,
            value: () => ${JSON.stringify(operationId)},
          });
          return window.crypto.randomUUID() === ${JSON.stringify(operationId)};
        })()`),
        true,
        'Patient portal claim must use the known synthetic operation ID',
      );
      await evaluate(`(() => {
        const form = document.querySelector('form[data-form="claim"]');
        form.elements.consent.checked = true;
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('form[data-form="verify"]')`,
        'Patient portal did not open the verification form',
      );

      const validOtp = String(
        createHmac('sha256', patientPortalOtpSecret)
          .update(
            `thanarah:patient-portal-otp:v1:${actor.userId}:${records.tenantAId}:${records.patientAId}:${operationId}:+966501234567`,
          )
          .digest()
          .readUInt32BE(0) % 1_000_000,
      ).padStart(6, '0');
      const wrongOtp = validOtp === '000000' ? '000001' : '000000';
      await evaluate(`(() => {
        const form = document.querySelector('form[data-form="verify"]');
        form.elements.code.value = ${JSON.stringify(wrongOtp)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `document.querySelector('[role="alert"]')?.innerText.includes('تعذر التحقق')`,
        'Wrong patient OTP must show a generic verification error',
      );
      assert.equal(
        await evaluate(`!document.querySelector('.portal-invoice')`),
        true,
        'A failed OTP must not reveal any invoice',
      );

      await evaluate(`(() => {
        const form = document.querySelector('form[data-form="verify"]');
        form.elements.code.value = ${JSON.stringify(validOtp)};
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `document.querySelector('.portal-heading h1')?.innerText.includes('فواتير العيادة') &&
          document.querySelectorAll('.portal-invoice').length === 1`,
        'Verified patient did not see only the linked invoice',
      );
      const visibleInvoices = await evaluate(
        `Array.from(document.querySelectorAll('.portal-invoice')).map((invoice) => invoice.innerText)`,
      );
      assert.equal(visibleInvoices.length, 1, 'The patient must see only one linked issued invoice');
      assert.ok(
        visibleInvoices[0]?.includes('TEST-ALPHA-001'),
        'The linked patient invoice must be shown',
      );
      assert.ok(
        !visibleInvoices[0]?.includes('TEST-ALPHA-002') &&
          !visibleInvoices[0]?.includes('TEST-BETA-001'),
        'Invoices for another patient or clinic must remain hidden',
      );

      const swappedInvoiceStatuses = await evaluate(`Promise.all([
        window.ThanarahApi.getPatientPortalInvoice(
          ${JSON.stringify(records.tenantAId)},
          ${JSON.stringify(records.invoiceAOtherPatientId)}
        ).then(() => 200, error => error.status),
        window.ThanarahApi.getPatientPortalInvoice(
          ${JSON.stringify(records.tenantAId)},
          ${JSON.stringify(records.invoiceBId)}
        ).then(() => 200, error => error.status),
      ])`);
      assert.deepEqual(
        swappedInvoiceStatuses,
        [404, 404],
        'Changing patient or clinic invoice IDs must not expose another invoice',
      );

      const crossClinicInvoiceStatus = await evaluate(`window.ThanarahApi.listPatientPortalInvoices(
        ${JSON.stringify(records.tenantBId)}
      ).then(() => 200, error => error.status)`);
      assert.equal(
        crossClinicInvoiceStatus,
        403,
        'A verified account from another clinic must remain unlinked',
      );
      assert.equal(
        await evaluate(`document.querySelectorAll('.portal-invoice').length === 1 &&
          !document.body.innerText.includes('TEST-BETA-001')`),
        true,
        'Switching the clinic ID must not expose the other clinic invoice',
      );

      await click(
        `[data-action="open-invoice"][data-id="${records.invoiceAId}"]`,
        'Patient must be able to open their own invoice',
      );
      await waitFor(
        `!!document.querySelector('.portal-detail form[data-form="transfer"]')`,
        'Configured bank transfer should allow a receipt for manual review',
      );
      await evaluate(`(() => {
        const form = document.querySelector('.portal-detail form[data-form="transfer"]');
        const input = form?.querySelector('input[name="receipt"]');
        if (!form || !input) return false;
        const transfer = new DataTransfer();
        transfer.items.add(new File(
          ['%PDF-1.4\\nSynthetic transfer receipt for manual review only.\\n%%EOF'],
          'synthetic-transfer-receipt.pdf',
          { type: 'application/pdf' },
        ));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `!!document.querySelector('.portal-invoice-list') &&
          !document.querySelector('.portal-detail')`,
        'Patient receipt upload did not return to the invoice list',
      );
      const transferState = await evaluate(`window.ThanarahApi.listPatientPortalInvoices(
        ${JSON.stringify(records.tenantAId)}
      ).then(result => result.items.find(invoice => invoice.id === ${JSON.stringify(records.invoiceAId)})?.transferStatus?.status)`);
      assert.equal(
        transferState,
        'PENDING_REVIEW',
        'A patient receipt must remain pending clinic review',
      );
      await click(
        `[data-action="open-invoice"][data-id="${records.invoiceAId}"]`,
        'Patient must be able to reopen invoice receipt status',
      );
      await waitFor(
        `document.querySelector('.portal-detail [data-status="PENDING_REVIEW"]')`,
        'Invoice must display the receipt as pending review',
      );
      assert.equal(
        await evaluate(`document.body.innerText.includes('لا يوجد دفع إلكتروني مفعّل')`),
        true,
        'The portal must not present a live electronic payment action',
      );

      await patientPortalChangeEmail();
      await click(
        '[data-action="refresh"]',
        'Patient must be able to refresh access after a contact change',
      );
      await waitFor(
        `!!document.querySelector('form[data-form="claim"]')`,
        'Changing patient email must revoke invoice access',
      );
      assert.equal(
        await evaluate(`!document.querySelector('.portal-invoice')`),
        true,
        'A changed email must hide linked invoices until the account is re-verified',
      );
      console.log(
        'PATIENT_PORTAL_BROWSER_STEPS_PASSED generic claim, OTP, tenant and invoice isolation, manual receipt, and link revocation',
      );
    } else if (mode === 'company-operations') {
      await signInAsCompanyOperationsActor(companyOperationsActors.ceo, 'ceo');
      await signInAsCompanyOperationsActor(companyOperationsActors.cto, 'cto');
      await signInAsCompanyOperationsActor(companyOperationsActors.director, 'director');
      await verifyCompanyRoleAdministration(
        companyOperationsActors.root,
        companyOperationsActors.observer,
        companyOperationsActors.invitee,
      );
      console.log('COMPANY_OPERATIONS_BROWSER_STEPS_PASSED management roles, access controls, and least-privilege custom-role assignment');
    } else if (mode === 'customer-projects') {
      const actors = projectBrowserActors;
      const records = projectBrowserRecords;
      await signInAsProjectActor(actors.customer, 'Customer');
      await waitFor(
        `document.querySelector('.topbar') &&
          document.body.innerText.includes(${JSON.stringify(records.projectName)})`,
        'Signed-in customer project list did not load the synthetic project',
      );
      await click(
        `[data-open-project="${records.projectId}"]`,
        'Customer must be able to open the synthetic project',
      );
      await waitFor(
        `document.querySelector('#project-detail')?.innerText.includes(${JSON.stringify(records.changeTitle)}) &&
          document.querySelector('#project-detail')?.innerText.includes('السجل الزمني للمشروع')`,
        'Customer project details and timeline did not load',
      );
      const customerTimeline = await evaluate(
        `document.querySelector('#project-detail')?.innerText || ''`,
      );
      assert.match(customerTimeline, /لا يمكن اعتماد التغيير قبل ربط GitHub/u);
      assert.match(customerTimeline, /يلزم اعتماد مستقل واختبارات ناجحة/u);
      assert.doesNotMatch(customerTimeline, /ملاحظة المراجعة/u);

      await signInAsProjectActor(actors.cto, 'CTO');
      await waitFor(
        `document.body.innerText.includes('لوحة تقنية داخلية') &&
          document.body.innerText.includes(${JSON.stringify(records.projectName)})`,
        'CTO project board did not load the synthetic project',
      );
      assert.equal(await evaluate("!!document.querySelector('#project-form')"), true);
      assert.equal(
        await evaluate(`document.body.innerText.includes(${JSON.stringify(records.templateName)})`),
        true,
        'CTO must see the selected versioned project setup template',
      );
      assert.equal(
        await evaluate(`document.body.innerText.includes(${JSON.stringify(records.assignedOwnerName)})`),
        true,
        'CTO must see the assigned project owner',
      );
      assert.equal(
        await evaluate(`!!document.querySelector('[data-team-project="${records.projectId}"]')`),
        true,
        'CTO must be able to manage the project team',
      );
      await evaluate(`(() => {
        const form = document.querySelector('[data-team-project="${records.projectId}"]');
        form.querySelector('[name="ownerId"]').value = ${JSON.stringify(records.managerUserId)};
        for (const option of form.querySelector('[name="contributorIds"]').options) {
          option.selected = option.value === ${JSON.stringify(records.ctoUserId)};
        }
        for (const option of form.querySelector('[name="reviewerIds"]').options) {
          option.selected = option.value === ${JSON.stringify(records.reviewerUserId)};
        }
        form.requestSubmit();
        return true;
      })()`);
      await waitFor(
        `document.body.innerText.includes(${JSON.stringify(`${records.reassignedOwnerName} · مالك المشروع`)})`,
        'The updated project owner must appear after the team change is saved',
      );

      await signInAsProjectActor(actors.manager, 'Manager');
      await waitFor(
        `document.body.innerText.includes('لوحة تقنية داخلية') &&
          document.body.innerText.includes(${JSON.stringify(records.projectName)})`,
        'Manager project board did not load the synthetic project',
      );
      assert.equal(await evaluate("!!document.querySelector('#project-form')"), true);

      await signInAsProjectActor(actors.reviewer, 'Reviewer');
      await waitFor(
        `document.body.innerText.includes('لوحة تقنية داخلية') &&
          !!document.querySelector('[data-transition="REJECTED"]')`,
        'Reviewer must see review actions for the request in review',
      );
      assert.equal(
        await evaluate("!!document.querySelector('#project-form')"),
        true,
        'The general director retains project-management access from existing permissions',
      );
      assert.equal(
        await evaluate("!Array.from(document.querySelectorAll('[data-transition]')).some(button => button.dataset.transition === 'APPROVED')"),
        true,
        'Reviewer must not see approval until matching GitHub checks exist',
      );

      await signInAsProjectActor(actors.customerService, 'Customer service');
      await waitFor(
        `!!document.querySelector('.panel.login') &&
          document.body.innerText.includes('لا يملك صلاحية الوصول')`,
        'Customer service must not enter project staff screens',
      );
      assert.equal(
        await evaluate(`!document.body.innerText.includes(${JSON.stringify(records.projectName)})`),
        true,
        'Unauthorized service staff must not see customer project details',
      );
    } else if (mode === 'clinical-roles') {
      await send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await navigate('/clinical-work/');
      await waitFor('!!window.ThanarahApi', 'Clinical-work API client did not load');

      await signInAsClinicalActor(clinicalWorkActors.CLINICAL_SUPPORT, ['prescriptions', 'labs', 'imaging']);
      await waitFor('!!document.querySelector(".cw-item")', 'Synthetic clinical work did not load on mobile');
      const mobileLayout = await evaluate(`({
        width: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth
      })`);
      assert.equal(mobileLayout.width, 390, 'Clinical-work browser must use the mobile viewport');
      assert.ok(
        mobileLayout.documentWidth <= mobileLayout.width,
        `Clinical-work mobile layout must not overflow horizontally: ${mobileLayout.documentWidth}px > ${mobileLayout.width}px`,
      );
      await evaluate(`document.querySelector('.cw-tab[data-tab="prescriptions"]')?.focus()`);
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      assert.equal(
        await evaluate('document.activeElement?.dataset?.tab'),
        'labs',
        'Clinical-work tabs must follow keyboard tab order on mobile',
      );
      assert.deepEqual(
        await evaluate(`Array.from(document.querySelectorAll('.cw-tab')).map((tab) => tab.dataset.tab)`),
        ['prescriptions', 'labs', 'imaging'],
      );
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
      const labDialogAccessibility = await evaluate(`(() => {
        const dialog = document.querySelector('.cw-dialog');
        return {
          role: dialog?.getAttribute('role'),
          modal: dialog?.getAttribute('aria-modal'),
          labelled: !!document.getElementById(dialog?.getAttribute('aria-labelledby')),
          initialFocus: document.activeElement?.dataset?.action
        };
      })()`);
      assert.deepEqual(
        labDialogAccessibility,
        { role: 'dialog', modal: 'true', labelled: true, initialFocus: 'close-dialog' },
        'Lab details must expose a named modal and move focus into it',
      );
      await evaluate(`document.querySelector('.cw-dialog-foot [data-action="close-dialog"]')?.focus()`);
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      assert.equal(
        await evaluate('document.activeElement?.closest(".cw-dialog-head") !== null'),
        true,
        'Tab from the last modal control must wrap to the first control',
      );
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      });
      const labEscapeState = await evaluate(`(() => ({
        dialogOpen: !!document.querySelector('.cw-dialog'),
        focusedAction: document.activeElement?.dataset?.action || '',
        focusedId: document.activeElement?.dataset?.id || ''
      }))()`);
      assert.equal(
        labEscapeState.dialogOpen,
        false,
        `Escape must close lab details: ${JSON.stringify(labEscapeState)}`,
      );
      assert.equal(
        labEscapeState.focusedAction,
        'show-lab',
        `Escape must return focus to the opening action: ${JSON.stringify(labEscapeState)}`,
      );
      assert.equal(
        labEscapeState.focusedId,
        clinicalWorkRecords.labOrderId,
        `Focus must return to the same lab order: ${JSON.stringify(labEscapeState)}`,
      );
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

      await signInAsClinicalActor(clinicalWorkActors.FINANCE_PREPARER, ['insurance']);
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
      const financeFormFocus = await evaluate(`(() => ({
        id: document.activeElement?.id || '',
        tagName: document.activeElement?.tagName || '',
        action: document.activeElement?.dataset?.action || '',
        dialogOpen: !!document.querySelector('.cw-dialog'),
        fieldIds: Array.from(document.querySelectorAll('.cw-dialog input, .cw-dialog select, .cw-dialog textarea'))
          .map((control) => control.id)
      }))()`);
      assert.equal(
        financeFormFocus.id,
        'f-encounterId',
        `Opening a request form must focus its first labeled field: ${JSON.stringify(financeFormFocus)}`,
      );
      const financeDialogLabels = await evaluate(`(() => {
        const dialog = document.querySelector('.cw-dialog');
        const controls = Array.from(dialog.querySelectorAll('input, select, textarea'));
        const unlabeledControls = controls.filter((control) =>
          !control.id || !Array.from(dialog.querySelectorAll('label')).some((label) => label.htmlFor === control.id)
        );
        const unnamedButtons = Array.from(dialog.querySelectorAll('button')).filter((button) =>
          !button.innerText.trim() && !button.getAttribute('aria-label')
        );
        return {
          unlabeledControls: unlabeledControls.length,
          unnamedButtons: unnamedButtons.length,
          mainLive: document.querySelector('#clinical-app')?.getAttribute('aria-live') ?? null
        };
      })()`);
      assert.deepEqual(
        financeDialogLabels,
        { unlabeledControls: 0, unnamedButtons: 0, mainLive: null },
        'Form controls and actions must be named without announcing the entire application on every update',
      );
      await evaluate(`document.querySelector('.cw-dialog-foot [data-action="close-dialog"]')?.focus()`);
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      assert.equal(
        await evaluate('document.activeElement?.closest(".cw-dialog-head") !== null'),
        true,
        'Insurance form keyboard focus must stay inside its modal',
      );
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      });
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Escape',
        code: 'Escape',
        windowsVirtualKeyCode: 27,
      });
      assert.equal(
        await evaluate(
          `!document.querySelector('.cw-dialog') &&
            document.activeElement?.dataset?.action === 'new-request'`,
        ),
        true,
        'Closing the insurance form must return focus to the request action',
      );

      await signInAsClinicalActor(clinicalWorkActors.FINANCE_APPROVER, ['insurance']);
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

      await evaluate('window.ThanarahApi.clearSession()');
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Clinical role review page did not unload before opening Smart Clinic',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(clinicalWorkActors.DOCTOR.refreshCookie);
      await navigate('/encounters/');
      await waitFor(
        `document.querySelector('.encounter-frame') &&
          document.querySelector('[data-action="view-worklist"][aria-current="page"]')`,
        'Authorized doctor did not reach the Smart Clinic encounter workspace',
      );
      const encounterMobileLayout = await evaluate(`({
        width: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        worklistVisible: !!document.querySelector('[data-action="view-worklist"][aria-current="page"]'),
        clinicFrameVisible: !!document.querySelector('.encounter-frame .sidebar')
      })`);
      assert.equal(encounterMobileLayout.width, 390);
      assert.ok(
        encounterMobileLayout.documentWidth <= encounterMobileLayout.width,
        `Smart Clinic mobile workspace must not overflow horizontally: ${encounterMobileLayout.documentWidth}px > ${encounterMobileLayout.width}px`,
      );
      assert.equal(encounterMobileLayout.worklistVisible, true);
      assert.equal(encounterMobileLayout.clinicFrameVisible, true);
    } else {
      await send('Page.navigate', { url: `${origin}/appointments/` });
      await waitFor("!!document.querySelector('#signin-form')", 'Sign-in form did not load');
      await installRefreshCookie(ownerRefreshCookieHeader);
      await navigate('/appointments/?testSession=restored');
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
      const apiTimings = await evaluate(
        `performance.getEntriesByType('resource')
          .filter(entry => entry.name.includes('/api/v1/'))
          .map(entry => ({ path: new URL(entry.name).pathname, ms: Math.round(entry.duration) }))`,
      );
      console.log(`MONGO_BROWSER_WORKSPACE_TIMINGS ${JSON.stringify(apiTimings)}`);
      assert.equal(await evaluate("!!document.querySelector('#signin-form')"), false);
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Appointment workspace did not unload',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(financeRefreshCookieHeader);
      await navigate('/finance/?testSession=finance');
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
    assert.deepEqual(browserErrors, [], 'Browser workflows must not produce unexpected errors');
    console.log(
      mode === 'customer-journey'
        ? 'MONGO_BROWSER_CUSTOMER_JOURNEY_PASSED'
        : mode === 'customer-projects'
        ? 'MONGO_BROWSER_CUSTOMER_PROJECTS_PASSED'
        : mode === 'patient-portal'
        ? 'MONGO_BROWSER_PATIENT_PORTAL_PASSED'
        : mode === 'clinical-roles'
        ? 'MONGO_BROWSER_CLINICAL_ROLES_PASSED'
        : mode === 'public-booking'
          ? 'MONGO_BROWSER_PUBLIC_BOOKING_PASSED'
          : mode === 'public-site'
            ? 'MONGO_BROWSER_PUBLIC_SITE_PASSED'
          : mode === 'website-builder'
            ? 'MONGO_BROWSER_WEBSITE_BOOKING_QUEUE_PASSED'
          : mode === 'platform-admin'
            ? 'MONGO_BROWSER_PLATFORM_ADMIN_PASSED'
            : mode === 'clinic-admin-onboarding'
              ? 'MONGO_BROWSER_CLINIC_ADMIN_ONBOARDING_PASSED'
            : mode === 'health-os-login'
              ? 'MONGO_BROWSER_HEALTH_OS_LOGIN_PASSED'
          : mode === 'company-operations'
            ? 'MONGO_BROWSER_COMPANY_OPERATIONS_PASSED'
            : 'MONGO_BROWSER_WORKSPACE_PASSED',
    );
    return browserResult;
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
