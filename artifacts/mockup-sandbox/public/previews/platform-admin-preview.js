(() => {
  'use strict';

  const app = document.getElementById('platform-admin-preview');
  if (!app) return;

  const pages = [
    { key: 'Overview', title: 'نظرة عامة', icon: '⌂' },
    { key: 'Clinics', title: 'العيادات', icon: '▤', permission: 'platform.read' },
    { key: 'ClinicDetail', title: 'ملف العيادة', icon: '◉', permission: 'platform.read' },
    { key: 'Subscriptions', title: 'الاشتراكات', icon: '◷', permission: 'subscriptions.read' },
    { key: 'Catalog', title: 'استقبال الطلبات', icon: '↗', permission: 'platform.manage' },
    { key: 'Access', title: 'صلاحياتي', icon: '◈' },
  ];

  const clinics = [
    { name: 'عيادات نَسَق (تجريبي)', slug: 'demo-nasaq', city: 'الرياض', date: '١٢ فبراير ٢٠٢٦', status: 'نشطة', plan: 'Lite' },
    { name: 'مركز سُرى الصحي (تجريبي)', slug: 'demo-sura', city: 'جدة', date: '٢٨ يناير ٢٠٢٦', status: 'نشطة', plan: 'Pro' },
    { name: 'عيادات مدى (تجريبي)', slug: 'demo-mada', city: 'الدمام', date: '١٧ يناير ٢٠٢٦', status: 'قيد التهيئة', plan: '—' },
    { name: 'مجمع أُلفة الطبي (تجريبي)', slug: 'demo-ulfa', city: 'المدينة المنورة', date: '٠٩ يناير ٢٠٢٦', status: 'موقوفة', plan: 'Lite' },
  ];

  const subscriptions = [
    { clinic: 'عيادات نَسَق (تجريبي)', ref: 'DEMO-01', city: 'الرياض', status: 'نشط', tone: '', since: '١٢ فبراير ٢٠٢٦', until: '١١ مارس ٢٠٢٦' },
    { clinic: 'مركز سُرى الصحي (تجريبي)', ref: 'DEMO-02', city: 'جدة', status: 'موقوف مؤقتًا', tone: 'off', since: '٢٨ يناير ٢٠٢٦', until: '٢٧ فبراير ٢٠٢٦' },
    { clinic: 'عيادات مدى (تجريبي)', ref: 'DEMO-03', city: 'الدمام', status: 'بانتظار التفعيل', tone: 'pending', since: '١٧ يناير ٢٠٢٦', until: '—' },
    { clinic: 'مجمع أُلفة الطبي (تجريبي)', ref: 'DEMO-04', city: 'المدينة المنورة', status: 'منتهي', tone: 'off', since: '٠٩ ديسمبر ٢٠٢٥', until: '٠٨ يناير ٢٠٢٦' },
  ];

  const safe = (value) => String(value).replace(/[&<>"']/gu, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);

  function pageFromPath() {
    const last = window.location.pathname.split('/').filter(Boolean).at(-1);
    return pages.some((page) => page.key === last) ? last : 'Overview';
  }

  function header(page) {
    return `<header class="pa-topbar">
      <div class="pa-crumbs"><span>إدارة المنصة</span><span aria-hidden="true">/</span><strong>${page.title}</strong></div>
      <div class="pa-user"><span class="pa-avatar" aria-hidden="true">م</span><span>مسؤول المنصة</span></div>
    </header>`;
  }

  function shell(page, content, description) {
    const nav = pages.map((item) => `<a href="/__mockup/preview/platform-workspace-pages/${item.key}" ${item.key === page.key ? 'aria-current="page"' : ''}>
      <span class="pa-nav-icon" aria-hidden="true">${item.icon}</span><span>${item.title}</span>${item.permission ? '<small class="pa-nav-note">حسب الصلاحية</small>' : ''}
    </a>`).join('');
    return `<div class="pa-shell">
      <aside class="pa-sidebar">
        <a class="pa-brand" href="/__mockup/preview/platform-workspace-pages/Overview">
          <img src="/__mockup/assets/logo-mark.svg" alt="">
          <span class="pa-brand-copy"><strong>ثنارة</strong><small>THANARAH · PLATFORM</small></span>
        </a>
        <div class="pa-space-label">مساحة إدارة المنصة</div>
        <nav class="pa-nav" aria-label="التنقل الرئيسي">${nav}</nav>
        <div class="pa-side-footer"><div class="pa-account"><span>الحساب الحالي</span><strong>مسؤول المنصة</strong></div>
          <button class="pa-logout" type="button">تسجيل الخروج</button>
        </div>
      </aside>
      <main class="pa-main">${header(page)}
        <div class="pa-content">
          <div class="pa-page-head"><div><span class="pa-eyebrow">إدارة المنصة</span><h1>${page.title}</h1><p>${description}</p></div><span class="pa-demo">بيانات توضيحية للمعاينة</span></div>
          ${content}
        </div>
      </main>
    </div>`;
  }

  function overview() {
    const page = pages[0];
    const content = `<div class="pa-grid">
      <section class="pa-stats" aria-label="مؤشرات توضيحية">
        <article class="pa-stat"><span>العيادات في المثال</span><strong>٤٦</strong><small>رقم توضيحي فقط</small></article>
        <article class="pa-stat"><span>اشتراكات نشطة</span><strong>٣٨</strong><small>حالات افتراضية</small></article>
        <article class="pa-stat"><span>تحتاج تهيئة</span><strong>٥</strong><small>بيانات تجريبية</small></article>
        <article class="pa-stat"><span>تحتاج مراجعة</span><strong>٣</strong><small>بيانات تجريبية</small></article>
      </section>
      <div class="pa-split">
        <section class="pa-panel">
          <div class="pa-panel-head"><div><h2>ما يحتاج متابعة</h2><p>روابط مباشرة إلى الصفحات المناسبة.</p></div><span class="pa-tag pending">٣ بنود تجريبية</span></div>
          <div class="pa-panel-body pa-list">
            <a class="pa-list-row" href="/__mockup/preview/platform-workspace-pages/Clinics"><span><strong>مراجعة تهيئة تخزين عيادة</strong><small>حالة افتراضية · افتح دليل العيادات</small></span><span class="pa-button quiet">العيادات</span></a>
            <a class="pa-list-row" href="/__mockup/preview/platform-workspace-pages/Subscriptions"><span><strong>متابعة حالة اشتراك</strong><small>مثال توضيحي · لا يمثل اشتراكًا حقيقيًا</small></span><span class="pa-button quiet">الاشتراكات</span></a>
            <a class="pa-list-row" href="/__mockup/preview/platform-workspace-pages/Access"><span><strong>تأكد من نطاق الصلاحيات</strong><small>يعرض الخادم الصلاحيات الفعلية للحساب</small></span><span class="pa-button quiet">الصلاحيات</span></a>
          </div>
        </section>
        <section class="pa-panel">
          <div class="pa-panel-head"><div><h2>الوصول السريع</h2><p>كل مهمة في صفحة مستقلة.</p></div></div>
          <div class="pa-panel-body pa-list">
            <a class="pa-list-row" href="/__mockup/preview/platform-workspace-pages/Clinics"><span><strong>دليل العيادات</strong><small>البحث والإنشاء والحالة</small></span><span aria-hidden="true">←</span></a>
            <a class="pa-list-row" href="/__mockup/preview/platform-workspace-pages/Catalog"><span><strong>استقبال الطلبات</strong><small>الكتالوج والشروط والباقات</small></span><span aria-hidden="true">←</span></a>
            <a class="pa-list-row" href="/__mockup/preview/platform-workspace-pages/Access"><span><strong>صلاحياتي</strong><small>نطاق الوصول الحالي</small></span><span aria-hidden="true">←</span></a>
          </div>
        </section>
      </div>
      <p class="pa-notice">المعاينة لا تعرض طلبات العملاء أو ملفاتهم. الوصول الفعلي لكل صفحة يحدده الخادم حسب صلاحيات الحساب.</p>
    </div>`;
    app.innerHTML = shell(page, content, 'ملخص واضح وروابط مباشرة بدل جمع كل إعدادات المنصة في صفحة واحدة.');
  }

  function clinicsPage() {
    const page = pages[1];
    const rows = clinics.map((clinic) => `<tr data-status="${safe(clinic.status)}" data-search="${safe(`${clinic.name} ${clinic.slug} ${clinic.city}`.toLocaleLowerCase('ar'))}">
      <td><strong>${safe(clinic.name)}</strong><small dir="ltr">${safe(clinic.slug)}</small></td>
      <td>${safe(clinic.city)}</td><td>${safe(clinic.date)}</td>
      <td><span class="pa-tag ${clinic.status === 'نشطة' ? '' : clinic.status === 'موقوفة' ? 'off' : 'pending'}">${safe(clinic.status)}</span></td>
      <td><button class="pa-button quiet" type="button" data-clinic-detail="${safe(clinic.slug)}">الملف</button></td>
    </tr>`).join('');
    const content = `<div class="pa-grid">
      <section class="pa-stats" aria-label="حالات دليل العيادات">
        <article class="pa-stat"><span>إجمالي الدليل</span><strong>٤</strong><small>مؤسسات تجريبية</small></article>
        <article class="pa-stat"><span>نشطة</span><strong>٢</strong><small>مثال توضيحي</small></article>
        <article class="pa-stat"><span>قيد التهيئة</span><strong>١</strong><small>مثال توضيحي</small></article>
        <article class="pa-stat"><span>موقوفة</span><strong>١</strong><small>مثال توضيحي</small></article>
      </section>
      <section class="pa-panel">
        <div class="pa-panel-head"><div><h2>دليل العيادات</h2><p>ابحث بالاسم أو المعرّف أو المدينة، وافتح الملف لمتابعة العضويات والتخزين.</p></div><button class="pa-button" type="button" data-action="open-create">＋ إنشاء عيادة</button></div>
        <div class="pa-toolbar"><label class="pa-sr-only" for="clinic-search">ابحث عن عيادة</label><input id="clinic-search" class="pa-search" type="search" placeholder="اسم العيادة أو المعرّف أو المدينة">
          <label class="pa-sr-only" for="clinic-status">الحالة</label><select id="clinic-status" class="pa-select"><option value="">كل الحالات</option><option>نشطة</option><option>قيد التهيئة</option><option>موقوفة</option></select><span class="pa-result-count" id="clinic-count">٤ عيادات توضيحية</span>
        </div>
        <div class="pa-table-wrap"><table class="pa-table"><thead><tr><th>العيادة</th><th>المدينة</th><th>تاريخ الإضافة</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody id="clinic-rows">${rows}</tbody></table></div>
        <div class="pa-panel-body pa-notice" id="clinic-empty" hidden>لا توجد عيادة مطابقة. جرّب تعديل البحث أو الحالة.</div>
      </section>
      <div id="clinic-dialog-root"></div><div class="pa-live-message" id="clinic-message" role="status" aria-live="polite"></div>
    </div>`;
    app.innerHTML = shell(page, content, 'دليل المؤسسات وحالتها، مع تفاصيل العضويات والتخزين داخل ملف كل عيادة.');
    bindClinicPage();
  }

  function bindClinicPage() {
    const search = document.getElementById('clinic-search');
    const status = document.getElementById('clinic-status');
    const rows = [...document.querySelectorAll('#clinic-rows tr')];
    const count = document.getElementById('clinic-count');
    const empty = document.getElementById('clinic-empty');
    const dialogRoot = document.getElementById('clinic-dialog-root');
    const message = document.getElementById('clinic-message');
    const filter = () => {
      const term = search.value.trim().toLocaleLowerCase('ar');
      let visible = 0;
      rows.forEach((row) => {
        const matches = row.dataset.search.includes(term) && (!status.value || row.dataset.status === status.value);
        row.hidden = !matches;
        if (matches) visible += 1;
      });
      count.textContent = `عرض ${visible} من ${rows.length} عيادات توضيحية`;
      empty.hidden = visible > 0;
    };
    search.addEventListener('input', filter);
    status.addEventListener('change', filter);
    document.querySelector('[data-action="open-create"]').addEventListener('click', () => {
      dialogRoot.innerHTML = `<div class="pa-dialog-backdrop"><section class="pa-dialog" role="dialog" aria-modal="true" aria-labelledby="create-clinic-title">
        <h2 id="create-clinic-title">إنشاء عيادة</h2><form id="create-clinic-form" class="pa-form-grid">
          <label class="pa-field">الاسم الظاهر<input class="pa-input" required name="name" autocomplete="organization"></label>
          <label class="pa-field">المعرّف المختصر<input class="pa-input" required name="slug" dir="ltr" placeholder="clinic-name"></label>
          <div class="pa-dialog-actions pa-field full"><button class="pa-button" type="submit">متابعة المعاينة</button><button class="pa-button secondary" type="button" data-action="close-dialog">إلغاء</button></div>
        </form><p class="pa-notice">هذه معاينة تصميمية؛ لا يتم إنشاء سجل حقيقي.</p></section></div>`;
      dialogRoot.querySelector('input').focus();
    });
    dialogRoot.addEventListener('click', (event) => {
      if (event.target.closest('[data-action="close-dialog"]') || event.target.classList.contains('pa-dialog-backdrop')) dialogRoot.innerHTML = '';
    });
    dialogRoot.addEventListener('submit', (event) => {
      event.preventDefault();
      dialogRoot.innerHTML = '';
      message.textContent = 'لم يتم إرسال شيء؛ إنشاء العيادة الحقيقي يتطلب جلسة وصلاحية من الخادم.';
    });
    document.querySelectorAll('[data-clinic-detail]').forEach((button) => button.addEventListener('click', () => {
      window.location.href = `/__mockup/preview/platform-workspace-pages/ClinicDetail?clinic=${encodeURIComponent(button.dataset.clinicDetail)}`;
    }));
  }

  function clinicDetailPage() {
    const page = pages[2];
    const selected = new URLSearchParams(window.location.search).get('clinic') || 'demo-nasaq';
    const clinic = clinics.find((item) => item.slug === selected) || clinics[0];
    const content = `<div class="pa-grid">
      <section class="pa-panel"><div class="pa-panel-head"><div><h2>${safe(clinic.name)}</h2><p>ملف توضيحي · المعرّف <bdi dir="ltr">${safe(clinic.slug)}</bdi> · ${safe(clinic.city)}</p></div><span class="pa-tag">مؤسسة تجريبية</span></div>
        <div class="pa-panel-body pa-stats">
          <article class="pa-stat"><span>حالة المؤسسة</span><strong style="font-size:18px">${safe(clinic.status)}</strong><small>قيمة توضيحية</small></article>
          <article class="pa-stat"><span>تخزين بيانات العيادة</span><strong style="font-size:18px">جاهز</strong><small>فحص توضيحي</small></article>
          <article class="pa-stat"><span>الاشتراك المرتبط</span><strong style="font-size:18px">${safe(clinic.plan)}</strong><small>لا يغيّر الفوترة</small></article>
          <article class="pa-stat"><span>العضويات</span><strong style="font-size:18px">٢</strong><small>حسابات وهمية</small></article>
        </div>
      </section>
      <div class="pa-split">
        <section class="pa-panel"><div class="pa-panel-head"><div><h2>عضويات العيادة</h2><p>الحسابات والأدوار المربوطة بهذه المؤسسة.</p></div><button class="pa-button secondary" type="button" data-action="demo-membership">إضافة عضوية</button></div>
          <div class="pa-table-wrap"><table class="pa-table"><thead><tr><th>حساب تجريبي</th><th>الدور</th><th>الحالة</th></tr></thead><tbody>
            <tr><td><strong>حساب تجريبي ٠١</strong><small dir="ltr">USER-DEMO-01</small></td><td>مالك العيادة</td><td><span class="pa-tag">نشطة</span></td></tr>
            <tr><td><strong>حساب تجريبي ٠٢</strong><small dir="ltr">USER-DEMO-02</small></td><td>موظف العيادة</td><td><span class="pa-tag">نشطة</span></td></tr>
          </tbody></table></div>
        </section>
        <section class="pa-panel"><div class="pa-panel-head"><div><h2>تخزين بيانات العيادة</h2><p>حالة فصل البيانات عن المؤسسات الأخرى.</p></div><span class="pa-tag">جاهز</span></div>
          <div class="pa-panel-body pa-list">
            <div class="pa-list-row"><span><strong>اتصال التخزين</strong><small>فحص جاهزية تجريبي</small></span><span class="pa-tag">متاح</span></div>
            <div class="pa-list-row"><span><strong>حد المؤسسة</strong><small>تخزين مستقل لهذه العيادة</small></span><span class="pa-tag">مفصول</span></div>
            <div class="pa-list-row"><span><strong>آخر فحص</strong><small>وقت توضيحي للمعاينة</small></span><span class="pa-tag pending">غير مباشر</span></div>
          </div>
        </section>
      </div>
      <p class="pa-notice">بيانات العضويات والتخزين هنا أمثلة تصميمية فقط. عرض الحالة الفعلية يتطلب اتصالًا وصلاحية من الخادم.</p>
      <div id="membership-message" class="pa-live-message" role="status" aria-live="polite"></div>
    </div>`;
    app.innerHTML = shell(page, content, 'ملف مستقل لحالة المؤسسة، والعضويات، وجاهزية التخزين.');
    document.querySelector('[data-action="demo-membership"]').addEventListener('click', () => {
      document.getElementById('membership-message').textContent = 'تحتاج إضافة العضوية إلى معرّف مستخدم موجود وصلاحية على الخادم.';
    });
  }

  function subscriptionsPage() {
    const page = pages[3];
    const rows = subscriptions.map((item) => `<tr data-status="${safe(item.status)}" data-search="${safe(`${item.clinic} ${item.ref} ${item.city}`.toLocaleLowerCase('ar'))}">
      <td><strong>${safe(item.clinic)}</strong><small dir="ltr">${safe(item.ref)}</small></td><td>${safe(item.city)}</td>
      <td><span class="pa-tag ${item.tone}">${safe(item.status)}</span></td><td>${safe(item.since)}</td><td>${safe(item.until)}</td>
    </tr>`).join('');
    const content = `<div class="pa-grid">
      <section class="pa-stats"><article class="pa-stat"><span>كل الحالات</span><strong>٤</strong><small>بيانات توضيحية</small></article><article class="pa-stat"><span>نشطة</span><strong>١</strong><small>حسب المثال</small></article><article class="pa-stat"><span>موقوفة</span><strong>١</strong><small>حسب المثال</small></article><article class="pa-stat"><span>غير فعالة</span><strong>٢</strong><small>حسب المثال</small></article></section>
      <section class="pa-panel"><div class="pa-panel-head"><div><h2>سجل الاشتراكات</h2><p>الحالة الفعلية يحددها الخادم؛ لا يتغير الاشتراك من هذه المعاينة.</p></div><span class="pa-tag">عرض فقط</span></div>
        <div class="pa-toolbar"><label class="pa-sr-only" for="subscription-search">ابحث عن اشتراك</label><input id="subscription-search" class="pa-search" type="search" placeholder="اسم العيادة أو المدينة أو المرجع">
          <label class="pa-sr-only" for="subscription-status">الحالة</label><select id="subscription-status" class="pa-select"><option value="">كل الحالات</option><option>نشط</option><option>موقوف مؤقتًا</option><option>بانتظار التفعيل</option><option>منتهي</option></select><span class="pa-result-count" id="subscription-count">٤ سجلات توضيحية</span></div>
        <div class="pa-table-wrap"><table class="pa-table"><thead><tr><th>العيادة</th><th>المدينة</th><th>الحالة الفعلية</th><th>بداية الفترة</th><th>نهاية الفترة</th></tr></thead><tbody id="subscription-rows">${rows}</tbody></table></div>
        <div class="pa-panel-body pa-notice" id="subscription-empty" hidden>لا توجد اشتراكات تطابق البحث.</div>
      </section>
    </div>`;
    app.innerHTML = shell(page, content, 'صفحة مستقلة لمتابعة حالة الاشتراك الفعلية، دون خلطها بدليل العيادات أو إدارة الطلبات.');
    bindTableFilter('subscription-search', 'subscription-status', 'subscription-rows', 'subscription-count', 'subscription-empty', 'سجلات توضيحية');
  }

  function bindTableFilter(searchId, statusId, rowsId, countId, emptyId, label) {
    const search = document.getElementById(searchId);
    const status = document.getElementById(statusId);
    const rows = [...document.querySelectorAll(`#${rowsId} tr`)];
    const count = document.getElementById(countId);
    const empty = document.getElementById(emptyId);
    const filter = () => {
      const term = search.value.trim().toLocaleLowerCase('ar');
      let visible = 0;
      rows.forEach((row) => {
        const matches = row.dataset.search.includes(term) && (!status.value || row.dataset.status === status.value);
        row.hidden = !matches;
        if (matches) visible += 1;
      });
      count.textContent = `عرض ${visible} من ${rows.length} ${label}`;
      empty.hidden = visible > 0;
    };
    search.addEventListener('input', filter);
    status.addEventListener('change', filter);
  }

  function catalogPage() {
    const page = pages[4];
    const content = `<div class="pa-grid">
      <section class="pa-panel"><div class="pa-panel-head"><div><h2>استقبال الطلبات الأولية</h2><p>يُرسل العميل طلبًا غير ملزم من مساحته، ولا ينشأ اشتراك تلقائيًا.</p></div><button class="pa-button" id="intake-toggle" type="button" role="switch" aria-checked="true">مفتوح</button></div><div class="pa-panel-body pa-notice">إعدادات هذه المعاينة محلية فقط. طلبات العملاء وبياناتهم لا تظهر لمسؤول المنصة.</div></section>
      <div class="pa-split">
        <section class="pa-panel"><div class="pa-panel-head"><div><h2>الشروط التجارية</h2><p>النص الحالي غير معتمد؛ أضف الصيغة المعتمدة قبل نشر الكتالوج.</p></div><span class="pa-tag pending">مسودة</span></div>
          <form id="terms-form" class="pa-panel-body"><div class="pa-form-grid">
            <label class="pa-field">العملة<input class="pa-input" value="ريال سعودي" readonly></label>
            <label class="pa-field full">نص الشروط<textarea id="terms-text" class="pa-textarea" placeholder="أدخل الشروط بعد اعتمادها من مسؤول النظام."></textarea></label>
          </div><div class="pa-toolbar" style="padding-inline:0;border:0"><button class="pa-button" type="submit">حفظ المسودة</button><span id="terms-saved" class="pa-live-message" role="status" aria-live="polite">لم تحفظ هذه المعاينة أي بيانات.</span></div></form>
        </section>
        <section class="pa-panel"><div class="pa-panel-head"><div><h2>مراجعة النشر</h2><p>ضوابط تمنع الالتباس بين طلب أولي واشتراك مدفوع.</p></div></div>
          <div class="pa-panel-body pa-list">
            <div class="pa-list-row"><span><strong>طلب أولي غير ملزم</strong><small>لا يبدأ اشتراكًا ولا التزامًا ماليًا.</small></span><span class="pa-tag">مفعّل</span></div>
            <div class="pa-list-row"><span><strong>مراجعة مستقلة</strong><small>يُنشر الكتالوج بمراجع مختلف عن محرر المسودة.</small></span><span class="pa-tag pending">مطلوبة</span></div>
            <div class="pa-list-row"><span><strong>بيانات الطلبات</strong><small>لا تظهر ضمن مساحة مسؤول المنصة.</small></span><span class="pa-tag">مقيّدة</span></div>
          </div>
        </section>
      </div>
      <section class="pa-panel"><div class="pa-panel-head"><div><h2>الباقات</h2><p>سعر شهري؛ الخصم السنوي لا يدخل في مبلغ التحويل الشهري.</p></div><span class="pa-tag pending">تحتاج مراجعة قبل النشر</span></div>
        <div class="pa-panel-body pa-packages">
          <article class="pa-package"><div class="pa-package-top"><span class="pa-package-name">Lite</span><span class="pa-tag">مسودة</span></div><h3>للعيادات التي تبدأ تشغيلها الرقمي</h3><div class="pa-price">١٩٩ <small>ر.س / شهر</small></div><ul><li>نظام العيادة</li><li>WhatsApp</li><li>بوت عبر WhatsApp</li><li>خصم سنوي ١٠٪ (مسودة)</li></ul><button class="pa-button secondary" type="button">تحرير الباقة</button></article>
          <article class="pa-package pro"><div class="pa-package-top"><span class="pa-package-name">Pro</span><span class="pa-tag">مسودة</span></div><h3>لمن يحتاج منظومة أكثر تكاملًا</h3><div class="pa-price">٣٥٩ <small>ر.س / شهر</small></div><ul><li>موقع أو رابط للعيادة</li><li>WhatsApp</li><li>النظام الداخلي وكل مزاياه</li><li>خصم سنوي ١٥٪ (مسودة)</li></ul><button class="pa-button secondary" type="button">تحرير الباقة</button></article>
          <article class="pa-package custom"><div class="pa-package-top"><span class="pa-package-name">Customize</span><span class="pa-tag">حسب النطاق</span></div><h3>تسعير بعد تحديد الميزات</h3><div class="pa-price">يحدد لاحقًا <small>بعد التواصل</small></div><ul><li>تحديد الاحتياج</li><li>اتفاق على نطاق العمل</li><li>لا يُنشأ اشتراك قبل الاعتماد</li></ul><button class="pa-button secondary" type="button">تحرير الباقة</button></article>
        </div>
      </section>
    </div>`;
    app.innerHTML = shell(page, content, 'إعدادات الاستقبال والكتالوج في صفحة واحدة واضحة؛ لا تُعرض هنا طلبات العملاء أو ملفاتهم.');
    document.getElementById('intake-toggle').addEventListener('click', (event) => {
      const button = event.currentTarget;
      const isOpen = button.getAttribute('aria-checked') === 'true';
      button.setAttribute('aria-checked', String(!isOpen));
      button.textContent = isOpen ? 'مغلق' : 'مفتوح';
      button.classList.toggle('secondary', !isOpen);
    });
    document.getElementById('terms-form').addEventListener('submit', (event) => {
      event.preventDefault();
      document.getElementById('terms-saved').textContent = 'حُفظت في المعاينة فقط — لم يُرسل شيء للخادم.';
    });
  }

  function accessPage() {
    const page = pages[5];
    const permissions = [
      ['platform.read', 'قراءة بيانات المنصة', 'دليل العيادات والبيانات التشغيلية الأساسية'],
      ['subscriptions.read', 'قراءة الاشتراكات', 'حالات الاشتراك والملخصات المرتبطة بها'],
      ['plans.read', 'قراءة الباقات', 'تعريفات الباقات المعروضة على المنصة'],
      ['features.read', 'قراءة المزايا', 'قائمة مزايا المنصة وإعداداتها المعروضة'],
      ['platform.manage', 'إدارة كتالوج الاستقبال', 'مسودة الشروط والخدمات والباقات ووثائق الطلب'],
    ];
    const rows = permissions.map(([code, title, scope]) => `<div class="pa-list-row"><span><strong>${safe(title)}</strong><small>${safe(scope)}</small></span><code class="pa-access-code">${safe(code)}</code></div>`).join('');
    const content = `<div class="pa-grid">
      <section class="pa-panel"><div class="pa-panel-head"><div><h2>الصلاحيات الممنوحة</h2><p>عرض توضيحي؛ التطبيق الفعلي يعرض ما أعاده الخادم للجلسة.</p></div><span class="pa-tag">قراءة فقط</span></div><div class="pa-panel-body pa-list">${rows}</div></section>
      <div class="pa-split">
        <section class="pa-panel"><div class="pa-panel-head"><div><h2>نطاق البيانات</h2><p>ما يظهر لمسؤول المنصة في هذا النموذج.</p></div></div><div class="pa-panel-body pa-list">
          <div class="pa-list-row"><span><strong>العيادات والاشتراكات</strong><small>ضمن صلاحيات القراءة الممنوحة.</small></span><span class="pa-tag">مسموح</span></div>
          <div class="pa-list-row"><span><strong>الطلبات الأولية وملفات العملاء</strong><small>تظل لدى فريق خدمة العملاء والعيادة.</small></span><span class="pa-tag off">غير متاح</span></div>
          <div class="pa-list-row"><span><strong>تعديل صلاحيات الأدوار</strong><small>لا يتم من هذه الصفحة.</small></span><span class="pa-tag off">غير متاح</span></div>
        </div></section>
        <section class="pa-panel"><div class="pa-panel-head"><div><h2>كيف تعمل الصلاحيات؟</h2><p>قواعد واضحة تمنع تجاوز واجهة العرض.</p></div></div><div class="pa-panel-body pa-notice">الخادم هو المرجع النهائي. اختفاء رابط من القائمة لا يكفي وحده لمنع الوصول، لذلك يتحقق الخادم من كل طلب ويحجب ما لا تسمح به الجلسة.</div></section>
      </div>
    </div>`;
    app.innerHTML = shell(page, content, 'اعرف ما الذي يسمح به حسابك، وما الذي يبقى خارج نطاق لوحة المنصة.');
  }

  const route = pageFromPath();
  if (route === 'Clinics') clinicsPage();
  else if (route === 'ClinicDetail') clinicDetailPage();
  else if (route === 'Subscriptions') subscriptionsPage();
  else if (route === 'Catalog') catalogPage();
  else if (route === 'Access') accessPage();
  else overview();
})();
