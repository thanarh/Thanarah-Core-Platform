const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const origin = process.env.PUBLIC_SITE_ORIGIN || 'http://127.0.0.1:5000';
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);

async function main() {
  const profile = await mkdtemp(join(tmpdir(), 'thanarah-public-navigation-'));
  const browserErrors = [];
  const pending = new Map();
  let browser;
  let socket;
  let sequence = 0;

  try {
    browser = spawn(
      process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium',
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-background-networking',
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      { detached: true, stdio: 'ignore' },
    );

    let launchError;
    browser.on('error', (error) => {
      launchError = error;
    });

    let port;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (launchError) throw launchError;
      try {
        port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
      } catch {}
      if (port) break;
      await delay(100);
    }
    assert.ok(port, 'Disposable Chromium must start');

    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = pages.find((item) => item.type === 'page');
    assert.ok(page, 'Chromium must open a page');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Browser connection timed out')), 5000);
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timeout);
          reject(new Error('Browser connection failed'));
        },
        { once: true },
      );
    });

    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const operation = pending.get(message.id);
        if (!operation) return;
        pending.delete(message.id);
        clearTimeout(operation.timer);
        if (message.error) operation.reject(new Error(message.error.message));
        else operation.resolve(message.result);
        return;
      }
      if (message.method === 'Runtime.exceptionThrown') {
        browserErrors.push(message.params.exceptionDetails.text || 'Browser JavaScript exception');
      }
      if (message.method === 'Network.responseReceived') {
        const { url, status } = message.params.response;
        const expectedAnonymousRefresh = status === 401 && /\/api\/v1\/auth\/refresh$/u.test(url);
        if (status >= 400 && !expectedAnonymousRefresh) {
          browserErrors.push(`Unexpected HTTP ${status}: ${url}`);
        }
      }
    });

    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Browser ${method} timed out`));
        }, 10000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }

    async function evaluate(expression) {
      const response = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (response.exceptionDetails) {
        throw new Error(
          response.exceptionDetails.exception?.description ||
            response.exceptionDetails.text ||
            'Browser evaluation failed',
        );
      }
      return response.result.value;
    }

    const sessionCookieMarker = 'public-navigation-session-marker';
    async function assertSessionCookiePreserved() {
      const { cookies } = await send('Network.getCookies', { urls: [origin] });
      const refreshCookie = cookies.find((cookie) => cookie.name === 'thanarah_refresh');
      assert.equal(
        refreshCookie?.value,
        sessionCookieMarker,
        'Same-origin navigation must not clear the refresh-session cookie',
      );
    }

    async function waitFor(expression, label) {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(expression)) return;
        await delay(100);
      }
      const state = await evaluate(`JSON.stringify({
        ready: document.readyState,
        path: location.pathname,
        active: !!document.querySelector('nav a[aria-current="page"]'),
        language: !!document.querySelector('.thanarah-shell-language'),
        controls: Array.from(document.querySelectorAll('button, a, select'))
          .slice(0, 12).map((item) => item.outerHTML.slice(0, 180)),
        heading: !!document.querySelector('h1')
      })`);
      throw new Error(
        `${label}: ${state}; ${await evaluate('document.body?.innerText.slice(0, 300) || ""')}`,
      );
    }

    async function navigate(path) {
      await send('Page.navigate', { url: `${origin}${path}` });
      await waitFor(
        `document.readyState === "complete" && location.pathname === ${JSON.stringify(path)} &&
          !!document.querySelector('nav a[aria-current="page"]') &&
          !!document.querySelector('.thanarah-shell-language') && !!document.querySelector('h1')`,
        `Page did not load: ${path}`,
      );
      await assertSessionCookiePreserved();
    }

    async function clickAndWait(selector, path) {
      const clicked = await evaluate(
        `(() => { const link = document.querySelector(${JSON.stringify(selector)});
          if (!link) return false; link.click(); return true; })()`,
      );
      assert.equal(
        clicked,
        true,
        `Expected navigation link ${selector} on ${await evaluate('location.pathname')}`,
      );
      await waitFor(
        `document.readyState === "complete" && location.pathname === ${JSON.stringify(path)} &&
          document.querySelector('nav a[aria-current="page"]')?.getAttribute('href') === ${JSON.stringify(path)}`,
        `Click did not open ${path}`,
      );
      await assertSessionCookiePreserved();
    }

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    const cookieResult = await send('Network.setCookie', {
      name: 'thanarah_refresh',
      value: sessionCookieMarker,
      url: origin,
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    });
    assert.equal(cookieResult.success, true, 'Synthetic refresh-session cookie must be set');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 402,
      height: 874,
      deviceScaleFactor: 1,
      mobile: true,
    });

    await navigate('/services/');
    await waitFor(
      `document.documentElement.lang === "ar" &&
        !!document.querySelector('.services-cta-actions a[href="/packages/"]') &&
        !!document.querySelector('.services-cta-actions a[href="/contact/"]')`,
      'Arabic service actions did not render',
    );
    const mobileActionsFit = await evaluate(`(() => {
      document.querySelector('.services-cta-actions').scrollIntoView({ block: 'center' });
      return Array.from(document.querySelectorAll('.services-cta-actions a')).every((link) => {
        const rect = link.getBoundingClientRect();
        return rect.width > 0 && rect.left >= 0 && rect.right <= window.innerWidth &&
          rect.top >= 0 && rect.bottom <= window.innerHeight;
      });
    })()`);
    assert.equal(mobileActionsFit, true, 'Arabic service actions must fit the mobile viewport');

    await clickAndWait('.services-cta-actions a[href="/packages/"]', '/packages/');
    await navigate('/services/');
    await clickAndWait('.services-cta-actions a[href="/contact/"]', '/contact/');
    const arabicFormReady = await evaluate(`(() => {
      const form = document.querySelector('#inquiry-form');
      return document.documentElement.lang === 'ar' && !!form &&
        !!form.querySelector('[name="fullName"]:enabled') &&
        !!form.querySelector('[name="email"]:enabled') &&
        !!form.querySelector('[name="organization"]:enabled') &&
        !!form.querySelector('[name="topic"]:enabled') && form.checkValidity() === false;
    })()`);
    assert.equal(
      arabicFormReady,
      true,
      'Arabic contact form fields must be usable without submission',
    );

    await navigate('/services/');
    await evaluate(`document.querySelector('[data-locale-toggle]').click(); true`);
    await waitFor(
      `document.querySelector('.thanarah-shell-language-menu')?.hidden === false`,
      'Language menu did not open',
    );
    await evaluate(`document.querySelector('[data-locale-choice="en"]').click(); true`);
    await waitFor(
      `document.documentElement.lang === "en" &&
        document.querySelector('.services-cta-actions a[href="/packages/"]')?.textContent.trim() === "Explore packages"`,
      'English service actions did not render',
    );
    const englishMobileActionsFit = await evaluate(`(() => {
      document.querySelector('.services-cta-actions').scrollIntoView({ block: 'center' });
      return Array.from(document.querySelectorAll('.services-cta-actions a')).every((link) => {
        const rect = link.getBoundingClientRect();
        return rect.width > 0 && rect.left >= 0 && rect.right <= window.innerWidth &&
          rect.top >= 0 && rect.bottom <= window.innerHeight;
      });
    })()`);
    assert.equal(englishMobileActionsFit, true, 'English service actions must fit the mobile viewport');

    await clickAndWait('.services-cta-actions a[href="/packages/"]', '/packages/');
    await navigate('/services/');
    await clickAndWait('.services-cta-actions a[href="/contact/"]', '/contact/');
    const englishMobileFormReady = await evaluate(`(() => {
      const form = document.querySelector('#inquiry-form');
      return document.documentElement.lang === 'en' && !!form &&
        !!form.querySelector('[name="fullName"]:enabled') &&
        !!form.querySelector('[name="email"]:enabled') &&
        !!form.querySelector('[name="organization"]:enabled') &&
        !!form.querySelector('[name="topic"]:enabled') && form.checkValidity() === false;
    })()`);
    assert.equal(
      englishMobileFormReady,
      true,
      'English contact form fields must be usable on mobile without submission',
    );

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await navigate('/services/');
    await clickAndWait('.services-cta-actions a[href="/packages/"]', '/packages/');
    await navigate('/services/');
    await waitFor(
      `document.documentElement.lang === "en" &&
        document.querySelector('.services-cta-actions a[href="/contact/"]')?.textContent.trim() === "Discuss your needs"`,
      'English contact action did not render',
    );
    await clickAndWait('.services-cta-actions a[href="/contact/"]', '/contact/');
    const englishFormReady = await evaluate(`(() => {
      const form = document.querySelector('#inquiry-form');
      return document.documentElement.lang === 'en' && !!form &&
        !!form.querySelector('[name="fullName"]:enabled') &&
        !!form.querySelector('[name="email"]:enabled') &&
        !!form.querySelector('[name="organization"]:enabled') &&
        !!form.querySelector('[name="topic"]:enabled') && form.checkValidity() === false;
    })()`);
    assert.equal(
      englishFormReady,
      true,
      'English contact form fields must be usable without submission',
    );

    assert.deepEqual(
      browserErrors,
      [],
      'Public navigation must not produce unexpected browser errors',
    );
    console.log('PUBLIC_SERVICES_NAVIGATION_PASSED');
  } finally {
    for (const operation of pending.values()) clearTimeout(operation.timer);
    if (socket) socket.close();
    if (browser?.pid) {
      try {
        process.kill(-browser.pid, 'SIGTERM');
      } catch {}
      await delay(500);
      try {
        process.kill(-browser.pid, 'SIGKILL');
      } catch {}
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
