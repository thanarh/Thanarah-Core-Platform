(function startPlatformSetup() {
  'use strict';

  const api = window.ThanarahApi;
  window.addEventListener('thanarah:authenticated', event => {
    if (event.detail.audience === 'staff') void bootstrap();
  });
  const app = document.getElementById('app');
  const PAGE_SIZE = 100;
  const state = {
    screen: 'boot',
    page: 'overview',
    tenants: [],
    subscriptions: [],
    tenantsLoaded: false,
    subscriptionsLoaded: false,
    selectedId: '',
    memberships: [],
    permissions: [],
    storage: null,
    storageLoading: false,
    membershipsLoading: false,
    storageSaving: false,
    storageError: '',
    loading: false,
    saving: false,
    error: '',
    success: '',
    catalogRecord: null,
    catalogLoaded: false,
    catalogLoading: false,
    catalogSaving: false,
    catalogError: '',
    catalogSuccess: '',
    catalogOperation: null,
    routeLoading: false,
    routeRequest: 0,
    detailsLoadedFor: '',
  };
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/gu,
      (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[character],
    );
  const selectedTenant = () => state.tenants.find((tenant) => tenant.id === state.selectedId);
  const hasPermission = (permission) => state.permissions.includes(permission);
  const permissionLabel = (permission) =>
    window.PlatformPermissionLabels?.[permission] || permission;
  const tenantStatus = (status) =>
    ({ ACTIVE: 'نشطة', SUSPENDED: 'موقوفة مؤقتًا', DEACTIVATED: 'غير نشطة' })[status] || status;
  const membershipStatus = (status) =>
    ({ INVITED: 'بانتظار التفعيل', ACTIVE: 'نشطة', SUSPENDED: 'موقوفة', REMOVED: 'أزيلت' })[
      status
    ] || status;
  const subscriptionStatus = (status) =>
    ({
      ACTIVE: 'نشط فعليًا',
      SCHEDULED: 'مجدول',
      SUSPENDED: 'موقوفة',
      CANCELLED: 'ملغاة',
      EXPIRED: 'منتهية',
    })[status] || status || 'غير متاح';

  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('input', onInput);
  window.addEventListener('hashchange', onRouteChange);
  window.addEventListener('thanarah:locale-changed', () => {
    if (state.screen === 'workspace') render();
  });
  void bootstrap();

  async function bootstrap() {
    try {
      if (!api || !(await api.restoreSession())) return renderSignIn();
      await loadTenants();
      await activateCurrentPage();
    } catch (error) {
      state.screen = 'error';
      state.error = message(error);
      render();
    }
  }

  function message(error) {
    if (error?.status === 401) return 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.';
    if (error?.status === 403) return 'لا تملك صلاحية تنفيذ هذا الإجراء على المنصة.';
    return error?.message || 'تعذّر إكمال الطلب. حاول مرة أخرى.';
  }

  function signInMessage(error) {
    if (error?.status === 401) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    return message(error);
  }

  function newCatalogOperationId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.map((value) => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function renderSignIn(error = '', email = '') {
    state.screen = 'signin';
    document.body?.classList?.add('platform-signin-active');
    app.innerHTML = `<section class="workspace-screen"><form class="workspace-card" data-form="platform-login"><div class="auth-brand"><img src="/assets/logo-transparent.png" alt=""><div><strong>ثناره</strong><span>THANARAH · PLATFORM</span></div></div><span class="eyebrow">إدارة المنصة</span><h1>تسجيل الدخول</h1><label class="field"><span>البريد الإلكتروني</span><input name="email" type="email" autocomplete="username" value="${esc(email)}" ${state.saving ? 'disabled' : ''} required></label><label class="field"><span>كلمة المرور</span><div class="platform-password-field"><input name="password" type="password" autocomplete="current-password" ${state.saving ? 'disabled' : ''} required><button type="button" data-action="toggle-password" aria-label="إظهار كلمة المرور" aria-pressed="false">إظهار</button></div></label>${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : ''}<button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ الدخول…' : 'دخول'}</button></form></section>`;
  }

  async function loadTenants() {
    state.loading = true;
    state.error = '';
    state.screen = 'workspace';
    state.permissions = [];
    state.catalogRecord = null;
    state.catalogLoaded = false;
    state.catalogError = '';
    state.memberships = [];
    state.membershipsLoading = false;
    state.detailsLoadedFor = '';
    state.storage = null;
    state.storageLoading = false;
    render();
    try {
      const access = await api.getCurrentPlatformPermissions();
      state.permissions = Array.isArray(access.permissionCodes) ? access.permissionCodes : [];
      const [result, subscriptionResult] = await Promise.all([
        hasPermission('platform.read')
          ? api.listPlatformTenants({ limit: PAGE_SIZE, offset: 0 })
          : Promise.resolve({ items: [] }),
        hasPermission('subscriptions.read') && typeof api.listPlatformSubscriptions === 'function'
          ? api.listPlatformSubscriptions({ limit: PAGE_SIZE, offset: 0 })
          : Promise.resolve({ items: [] }),
      ]);
      state.tenants = result.items || [];
      state.subscriptions = subscriptionResult.items || [];
      state.tenantsLoaded = true;
      state.subscriptionsLoaded = true;
      if (!state.tenants.some((tenant) => tenant.id === state.selectedId)) {
        state.selectedId = state.tenants[0]?.id || '';
      }
      if (!state.selectedId) {
        state.memberships = [];
        state.storage = null;
      }
      state.loading = false;
      render();
    } catch (error) {
      state.tenants = [];
      state.memberships = [];
      state.storage = null;
      state.error = message(error);
      state.screen = error?.status === 401 ? 'signin' : error?.status === 403 ? 'denied' : 'workspace';
    } finally {
      state.loading = false;
      render();
    }
  }

  async function loadMemberships() {
    const tenantId = state.selectedId;
    if (!tenantId) return;
    state.membershipsLoading = true;
    try {
      const result = await api.listPlatformTenantMemberships(tenantId, {
        limit: PAGE_SIZE,
        offset: 0,
      });
      if (state.selectedId === tenantId) state.memberships = result.items || [];
    } catch (error) {
      if (state.selectedId === tenantId) {
        state.memberships = [];
        state.error = message(error);
      }
    } finally {
      if (state.selectedId === tenantId) state.membershipsLoading = false;
    }
  }

  async function loadTenantStorage(tenantId) {
    state.storageLoading = true;
    state.storageError = '';
    try {
      const result = await api.getPlatformTenantStorage(tenantId);
      if (state.selectedId === tenantId) state.storage = result;
    } catch (error) {
      if (state.selectedId === tenantId) {
        state.storage = null;
        state.storageError = message(error);
      }
    } finally {
      if (state.selectedId === tenantId) state.storageLoading = false;
    }
  }

  async function loadCustomerCatalog() {
    if (!hasPermission('platform.manage')) return;
    state.catalogLoading = true;
    state.catalogError = '';
    try {
      state.catalogRecord = await api.getPlatformCustomerCatalog();
    } catch (error) {
      state.catalogRecord = null;
      state.catalogError = message(error);
    } finally {
      state.catalogLoading = false;
      state.catalogLoaded = true;
    }
  }

  function routeFromHash() {
    const parts = window.location.hash.replace(/^#\/?/u, '').split('/').filter(Boolean);
    if (parts[0] === 'clinics' && parts[1]) {
      try {
        return { page: 'clinic-detail', tenantId: decodeURIComponent(parts[1]) };
      } catch {
        return { page: 'overview', tenantId: '' };
      }
    }
    const allowed = new Set(['overview', 'clinics', 'subscriptions', 'catalog', 'permissions']);
    return { page: allowed.has(parts[0]) ? parts[0] : 'overview', tenantId: '' };
  }

  function routeHash(page, tenantId = '') {
    if (page === 'clinic-detail' && tenantId) return `#/clinics/${encodeURIComponent(tenantId)}`;
    return `#/${page}`;
  }

  function onRouteChange() {
    if (state.screen === 'workspace') void activateCurrentPage();
  }

  async function activateCurrentPage() {
    if (state.screen !== 'workspace') return;
    const route = routeFromHash();
    const requiredPermission = {
      clinics: 'platform.read',
      'clinic-detail': 'platform.read',
      subscriptions: 'subscriptions.read',
      catalog: 'platform.manage',
    }[route.page];
    if (requiredPermission && !hasPermission(requiredPermission)) {
      state.page = 'overview';
      state.routeLoading = false;
      state.error = 'لا تملك صلاحية فتح هذه الصفحة.';
      render();
      return;
    }
    if (
      route.page === 'clinic-detail' &&
      route.tenantId &&
      !state.tenants.some((tenant) => tenant.id === route.tenantId)
    ) {
      state.page = 'clinics';
      state.routeLoading = false;
      state.error = 'العيادة غير موجودة ضمن القائمة الحالية.';
      render();
      return;
    }

    state.page = route.page;
    if (route.tenantId) state.selectedId = route.tenantId;
    const requestId = ++state.routeRequest;
    state.routeLoading = false;
    state.error = '';

    if (route.page === 'clinic-detail' && !state.selectedId) {
      state.selectedId = state.tenants[0]?.id || '';
    }

    const needsMemberships =
      route.page === 'clinic-detail' &&
      state.selectedId &&
      state.detailsLoadedFor !== state.selectedId;
    const needsCatalog = route.page === 'catalog' && !state.catalogLoaded;
    if (needsMemberships || needsCatalog) {
      state.routeLoading = true;
      render();
    } else {
      render();
    }

    try {
      if (needsMemberships) {
        const tenantId = state.selectedId;
        state.membershipsLoading = true;
        state.storageLoading = true;
        await Promise.all([loadMemberships(), loadTenantStorage(tenantId)]);
        if (state.selectedId === tenantId) state.detailsLoadedFor = tenantId;
      }
      if (needsCatalog) await loadCustomerCatalog();
    } catch (error) {
      state.error = message(error);
    } finally {
      if (requestId === state.routeRequest) {
        state.routeLoading = false;
        render();
      }
    }
  }

  function render() {
    if (state.screen === 'signin') return;
    document.body?.classList?.remove('platform-signin-active');
    if (state.screen === 'workspace') return renderWorkspace();
    if (state.screen === 'error') {
      app.innerHTML = `<section class="workspace-screen"><div class="workspace-card"><h1>تعذّر فتح إدارة المنصة</h1><p role="alert">${esc(state.error)}</p><button class="btn btn-secondary" data-action="retry" type="button">إعادة المحاولة</button></div></section>`;
      return;
    }
    if (state.screen === 'denied') {
      app.innerHTML = `<section class="workspace-screen"><div class="workspace-card"><h1>الوصول محدود</h1><p role="alert">لا تملك صلاحية قراءة بيانات المنصة.</p><button class="btn btn-secondary" data-action="logout" type="button">خروج</button></div></section>`;
      return;
    }
    const tenant = selectedTenant();
     app.innerHTML = `<div class="app-frame"><aside class="sidebar"><a class="brand" href="/"><img src="/assets/logo-transparent.png" alt=""><span class="brand-copy"><strong>ثناره</strong><small>THANARAH</small></span></a><div class="side-kicker">إدارة المنصة</div><nav class="side-nav"><div class="nav-item active" aria-current="page">العيادات والعملاء</div>${hasPermission('subscriptions.read') ? '<a class="nav-item" href="/platform-saas/#subscriptions">الاشتراكات النشطة</a>' : ''}</nav><div class="side-bottom"><div class="scope-note"><span class="scope-dot"></span>إدارة مركزية<span class="workspace-name">العيادات</span></div><div class="side-actions"><button type="button" data-action="logout">خروج</button></div></div></aside><section class="main-area"><header class="topbar"><div class="breadcrumbs"><span>إدارة المنصة</span><span aria-hidden="true"> / </span><strong>دليل العيادات</strong></div><button class="platform-signout" type="button" data-action="logout">خروج</button></header><div class="page-content"><div class="platform-page"><div class="platform-head"><div><span class="eyebrow">إدارة مركزية</span><h1>دليل العيادات</h1><p>دليل العيادات، حالة الاشتراك الفعلية، والصلاحيات الممنوحة لهذا الحساب.</p></div></div>${state.error ? `<div class="platform-alert error" role="alert">${esc(state.error)}</div>` : ''}${state.success ? `<div class="platform-success" role="status">${esc(state.success)}</div>` : ''}<section class="operator-overview">${hasPermission('platform.read') ? `<div class="overview-stat"><span>العيادات المحمّلة</span><strong>${state.tenants.length}</strong><small>حتى ١٠٠ سجل في هذه الصفحة</small></div>` : ''}${hasPermission('subscriptions.read') ? `<div class="overview-stat"><span>اشتراكات فعالة</span><strong>${state.subscriptions.filter((item) => item.effectiveStatus === 'ACTIVE').length}</strong><small>حسب الحالة الفعلية للخادم</small></div>` : ''}<div class="overview-permissions"><div><span class="overview-label">صلاحيات هذا الحساب</span><strong>${state.permissions.length} رمزًا ممنوحًا</strong></div>${state.permissions.length ? `<div class="permission-codes">${state.permissions.map((permission) => `<code dir="ltr">${esc(permission)}</code>`).join('')}</div>` : '<p class="platform-muted">لا توجد صلاحيات منصة ممنوحة.</p>'}</div></section><div class="platform-grid"><section class="platform-card"><div class="platform-card-head"><div><h2>إنشاء مؤسسة</h2><p class="platform-muted">ستبدأ المؤسسة بحالة نشطة.</p></div></div><form class="platform-form" data-form="tenant"><label class="field"><span>المعرّف المختصر *</span><input name="slug" maxlength="64" required dir="ltr" autocomplete="off" placeholder="clinic-name"></label><label class="field"><span>الاسم القانوني *</span><input name="legalName" maxlength="191" required></label><label class="field"><span>الاسم الظاهر</span><input name="displayName" maxlength="191"></label><button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ الحفظ…' : 'إنشاء المؤسسة'}</button></form></section><section class="platform-card"><div class="platform-card-head"><div><h2>دليل العيادات</h2><p class="platform-muted">${state.tenants.length} عيادة محمّلة</p></div><button class="btn btn-secondary" type="button" data-action="refresh">تحديث</button></div><label class="tenant-search"><span>بحث باسم العيادة أو الاسم القانوني</span><input type="search" data-tenant-search placeholder="اكتب اسم العيادة" autocomplete="off"></label>${state.loading ? '<div class="platform-empty" aria-busy="true">جارٍ تحميل العيادات…</div>' : state.tenants.length ? `<div class="platform-list">${state.tenants.map(renderTenant).join('')}</div><div class="platform-empty search-empty" hidden>لا توجد عيادة مطابقة لعبارة البحث.</div>` : '<div class="platform-empty">لا توجد عيادات لعرضها.</div>'}</section></div>${hasPermission('subscriptions.read') ? renderSubscriptionSnapshot() : ''}${tenant ? renderMemberships(tenant) : ''}<p class="platform-muted">تُطبق صلاحيات المنصة والتحقق من كل تغيير على الخادم. إضافة العضوية تتطلب معرّف حساب منصة موجودًا؛ لا تنشئ هذه الصفحة حسابات أو ترسل دعوات بريدية.</p></div></div></section></div>`;
    if (hasPermission('platform.manage') && typeof app.querySelector === 'function') {
      app
        .querySelector('.side-nav')
        ?.insertAdjacentHTML('beforeend', '<a class="nav-item" href="#customer-catalog">استقبال الطلبات</a>');
      app
        .querySelector('.page-content .platform-page')
        ?.insertAdjacentHTML(
          'beforeend',
        state.catalogLoaded || state.catalogLoading
          ? window.PlatformCustomerCatalog.render(state.catalogRecord, {
              loading: state.catalogLoading,
              error: state.catalogError,
              success: state.catalogSuccess,
              saving: state.catalogSaving,
              operation: state.catalogOperation,
            })
          : '<section class="platform-card platform-catalog-placeholder" id="customer-catalog"><div class="platform-card-head"><div><h2>استقبال الطلبات</h2><p class="platform-muted">تحميل إعدادات الكتالوج عند فتح هذا القسم فقط.</p></div></div><button class="btn btn-secondary" type="button" data-action="catalog-load">تحميل إعدادات استقبال الطلبات</button></section>',
        );
    }
    if (typeof app.querySelectorAll === 'function') {
      app.querySelectorAll('.permission-codes code').forEach((codeElement) => {
        const code = codeElement.textContent.trim();
        const label = permissionLabel(code);
        const parent = codeElement.parentElement;
        if (label === code || !parent) return;
        const entry = document.createElement('span');
        const labelElement = document.createElement('strong');
        entry.className = 'permission-entry';
        labelElement.textContent = label;
        parent.insertBefore(entry, codeElement);
        entry.append(labelElement, codeElement);
      });
    }
    applyPermissionVisibility();
  }

  function renderWorkspace() {
    const pages = [
      { key: 'overview', title: 'نظرة عامة', icon: '⌂' },
      ...(hasPermission('platform.read')
        ? [
      { key: 'clinics', title: 'العيادات والعملاء', icon: '▤' },
            ...(state.selectedId ? [{ key: 'clinic-detail', title: 'ملف العيادة', icon: '◉' }] : []),
          ]
        : []),
      ...(hasPermission('subscriptions.read')
        ? [{ key: 'subscriptions', title: 'الاشتراكات', icon: '◷' }]
        : []),
      ...(hasPermission('platform.manage')
        ? [{ key: 'catalog', title: 'استقبال الطلبات', icon: '↗' }]
        : []),
      { key: 'permissions', title: 'صلاحياتي', icon: '◈' },
    ];
    const title =
      {
        overview: 'نظرة عامة',
        clinics: 'العيادات والعملاء',
        'clinic-detail': 'ملف العيادة',
        subscriptions: 'الاشتراكات',
        catalog: 'استقبال الطلبات',
        permissions: 'صلاحياتي',
      }[state.page] || 'نظرة عامة';
    const englishTitles = {
      overview: 'Overview',
      clinics: 'Clinics and customers',
      'clinic-detail': 'Clinic profile',
      subscriptions: 'Subscriptions',
      catalog: 'Customer intake',
      permissions: 'My permissions',
    };
    const pageTitle =
      window.ThanarahI18n?.language === 'en' ? englishTitles[state.page] || 'Overview' : title;
    document.title = `${pageTitle} · Thanarah`;
    const nav = pages
      .map((page) => {
        const href =
          page.key === 'clinic-detail'
            ? routeHash('clinic-detail', state.selectedId)
            : routeHash(page.key);
        return `<a class="nav-item ${state.page === page.key ? 'active' : ''}" href="${href}" ${
          state.page === page.key ? 'aria-current="page"' : ''
        }><span class="workspace-nav-icon" aria-hidden="true">${page.icon}</span><span>${page.title}</span></a>`;
      })
      .join('');
    const content = state.loading
      ? '<div class="workspace-loading" role="status" aria-busy="true"><span class="loading-indicator"></span><span>جارٍ تحميل بيانات المنصة…</span></div>'
      : state.routeLoading
        ? '<div class="workspace-loading" role="status" aria-busy="true"><span class="loading-indicator"></span><span>جارٍ فتح الصفحة…</span></div>'
        : renderWorkspacePage();

    app.innerHTML = `<div class="app-frame platform-workspace platform-page-${esc(state.page)}">
      <aside class="sidebar">
        <a class="brand" href="#/overview"><img src="/assets/logo-transparent.png" alt=""><span class="brand-copy"><strong>ثنارة</strong><small>THANARAH</small></span></a>
        <div class="side-kicker">إدارة المنصة</div>
        <nav class="side-nav" aria-label="التنقل الرئيسي">${nav}</nav>
        <div class="side-bottom">
          <div class="scope-note"><span class="scope-dot"></span>مساحة العمل<span class="workspace-name">مسؤول المنصة</span></div>
          <div class="side-actions"><button type="button" data-action="logout">تسجيل الخروج</button></div>
        </div>
      </aside>
      <section class="main-area">
        <header class="topbar">
          <div class="breadcrumbs"><span>إدارة المنصة</span><span aria-hidden="true"> / </span><strong>${title}</strong></div>
        </header>
        <div class="page-content">
          ${state.error ? `<div class="platform-alert error" role="alert">${esc(state.error)}</div>` : ''}
          ${state.success ? `<div class="platform-success" role="status">${esc(state.success)}</div>` : ''}
          ${content}
        </div>
      </section>
    </div>`;
  }

  function renderWorkspacePage() {
    if (state.page === 'clinics') return renderClinicsPage();
    if (state.page === 'clinic-detail') return renderClinicDetailPage();
    if (state.page === 'subscriptions') return renderSubscriptionsPage();
    if (state.page === 'catalog') return renderCatalogPage();
    if (state.page === 'permissions') return renderPermissionsPage();
    return renderOverviewPage();
  }

  function renderOverviewPage() {
    const metrics = [];
    if (hasPermission('platform.read')) {
      metrics.push(
        `<article class="pw-metric"><span>العيادات المحمّلة</span><strong>${state.tenants.length}</strong><small>حتى ١٠٠ سجل في الصفحة</small></article>`,
      );
    }
    if (hasPermission('subscriptions.read')) {
      const active = state.subscriptions.filter((item) => item.effectiveStatus === 'ACTIVE').length;
      metrics.push(
        `<article class="pw-metric"><span>الاشتراكات الفعالة</span><strong>${active}</strong><small>حسب الحالة الفعلية للخادم</small></article>`,
      );
    }
    metrics.push(
      `<article class="pw-metric"><span>صلاحيات الحساب</span><strong>${state.permissions.length}</strong><small>تُطبّق من الخادم</small></article>`,
    );
    const quickLinks = [
      hasPermission('platform.read')
        ? `<a class="pw-quick-link" href="${routeHash('clinics')}"><span><strong>العيادات والعملاء</strong><small>بحث، إنشاء، وفتح ملف العيادة</small></span><b aria-hidden="true">←</b></a>`
        : '',
      hasPermission('subscriptions.read')
        ? `<a class="pw-quick-link" href="${routeHash('subscriptions')}"><span><strong>الاشتراكات</strong><small>الحالة الفعلية وفترة الاشتراك</small></span><b aria-hidden="true">←</b></a>`
        : '',
      hasPermission('platform.manage')
        ? `<a class="pw-quick-link" href="${routeHash('catalog')}"><span><strong>استقبال الطلبات</strong><small>الباقات والشروط وحالة الاستقبال</small></span><b aria-hidden="true">←</b></a>`
        : '',
      `<a class="pw-quick-link" href="${routeHash('permissions')}"><span><strong>صلاحياتي</strong><small>نطاق الوصول الممنوح لحسابك</small></span><b aria-hidden="true">←</b></a>`,
    ].filter(Boolean);
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">مساحة المنصة</span><h1>نظرة عامة</h1><p>ملخص واضح وروابط مباشرة؛ كل مهمة لها صفحة مستقلة.</p></div></div>
      <div class="pw-metrics">${metrics.join('')}</div>
      <div class="pw-overview-grid">
        <section class="platform-card pw-panel"><div class="platform-card-head"><div><h2>الوصول السريع</h2><p class="platform-muted">انتقل مباشرة إلى المهمة المطلوبة.</p></div></div><div class="pw-quick-list">${quickLinks.join('')}</div></section>
        <aside class="pw-boundary"><strong>نطاق إدارة المنصة</strong><p>تظهر روابط الصفحات حسب صلاحيات الخادم. طلبات العملاء وملفاتهم ليست ضمن مساحة مسؤول المنصة.</p><a href="${routeHash('permissions')}">عرض الصلاحيات ←</a></aside>
      </div>
    </section>`;
  }

  function renderClinicsPage() {
    const directory = state.tenants.length
      ? `<div class="platform-list pw-tenant-list">${state.tenants.map(renderTenant).join('')}</div><div class="platform-empty search-empty" hidden>لا توجد عيادة مطابقة لعبارة البحث.</div>`
      : '<div class="platform-empty">لا توجد عيادات لعرضها.</div>';
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">دليل المنصة</span><h1>العيادات والعملاء</h1><p>قائمة عملاء ثنارة من العيادات، مع حالة كل مؤسسة وملفها.</p></div></div>
      ${hasPermission('platform.manage')
        ? `<details class="platform-card pw-create-panel"><summary>إنشاء عيادة جديدة</summary><form class="platform-form pw-create-form" data-form="tenant">
            <label class="field"><span>المعرّف المختصر *</span><input name="slug" maxlength="64" required dir="ltr" autocomplete="off" placeholder="clinic-name"></label>
            <label class="field"><span>الاسم القانوني *</span><input name="legalName" maxlength="191" required></label>
            <label class="field"><span>الاسم الظاهر</span><input name="displayName" maxlength="191"></label>
            <button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ الحفظ…' : 'إنشاء المؤسسة'}</button>
          </form></details>`
        : ''}
      <section class="platform-card pw-directory">
        <div class="platform-card-head"><div><h2>دليل العيادات والعملاء</h2><p class="platform-muted">${state.tenants.length} سجل محمّل · الحد الأقصى ١٠٠ في هذه الصفحة</p></div><button class="btn btn-secondary" type="button" data-action="refresh">تحديث</button></div>
        <label class="tenant-search pw-search"><span>بحث باسم العيادة أو الاسم القانوني</span><input type="search" data-tenant-search placeholder="اكتب اسم العيادة أو المعرّف" autocomplete="off"></label>
        ${directory}
      </section>
      <p class="platform-muted pw-scope-note">لا تنشئ إضافة العضوية حسابًا أو ترسل دعوة. يجب أن يكون معرّف الحساب موجودًا مسبقًا.</p>
    </section>`;
  }

  function renderClinicDetailPage() {
    const tenant = selectedTenant();
    if (!tenant) {
      return `<section class="platform-page"><div class="platform-head pw-page-head"><div><span class="eyebrow">دليل المنصة</span><h1>ملف العيادة</h1><p>اختر عيادة من الدليل لعرض العضويات والتخزين.</p></div><a class="btn btn-secondary" href="${routeHash('clinics')}">العودة إلى العيادات</a></div><div class="platform-empty">لا توجد عيادة محددة.</div></section>`;
    }
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">ملف المؤسسة</span><h1><bdi data-locale-skip>${esc(tenant.displayName || tenant.legalName)}</bdi></h1><p><bdi data-locale-skip>${esc(tenant.legalName)}</bdi> · <bdi dir="ltr">${esc(tenant.slug)}</bdi></p></div><a class="btn btn-secondary" href="${routeHash('clinics')}">العودة إلى العيادات</a></div>
      <div class="pw-tenant-summary"><span>حالة المؤسسة <strong>${esc(tenantStatus(tenant.status))}</strong></span><span>المعرّف <code dir="ltr">${esc(tenant.slug)}</code></span></div>
      ${renderMemberships(tenant)}
    </section>`;
  }

  function formatPlatformDate(value) {
    if (!value) return 'مفتوح';
    const date = new Date(value);
    if (Number.isNaN(date.valueOf())) return 'غير متاح';
    const locale = window.ThanarahI18n?.localeTag || 'ar-SA';
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
  }

  function renderSubscriptionsPage() {
    const detailsLink = ['plans.read', 'features.read', 'subscriptions.read'].some(hasPermission)
      ? '<a class="btn btn-secondary" href="/platform-saas/#subscriptions">الخطط والاشتراكات</a>'
      : '';
    const rows = state.subscriptions
      .map((item) => {
        const tenant = state.tenants.find((entry) => entry.id === item.tenantId);
        const tenantLabel = tenant
          ? tenant.displayName || tenant.legalName
          : `مؤسسة ${String(item.tenantId || '').slice(0, 8)}`;
        const text = `${tenantLabel} ${item.planId || ''} ${subscriptionStatus(item.effectiveStatus)}`.toLocaleLowerCase();
        return `<tr data-subscription-item data-search="${esc(text)}">
          <td><strong><bdi data-locale-skip>${esc(tenantLabel)}</bdi></strong><small><bdi data-locale-skip>${tenant ? esc(tenant.slug) : esc(item.tenantId)}</bdi></small></td>
          <td><code dir="ltr" title="${esc(item.planId)}">${esc(String(item.planId || '').slice(0, 8) || '—')}</code></td>
          <td><span class="platform-status ${item.effectiveStatus === 'ACTIVE' ? '' : 'suspended'}">${esc(subscriptionStatus(item.effectiveStatus))}</span></td>
          <td>${esc(formatPlatformDate(item.startsAt))}</td><td>${esc(formatPlatformDate(item.endsAt))}</td>
        </tr>`;
      })
      .join('');
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">إدارة المنصة</span><h1>الاشتراكات</h1><p>الحالة الفعلية للاشتراك وفترة سريانه كما أعادها الخادم.</p></div>${detailsLink}</div>
      <section class="platform-card pw-directory">
        <div class="platform-card-head"><div><h2>سجل الاشتراكات</h2><p class="platform-muted">${state.subscriptions.length} سجل محمّل</p></div><button class="btn btn-secondary" type="button" data-action="refresh">تحديث</button></div>
        <label class="tenant-search pw-search"><span>بحث باسم العيادة أو الخطة أو الحالة</span><input type="search" data-subscription-search placeholder="اكتب اسمًا أو حالة" autocomplete="off"></label>
        ${state.subscriptions.length
          ? `<div class="pw-table-wrap"><table class="pw-table"><thead><tr><th>العيادة</th><th>الخطة</th><th>الحالة الفعلية</th><th>بداية الفترة</th><th>نهاية الفترة</th></tr></thead><tbody>${rows}</tbody></table></div><div class="platform-empty pw-search-empty" hidden>لا توجد اشتراكات مطابقة لعبارة البحث.</div>`
          : '<div class="platform-empty">لا توجد اشتراكات لعرضها.</div>'}
      </section>
    </section>`;
  }

  function renderCatalogPage() {
    if (state.catalogLoaded || state.catalogLoading) {
      return `<section class="platform-page"><div class="platform-head pw-page-head"><div><span class="eyebrow">إدارة المنصة</span><h1>استقبال الطلبات</h1><p>مسودة الشروط والباقات وحالة استقبال الطلبات.</p></div></div>${window.PlatformCustomerCatalog.render(state.catalogRecord, {
        loading: state.catalogLoading,
        error: state.catalogError,
        success: state.catalogSuccess,
        saving: state.catalogSaving,
        operation: state.catalogOperation,
      })}</section>`;
    }
    return `<section class="platform-page"><div class="platform-head pw-page-head"><div><span class="eyebrow">إدارة المنصة</span><h1>استقبال الطلبات</h1><p>إعداد مسار الطلبات الأولية والكتالوج التجاري.</p></div></div><section class="platform-card"><p class="platform-muted">يتم تحميل الإعدادات عند فتح هذه الصفحة فقط.</p><button class="btn btn-secondary" type="button" data-action="catalog-load">تحميل إعدادات استقبال الطلبات</button></section></section>`;
  }

  function permissionScope(permission) {
    return ({
      'platform.read': 'قراءة دليل العيادات وبياناتها التشغيلية الأساسية.',
      'subscriptions.read': 'قراءة حالة الاشتراكات والفترات الفعلية.',
      'plans.read': 'قراءة تعريفات الخطط المتاحة.',
      'features.read': 'قراءة مزايا الخطط وإعداداتها.',
      'platform.manage': 'إنشاء العيادات وإدارة حالتها وعضوياتها وتخزينها وكتالوجها وفق قيود الخادم.',
      'subscriptions.manage': 'إسناد الاشتراكات وتغييرها وفق قيود الخادم.',
    })[permission] || 'صلاحية يحدد نطاقها الخادم.';
  }

  function renderPermissionsPage() {
    const permissions = state.permissions.length
      ? state.permissions.map((permission) => `<article class="pw-permission-row">
          <div><strong>${esc(permissionLabel(permission))}</strong><p>${esc(permissionScope(permission))}</p></div>
          <code dir="ltr">${esc(permission)}</code>
        </article>`).join('')
      : '<div class="platform-empty">لا توجد صلاحيات منصة ممنوحة لهذا الحساب.</div>';
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">حساب مسؤول المنصة</span><h1>صلاحياتي</h1><p>عرض للقراءة فقط لما يسمح به حسابك داخل لوحة المنصة.</p></div></div>
      <section class="platform-card pw-permissions"><div class="platform-card-head"><div><h2>الصلاحيات الحالية</h2><p class="platform-muted">تُقرأ من جلسة المنصة ولا يمكن تعديلها من هذه الصفحة.</p></div><span class="platform-status">${state.permissions.length}</span></div>${permissions}</section>
      <p class="platform-muted pw-scope-note">الخادم يتحقق من كل إجراء. ظهور رابط في القائمة لا يمنح صلاحية جديدة، وبيانات طلبات العملاء لا تدخل في نطاق مسؤول المنصة.</p>
    </section>`;
  }

  function renderSubscriptionSnapshot() {
    const rows = state.subscriptions.filter((item) => item.effectiveStatus === 'ACTIVE');
    if (state.loading) return '<section class="platform-card overview-subscriptions"><h2>الاشتراكات الفعالة</h2><div class="platform-empty" aria-busy="true">جارٍ تحميل حالة الاشتراكات…</div></section>';
    return `<section class="platform-card overview-subscriptions"><div class="platform-card-head"><div><h2>الاشتراكات الفعالة</h2><p class="platform-muted">الحالة الفعلية كما أعادها الخادم، لا الحالة المسجلة فقط.</p></div><span class="platform-status">${rows.length} فعالة</span></div>${rows.length ? `<div class="active-subscription-list">${rows.map((item) => { const clinic = state.tenants.find((tenantItem) => tenantItem.id === item.tenantId); return `<article class="active-subscription"><div><strong>${esc(clinic?.displayName || clinic?.legalName || 'عيادة غير مدرجة في الصفحة')}</strong></div><span class="platform-status">${esc(subscriptionStatus(item.effectiveStatus))}</span><a class="subscription-details-link" href="/platform-saas/#subscriptions">تفاصيل الاشتراك</a></article>`; }).join('')}</div>` : '<div class="platform-empty">لا توجد اشتراكات فعالة حاليًا.</div>'}</section>`;
  }

  function onInput(event) {
    const input = event.target;
    if (input?.matches?.('[data-tenant-search]')) {
      const query = input.value.trim().toLocaleLowerCase();
      const items = Array.from(app.querySelectorAll('.platform-item'));
      items.forEach((item) => { item.hidden = !item.textContent.toLocaleLowerCase().includes(query); });
      const empty = app.querySelector('.search-empty');
      if (empty) empty.hidden = !query || items.some((item) => !item.hidden);
    }
    if (input?.matches?.('[data-subscription-search]')) {
      const query = input.value.trim().toLocaleLowerCase();
      const rows = Array.from(app.querySelectorAll('[data-subscription-item]'));
      rows.forEach((row) => { row.hidden = !row.dataset.search.includes(query); });
      const empty = app.querySelector('.pw-search-empty');
      if (empty) empty.hidden = !query || rows.some((row) => !row.hidden);
    }
  }

  function applyPermissionVisibility() {
    if (typeof app.querySelectorAll !== 'function') return;
    const role = app.querySelector('.workspace-name');
    if (role) role.textContent = `صلاحيات مفعّلة: ${state.permissions.length}`;
    const createForm = app.querySelector('[data-form="tenant"]');
    if (!hasPermission('platform.manage')) {
      const card = createForm?.closest('.platform-card');
      if (card) {
        card.innerHTML =
          '<h2>إنشاء مؤسسة</h2><p class="platform-muted">حسابك للقراءة فقط؛ لا تملك صلاحية إدارة المؤسسات.</p>';
      }
      app.querySelectorAll('[data-action="tenant-status"], [data-action="membership-status"]').forEach(
        (button) => button.remove(),
      );
      app.querySelector('[data-form="membership"]')?.remove();
    }
    if (!['plans.read', 'features.read', 'subscriptions.read'].some(hasPermission)) {
      app.querySelector('a[href="/platform-saas/"]')?.remove();
    }
  }

  function renderTenant(tenant) {
    const action =
      tenant.status === 'ACTIVE'
        ? 'suspend'
        : tenant.status === 'SUSPENDED'
          ? 'activate'
          : '';
    const label = action === 'suspend' ? 'إيقاف مؤقت' : 'تفعيل';
    const statusActions =
      hasPermission('platform.manage') && tenant.status !== 'DEACTIVATED'
        ? `<div class="platform-actions"><button class="btn btn-quiet" type="button" data-action="tenant-status" data-id="${esc(tenant.id)}" data-status="${action === 'suspend' ? 'SUSPENDED' : 'ACTIVE'}">${label}</button><button class="btn btn-quiet" type="button" data-action="tenant-status" data-id="${esc(tenant.id)}" data-status="DEACTIVATED">تعطيل نهائي</button></div>`
        : '';
    return `<article class="platform-item ${tenant.id === state.selectedId ? 'selected' : ''}" data-id="${esc(tenant.id)}"><div class="platform-item-main"><button class="platform-item-select" type="button" data-action="select-tenant" data-id="${esc(tenant.id)}"><strong>${esc(tenant.displayName || tenant.legalName)}</strong><small>${esc(tenant.legalName)}${tenant.displayName && tenant.displayName !== tenant.legalName ? ` · ${esc(tenant.slug)}` : ` · ${esc(tenant.slug)}`}</small></button><span class="platform-status ${tenant.status === 'SUSPENDED' ? 'suspended' : tenant.status === 'DEACTIVATED' ? 'deactivated' : ''}">${tenantStatus(tenant.status)}</span></div>${statusActions}</article>`;
  }

  function renderTenantStorage(tenant) {
    const status = state.storage?.status;
    const labels = {
      READY: ['جاهز', 'تُحفظ بيانات العيادة في Mongo ويمكن استخدامها بعد إعادة التشغيل.'],
      PENDING: ['يحتاج تفعيلًا', 'يوجد هدف تخزين مسجّل؛ سيُفعّل بعد تجهيز فهارسه.'],
      NOT_CONFIGURED: ['غير مهيأ', 'أنشئ تخزينًا دائمًا منفصلًا لهذه العيادة.'],
      REVIEW_REQUIRED: ['يحتاج مراجعة', 'يوجد أكثر من هدف تخزين؛ لم يتم تغيير أي توجيه.'],
    };
    const [label, description] = labels[status] || [
      state.storageLoading ? 'جارٍ الفحص' : 'الحالة غير متاحة',
      'تحقق من حالة التخزين ثم أعد المحاولة.',
    ];
    const canProvision =
      state.storage?.canManage &&
      !state.storageLoading &&
      !state.storageSaving &&
      tenant.status === 'ACTIVE' &&
      ['NOT_CONFIGURED', 'PENDING'].includes(status);
    const buttonLabel = status === 'PENDING' ? 'تفعيل التخزين' : 'تهيئة تخزين العيادة';
    return `<section class="platform-card platform-storage-card"><div class="platform-card-head"><div><h2>تخزين بيانات العيادة</h2><p class="platform-muted">${esc(tenant.displayName || tenant.legalName)}</p></div><span class="platform-status ${status === 'REVIEW_REQUIRED' ? 'suspended' : ''}">${esc(label)}</span></div><p>${esc(description)}</p><p class="platform-storage-note">سيُجهز النظام قاعدة Mongo وفهارسها لهذه العيادة. لا يحذف هذا الإجراء بيانات ولا ينقلها من قاعدة أخرى.</p>${tenant.status !== 'ACTIVE' ? '<p class="platform-muted">فعّل المؤسسة أولًا قبل تهيئة التخزين.</p>' : ''}${state.storageError ? `<p class="platform-alert error" role="alert">${esc(state.storageError)}</p><button class="btn btn-secondary" type="button" data-action="refresh-storage" data-id="${esc(tenant.id)}">إعادة فحص التخزين</button>` : ''}${state.storage?.status === 'REVIEW_REQUIRED' ? '<p class="platform-muted">لم يتغير أي مخزن تلقائيًا حمايةً لبيانات العيادة.</p>' : ''}${canProvision ? `<button class="btn btn-primary" type="button" data-action="provision-storage" data-id="${esc(tenant.id)}">${state.storageSaving ? 'جارٍ التجهيز…' : buttonLabel}</button>` : ''}</section>`;
  }

  function renderMemberships(tenant) {
    return `${renderTenantStorage(tenant)}<section class="platform-card" style="margin-top:16px"><div class="platform-card-head"><div><h2>عضويات <bdi data-locale-skip>${esc(tenant.displayName || tenant.legalName)}</bdi></h2><p class="platform-muted"><bdi data-locale-skip>${esc(tenant.slug)}</bdi> · ${state.memberships.length} عضوية</p></div></div>${hasPermission('platform.manage') ? `<form class="platform-form" data-form="membership"><label class="field"><span>معرّف حساب المنصة *</span><input name="platformUserId" required maxlength="36" dir="ltr" autocomplete="off" placeholder="UUID"></label><button class="btn btn-primary" type="submit" ${state.saving || tenant.status !== 'ACTIVE' ? 'disabled' : ''}>إضافة عضوية</button>${tenant.status !== 'ACTIVE' ? '<p class="platform-muted">فعّل المؤسسة قبل إضافة عضويات.</p>' : ''}</form>` : ''}<div class="platform-members">${state.membershipsLoading ? '<div class="platform-empty" aria-busy="true">جارٍ تحميل العضويات…</div>' : state.memberships.length ? state.memberships.map(renderMembership).join('') : '<div class="platform-empty">لا توجد عضويات لهذه المؤسسة.</div>'}</div></section>`;
  }

  function renderMembership(membership) {
    const actions = {
      INVITED: [['activate', 'تفعيل'], ['remove', 'إزالة']],
      ACTIVE: [['suspend', 'إيقاف'], ['remove', 'إزالة']],
      SUSPENDED: [['activate', 'إعادة تفعيل'], ['remove', 'إزالة']],
      REMOVED: [],
    }[membership.status] || [];
    const visibleActions = hasPermission('platform.manage') ? actions : [];
    return `<article class="platform-member" data-id="${esc(membership.id)}"><div><strong>${membershipStatus(membership.status)}</strong><br><code>${esc(membership.platformUserId)}</code></div>${visibleActions.length ? `<div class="platform-actions">${visibleActions.map(([action, label]) => `<button class="btn btn-quiet" type="button" data-action="membership-status" data-id="${esc(membership.id)}" data-status="${action}">${label}</button>`).join('')}</div>` : ''}</article>`;
  }

  async function onSubmit(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    const data = new FormData(form);
    if (form.dataset.form === 'platform-login') {
      const email = String(data.get('email') || '').trim();
      const password = String(data.get('password') || '');
      state.saving = true;
      renderSignIn('', email);
      try {
        await api.login(email, password);
        state.saving = false;
        await loadTenants();
        await activateCurrentPage();
      } catch (error) {
        state.saving = false;
        renderSignIn(signInMessage(error), email);
      }
      return;
    }
    if (form.dataset.form === 'platform-catalog') {
      await submitPlatformCatalog(form, event.submitter);
      return;
    }
    state.saving = true;
    state.error = '';
    state.success = '';
    let nextRoute = '';
    render();
    try {
      if (form.dataset.form === 'tenant') {
        const tenant = await api.createPlatformTenant({
          slug: String(data.get('slug') || ''),
          legalName: String(data.get('legalName') || ''),
          displayName: String(data.get('displayName') || '').trim() || undefined,
        });
        state.selectedId = tenant.id;
        state.success = 'تم إنشاء المؤسسة.';
        nextRoute = routeHash('clinic-detail', tenant.id);
      } else if (form.dataset.form === 'membership' && state.selectedId) {
        await api.invitePlatformTenantMembership(
          state.selectedId,
          String(data.get('platformUserId') || '').trim(),
        );
        state.success = 'تمت إضافة العضوية بحالة انتظار التفعيل.';
      }
      state.saving = false;
      await loadTenants();
      if (nextRoute && window.location.hash !== nextRoute) {
        window.location.hash = nextRoute;
      } else {
        await activateCurrentPage();
      }
    } catch (error) {
      state.saving = false;
      state.error = message(error);
      render();
    }
  }

  async function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'toggle-password') {
      const input = button.closest('.platform-password-field')?.querySelector('input');
      if (!input) return;
      const visible = input.type === 'text';
      input.type = visible ? 'password' : 'text';
      button.textContent = visible ? 'إظهار' : 'إخفاء';
      button.setAttribute('aria-label', visible ? 'إظهار كلمة المرور' : 'إخفاء كلمة المرور');
      button.setAttribute('aria-pressed', String(!visible));
      return;
    }
    if (action === 'catalog-load') {
      state.catalogLoading = true;
      render();
      await loadCustomerCatalog();
      return render();
    }
    if (action === 'catalog-refresh') {
      await loadCustomerCatalog();
      return render();
    }
    if (action === 'catalog-add-service') {
      const container = document.getElementById('platform-catalog-services');
      if (container) {
        if (container.querySelectorAll('[data-catalog-service]').length >= 30) {
          state.catalogError = 'الحد الأقصى 30 خدمة.';
          return render();
        }
        if (!container.querySelector('[data-catalog-service]')) container.innerHTML = '';
        container.insertAdjacentHTML('beforeend', window.PlatformCustomerCatalog.serviceEditor());
      }
      return;
    }
    if (action === 'catalog-add-document') {
      const container = document.getElementById('platform-catalog-documents');
      if (container) {
        if (container.querySelectorAll('[data-catalog-document]').length >= 10) {
          state.catalogError = 'الحد الأقصى 10 وثائق.';
          return render();
        }
        if (!container.querySelector('[data-catalog-document]')) container.innerHTML = '';
        container.insertAdjacentHTML('beforeend', window.PlatformCustomerCatalog.documentEditor());
      }
      return;
    }
    if (action === 'catalog-remove-row') {
      button.closest('.platform-catalog-row')?.remove();
      return;
    }
    if (action === 'retry' || action === 'refresh') {
      await loadTenants();
      await activateCurrentPage();
      return;
    }
    if (action === 'logout') {
      await api.logout();
      state.tenants = [];
      state.memberships = [];
      state.permissions = [];
      state.screen = 'signin';
      window.location.hash = '';
      return renderSignIn();
    }
    if (action === 'select-tenant') {
      state.selectedId = button.dataset.id;
      state.error = '';
      state.success = '';
      state.memberships = [];
      state.detailsLoadedFor = '';
      state.storage = null;
      state.storageError = '';
      const nextRoute = routeHash('clinic-detail', state.selectedId);
      if (window.location.hash === nextRoute) void activateCurrentPage();
      else window.location.hash = nextRoute;
      return;
    }
    if (action === 'provision-storage') {
      const tenantId = button.dataset.id;
      const tenant = state.tenants.find((item) => item.id === tenantId);
      if (!tenant || state.storageSaving) return;
      if (
        !window.confirm(
          'سيتم تهيئة قاعدة Mongo منفصلة للعيادة أو تفعيل هدفها المسجل. لن تُحذف أو تُنقل أي بيانات. متابعة؟',
        )
      )
        return;
      state.storageSaving = true;
      state.storageError = '';
      state.success = '';
      render();
      try {
        await api.provisionPlatformTenantStorage(tenantId);
        state.success = 'تم تجهيز تخزين العيادة وفهارسه.';
        await loadTenantStorage(tenantId);
        state.detailsLoadedFor = tenantId;
      } catch (error) {
        state.storageError = message(error);
      } finally {
        state.storageSaving = false;
        render();
      }
      return;
    }
    if (action === 'refresh-storage') {
      await loadTenantStorage(button.dataset.id);
      return render();
    }
    if (action === 'tenant-status') {
      const status = button.dataset.status;
      if (
        status === 'DEACTIVATED' &&
        !window.confirm('سيتم تعطيل المؤسسة نهائيًا. هل تريد المتابعة؟')
      )
        return;
      try {
        await api.changePlatformTenantStatus(button.dataset.id, status);
        state.success = 'تم تحديث حالة المؤسسة.';
        await loadTenants();
        await activateCurrentPage();
      } catch (error) {
        state.error = message(error);
        render();
      }
    }
    if (action === 'membership-status') {
      const nextAction = button.dataset.status;
      if (
        nextAction === 'remove' &&
        !window.confirm('ستُزال العضوية نهائيًا. هل تريد المتابعة؟')
      )
        return;
      try {
        await api.changePlatformTenantMembershipStatus(
          state.selectedId,
          button.dataset.id,
          nextAction,
        );
        state.success = 'تم تحديث حالة العضوية.';
        await loadTenants();
        await activateCurrentPage();
      } catch (error) {
        state.error = message(error);
        render();
      }
    }
  }

  async function submitPlatformCatalog(form, submitter) {
    const action = submitter?.dataset.catalogAction || 'save';
    if (!state.catalogRecord || !['save', 'publish'].includes(action)) return;
    let operation = state.catalogOperation;
    if (operation && operation.action !== action) {
      state.catalogError = 'أعد محاولة العملية السابقة بالبيانات نفسها قبل بدء إجراء آخر.';
      return render();
    }
    if (!operation) {
      const data = window.PlatformCustomerCatalog.readForm(form, state.catalogRecord);
      let reason = '';
      if (action === 'publish') {
        reason =
          typeof window.prompt === 'function'
            ? window.prompt('سبب النشر المستقل:') || ''
            : '';
        if (reason.trim().length < 3) {
          state.catalogError = 'اكتب سبب النشر المستقل قبل المتابعة.';
          return render();
        }
      }
      operation = {
        action,
        operationId: newCatalogOperationId(),
        version: state.catalogRecord.version,
        data,
        reason,
      };
      state.catalogOperation = operation;
    }
    state.catalogSaving = true;
    state.catalogError = '';
    state.catalogSuccess = '';
    render();
    try {
      if (operation.action === 'publish') {
        await api.publishPlatformCustomerCatalog({
          operationId: operation.operationId,
          version: operation.version,
          reason: operation.reason,
        });
        state.catalogSuccess = 'تم نشر الكتالوج بعد المراجعة.';
      } else {
        await api.savePlatformCustomerCatalog({
          operationId: operation.operationId,
          version: operation.version,
          data: operation.data,
        });
        state.catalogSuccess = 'تم حفظ مسودة الكتالوج.';
      }
      state.catalogOperation = null;
      await loadCustomerCatalog();
    } catch (error) {
      if (error.status && error.status < 500) {
        state.catalogOperation = null;
        if (error.code === 'CUSTOMER_VERSION_CONFLICT') {
          await loadCustomerCatalog();
        } else if (operation.action === 'save') {
          state.catalogRecord.draft = operation.data;
        }
      }
      state.catalogError = message(error);
    } finally {
      state.catalogSaving = false;
      render();
    }
  }
})();
