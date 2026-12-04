// Records authenticated, synthetic-only UI screenshots for the Arabic product tour.
// Passwords and access tokens stay in memory and are never written to assets/logs.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile, mkdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { assertTarget } = require('./seed-demo-development.cjs');

const ORIGIN = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const OUT = join(process.cwd(), 'generated-artifacts/thanarah-tour');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const esc = value => String(value).replace(/[&<>"']/gu, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const actors = [
  {
    key: 'public', title: 'ثنارة | جولة من داخل النظام',
    scenes: [
      ['/welcome/', 'واجهة ثنارة', 'من هنا يبدأ التعرف على الخدمات والوصول إلى الحساب.'],
      ['/services/', 'الخدمات', 'استعراض ما يقدمه النظام دون إنشاء التزام أو تفعيل تلقائي.'],
      ['/packages/', 'الباقات', 'اطّلع على تفاصيل الباقات؛ النشر التجاري مرتبط بالشروط المعتمدة.'],
      ['/contact/', 'الدعم والتواصل', 'قنوات التواصل الظاهرة من الواجهة العامة.'],
    ],
  },
  {
    key: 'owner', email: 'demo-owner@example.test', title: 'العميل ومالك العيادة',
    scenes: [
      ['/customer/', 'لوحة العميل', 'مركز واحد لمتابعة الحساب والعيادة وموقعها والطلبات.'],
      ['/customer/', 'أنظمة العيادة', 'افتح الموقع أو نظام العيادة من مساحة العمل نفسها.', '.customer-systems'],
      ['/customer/', 'الاشتراك وحالة الموقع', 'مسودة الموقع والاشتراك التجريبي؛ لا يوجد نشر أو دفع حقيقي.', '.customer-systems details'],
      ['/website-builder/', 'محرر موقع العيادة', 'عدّل الهوية والصفحات، ثم احفظ المسودة وراجع المعاينة.'],
      ['/website-builder/', 'تعديل وحفظ المسودة', 'تعديل توضيحي اصطناعي، حفظه، ثم إرجاع النص الأصلي.', '#site-tagline', 'safe-website-edit'],
      ['/website-builder/', 'مكونات الموقع', 'الأطباء والخدمات والحجز مرتبطة بسجلات العيادة.', '[data-view="pages"]'],
      ['/website-builder/', 'معاينة الموقع', 'المعاينة للمسودة محلية؛ الزوار يرون المنشور فقط.', '[data-view="preview"]'],
      ['/patients/', 'ملفات المرضى', 'بحث وقوائم وملفات تجريبية؛ الوصول محكوم بدور المستخدم.'],
      ['/appointments/', 'جدول المواعيد', 'متابعة المواعيد والتأكيد وإدارة جدول العيادة.'],
      ['/encounters/', 'الزيارات والسجلات', 'قائمة الزيارات مع حماية محتوى السجل الطبي.'],
      ['/clinical-work/', 'العمل السريري', 'مسودات الوصفات والمختبر والأشعة والتأمين داخل النظام.'],
      ['/team-setup/', 'الفريق والصلاحيات', 'إدارة أعضاء العيادة وفق التفويض الممنوح.'],
      ['/clinic-setup/', 'إعداد المنشأة', 'بيانات المنشآت والفروع وسياق تشغيل العيادة.'],
      ['/doctor-setup/', 'الأطباء والتخصصات', 'سجلات الأطباء والتخصصات المرتبطة بالعيادة.'],
      ['/services/', 'خدمات العيادة', 'إعداد الخدمات وربطها بملفات العيادة.'],
      ['/communications/', 'إعدادات التواصل', 'الواجهة لا تعني أن WhatsApp أو الرسائل مفعّلة.'],
      ['/ai-admin/', 'إعدادات المساعد', 'إدارة محلية؛ نموذج الاستدلال الحي غير مفعّل.'],
      ['/finance/', 'المالية', 'شاشات مالية تجريبية؛ لا دفع أو تحويل أو فواتير حقيقية.'],
      ['/projects/', 'مشاريع العميل', 'متابعة التعديلات التقنية حين تكون مربوطة بمشروع.'],
    ],
  },
  {
    key: 'admin', email: 'demo-admin@example.test', title: 'مدير العيادة',
    scenes: [
      ['/clinic-setup/', 'مساحة مدير العيادة', 'إعداد المنشأة والفرع من صلاحيات العيادة.'],
      ['/team-setup/', 'الفريق والصلاحيات', 'الأعضاء والأدوار تظهر وفق صلاحيات المدير.'],
      ['/doctor-setup/', 'إدارة الأطباء', 'إعداد ملفات الأطباء وتخصصاتهم ضمن العيادة.'],
      ['/services/', 'الخدمات', 'تعريف خدمات العيادة وإدارتها.'],
      ['/catalog-setup/', 'الكتالوج الطبي', 'إعداد الكتالوج عندما تسمح صلاحية الحساب.'],
      ['/appointments/', 'متابعة المواعيد', 'عرض جدول المواعيد دون تجاوز صلاحيات الفريق الطبي.'],
      ['/finance/', 'النطاق المالي', 'البيانات المالية الحساسة تبقى خلف صلاحيتها الخاصة.'],
    ],
  },
  {
    key: 'reception', email: 'demo-reception@example.test', title: 'موظف الاستقبال',
    scenes: [
      ['/appointments/', 'لوحة الاستقبال', 'الوصول إلى جدول المواعيد ضمن نطاق الاستقبال.'],
      ['/appointments/', 'إدارة الحجوزات', 'إنشاء الموعد وتعديله أو إعادة جدولته حسب الصلاحية.'],
      ['/patients/', 'ملفات المراجعين', 'الوصول إلى ملفات المريض وفق صلاحيات الاستقبال.'],
      ['/encounters/', 'حدود السجل الطبي', 'السجل السريري لا يُفتح لمجرد امتلاك صلاحية استقبال.'],
      ['/finance/', 'الخصوصية المالية', 'لا تمنح صلاحيات الاستقبال الوصول للمالية تلقائيًا.'],
    ],
  },
  {
    key: 'doctor', email: 'demo-doctor@example.test', title: 'الطبيب',
    scenes: [
      ['/appointments/', 'جدول الطبيب', 'المواعيد ضمن المنشأة والفرع المسموحين للطبيب.'],
      ['/patients/', 'المرضى المصرّح بهم', 'يُظهر النظام المعلومات بحسب النطاق الطبي المعتمد.'],
      ['/encounters/', 'سجل الزيارات', 'قائمة الزيارات منفصلة عن محتوى الملاحظات المحمية.'],
      ['/clinical-work/', 'الوصفات والطلبات الطبية', 'إعداد وصفة أو طلب طبي كمسودة قبل اعتمادها.'],
      ['/clinical-work/', 'المختبر والتصوير والتأمين', 'الطلبات هنا تجريبية؛ لا ترسل إلى مختبر أو جهة تأمين.'],
      ['/clinic-setup/', 'حدود إعدادات الإدارة', 'صفحات الإدارة تتطلب صلاحية منفصلة عن دور الطبيب.'],
    ],
  },
  {
    key: 'platform', email: 'admin@thanarah.com', title: 'مسؤول المنصة',
    scenes: [
      ['/platform-setup/', 'لوحة إدارة المنصة', 'ملخص العيادات والاشتراكات وصلاحيات المنصة.'],
      ['/platform-setup/', 'متابعة العيادات', 'إدارة المنصة منفصلة عن ملفات المرضى وطلبات العملاء.'],
      ['/platform-saas/', 'الخطط والميزات', 'إدارة كتالوج المنصة حسب صلاحية مسؤول المنصة.'],
      ['/platform-saas/', 'الاشتراكات والتحويلات', 'بيانات العرض لا تعني تحصيلًا أو التزامًا تجاريًا.'],
      ['/customer-admin/', 'طلبات تأسيس العميل', 'تظهر عند امتلاك صلاحية رحلة العميل؛ بيانات العرض اصطناعية.'],
    ],
  },
  {
    key: 'ceo', email: 'demo-ceo@example.test', title: 'الرئيس التنفيذي',
    scenes: [
      ['/company/', 'مساحة إدارة ثنارة', 'اللوحة الداخلية تعرض وحدات الشركة حسب الدور.'],
      ['/company/', 'الفريق والصلاحيات', 'إدارة الموظفين والأدوار من مساحة العمل الداخلية.', '[data-nav="employees"]'],
      ['/company/', 'العملاء والفرص', 'متابعة العملاء والفرص ضمن الصلاحيات الممنوحة.', '[data-nav="clients"]'],
      ['/company/', 'الطلبات الداخلية', 'الطلبات تمر بمسار واضح للمراجعة والاعتماد.', '[data-nav="requests"]'],
      ['/customer-admin/', 'رحلة العميل', 'متابعة الطلبات عندما يجيزها دور الشركة.'],
      ['/projects/', 'مشاريع العملاء', 'بوابة المشاريع ومسار التعديلات التقنية.'],
      ['/company/', 'سياسات الاستحقاق', 'مراجعة السياسة قبل تسجيل استحقاق مالي.', '[data-nav="policies"]'],
      ['/company/', 'المالية والمراجعة', 'الاعتمادات المالية والمراجعة لا تُسجّل تلقائيًا.', '[data-nav="finance"]'],
    ],
  },
  {
    key: 'cto', email: 'demo-cto@example.test', title: 'الرئيس التقني',
    scenes: [
      ['/company/', 'مساحة الإدارة التقنية', 'تظهر وحدات التقنية والطلبات حسب صلاحية CTO.'],
      ['/projects/', 'مشاريع العملاء', 'متابعة المشروع وتفاصيل التغييرات التقنية.'],
      ['/company/', 'لوحة الرئيس التقني', 'المؤشرات التقنية وفق الصلاحيات الداخلية.', '[data-nav="overview-cto"]'],
      ['/customer-admin/', 'حدود الوصول للطلبات', 'طلبات العميل لا تُعرض إلا بصلاحية صريحة.'],
      ['/platform-setup/', 'فصل المنصة عن الشركة', 'صلاحيات CTO الداخلية لا تمنحه إدارة المنصة.'],
    ],
  },
];

async function main() {
  assertTarget(process.env);
  assert.ok(new URL(ORIGIN).hostname.endsWith('.replit.dev'));
  await mkdir(OUT, { recursive: true });
  for (const filename of (await require('node:fs/promises').readdir(OUT))) {
    if (/^slide-\d{3}\.jpg$/u.test(filename)) await rm(join(OUT, filename), { force: true });
  }
  const deck = [];
  let serial = 0;
  for (const actor of actors) {
    const profile = await mkdtemp(join(tmpdir(), 'thanarah-tour-'));
    let browser;
    let socket;
    let processGroup;
    const pending = new Map();
    let requestId = 0;
    try {
      browser = spawn(process.env.CHROMIUM_PATH || '/repl/tools/bin/chromium', [
        '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
        '--disable-background-networking', '--disable-features=Translate',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
        `--user-data-dir=${profile}`, 'about:blank',
      ], { detached: true, stdio: 'ignore' });
      processGroup = browser.pid;
      let port;
      for (let i = 0; i < 100 && !port; i++) {
        try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
        if (!port) await wait(100);
      }
      assert.ok(port, 'Tour browser must start');
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = () => reject(new Error('Tour browser connection failed'));
      });
      socket.onmessage = event => {
        const message = JSON.parse(String(event.data));
        const callback = pending.get(message.id);
        if (!callback) return;
        pending.delete(message.id);
        if (message.error) callback.reject(new Error('Browser command failed'));
        else callback.resolve(message.result);
      };
      const send = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++requestId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Browser command timed out: ${method}`));
        }, 60_000);
        pending.set(id, {
          resolve: result => { clearTimeout(timer); resolve(result); },
          reject: error => { clearTimeout(timer); reject(error); },
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
      const evaluate = async expression => {
        const result = await send('Runtime.evaluate', {
          expression, awaitPromise: true, returnByValue: true,
        });
        assert.ok(!result.exceptionDetails, 'Tour browser evaluation must succeed');
        return result.result.value;
      };
      async function capture(title, text, route, scrollY = 0) {
        await evaluate(`window.scrollTo({top:${scrollY},behavior:'instant'})`);
        await wait(280);
        await evaluate(`(() => {
          document.getElementById('thanarah-tour-caption')?.remove();
          document.querySelectorAll('input').forEach(input => {
            if (input.type === 'email') input.value = '••••••••';
            if (input.type === 'password') input.value = '';
          });
          const bar=document.createElement('section');
          bar.id='thanarah-tour-caption';
          bar.setAttribute('dir','rtl');
          bar.style.cssText='position:fixed;z-index:2147483647;inset:auto 0 0;padding:22px 62px 24px;background:linear-gradient(0deg,rgba(9,35,31,.96),rgba(9,35,31,.82));color:#fff;font-family:Tahoma,Arial,sans-serif;box-sizing:border-box;min-height:116px;text-align:right;border-top:3px solid #d4a756';
          bar.innerHTML='<div style="display:flex;gap:14px;align-items:center;margin-bottom:7px"><span style="font-size:14px;color:#e4c487;font-weight:700">ثنارة · '+${JSON.stringify(actor.title)}+'</span><span style="font-size:13px;color:#d4e5dc">جولة عملية بالنظام</span></div><strong style="display:block;font-size:26px;line-height:1.25">'+${JSON.stringify(esc(title))}+'</strong><p style="margin:5px 0 0;font-size:17px;line-height:1.35;color:#e4ece7">'+${JSON.stringify(esc(text))}+'</p>';
          document.body.appendChild(bar);
        })()`);
        const image = await send('Page.captureScreenshot', {
          format: 'jpeg', quality: 88, fromSurface: true, captureBeyondViewport: false,
        });
        serial++;
        const filename = `slide-${String(serial).padStart(3, '0')}.jpg`;
        await writeFile(join(OUT, filename), Buffer.from(image.data, 'base64'));
        deck.push({ file: filename, title, text, chapter: actor.title, route });
      }
      await send('Network.enable');
      await send('Page.enable');
      await send('Runtime.enable');
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
      });
      await send('Page.navigate', { url: `${ORIGIN}/health` });
      for (let i = 0; i < 100; i++) {
        try {
          if (await evaluate(`location.pathname === '/health' && document.readyState === 'complete'`)) break;
        } catch {}
        await wait(100);
      }
      if (actor.email) {
        await send('Page.navigate', { url: `${ORIGIN}/welcome/` });
        for (let attempt = 0; attempt < 100; attempt++) {
          try {
            if (await evaluate(`location.pathname==='/welcome/' &&
              !!document.querySelector('[data-thanarah-auth="login"]')`)) break;
          } catch {}
          await wait(150);
        }
        await evaluate(`document.querySelector('[data-thanarah-auth="login"]').click()`);
        for (let attempt = 0; attempt < 100; attempt++) {
          try {
            if (await evaluate(`!!document.querySelector('dialog[open] #thanarah-auth-form')`)) break;
          } catch {}
          await wait(150);
        }
        await capture('نموذج الدخول', 'نافذة الدخول المشتركة. لا تُعرض كلمات المرور أو بيانات الحساب.', '/welcome/');
        await send('Page.navigate', { url: `${ORIGIN}/health` });
        for (let attempt = 0; attempt < 100; attempt++) {
          try {
            if (await evaluate(`location.pathname==='/health' && document.readyState==='complete'`)) break;
          } catch {}
          await wait(100);
        }
        const result = await evaluate(`fetch('/api/v1/auth/login', {
          method:'POST', credentials:'include', headers:{'content-type':'application/json'},
          body:JSON.stringify({email:${JSON.stringify(actor.email)},password:${JSON.stringify(process.env.BOOTSTRAP_PASSWORD)}})
        }).then(async r => ({status:r.status, token:r.ok ? (await r.json()).accessToken : ''}))`);
        assert.equal(result.status, 200, `Demo role ${actor.key} must authenticate`);
        if (actor.key === 'platform') {
          const platformScope = await evaluate(`fetch('/api/v1/auth/permissions', {
            headers:{authorization:'Bearer '+${JSON.stringify(result.token)}}
          }).then(async r => r.ok && (await r.json()).permissionCodes.includes('platform.read'))`);
          assert.equal(platformScope, true, 'Platform role must be confirmed by server permission');
        }
      }
      async function chapterCard(title, text) {
        await evaluate(`(() => {
          document.body.innerHTML='';
          document.body.style.cssText='margin:0;background:#143c35;color:#fff;font-family:Tahoma,Arial,sans-serif';
          const panel=document.createElement('main');
          panel.setAttribute('dir','rtl');
          panel.style.cssText='height:100vh;box-sizing:border-box;padding:105px 100px;display:flex;flex-direction:column;justify-content:center;background:radial-gradient(ellipse at 15% 20%,#315d4c,#143c35 55%);border-bottom:12px solid #d4a756';
          panel.innerHTML='<span style="color:#e1bf7c;font-size:21px;font-weight:700">ثنارة · جولة عملية بالنظام</span><h1 style="font-size:58px;line-height:1.2;margin:22px 0">'+${JSON.stringify(esc(title))}+'</h1><p style="font-size:27px;line-height:1.55;max-width:1000px;color:#e1ebe5">'+${JSON.stringify(esc(text))}+'</p><div style="margin-top:72px;color:#c4d5ca;font-size:17px">بيانات اصطناعية · بيئة تطوير · واجهات داخلية حقيقية</div>';
          document.body.appendChild(panel);
        })()`);
        const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
        serial++;
        const filename = `slide-${String(serial).padStart(3, '0')}.jpg`;
        await writeFile(join(OUT, filename), Buffer.from(image.data, 'base64'));
        deck.push({ file: filename, title, text, chapter: actor.title, route: 'عنوان فصل' });
      }
      await chapterCard(
        actor.key === 'public' ? 'جولة ثنارة من الداخل' : actor.title,
        actor.key === 'public'
          ? 'رحلة عملية عبر مساحة العميل والعيادة والإدارة، باستخدام حسابات وبيانات تجريبية.'
          : `دخول حقيقي بحساب تجريبي. هنا نراجع الشاشات التي يسمح بها دور ${actor.title} فقط.`,
      );
      for (const [path, title, text, selector, action] of actor.scenes) {
        await send('Page.navigate', { url: `${ORIGIN}${path}` });
        let ready = false;
        for (let attempt = 0; attempt < 100; attempt++) {
          try {
            ready = await evaluate(`location.pathname === ${JSON.stringify(path)} &&
              document.readyState === 'complete' &&
              (document.querySelector('#app')?.innerText.trim().length > 70 ||
               document.body.innerText.trim().length > 120)`);
            if (ready) break;
          } catch {}
          await wait(250);
        }
        assert.ok(ready, `Tour route must render: ${path}`);
        let settled = false;
        for (let attempt = 0; attempt < 90; attempt++) {
          settled = await evaluate(`!/(?:جار[ٍي] تحميل|جاري تحميل|loading (?:records|workspace|appointments|patients|doctors))/iu
            .test(document.body.innerText) &&
            !Array.from(document.querySelectorAll('#app [aria-busy="true"]'))
              .some(element => element.getClientRects().length > 0)`);
          if (settled) break;
          await wait(300);
        }
        if (!settled) {
          console.log(JSON.stringify({ pageStillLoading: actor.key, route: path }));
          await wait(1200);
        }
        let selectorReady = true;
        if (selector) {
          selectorReady = await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
          if (selectorReady) {
            await evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)});
              el.scrollIntoView({block:'center',behavior:'instant'});
              if(el.tagName==='DETAILS') el.open=true;
              if(el.matches?.('[data-view],[data-nav]')) el.click();
              else el.querySelector?.('button,a')?.focus({preventScroll:true});
            })()`);
            await wait(250);
          }
        }
        if (selectorReady) {
          let viewSettled = false;
          for (let attempt = 0; attempt < 70; attempt++) {
            viewSettled = await evaluate(`!/(?:جار[ٍي] تحميل|جاري تحميل|loading (?:records|workspace|appointments|patients|doctors))/iu
              .test(document.body.innerText) &&
              !Array.from(document.querySelectorAll('#app [aria-busy="true"]'))
                .some(element => element.getClientRects().length > 0)`);
            if (viewSettled) break;
            await wait(250);
          }
          if (!viewSettled) {
            console.log(JSON.stringify({ selectedViewStillLoading: actor.key, route: path }));
            await wait(1000);
          }
        }
        if (action === 'safe-website-edit') {
          const original = await evaluate(`document.getElementById('site-tagline')?.value`);
          assert.equal(typeof original, 'string', 'Demo website tagline must load before the reversible edit');
          const sample = 'تعديل توضيحي — بيانات اصطناعية';
          async function saveValue(value) {
            await evaluate(`(() => {
              const input=document.getElementById('site-tagline');
              input.value=${JSON.stringify(value)};
              input.dispatchEvent(new Event('input',{bubbles:true}));
              input.dispatchEvent(new Event('change',{bubbles:true}));
              document.querySelector('[data-action="save"]').click();
            })()`);
            let saved = false;
            for (let attempt = 0; attempt < 160; attempt++) {
              saved = await evaluate(`document.getElementById('site-tagline')?.value===${JSON.stringify(value)} &&
                document.querySelector('.save-state')?.innerText==='كل التعديلات محفوظة'`);
              if (saved) break;
              await wait(250);
            }
            assert.ok(saved, 'Website draft must finish saving before recording');
          }
          if (original !== sample) {
            await saveValue(sample);
            await capture(title, `${text} · تم حفظ المسودة.`, path, await evaluate('window.scrollY'));
            await saveValue(original);
          }
        }
        const y = await evaluate('window.scrollY');
        await capture(title, selector && !selectorReady
          ? `${text} (لا تظهر هذه الوجهة لهذا الحساب حاليًا.)` : text, path, y);
        const dimensions = await evaluate(`({height:document.documentElement.scrollHeight,viewport:innerHeight})`);
        if (!selector && dimensions.height > 1200) {
          await capture(title, `${text} · تفاصيل الصفحة`, path, Math.min(620, dimensions.height - dimensions.viewport));
        }
      }
      console.log(JSON.stringify({ roleRecorded: actor.key, pages: actor.scenes.length }));
    } finally {
      try { socket?.close(); } catch {}
      if (processGroup) {
        try { process.kill(-processGroup, 'SIGTERM'); } catch {}
        await wait(500);
        try { process.kill(-processGroup, 'SIGKILL'); } catch {}
      }
      await rm(profile, { recursive: true, force: true });
    }
  }
  await writeFile(join(OUT, 'tour-script.json'), JSON.stringify(deck, null, 2));
  console.log(JSON.stringify({ capturedSlides: deck.length, outputDirectory: 'generated-artifacts/thanarah-tour' }));
}

main().catch(error => {
  console.error(JSON.stringify({ recordingFailed: true, reason: error.message }));
  process.exitCode = 1;
});
