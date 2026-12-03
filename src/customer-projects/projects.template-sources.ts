export interface ProjectTemplateSourceFile {
  path: string;
  content: string;
}

const sources: Record<string, readonly ProjectTemplateSourceFile[]> = {
  'clinic-site-basic@1.0.0': [
    {
      path: 'README.md',
      content: `# موقع عيادة أساسي

قالب مصدر ثابت بلا اعتماديات خارجية. ابدأ بمراجعة النصوص والعناوين قبل استخدامه.

## التشغيل محليًا

افتح \`public/index.html\` في متصفح حديث. لا يوجد خادم أو إرسال بيانات في هذا القالب.
شغّل \`npm run check\` و\`npm test\` قبل أي تعديل. يوجد سير عمل GitHub Actions
للفحص عند الدفع أو فتح طلب مراجعة؛ لا ينفذ نشرًا.

## قبل أي استخدام

- استبدل النصوص التوضيحية فقط ببيانات اعتمدتها العيادة.
- لا تضف بيانات مرضى أو كلمات مرور أو مفاتيح وصول إلى ملفات المصدر.
- نموذج التواصل غير موجود؛ لا تجمع بيانات صحية في صفحة عامة.
- لا يعتبر هذا القالب موقعًا منشورًا أو اتصالًا بـ Thanarah أو GitHub.
`,
    },
    {
      path: 'package.json',
      content:
        JSON.stringify(
          {
            name: 'clinic-site-basic',
            version: '1.0.0',
            private: true,
            description: 'Static clinic website starter with no runtime dependencies',
            scripts: { check: 'node --check public/app.js', test: 'node --test' },
            engines: { node: '>=22' },
          },
          null,
          2,
        ) + '\n',
    },
    {
      path: '.github/workflows/ci.yml',
      content: `name: Verify
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm run check
      - run: npm test
`,
    },
    {
      path: 'public/index.html',
      content: `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="معلومات الخدمات وساعات العمل وطرق التواصل مع العيادة.">
    <title>اسم العيادة | الرعاية الصحية</title>
    <link rel="stylesheet" href="./styles.css">
  </head>
  <body>
    <a class="skip-link" href="#main">انتقل إلى المحتوى</a>
    <header class="site-header">
      <a class="brand" href="#home" aria-label="العودة إلى الرئيسية">اسم العيادة</a>
      <nav aria-label="التنقل الرئيسي">
        <a href="#services">الخدمات</a>
        <a href="#about">عن العيادة</a>
        <a href="#contact">التواصل</a>
      </nav>
    </header>
    <main id="main">
      <section class="hero" id="home">
        <p class="eyebrow">رعاية قريبة وواضحة</p>
        <h1>الرعاية التي تحتاجها، بمعلومات موثوقة</h1>
        <p>استبدل هذا النص بوصف معتمد من العيادة قبل نشر الموقع.</p>
        <a class="button" href="#services">تعرّف على الخدمات</a>
      </section>
      <section class="section" id="services">
        <p class="eyebrow">خدماتنا</p>
        <h2>خدمات العيادة</h2>
        <div class="service-grid">
          <article><h3>الخدمة الأولى</h3><p>أضف وصفًا دقيقًا بعد اعتماده.</p></article>
          <article><h3>الخدمة الثانية</h3><p>أضف وصفًا دقيقًا بعد اعتماده.</p></article>
          <article><h3>الخدمة الثالثة</h3><p>أضف وصفًا دقيقًا بعد اعتماده.</p></article>
        </div>
      </section>
      <section class="section about" id="about">
        <p class="eyebrow">عن العيادة</p>
        <h2>معلومات واضحة للمرضى والزوار</h2>
        <p>أدخل معلومات العيادة المعتمدة فقط. هذا القالب لا يقدم تشخيصًا أو نصيحة طبية.</p>
      </section>
      <section class="section contact" id="contact">
        <p class="eyebrow">التواصل</p>
        <h2>تواصل مع العيادة</h2>
        <p>الهاتف: أضف رقمًا معتمدًا</p>
        <p>العنوان: أضف عنوانًا معتمدًا</p>
        <p class="notice">للحالات الطارئة، اتصل بخدمات الطوارئ المحلية.</p>
      </section>
    </main>
    <footer><span>© <span id="year"></span> اسم العيادة</span><span>معلومات عامة فقط</span></footer>
    <script src="./app.js" defer></script>
  </body>
</html>
`,
    },
    {
      path: 'public/styles.css',
      content: `:root {
  color-scheme: light;
  font-family: Tahoma, Arial, sans-serif;
  color: #173a38;
  background: #f4f8f6;
  --brand: #0b625b;
  --line: #dce9e5;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; line-height: 1.75; }
a { color: inherit; }
.skip-link { position: absolute; inset-inline-start: -10000px; top: 1rem; background: white; padding: .75rem; }
.skip-link:focus { inset-inline-start: 1rem; z-index: 2; }
.site-header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 1rem max(5vw, 1rem); background: white; border-bottom: 1px solid var(--line); }
.brand { color: var(--brand); font-weight: 800; font-size: 1.2rem; text-decoration: none; }
nav { display: flex; flex-wrap: wrap; gap: 1rem; }
nav a { text-decoration: none; }
.hero, .section { padding: clamp(3rem, 8vw, 6rem) max(8vw, 1rem); }
.hero { background: #e5f2ed; }
.hero h1 { max-width: 16ch; font-size: clamp(2rem, 5vw, 4rem); line-height: 1.3; }
.hero p { max-width: 58ch; }
.eyebrow { color: var(--brand); font-weight: 800; }
.button { display: inline-block; margin-top: 1rem; padding: .75rem 1.2rem; color: white; background: var(--brand); border-radius: .6rem; text-decoration: none; }
.service-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin-top: 1.5rem; }
.service-grid article, .about, .contact { background: white; border: 1px solid var(--line); border-radius: 1rem; padding: 1.25rem; }
.notice { padding: .8rem; background: #fff6df; border-radius: .5rem; }
footer { display: flex; justify-content: space-between; gap: 1rem; padding: 1.25rem max(5vw, 1rem); border-top: 1px solid var(--line); }
:focus-visible { outline: 3px solid #ca6b20; outline-offset: 3px; }
@media (max-width: 700px) {
  .site-header { align-items: flex-start; flex-direction: column; }
  .service-grid { grid-template-columns: 1fr; }
  footer { flex-direction: column; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
`,
    },
    {
      path: 'public/app.js',
      content: `'use strict';
document.getElementById('year').textContent = String(new Date().getFullYear());
`,
    },
    {
      path: 'test/site.test.mjs',
      content: `import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('clinic site stays Arabic, accessible, and does not collect patient information', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<html lang="ar" dir="rtl">/u);
  assert.match(html, /class="skip-link" href="#main"/u);
  assert.match(html, /<main id="main">/u);
  assert.doesNotMatch(html, /<form\\b/iu);
  assert.doesNotMatch(html, /name=["'](?:patient|diagnosis|medical-history)["']/iu);
});
`,
    },
  ],
  'clinic-software-foundation@1.0.0': [
    {
      path: 'README.md',
      content: `# أساس مشروع برمجي

خادم HTTP صغير باستخدام Node.js المدمج فقط. يوفّر فحص صحة عامًّا ولا يتعامل مع المرضى أو المواعيد أو كلمات المرور.

## التشغيل

\`npm test\` يشغل الاختبار المضمن. \`npm start\` يشغل الخادم على المنفذ 3000 افتراضيًا؛ يمكن تغييره عبر \`PORT\`.
يتحقق GitHub Actions من المصدر والاختبارات عند الدفع أو فتح طلب مراجعة؛
السير لا يملك صلاحية كتابة ولا ينشر تلقائيًا.

## حدود القالب

- نقطة \`/health\` عامة ولا تحتوي بيانات عملاء.
- أي إضافة مستقبلية تحتاج مصادقة وصلاحيات وعزل عيادات ومراجعة أمنية.
- لا تضع أسرارًا أو بيانات صحية في المستودع أو سجلات الاختبار.
- هذا مصدر بداية فقط؛ ليس خدمة إنتاج أو تكاملًا مع Thanarah.
`,
    },
    {
      path: 'package.json',
      content:
        JSON.stringify(
          {
            name: 'clinic-software-foundation',
            version: '1.0.0',
            private: true,
            description: 'Node.js starter using built-in modules only',
            scripts: { start: 'node src/server.mjs', test: 'node --test' },
            engines: { node: '>=22' },
          },
          null,
          2,
        ) + '\n',
    },
    {
      path: '.github/workflows/ci.yml',
      content: `name: Verify
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: node --check src/server.mjs
      - run: npm test
`,
    },
    {
      path: 'src/server.mjs',
      content: `import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function createHealthServer() {
  return createServer((request, response) => {
    response.setHeader('content-type', 'application/json; charset=utf-8');
    response.setHeader('x-content-type-options', 'nosniff');
    if (request.method === 'GET' && request.url === '/health') {
      response.writeHead(200).end(JSON.stringify({ status: 'ok' }));
      return;
    }
    response.writeHead(404).end(JSON.stringify({ error: 'NOT_FOUND' }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port.');
  }
  createHealthServer().listen(port, '127.0.0.1', () => {
    console.log(\`Health-only starter listening on 127.0.0.1:\${port}\`);
  });
}
`,
    },
    {
      path: 'test/health.test.mjs',
      content: `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHealthServer } from '../src/server.mjs';

test('health endpoint returns a minimal status without business data', async () => {
  const server = createHealthServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const result = await fetch(\`http://127.0.0.1:\${address.port}/health\`);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { status: 'ok' });
    const missing = await fetch(\`http://127.0.0.1:\${address.port}/patients\`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: 'NOT_FOUND' });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
`,
    },
  ],
};

export function findProjectTemplateSource(id: string, version: string) {
  return sources[`${id}@${version}`];
}
