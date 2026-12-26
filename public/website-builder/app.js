(function () {
  'use strict';
  const api = window.ThanarahApi;
  const app = document.getElementById('app');
  const toastRegion = document.getElementById('toast-region');
  const renderer = window.ThanarahClinicRenderer;
  const draftCache = window.ThanarahClinicWebsiteDraftCache;
  const permissionCode = 'tenant.websites.manage';
  const labels = renderer ? renderer.labels : {
    hero: 'واجهة الموقع', richText: 'نبذة', doctorList: 'الأطباء',
    serviceList: 'الخدمات', contact: 'التواصل', booking: 'الحجز'
  };
  const templates = [
    { id: 'clinic-calm', title: 'رعاية هادئة', note: 'مساحات واضحة وهوية متزنة' },
    { id: 'editorial', title: 'تحريرية', note: 'عنوان بارز ومحتوى متتابع' },
    { id: 'coastal', title: 'نسيم الساحل', note: 'درجات باردة وتكوين مفتوح' }
  ];
  const nav = [
    ['setup', 'الهوية والقالب', '01'],
    ['pages', 'الصفحات والأقسام', '02'],
    ['preview', 'معاينة المسودة', '03'],
    ['history', 'الإصدارات', '04'],
    ['requests', 'طلبات الحجز', '05']
  ];
  const state = {
    screen: 'boot', workspaces: [], workspace: null, data: null, catalog: null,
    versions: [], versionsLoaded: false, bookingRequests: [], bookingRequestsLoaded: false,
    bookingRequestsError: null, activeView: 'setup', activePageId: null,
    draft: null, baseDraft: null, dirty: false, busy: false, error: null,
    conflict: false, previewDevice: 'desktop', historyError: null, workspaceEpoch: 0,
    draggedSectionId: null, undoStack: [], redoStack: [],
    recoveredLocalDraft: false, draftCacheUnavailable: false
  };
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const itemsOf = response => Array.isArray(response) ? response :
    response && Array.isArray(response.items) ? response.items : [];
  const nameOf = workspace => workspace && (workspace.name || workspace.displayName || workspace.tenantName || workspace.tenantId) || '';
  const currentPage = () => state.draft && (state.draft.pages || []).find(page => page.id === state.activePageId);
  const currentVersion = () => Number(state.data && state.data.currentVersion != null
    ? state.data.currentVersion : state.draft && state.draft.currentVersion || 0);
  const statusLabel = value => ({
    DRAFT: 'مسودة', PUBLISHED: 'منشور', UNPUBLISHED: 'غير منشور',
    ACTIVE: 'نشط', ARCHIVED: 'مؤرشف', NEW: 'جديد', CONTACTED: 'تم التواصل', CLOSED: 'مغلق'
  }[String(value || '').toUpperCase()] || String(value || ''));
  const apiReady = names => !!api && names.every(name => typeof api[name] === 'function');

  function notify(message, isError) {
    const node = document.createElement('div');
    node.className = 'toast' + (isError ? ' error' : '');
    node.textContent = message;
    toastRegion.append(node);
    window.setTimeout(() => node.remove(), 4200);
  }
  function showState(title, message, options) {
    const config = options || {};
    app.innerHTML = `<section class="state-screen"><div class="state-card">
      <img class="state-mark" src="/assets/logo-mark.svg" alt="" aria-hidden="true">
      <h1>${esc(title)}</h1><p>${esc(message)}</p>
      <div class="state-actions">${config.login ? '<button class="btn btn-primary" type="button" data-thanarah-auth="login" data-auth-audience="staff">تسجيل الدخول</button>' : ''}
      ${config.retry ? '<button class="btn btn-primary" type="button" data-action="retry">إعادة المحاولة</button>' : ''}
      ${config.workspaces ? '<button class="btn btn-light" type="button" data-action="workspace-list">اختيار مساحة عمل أخرى</button>' : ''}</div>
    </div></section>`;
  }
  function renderLoading(message) {
    app.innerHTML = `<section class="state-screen"><div class="state-card">
      <img class="state-mark" src="/assets/logo-mark.svg" alt="" aria-hidden="true"><div class="skeleton" style="width:58%;margin:0 auto 14px"></div>
      <div class="skeleton" style="width:84%;margin:auto"></div><p style="margin-top:18px">${esc(message || 'جارٍ تحميل بيانات مساحة العمل…')}</p>
    </div></section>`;
  }
  function workspaceView() {
    app.innerHTML = `<section class="state-screen"><div class="state-card">
      <img class="state-mark" src="/assets/logo-mark.svg" alt="" aria-hidden="true"><span class="kicker">THANARAH · WORKSPACE</span>
      <h1>اختر مساحة العيادة</h1><p>ستُعرض سجلات الموقع والكتالوج من مساحة العمل التي تختارها.</p>
      <div class="workspace-list">${state.workspaces.map((workspace, index) =>
        `<button type="button" class="workspace-option btn-light" data-workspace="${index}">
          <span><strong>${esc(nameOf(workspace))}</strong><small>${esc(workspace.slug || '')}</small></span>
          <span aria-hidden="true">←</span></button>`).join('')}</div>
    </div></section>`;
  }
  function statusText() {
    if (state.busy) return 'جارٍ الحفظ…';
    if (state.draftCacheUnavailable && state.dirty) return 'تعديلات غير محفوظة · تعذّر حفظ نسخة استرداد محلية';
    return state.dirty ? 'تعديلات غير محفوظة' : 'كل التعديلات محفوظة';
  }
  function renderShell() {
    const workspace = state.workspace;
    const page = currentPage();
    app.innerHTML = `<div class="app-shell" aria-busy="${state.busy}">
      <header class="topbar">
        <a class="brand" href="/"><img src="/assets/logo-mark.svg" alt=""><span><b>ثنارة</b><small>SMART CLINIC · WEBSITE</small></span></a>
        <div class="topbar-right"><span class="save-state" aria-live="polite">${statusText()}</span>
          <button class="workspace-switch" type="button" data-action="workspace-list" aria-label="تغيير مساحة العمل"><span>${esc(nameOf(workspace))}</span></button>
          <button class="top-action" type="button" data-action="history">الإصدارات</button>
        </div>
      </header>
      <div class="workspace-layout">
        <aside class="rail" aria-label="أدوات محرر الموقع">
          <div class="rail-group"><p class="rail-heading">موقع العيادة</p><nav class="rail-nav">
            ${nav.map(([id, title, number]) => `<button type="button" class="rail-tab ${state.activeView === id ? 'active' : ''}" data-view="${id}" aria-current="${state.activeView === id ? 'page' : 'false'}"><span class="rail-index">${number}</span><span>${title}</span></button>`).join('')}
            <a class="rail-tab" href="/studio/" style="text-decoration:none;margin-top:8px;border:1px solid var(--line);background:var(--green-tint);color:var(--green-deep);font-weight:700"><span class="rail-index">06</span><span>المتاجر والمنتجات والـ SaaS ←</span></a>
          </nav></div>
          <div class="rail-note"><strong>مصدر المحتوى</strong>الأطباء والخدمات مرتبطة بسجلات Smart Clinic. طلبات الموقع لا تحجز موعدًا حتى تؤكدها العيادة.</div>
        </aside>
        <section class="main">
          <div class="page-head"><div><span class="kicker">إعداد حضور العيادة</span><h1>${esc(nav.find(item => item[0] === state.activeView)[1])}</h1>
            <p class="subhead">جهّز نسخة الموقع من معلومات مساحة العمل، ثم راجعها قبل النشر.
              ${state.data.status ? `<span class="status-badge">${esc(statusLabel(state.data.status))}</span>` : ''}
              · الإصدار الحالي ${esc(currentVersion())}
            </p></div>
            <div class="head-actions">
              <button class="btn btn-subtle" type="button" data-action="undo" ${state.undoStack.length ? '' : 'disabled'} aria-label="تراجع">تراجع</button>
              <button class="btn btn-subtle" type="button" data-action="redo" ${state.redoStack.length ? '' : 'disabled'} aria-label="إعادة">إعادة</button>
              <button class="btn btn-light" type="button" data-action="save" ${state.busy || !state.dirty ? 'disabled' : ''}>حفظ المسودة</button>
              <button class="btn btn-primary" type="button" data-action="publish" ${state.busy ? 'disabled' : ''}>مراجعة النشر</button>
            </div>
          </div>
          <div class="workbench ${['history', 'requests'].includes(state.activeView) ? 'history-mode' : ''}">
            <div class="editor-column">
              ${renderSetup()}
              ${renderPages(page)}
              ${renderHistory()}
              ${renderBookingRequests()}
            </div>
            ${renderPreview()}
          </div>
        </section>
      </div>
    </div>`;
    app.inert = state.busy;
    bindDragHandles();
  }
  function renderSetup() {
    const draft = state.draft;
    return `<section class="panel setup-panel" ${state.activeView !== 'setup' ? 'hidden' : ''}>
      <div class="panel-head"><h2>هوية الموقع</h2><small>مسودة خاصة</small></div>
      <div class="editor-body">
        <div class="field"><label for="site-name">اسم العيادة كما سيظهر</label><input class="input" id="site-name" data-edit="brand.name" value="${esc(draft.brand.name || '')}" autocomplete="off"></div>
        <div class="field"><label for="site-tagline">عبارة تعريفية</label><input class="input" id="site-tagline" data-edit="brand.tagline" value="${esc(draft.brand.tagline || '')}" autocomplete="off"></div>
        <div class="split-fields">
          <div class="field"><label for="site-logo">نص الشعار</label><input class="input" id="site-logo" data-edit="brand.logoText" value="${esc(draft.brand.logoText || '')}" autocomplete="off"></div>
          <div class="field"><label for="site-slug">المعرّف التجريبي</label><input class="input" id="site-slug" data-edit="slug" value="${esc(draft.slug || '')}" dir="ltr" autocomplete="off"></div>
        </div>
        <div class="field"><label for="site-logo-url">مسار صورة الشعار</label><input class="input" id="site-logo-url" data-edit="brand.logoUrl" value="${esc(draft.brand.logoUrl || '')}" dir="ltr" placeholder="/assets/clinic-logos/lulwa-care.png" autocomplete="off"><small>استخدم ملف شعار معتمدًا من أصول ثنارة.</small></div>
        <div class="field"><label for="font-family">الخط العربي</label><select class="select" id="font-family" data-edit="brand.fontFamily">
          ${['Tajawal', 'IBM Plex Sans Arabic', 'Noto Sans Arabic'].map(font => `<option value="${esc(font)}" ${draft.brand.fontFamily === font ? 'selected' : ''}>${esc(font)}</option>`).join('')}
        </select></div>
        <div class="color-fields">
          <div class="field"><label for="primary-color">اللون الأساسي</label><input class="input" type="color" id="primary-color" data-edit="brand.primaryColor" value="${esc(colorValue(draft.brand.primaryColor, '#315d48'))}"></div>
          <div class="field"><label for="accent-color">لون مساعد</label><input class="input" type="color" id="accent-color" data-edit="brand.accentColor" value="${esc(colorValue(draft.brand.accentColor, '#8b6849'))}"></div>
        </div>
        <div class="notice">هذا رابط اختبار داخل بيئة ثنارة فقط. لم يتم ربط نطاق مخصص أو نشر استضافة.</div>
      </div>
      <div class="panel-head"><h2>استيراد من موقع العيادة السابق</h2><small>معاينة قبل الحفظ</small></div>
      <div class="editor-body">
        <div class="field"><label for="import-site-url">رابط موقع العيادة العام</label><input class="input" id="import-site-url" type="url" dir="ltr" placeholder="https://your-clinic.com" value="${esc(state.importUrl || '')}" autocomplete="off"></div>
        <label class="field" style="display:flex;flex-direction:row;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer">
          <input type="checkbox" id="import-site-consent" ${state.importConsent ? 'checked' : ''} style="margin-top:3px">
          <span>أقرّ بأنني أملك هذا الموقع أو مخوّل رسميًا بنقل بياناته العامة إلى مساحة عيادتي في ثنارة.</span>
        </label>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">
          <button class="btn btn-secondary btn-sm" type="button" data-action="preview-site-import" ${state.importBusy ? 'disabled' : ''}>${state.importBusy ? 'جارٍ سحب البيانات…' : 'سحب ومعاينة البيانات'}</button>
          ${state.importPreview ? '<button class="btn btn-primary btn-sm" type="button" data-action="apply-site-import">تعبئة المسودة بهذه البيانات</button>' : ''}
        </div>
        ${state.importError ? `<div class="notice" role="alert" style="margin-top:10px;border-color:#9c5f4c;color:#743f34">${esc(state.importError)}</div>` : ''}
        ${state.importPreview ? `<div class="notice" style="margin-top:10px">
          <strong>تم استخراج البيانات للمعاينة (لم تُحفظ بعد):</strong><br>
          <span>الاسم: ${esc(state.importPreview.extracted.clinicName || '—')}</span><br>
          <span>الوصف: ${esc(state.importPreview.extracted.tagline || '—')}</span><br>
          <span>الهواتف: <bdi dir="ltr">${esc((state.importPreview.extracted.phones || []).join(' · ') || '—')}</bdi></span><br>
          <span>البريد: <bdi dir="ltr">${esc((state.importPreview.extracted.emails || []).join(' · ') || '—')}</bdi></span><br>
          <span>خدمات مقترحة (${(state.importPreview.extracted.suggestedServices || []).length}): ${esc((state.importPreview.extracted.suggestedServices || []).slice(0, 6).join('، ') || '—')}</span>
        </div>` : ''}
      </div>
      <div class="panel-head"><h2>اختر التكوين</h2><small>يمكن تغييره قبل النشر</small></div>
      <div class="editor-body"><div class="template-grid" role="group" aria-label="قوالب الموقع">
        ${templates.map(template => `<button class="template-choice" type="button" data-template="${template.id}" aria-pressed="${draft.templateId === template.id}">
          <span class="template-art" aria-hidden="true"></span><strong>${template.title}</strong></button>`).join('')}
      </div></div>
    </section>`;
  }
  function colorValue(value, fallback) { return /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback; }
  function renderPages(page) {
    if (!page) {
      return `<section class="panel page-panel" ${state.activeView !== 'pages' ? 'hidden' : ''}>
        <div class="panel-head"><h2>صفحات الموقع</h2><button class="btn btn-primary btn-sm" data-action="add-page" type="button">إضافة صفحة</button></div>
        <div class="section-empty">أنشئ صفحة أولى، ثم أضف لها أقسامًا من الأنواع المعتمدة.</div>
      </section>`;
    }
    const pages = state.draft.pages || [];
    return `<section class="panel page-panel" ${state.activeView !== 'pages' ? 'hidden' : ''}>
      <div class="panel-head"><h2>صفحات الموقع</h2><button class="btn btn-primary btn-sm" data-action="add-page" type="button">إضافة صفحة</button></div>
      <div class="page-list">${pages.map(item => `<div class="page-row ${item.id === page.id ? 'active' : ''}">
        <button class="page-select" type="button" data-page="${esc(item.id)}"><strong>${esc(item.title || 'صفحة بلا عنوان')}</strong><small>/${esc(item.slug || '')}</small></button>
        <button class="icon-btn" type="button" aria-label="${item.slug === 'home' ? 'الصفحة الرئيسية مطلوبة' : 'حذف الصفحة'}" title="${item.slug === 'home' ? 'الصفحة الرئيسية مطلوبة' : 'حذف الصفحة'}" data-delete-page="${esc(item.id)}" ${item.slug === 'home' ? 'disabled' : ''}>×</button>
      </div>`).join('')}</div>
      <div class="editor-body page-editor">
        <div class="page-meta">
          <div class="field"><label>عنوان الصفحة</label><input class="input" data-edit="page.title" value="${esc(page.title || '')}"></div>
          <div class="field"><label>معرّف الصفحة</label><input class="input" dir="ltr" data-edit="page.slug" value="${esc(page.slug || '')}"></div>
          <label class="toggle-line"><input type="checkbox" data-edit="page.visible" ${page.visible !== false ? 'checked' : ''}> ظاهرة للزوار</label>
        </div>
      </div>
      <div class="section-toolbar"><strong>أقسام الصفحة</strong><span class="form-note">اسحب للترتيب أو استخدم أزرار التحريك</span></div>
      <div class="section-list" id="section-list">${(page.sections || []).map((section, index) => renderSection(section, index)).join('') || '<div class="section-empty">لا توجد أقسام بعد. أضف قسمًا مدعومًا لبناء الصفحة.</div>'}</div>
      <div class="section-add"><select class="select" id="new-section-type" aria-label="نوع القسم">
        ${Object.entries(labels).map(([id, title]) => `<option value="${id}">${title}</option>`).join('')}
      </select><button class="btn btn-light btn-sm" type="button" data-action="add-section">إضافة قسم</button></div>
    </section>`;
  }
  function renderSection(section, index) {
    const data = section.content && typeof section.content === 'object' ? section.content : { text: section.content || '' };
    const type = labels[section.type] ? section.type : 'richText';
    const listType = type === 'doctorList' ? 'doctors' : type === 'serviceList' ? 'services' : '';
    let fields = '';
    if (type === 'hero') {
      fields = textField('عنوان الواجهة', 'heading', data.heading || data.title) +
        textArea('نص تمهيدي', 'body', data.body || data.text) +
        textField('نص الزر الاختياري', 'buttonText', data.buttonText);
    } else if (type === 'richText') {
      fields = textField('عنوان القسم', 'title', data.title) + textArea('النص', 'text', data.text || data.body);
    } else if (listType) {
      const records = state.catalog && Array.isArray(state.catalog[listType]) ? state.catalog[listType] : [];
      const selected = new Set((section.sourceIds || []).map(String));
      fields = textField('عنوان القسم', 'title', data.title) +
        `<fieldset class="field"><legend>${listType === 'doctors' ? 'اختر من سجل الأطباء' : 'اختر من سجل الخدمات'}</legend>
          ${records.length ? records.map(record => `<label class="toggle-line"><input type="checkbox" data-source-id="${esc(record.id)}" ${selected.has(String(record.id)) ? 'checked' : ''}>
            ${esc(record.displayName || record.name || '')}</label>`).join('') : '<span class="form-note">لا توجد سجلات متاحة في الكتالوج الحالي.</span>'}</fieldset>`;
    } else if (type === 'contact') {
      fields = textField('عنوان القسم', 'title', data.title) +
        textArea('معلومات التواصل المتاحة', 'text', data.text || data.body) +
        textField('رقم التواصل', 'phone', data.phone) +
        textField('البريد الإلكتروني', 'email', data.email);
    } else if (type === 'booking') {
      const records = state.catalog || { doctors: [], services: [] };
      const selected = new Set((section.sourceIds || []).map(String));
      const sourceChoices = (items, label) => `<fieldset class="field"><legend>${label}</legend>
        ${items.length ? items.map(record => {
          const id = String(record.id);
          return `<label class="toggle-line"><input type="checkbox" data-source-id="${esc(id)}" ${selected.has(id) ? 'checked' : ''}>
            ${esc(record.displayName || record.name || '')}</label>`;
        }).join('') : '<span class="form-note">لا توجد سجلات منشورة للاختيار.</span>'}</fieldset>`;
      const facilities = Array.isArray(records.facilities) ? records.facilities : [];
      const branches = Array.isArray(records.branches) ? records.branches : [];
      const facilityId = String(data.facilityId || '');
      const facilityBranches = branches.filter(item => String(item.facilityId) === facilityId);
      const locationFields = `<label class="field"><span>المنشأة التي تستقبل طلبات الموقع</span>
        <select class="select" data-content="facilityId">
          <option value="">اختر منشأة</option>
          ${facilities.map(item => `<option value="${esc(item.id)}" ${String(item.id) === facilityId ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}
        </select></label>
        <label class="field"><span>الفرع</span><select class="select" data-content="branchId" ${facilityId ? '' : 'disabled'}>
          <option value="">اختيار الفرع عند طلب الموعد</option>
          ${facilityBranches.map(item => `<option value="${esc(item.id)}" ${String(item.id) === String(data.branchId || '') ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}
        </select><small class="form-note">اتركه دون اختيار لعرض الفروع النشطة للزائر.</small></label>`;
      fields = textField('عنوان القسم', 'title', data.title) +
        textArea('رسالة توضيحية', 'text', data.text || data.body) +
        locationFields +
        sourceChoices(records.services || [], 'الخدمات التي يقبل الموقع طلبها') +
        sourceChoices(records.doctors || [], 'الأطباء الذين يقبل الموقع طلبهم');
    } else {
      fields = textField('عنوان القسم', 'title', data.title) + textArea('ملاحظة الحجز', 'text', data.text || data.body);
    }
    return `<article class="section-card" data-section-id="${esc(section.id)}" draggable="true">
      <header class="section-head"><span class="drag-handle" role="button" tabindex="0" aria-label="اسحب أو استخدم Alt مع الأسهم لإعادة الترتيب" title="اسحب أو استخدم Alt مع الأسهم">⠿</span>
        <span class="section-type">${labels[type]}</span><div class="move-controls">
          <button class="icon-btn" type="button" data-move-section="${esc(section.id)}" data-direction="-1" aria-label="تحريك القسم لأعلى">↑</button>
          <button class="icon-btn" type="button" data-move-section="${esc(section.id)}" data-direction="1" aria-label="تحريك القسم لأسفل">↓</button>
          <button class="icon-btn danger" type="button" data-delete-section="${esc(section.id)}" aria-label="حذف القسم">×</button>
        </div>
      </header><div class="section-body">${fields}</div></article>`;
  }
  function textField(label, key, value) {
    return `<div class="field"><label>${label}</label><input class="input" data-content="${key}" value="${esc(value || '')}"></div>`;
  }
  function textArea(label, key, value) {
    return `<div class="field"><label>${label}</label><textarea class="textarea" data-content="${key}">${esc(value || '')}</textarea></div>`;
  }
  function renderHistory() {
    const error = state.historyError;
    const list = state.versions;
    return `<section class="panel history-panel" ${state.activeView !== 'history' ? 'hidden' : ''}>
      <div class="panel-head"><h2>سجل النسخ</h2><button class="btn btn-light btn-sm" type="button" data-action="history">تحديث</button></div>
      ${error ? `<div class="section-empty">${esc(error)}<br><button class="btn btn-light btn-sm" data-action="history" type="button">إعادة المحاولة</button></div>` : ''}
      ${!error && state.versionsLoaded && !list.length ? '<div class="section-empty">لا توجد إصدارات محفوظة حتى الآن. بعد النشر ستظهر النسخ هنا.</div>' : ''}
      <div class="history-list">${list.map(row => `<article class="history-item">
        <div><strong>الإصدار ${esc(row.version)} <span class="status-badge ${row.action === 'DRAFT_SAVED' ? 'draft' : ''}">${esc(historyAction(row.action, row.isPublished))}</span></strong>
          <small>${esc(row.actorId || '—')} · ${esc(formatDate(row.createdAt))}</small><div class="history-summary">${esc(row.restoredFromVersion ? `استعادة الإصدار ${row.restoredFromVersion}` : '')}</div></div>
         <button class="btn btn-subtle btn-sm" type="button" data-restore-version="${esc(row.version)}" data-published="${row.isPublished === true}" ${state.busy ? 'disabled' : ''}>${row.isPublished === true ? 'استعادة ونشر' : 'استعادة كمسودة'}</button>
      </article>`).join('')}</div>
    </section>`;
  }
  function renderBookingRequests() {
    const error = state.bookingRequestsError;
    const rows = state.bookingRequests;
    return `<section class="panel booking-requests-panel" ${state.activeView !== 'requests' ? 'hidden' : ''}>
      <div class="panel-head"><h2>طلبات الحجز من الموقع</h2>
        <button class="btn btn-light btn-sm" type="button" data-action="booking-requests">تحديث</button></div>
      <div class="editor-body">
        <div class="notice">هذه طلبات تواصل وليست مواعيد محجوزة. بعد التواصل مع المراجع، أنشئ الموعد المؤكد من صفحة <a href="/appointments/">المواعيد</a>.</div>
      </div>
      ${error ? `<div class="section-empty" role="alert">${esc(error)}</div>` : ''}
      ${!error && state.bookingRequestsLoaded && !rows.length ? '<div class="section-empty">لا توجد طلبات حجز نشطة من الموقع.</div>' : ''}
      ${!error && !state.bookingRequestsLoaded ? '<div class="section-empty" role="status">جارٍ تحميل الطلبات…</div>' : ''}
      <div class="booking-request-list">${rows.map(row => `<article class="booking-request-card">
        <h3>${esc(row.fullName)} <span class="status-badge">${esc(statusLabel(row.status))}</span></h3>${row.message ? `<p>${esc(row.message)}</p>` : ''}
        <p><bdi dir="ltr">${esc(row.phone)}</bdi></p>
        ${row.serviceName ? `<p>الخدمة: ${esc(row.serviceName)}</p>` : ''}
        ${row.doctorName ? `<p>الطبيب: ${esc(row.doctorName)}</p>` : ''}
        ${row.branchName ? `<p>الفرع المفضل: ${esc(row.branchName)}</p>` : ''}
        ${row.requestedDate && row.requestedLocalStart && row.requestedLocalEnd
          ? `<p>الوقت المفضل غير المؤكد: ${esc(row.requestedDate)} · ${esc(row.requestedLocalStart)}–${esc(row.requestedLocalEnd)} ${esc(row.requestedTimeZone || '')}</p>`
          : ''}
        <p>الموقع: <bdi dir="ltr">${esc(row.websiteSlug)}</bdi> · ${esc(formatDate(row.createdAt))}</p>
        <small>رقم الطلب: <bdi dir="ltr">${esc(row.reference)}</bdi></small>
        ${row.status !== 'CLOSED' ? `<div class="booking-request-actions">
          ${row.status === 'NEW' ? `<button class="btn btn-light btn-sm" type="button" data-request-id="${esc(row._id)}" data-request-status="CONTACTED">تم التواصل</button>` : ''}
          <button class="btn btn-subtle btn-sm" type="button" data-request-id="${esc(row._id)}" data-request-status="CLOSED">إغلاق الطلب</button>
        </div>` : ''}
      </article>`).join('')}</div>
    </section>`;
  }
  function formatDate(value) {
    if (!value) return 'وقت غير متاح';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }
  function historyAction(action, isPublished) {
    if (action === 'RESTORED') return isPublished ? 'استعادة ونشر' : 'استعادة إلى المسودة';
    return ({
      DRAFT_SAVED: 'حفظ مسودة',
      PUBLISHED: 'نشر'
    }[action] || 'إصدار محفوظ');
  }
  function publishedSiteLink() {
    const slug = state.data && state.data.publishedSlug;
    if (!slug) return '<small>لم يُنشر الموقع بعد. انشره للحصول على رابط يمكن مشاركته.</small>';
    const path = `/clinic-sites/?slug=${encodeURIComponent(slug)}`;
    return `<small>الموقع المنشور: <a class="public-path" href="${esc(path)}" target="_blank" rel="noopener">${esc(location.origin + path)}</a></small>`;
  }
  function renderPreview() {
    const page = currentPage();
    return `<section class="panel preview-panel" ${['history', 'requests'].includes(state.activeView) ? 'hidden' : ''}>
      <div class="panel-head"><h2>معاينة خاصة للمسودة</h2><small>لا تمثل النسخة المنشورة</small></div>
      <div class="preview-toolbar">${publishedSiteLink()}
        <div class="device-switch" role="group" aria-label="حجم المعاينة">
          <button type="button" data-device="desktop" class="${state.previewDevice === 'desktop' ? 'active' : ''}" aria-pressed="${state.previewDevice === 'desktop'}">حاسوب</button>
          <button type="button" data-device="phone" class="${state.previewDevice === 'phone' ? 'active' : ''}" aria-pressed="${state.previewDevice === 'phone'}">هاتف</button>
        </div>
      </div>
      <div class="preview-stage"><div class="preview-device ${state.previewDevice === 'phone' ? 'phone' : ''}" id="preview-device"></div></div>
      <div class="preview-note">هذه المعاينة محلية للمسودة. الموقع العام يعرض النسخة المنشورة فقط.</div>
    </section>`;
  }
  function updatePreview() {
    const target = document.getElementById('preview-device');
    if (target && renderer && state.draft) renderer.render(target, state.draft, state.catalog || {}, {
      pageSlug: currentPage() && currentPage().slug, privatePreview: true
    });
  }
  function renderEditor() {
    renderShell();
    updatePreview();
  }
  function setDirty() {
    state.dirty = JSON.stringify(state.draft) !== JSON.stringify(state.baseDraft);
    if (state.dirty) {
      state.draftCacheUnavailable = !draftCache ||
        !draftCache.write(state.workspace && state.workspace.tenantId, currentVersion(), state.draft);
    } else {
      state.draftCacheUnavailable = false;
      if (draftCache && state.workspace) draftCache.clear(state.workspace.tenantId);
    }
    const status = document.querySelector('.save-state');
    if (status) status.textContent = statusText();
    const save = document.querySelector('[data-action="save"]');
    if (save) save.disabled = state.busy || !state.dirty;
    updatePreview();
  }
  function checkpoint() {
    if (!state.draft) return;
    state.undoStack.push(clone(state.draft));
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack = [];
  }
  function travelHistory(from, to) {
    if (!from.length || !state.draft) return;
    to.push(clone(state.draft));
    state.draft = clone(from.pop());
    ensurePageActive();
    setDirty();
    renderEditor();
  }
  function ensurePageActive() {
    const pages = state.draft.pages || [];
    if (!pages.some(page => page.id === state.activePageId)) state.activePageId = pages[0] ? pages[0].id : null;
  }
  function newId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
      const random = Math.random() * 16 | 0;
      return (character === 'x' ? random : (random & 3 | 8)).toString(16);
    });
  }
  function slugify(value) {
    const slug = String(value || '').trim().toLowerCase().normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '').slice(0, 40).replace(/-+$/g, '');
    return slug || 'page';
  }
  function ensureDraft(input) {
    const original = input && typeof input === 'object' ? clone(input) : {};
    original.slug = typeof original.slug === 'string' ? original.slug : '';
    original.templateId = templates.some(item => item.id === original.templateId) ? original.templateId : templates[0].id;
    original.brand = Object.assign({ name: '', tagline: '', logoText: '', primaryColor: '#315d48', accentColor: '#8b6849', fontFamily: 'Tajawal' }, original.brand || {});
    if (!original.brand.logoUrl) delete original.brand.logoUrl;
    original.pages = Array.isArray(original.pages) ? original.pages : [];
    original.pages = original.pages.map(page => ({
      id: String(page.id || newId()), slug: String(page.slug || ''),
      title: String(page.title || ''), visible: page.visible !== false,
      sections: Array.isArray(page.sections) ? page.sections.filter(section => labels[section.type]).map(section => ({
        id: String(section.id || newId()), type: section.type,
        content: section.content && typeof section.content === 'object' ? section.content : { text: String(section.content || '') },
        sourceIds: Array.isArray(section.sourceIds) ? section.sourceIds : []
      })) : []
    }));
    return original;
  }
  function applyWebsiteData(data) {
    state.data = data && typeof data === 'object' ? data : {};
    const savedDraft = ensureDraft(state.data.draft);
    state.baseDraft = clone(savedDraft);
    state.draft = clone(savedDraft);
    state.dirty = false;
    state.recoveredLocalDraft = false;
    state.draftCacheUnavailable = false;
    state.undoStack = [];
    state.redoStack = [];
    ensurePageActive();
    state.conflict = false;
    const cached = draftCache && state.workspace
      ? draftCache.read(state.workspace.tenantId)
      : null;
    if (cached && JSON.stringify(ensureDraft(cached.draft)) !== JSON.stringify(savedDraft)) {
      state.draft = ensureDraft(cached.draft);
      state.dirty = true;
      state.recoveredLocalDraft = true;
      state.conflict = cached.expectedVersion !== currentVersion();
      ensurePageActive();
    } else if (cached && draftCache && state.workspace) {
      draftCache.clear(state.workspace.tenantId);
    }
  }
  function requireApi(methods) {
    if (!apiReady(methods)) throw new Error('موصل مواقع العيادات غير متاح بعد. أعد تحميل الصفحة بعد تحديث خدمة ثنارة.');
  }
  function denied() {
    return !state.workspace || !Array.isArray(state.workspace.permissionCodes) ||
      !state.workspace.permissionCodes.includes(permissionCode);
  }
  async function boot() {
    if (!api || typeof api.restoreSession !== 'function') {
      state.screen = 'error';
      showState('تعذّر تحميل خدمة الدخول', 'لم يتم العثور على موصل جلسة ثنارة في هذه الصفحة.', { retry: true });
      return;
    }
    state.screen = 'boot';
    try {
      const restored = await api.restoreSession();
      if (!restored) {
        state.screen = 'signin';
        showState('سجّل الدخول للمتابعة', 'يتطلب محرر موقع العيادة جلسة عمل مخوّلة.', { login: true });
        return;
      }
      await loadWorkspaces();
    } catch (_) {
      state.screen = 'boot-error';
      showState('تعذّر استعادة الجلسة', 'تحقق من الاتصال ثم أعد المحاولة.', { retry: true });
    }
  }
  async function loadWorkspaces() {
    renderLoading('جارٍ تحميل مساحات العمل…');
    try {
      requireApi(['listWorkspaces']);
      const response = await api.listWorkspaces();
      state.workspaces = itemsOf(response);
      if (!state.workspaces.length) {
        state.screen = 'no-workspaces';
        showState('لا توجد مساحة عمل', 'لم تتوفر مساحة عمل لهذا الحساب بعد.');
      } else if (state.workspaces.length === 1) {
        await chooseWorkspace(state.workspaces[0]);
      } else {
        state.screen = 'workspace-select';
        workspaceView();
      }
    } catch (error) {
      state.screen = 'workspaces-error';
      showState('تعذّر تحميل مساحات العمل', error.message || 'حاول مرة أخرى.', { retry: true });
    }
  }
  async function chooseWorkspace(workspace) {
    state.workspaceEpoch += 1;
    const epoch = state.workspaceEpoch;
    state.workspace = workspace;
    window.ThanarahWorkspaceNavigation?.setPermissions(
      workspace.permissionCodes,
      workspace.displayName || workspace.slug || '',
    );
    state.data = null;
    state.draft = null;
    if (denied()) {
      state.screen = 'access-denied';
      showState('لا تتوفر صلاحية إدارة المواقع', 'تحتاج هذه المساحة إلى الصلاحية tenant.websites.manage. لم تُحمّل بيانات الموقع.', { workspaces: state.workspaces.length > 1 });
      return;
    }
    state.screen = 'loading';
    renderLoading('جارٍ تحميل إعداد الموقع وكتالوج العيادة…');
    try {
      requireApi(['getClinicWebsite', 'getClinicWebsiteCatalog']);
      const [website, catalog] = await Promise.all([
        api.getClinicWebsite(workspace.tenantId),
        api.getClinicWebsiteCatalog(workspace.tenantId)
      ]);
      if (epoch !== state.workspaceEpoch) return;
      state.catalog = catalog || { doctors: [], services: [], facilities: [] };
      applyWebsiteData(website);
      state.screen = 'editor';
      state.activeView = 'setup';
      if (state.conflict) renderConflict();
      else renderEditor();
      if (state.recoveredLocalDraft) {
        notify(state.conflict
          ? 'استُعيدت مسودتك المحلية. تغيّر إصدار الخادم؛ راجع التعارض قبل الحفظ.'
          : 'استُعيدت تعديلات المسودة المحلية غير المحفوظة.');
      }
    } catch (error) {
      if (epoch !== state.workspaceEpoch) return;
      if (error.status === 401) {
        state.screen = 'signin';
        showState('انتهت جلسة الدخول', 'سجّل الدخول مجددًا للعودة إلى محرر الموقع.', { login: true });
      } else if (error.status === 403) {
        state.screen = 'access-denied';
        showState('لا تتوفر صلاحية إدارة المواقع', 'تأكد من صلاحيات مساحة العمل قبل متابعة تحرير الموقع.', { workspaces: state.workspaces.length > 1 });
      } else {
        state.screen = 'load-error';
        showState('تعذّر تحميل بيانات الموقع', error.message || 'حاول تحميل البيانات مرة أخرى.', { retry: true });
      }
    }
  }
  async function fetchWebsite() {
    return api.getClinicWebsite(state.workspace.tenantId);
  }
  async function saveDraft(options) {
    const opts = options || {};
    if (!state.dirty && !opts.force) return true;
    const draftSnapshot = clone(state.draft);
    const expectedVersion = opts.expectedVersion != null ? opts.expectedVersion : currentVersion();
    try {
      requireApi(['saveClinicWebsiteDraft']);
      state.busy = true;
      renderEditor();
      const result = await api.saveClinicWebsiteDraft(state.workspace.tenantId, {
        expectedVersion,
        draft: draftSnapshot
      });
      state.data = result && typeof result === 'object' ? Object.assign({}, state.data, result) : state.data;
      state.baseDraft = clone(result && result.draft ? ensureDraft(result.draft) : draftSnapshot);
      state.dirty = JSON.stringify(state.draft) !== JSON.stringify(state.baseDraft);
      state.conflict = false;
      state.busy = false;
      if (state.dirty) {
        state.draftCacheUnavailable = !draftCache ||
          !draftCache.write(state.workspace.tenantId, currentVersion(), state.draft);
      } else {
        state.draftCacheUnavailable = false;
        if (draftCache) draftCache.clear(state.workspace.tenantId);
      }
      renderEditor();
      notify('حُفظت المسودة.');
      return true;
    } catch (error) {
      state.busy = false;
      if (error.status === 409 || error.code && /CONFLICT/u.test(error.code)) {
        state.conflict = true;
        renderConflict();
      } else {
        renderEditor();
        notify(error.message || 'تعذّر حفظ المسودة.', true);
      }
      return false;
    }
  }
  function renderConflict() {
    renderEditor();
    const editor = document.querySelector('.main');
    if (!editor) return;
    const banner = document.createElement('div');
    banner.className = 'notice';
    banner.style.margin = '0 auto 15px';
    banner.style.maxWidth = '1240px';
    banner.setAttribute('role', 'alert');
    banner.setAttribute('aria-live', 'assertive');
    banner.textContent = 'تغيّرت نسخة الخادم بعد فتحها. تعديلاتك المحلية باقية في هذا المحرر فقط. «استبدال نسخة الخادم» سيحفظ مسودتك فوق أحدث تغييرات الخادم، و«تحميل نسخة الخادم» سيستبدل تعديلاتك المحلية. ';
    const retry = document.createElement('button');
    retry.className = 'btn btn-light btn-sm';
    retry.type = 'button';
    retry.dataset.action = 'conflict-retry';
    retry.textContent = 'استبدال نسخة الخادم بمسودتي';
    const reload = document.createElement('button');
    reload.className = 'btn btn-subtle btn-sm';
    reload.type = 'button';
    reload.dataset.action = 'conflict-reload';
    reload.textContent = 'تحميل نسخة الخادم والتخلّي عن التعديلات';
    banner.append(retry, reload);
    editor.insertBefore(banner, editor.firstChild);
  }
  async function retryConflict() {
    const unsaved = clone(state.draft);
    try {
      state.busy = true;
      const latest = await fetchWebsite();
      state.data = latest || {};
      const newVersion = Number(state.data.currentVersion != null ? state.data.currentVersion : 0);
      state.baseDraft = ensureDraft(state.data.draft);
      state.draft = unsaved;
      state.busy = false;
      await saveDraft({ force: true, expectedVersion: newVersion });
    } catch (error) {
      state.busy = false;
      renderConflict();
      notify(error.message || 'تعذّر تحديث رقم الإصدار.', true);
    }
  }
  async function reloadFromServer() {
    try {
      state.busy = true;
      renderLoading('جارٍ تحميل أحدث نسخة…');
      const [website, catalog] = await Promise.all([
        fetchWebsite(), api.getClinicWebsiteCatalog(state.workspace.tenantId)
      ]);
      if (draftCache) draftCache.clear(state.workspace.tenantId);
      state.catalog = catalog;
      applyWebsiteData(website);
      state.busy = false;
      state.screen = 'editor';
      renderEditor();
      notify('تم تحميل أحدث نسخة من الخادم.');
    } catch (error) {
      state.busy = false;
      renderConflict();
      notify(error.message || 'تعذّر إعادة التحميل.', true);
    }
  }
  async function loadHistory() {
    state.activeView = 'history';
    state.historyError = null;
    state.versionsLoaded = false;
    renderEditor();
    try {
      requireApi(['listClinicWebsiteVersions']);
      const response = await api.listClinicWebsiteVersions(state.workspace.tenantId);
      state.versions = itemsOf(response);
      state.versionsLoaded = true;
      renderEditor();
    } catch (error) {
      state.historyError = error.message || 'تعذّر تحميل سجل الإصدارات.';
      state.versionsLoaded = true;
      renderEditor();
    }
  }
  async function loadBookingRequests() {
    state.activeView = 'requests';
    state.bookingRequestsError = null;
    state.bookingRequestsLoaded = false;
    renderEditor();
    try {
      requireApi(['listClinicWebsiteBookingRequests']);
      const response = await api.listClinicWebsiteBookingRequests(state.workspace.tenantId);
      state.bookingRequests = itemsOf(response);
      state.bookingRequestsLoaded = true;
      renderEditor();
    } catch (error) {
      state.bookingRequestsError = error.message || 'تعذّر تحميل طلبات الموقع.';
      state.bookingRequestsLoaded = true;
      renderEditor();
    }
  }
  async function changeBookingRequestStatus(requestId, status) {
    try {
      state.busy = true;
      renderEditor();
      requireApi(['updateClinicWebsiteBookingRequest']);
      await api.updateClinicWebsiteBookingRequest(state.workspace.tenantId, requestId, status);
      state.busy = false;
      notify(status === 'CONTACTED' ? 'سُجل التواصل مع صاحب الطلب.' : 'أُغلق الطلب.');
      await loadBookingRequests();
    } catch (error) {
      state.busy = false;
      state.bookingRequestsError = error.message || 'تعذّر تحديث الطلب.';
      state.bookingRequestsLoaded = true;
      renderEditor();
    }
  }
  function ask(title, message, confirmLabel) {
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'overlay';
      overlay.innerHTML = `<section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <h2 id="dialog-title">${esc(title)}</h2><p>${esc(message)}</p><div class="dialog-actions">
          <button class="btn btn-light" type="button" data-dialog-cancel>إلغاء</button>
          <button class="btn btn-primary" type="button" data-dialog-confirm>${esc(confirmLabel || 'تأكيد')}</button>
        </div></section>`;
      const finish = value => { overlay.remove(); resolve(value); };
      overlay.querySelector('[data-dialog-cancel]').addEventListener('click', () => finish(false));
      overlay.querySelector('[data-dialog-confirm]').addEventListener('click', () => finish(true));
      overlay.addEventListener('click', event => { if (event.target === overlay) finish(false); });
      document.body.append(overlay);
      overlay.querySelector('[data-dialog-cancel]').focus();
    });
  }
  async function publish() {
    const accepted = await ask('نشر نسخة الموقع؟', 'سيصبح محتوى المسودة الحالية هو المحتوى المعروض على الرابط العام. يمكنك مراجعة النسخة الخاصة قبل المتابعة.', 'متابعة');
    if (!accepted) return;
    if (state.dirty && !(await saveDraft())) return;
    try {
      requireApi(['publishClinicWebsite']);
      state.busy = true;
      renderEditor();
      const result = await api.publishClinicWebsite(state.workspace.tenantId, currentVersion());
      state.data = result && typeof result === 'object' ? Object.assign({}, state.data, result) : state.data;
      state.busy = false;
      renderEditor();
       notify('تم نشر النسخة الحالية.');
      await loadHistory();
    } catch (error) {
      state.busy = false;
      if (error.status === 409) {
        state.conflict = true;
        renderConflict();
      } else {
        renderEditor();
        notify(error.message || 'تعذّر نشر الموقع.', true);
      }
    }
  }
  async function restoreVersion(version, isPublished) {
    const warning = state.dirty ? 'ستُستبدل أيضًا تعديلاتك غير المحفوظة. ' : '';
    const message = isPublished
      ? `${warning}سيُستعاد الإصدار ${version} إلى الموقع العام مباشرة، وسيُسجّل ذلك كإصدار جديد.`
      : `${warning}سيُنشأ محتوى المسودة من الإصدار ${version}. لا تتغير النسخة العامة.`;
    const accepted = await ask('استعادة إصدار؟', message, isPublished ? 'استعادة ونشر' : 'استعادة كمسودة');
    if (!accepted) return;
    try {
      requireApi(['restoreClinicWebsiteVersion']);
      state.busy = true;
      renderEditor();
      const result = await api.restoreClinicWebsiteVersion(state.workspace.tenantId, version, currentVersion());
      if (result && typeof result === 'object') {
        state.data = Object.assign({}, state.data, result);
        if (result.draft) state.draft = ensureDraft(result.draft);
        else if (result.pages) state.draft = ensureDraft(result);
      } else {
        const latest = await fetchWebsite();
        state.data = latest || {};
        state.draft = ensureDraft(state.data.draft);
      }
      state.baseDraft = clone(state.draft);
      state.dirty = false;
      state.conflict = false;
      state.recoveredLocalDraft = false;
      state.draftCacheUnavailable = false;
      if (draftCache) draftCache.clear(state.workspace.tenantId);
      state.busy = false;
      ensurePageActive();
      renderEditor();
       notify(isPublished ? 'تمت استعادة الإصدار ونشره.' : 'تمت استعادة الإصدار إلى المسودة.');
      await loadHistory();
    } catch (error) {
      state.busy = false;
      if (error.status === 409) {
        state.conflict = true;
        renderConflict();
      } else {
        renderEditor();
        notify(error.message || 'تعذّرت استعادة الإصدار.', true);
      }
    }
  }
  function addPage() {
    const title = window.prompt('عنوان الصفحة الجديدة');
    if (!title || !title.trim()) return;
    const baseSlug = slugify(title);
    const existing = new Set((state.draft.pages || []).map(page => page.slug));
    let slug = baseSlug, suffix = 2;
    while (existing.has(slug)) slug = `${baseSlug}-${suffix++}`;
    checkpoint();
    const page = { id: newId(), slug, title: title.trim(), visible: true, sections: [] };
    state.draft.pages.push(page);
    state.activePageId = page.id;
    state.activeView = 'pages';
    setDirty();
    renderEditor();
  }
  function moveSection(sectionId, offset) {
    const page = currentPage();
    if (!page) return;
    const from = page.sections.findIndex(section => section.id === sectionId);
    const to = Math.max(0, Math.min(page.sections.length - 1, from + offset));
    if (from < 0 || to === from) return;
    checkpoint();
    const [section] = page.sections.splice(from, 1);
    page.sections.splice(to, 0, section);
    setDirty();
    renderEditor();
    const handle = document.querySelector(`[data-section-id="${CSS.escape(sectionId)}"] .drag-handle`);
    if (handle) handle.focus();
  }
  function reorderSection(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const page = currentPage();
    if (!page) return;
    const from = page.sections.findIndex(section => section.id === sourceId);
    const to = page.sections.findIndex(section => section.id === targetId);
    if (from < 0 || to < 0) return;
    checkpoint();
    const [section] = page.sections.splice(from, 1);
    page.sections.splice(to, 0, section);
    setDirty();
    renderEditor();
  }
  function bindDragHandles() {
    document.querySelectorAll('.drag-handle').forEach(handle => {
      handle.addEventListener('pointerdown', pointerStart);
      handle.addEventListener('keydown', event => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const card = event.target.closest('[data-section-id]');
        moveSection(card && card.dataset.sectionId, event.key === 'ArrowUp' ? -1 : 1);
      });
    });
  }
  function pointerStart(event) {
    const card = event.currentTarget.closest('[data-section-id]');
    if (!card || event.button !== 0) return;
    const id = card.dataset.sectionId;
    let moved = false;
    const startY = event.clientY;
    const move = pointerEvent => {
      if (Math.abs(pointerEvent.clientY - startY) > 5) {
        moved = true;
        const target = document.elementFromPoint(pointerEvent.clientX, pointerEvent.clientY)?.closest('[data-section-id]');
        document.querySelectorAll('.section-card').forEach(node => node.classList.toggle('drop-target', node === target && node.dataset.sectionId !== id));
      }
    };
    const end = pointerEvent => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      document.querySelectorAll('.drop-target').forEach(node => node.classList.remove('drop-target'));
      if (moved) {
        const target = document.elementFromPoint(pointerEvent.clientX, pointerEvent.clientY)?.closest('[data-section-id]');
        if (target) reorderSection(id, target.dataset.sectionId);
      }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  }

  app.addEventListener('click', async event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.workspace != null) {
      const selected = state.workspaces[Number(target.dataset.workspace)];
      if (selected) await chooseWorkspace(selected);
      return;
    }
    if (target.dataset.action === 'preview-site-import') {
      const urlInput = document.getElementById('import-site-url');
      const consentInput = document.getElementById('import-site-consent');
      state.importUrl = String(urlInput?.value || '').trim();
      state.importConsent = Boolean(consentInput?.checked);
      if (!state.importUrl) {
        state.importError = 'أدخل رابط الموقع العام أولًا.';
        renderEditor();
        return;
      }
      if (!state.importConsent) {
        state.importError = 'يجب تأكيد إقرار الملكية أو التخويل قبل سحب البيانات.';
        renderEditor();
        return;
      }
      state.importBusy = true;
      state.importError = '';
      state.importPreview = null;
      renderEditor();
      try {
        state.importPreview = await api.previewWebsiteMigration(
          state.workspace.tenantId,
          state.importUrl,
          true,
        );
      } catch (error) {
        state.importError = error?.message || 'تعذّر سحب بيانات الموقع.';
      } finally {
        state.importBusy = false;
        renderEditor();
      }
      return;
    }
    if (target.dataset.action === 'apply-site-import' && state.importPreview?.extracted && state.draft) {
      const ex = state.importPreview.extracted;
      checkpoint();
      if (ex.clinicName) {
        state.draft.brand.name = ex.clinicName;
        if (!state.draft.brand.logoText) state.draft.brand.logoText = ex.clinicName;
      }
      if (ex.tagline) state.draft.brand.tagline = ex.tagline;
      const firstPage = Array.isArray(state.draft.pages) ? state.draft.pages[0] : null;
      if (firstPage && Array.isArray(firstPage.sections)) {
        const hero = firstPage.sections.find(s => s.type === 'hero');
        if (hero && hero.content) {
          if (ex.heroHeadline) hero.content.headline = ex.heroHeadline;
          if (ex.aboutText) hero.content.subheadline = ex.aboutText;
        }
        const contact = firstPage.sections.find(s => s.type === 'contact');
        if (contact && contact.content) {
          if (ex.phones?.[0]) contact.content.phone = ex.phones[0];
          if (ex.emails?.[0]) contact.content.email = ex.emails[0];
        }
      }
      setDirty();
      renderEditor();
      return;
    }
    if (target.dataset.view) {
      state.activeView = target.dataset.view;
      if (state.activeView === 'history') await loadHistory();
      else if (state.activeView === 'requests') await loadBookingRequests();
      else renderEditor();
      return;
    }
    if (target.dataset.requestId && target.dataset.requestStatus) {
      await changeBookingRequestStatus(target.dataset.requestId, target.dataset.requestStatus);
      return;
    }
    if (target.dataset.page) {
      state.activePageId = target.dataset.page;
      renderEditor();
      return;
    }
    if (target.dataset.template) {
      checkpoint();
      state.draft.templateId = target.dataset.template;
      setDirty();
      renderEditor();
      return;
    }
    if (target.dataset.device) {
      state.previewDevice = target.dataset.device;
      renderEditor();
      return;
    }
    if (target.dataset.moveSection) {
      moveSection(target.dataset.moveSection, Number(target.dataset.direction));
      return;
    }
    if (target.dataset.deleteSection) {
      if (await ask('حذف القسم؟', 'سيُحذف هذا القسم من المسودة. يمكنك حفظ التغيير بعد ذلك.', 'حذف القسم')) {
        checkpoint();
        const page = currentPage();
        page.sections = page.sections.filter(section => section.id !== target.dataset.deleteSection);
        setDirty();
        renderEditor();
      }
      return;
    }
    if (target.dataset.deletePage) {
      const pageToDelete = (state.draft.pages || []).find(page => page.id === target.dataset.deletePage);
      if (!pageToDelete || pageToDelete.slug === 'home' || state.draft.pages.length <= 1) {
        notify('يجب الاحتفاظ بالصفحة الرئيسية.');
        return;
      }
      if (await ask('حذف الصفحة؟', 'سيُحذف محتوى الصفحة من المسودة. لا يمكن التراجع بعد حفظ التغيير.', 'حذف الصفحة')) {
        checkpoint();
        state.draft.pages = state.draft.pages.filter(page => page.id !== target.dataset.deletePage);
        ensurePageActive();
        setDirty();
        renderEditor();
      }
      return;
    }
    if (target.dataset.restoreVersion) {
      await restoreVersion(target.dataset.restoreVersion, target.dataset.published === 'true');
      return;
    }
    switch (target.dataset.action) {
      case 'save': await saveDraft(); break;
      case 'publish': await publish(); break;
      case 'history': await loadHistory(); break;
      case 'booking-requests': await loadBookingRequests(); break;
      case 'retry': await boot(); break;
      case 'workspace-list': state.screen = 'workspace-select'; workspaceView(); break;
      case 'undo': travelHistory(state.undoStack, state.redoStack); break;
      case 'redo': travelHistory(state.redoStack, state.undoStack); break;
      case 'add-page': addPage(); break;
      case 'add-section': {
        const page = currentPage();
        const type = document.getElementById('new-section-type').value;
        if (!page || !labels[type]) break;
        const content = type === 'hero' ? { heading: '', body: '', buttonText: '' } :
          type === 'richText' ? { title: '', text: '' } :
            ['doctorList', 'serviceList'].includes(type) ? { title: '' } :
              type === 'booking' ? { title: 'طلب حجز', text: '' } : { title: '', text: '' };
        checkpoint();
        page.sections.push({ id: newId(), type, content, sourceIds: [] });
        setDirty();
        renderEditor();
        break;
      }
      case 'conflict-retry': await retryConflict(); break;
      case 'conflict-reload': await reloadFromServer(); break;
    }
  });
  app.addEventListener('input', event => {
    const target = event.target;
    if (target.matches('[data-edit]')) {
      checkpoint();
      const key = target.dataset.edit;
      if (key === 'slug') state.draft.slug = target.value;
      else if (key.startsWith('brand.')) state.draft.brand[key.slice(6)] = target.value;
      else if (key === 'page.title' || key === 'page.slug') {
        const page = currentPage();
        if (page) page[key.slice(5)] = target.value;
      }
      setDirty();
    } else if (target.matches('[data-content]')) {
      const section = target.closest('[data-section-id]');
      const page = currentPage();
      const record = page && section && page.sections.find(item => item.id === section.dataset.sectionId);
      if (record) {
        checkpoint();
        if (!record.content || typeof record.content !== 'object') record.content = {};
        record.content[target.dataset.content] = target.value;
        setDirty();
      }
    }
  });
  app.addEventListener('change', event => {
    const target = event.target;
    if (target.matches('[data-content="facilityId"], [data-content="branchId"]')) {
      const card = target.closest('[data-section-id]');
      const page = currentPage();
      const section = page && card && page.sections.find(item => item.id === card.dataset.sectionId);
      if (section) {
        checkpoint();
        if (!section.content || typeof section.content !== 'object') section.content = {};
        if (target.dataset.content === 'facilityId') {
          section.content.facilityId = target.value || undefined;
          section.content.branchId = undefined;
        } else {
          section.content.branchId = target.value || undefined;
        }
        setDirty();
        renderEditor();
      }
    }
    if (target.matches('[data-edit="page.visible"]')) {
      checkpoint();
      const page = currentPage();
      if (page) page.visible = target.checked;
      setDirty();
      updatePreview();
    }
    if (target.matches('[data-source-id]')) {
      const card = target.closest('[data-section-id]');
      const page = currentPage();
      const section = page && card && page.sections.find(item => item.id === card.dataset.sectionId);
      if (section) {
        checkpoint();
        const values = new Set((section.sourceIds || []).map(String));
        if (target.checked) values.add(String(target.dataset.sourceId));
        else values.delete(String(target.dataset.sourceId));
        section.sourceIds = Array.from(values);
        setDirty();
      }
    }
    if (target.matches('[data-edit]') && target.type === 'color') {
      const key = target.dataset.edit.slice(6);
      state.draft.brand[key] = target.value;
      setDirty();
    }
  });
  app.addEventListener('dragstart', event => {
    const card = event.target.closest('[data-section-id]');
    if (!card) return;
    state.draggedSectionId = card.dataset.sectionId;
    card.classList.add('dragging');
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  });
  app.addEventListener('dragend', event => {
    event.target.closest('[data-section-id]')?.classList.remove('dragging');
    state.draggedSectionId = null;
    document.querySelectorAll('.drop-target').forEach(node => node.classList.remove('drop-target'));
  });
  app.addEventListener('dragover', event => {
    const target = event.target.closest('[data-section-id]');
    if (!target || !state.draggedSectionId) return;
    event.preventDefault();
    target.classList.add('drop-target');
  });
  app.addEventListener('dragleave', event => event.target.closest('[data-section-id]')?.classList.remove('drop-target'));
  app.addEventListener('drop', event => {
    const target = event.target.closest('[data-section-id]');
    if (!target) return;
    event.preventDefault();
    target.classList.remove('drop-target');
    reorderSection(state.draggedSectionId, target.dataset.sectionId);
  });
  window.addEventListener('thanarah:authenticated', event => {
    if (event.detail && event.detail.audience === 'staff') void boot();
  });
  window.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey)) return;
    if (event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key.toLowerCase() === 'y') {
      event.preventDefault();
      travelHistory(state.redoStack, state.undoStack);
      return;
    }
    if (event.key.toLowerCase() !== 'z') return;
    event.preventDefault();
    travelHistory(
      event.shiftKey ? state.redoStack : state.undoStack,
      event.shiftKey ? state.undoStack : state.redoStack
    );
  });
  window.addEventListener('thanarah:auth-changed', event => {
    if (event.detail && event.detail.authenticated === false) {
      state.workspace = null;
      state.screen = 'signin';
      showState('انتهت جلسة الدخول', 'سجّل الدخول مجددًا لمتابعة إدارة الموقع.', { login: true });
    }
  });
  void boot();
})();
