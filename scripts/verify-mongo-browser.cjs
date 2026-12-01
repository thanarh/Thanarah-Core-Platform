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
  projectBrowserActors,
  projectBrowserRecords,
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
    ['workspace', 'clinical-roles', 'public-site', 'public-booking', 'website-builder', 'platform-admin', 'customer-projects'].includes(
      mode,
    ),
  );
  if (mode === 'workspace') assert.ok(email.endsWith('@example.test'));
  if (mode === 'platform-admin') {
    assert.ok(email.endsWith('@example.test'));
    assert.ok(platformRefreshCookieHeader);
    assert.ok(expectedTenantName);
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
            mode === 'customer-projects' &&
            ((status >= 401 && status <= 403 && /\/api\/v1\/internal\/session$/u.test(url)) ||
              (status >= 401 && status <= 404 && /\/api\/v1\/customer\/me$/u.test(url)));
          const expectedWebsiteDraftConflict =
            mode === 'website-builder' &&
            status === 409 &&
            /\/clinic-website\/draft$/u.test(new URL(url).pathname);
          if (
            status >= 400 &&
            !anonymousRefresh &&
            !expectedProjectRoleFallback &&
            !expectedWebsiteDraftConflict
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
      await send('Page.navigate', { url: 'about:blank' });
      await waitFor(
        `location.href === "about:blank" && document.readyState === "complete"`,
        'Previous isolated role page did not unload',
      );
      await send('Network.clearBrowserCookies');
      await installRefreshCookie(actor.refreshCookie);
      await navigate(`/clinical-work/?testRole=${encodeURIComponent(actor.userId)}`);
      await waitFor(
        `document.querySelector('.cw-shell') && !document.querySelector('.cw-loading') &&
          JSON.stringify(Array.from(document.querySelectorAll('.cw-tab')).map((tab) => tab.dataset.tab)) ===
          ${JSON.stringify(JSON.stringify(expectedTabs))}`,
        'Signed-in clinical-work workspace did not load',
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

      await click('.mobile-nav-toggle', 'Platform administrator must have a mobile navigation toggle');
      await waitFor(
        `document.body.classList.contains('platform-nav-open') &&
          document.querySelector('.mobile-nav-toggle')?.getAttribute('aria-expanded') === 'true'`,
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
      await navigate('/clinical-work/');
      await waitFor('!!window.ThanarahApi', 'Clinical-work API client did not load');

      await signInAsClinicalActor(clinicalWorkActors.CLINICAL_SUPPORT, ['prescriptions', 'labs', 'imaging']);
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
      mode === 'customer-projects'
        ? 'MONGO_BROWSER_CUSTOMER_PROJECTS_PASSED'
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
