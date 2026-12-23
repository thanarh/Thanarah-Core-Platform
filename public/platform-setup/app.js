(function startPlatformSetup() {
  'use strict';

  const api = window.ThanarahApi;
  window.addEventListener('thanarah:authenticated', (event) => {
    if (event.detail.audience === 'staff') void bootstrap();
  });
  const app = document.getElementById('app');
  const PAGE_SIZE = 100;
  const ADMIN_PAGE_SIZE = 25;
  const isCompactViewport = () =>
    typeof window.matchMedia !== 'function' || window.matchMedia('(max-width: 760px)').matches;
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
    roleCodes: [],
    currentUserId: '',
    platformUsers: [],
    platformUsersTotal: 0,
    platformUsersPage: 1,
    platformUsersSearch: '',
    platformUsersLoaded: false,
    platformRoles: [],
    platformRolesLoaded: false,
    setupLink: '',
    clinicLaunchKit: null,
    storage: null,
    storageLoading: false,
    membershipsLoading: false,
    ownerBootstrapSavingId: '',
    storageSaving: false,
    storageError: '',
    loading: false,
    saving: false,
    error: '',
    success: '',
    notice: '',
    passwordChangeEmail: '',
    passwordChangeError: '',
    catalogRecord: null,
    catalogLoaded: false,
    catalogLoading: false,
    catalogSaving: false,
    catalogError: '',
    catalogSuccess: '',
    catalogOperation: null,
    whatsappStatus: null,
    whatsappLoaded: false,
    whatsappLoading: false,
    whatsappSaving: false,
    whatsappError: '',
    whatsappPollTimer: null,
    routeLoading: false,
    routeRequest: 0,
    detailsLoadedFor: '',
    navigationOpen: !isCompactViewport(),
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
    })[status] ||
    status ||
    'غير متاح';

  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('input', onInput);
  window.addEventListener('hashchange', onRouteChange);
  window.addEventListener('keydown', onNavigationKeydown);
  window.addEventListener('thanarah:locale-changed', () => {
    if (state.screen === 'workspace') render();
  });
  void bootstrap();

  async function bootstrap() {
    try {
      if (!api || !(await api.restoreSession())) return renderSignIn();
      if (api.lastLoginMeta?.mustChangePassword) return renderPasswordChange();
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
    const notice = state.notice;
    state.notice = '';
    app.innerHTML = `<section class="workspace-screen"><form class="workspace-card" data-form="platform-login"><div class="auth-brand"><img src="/assets/logo-transparent.png" alt=""><div><strong>ثنارة</strong><span>THANARAH · PLATFORM</span></div></div><span class="eyebrow">إدارة المنصة</span><h1>تسجيل الدخول</h1>${notice ? `<p class="platform-success" role="status">${esc(notice)}</p>` : ''}<label class="field"><span>البريد الإلكتروني</span><input name="email" type="email" autocomplete="username" value="${esc(email)}" ${state.saving ? 'disabled' : ''} required></label><label class="field"><span>كلمة المرور</span><div class="platform-password-field"><input name="password" type="password" autocomplete="current-password" ${state.saving ? 'disabled' : ''} required><button type="button" data-action="toggle-password" aria-label="إظهار كلمة المرور" aria-pressed="false">إظهار</button></div></label>${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : ''}<button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ الدخول…' : 'دخول'}</button></form></section>`;
  }

  function renderPasswordChange(error = state.passwordChangeError) {
    state.screen = 'passwordChange';
    state.passwordChangeError = error;
    document.body?.classList?.add('platform-signin-active');
    app.innerHTML = `<section class="workspace-screen"><form class="workspace-card" data-form="platform-password-change"><div class="auth-brand"><img src="/assets/logo-transparent.png" alt=""><div><strong>ثنارة</strong><span>THANARAH · PLATFORM</span></div></div><span class="eyebrow">حماية الحساب</span><h1>غيّر كلمة المرور المؤقتة</h1><p class="platform-muted">يلزم تعيين كلمة مرور جديدة قبل فتح إدارة المنصة.</p><label class="field"><span>كلمة المرور المؤقتة</span><input name="currentPassword" type="password" autocomplete="current-password" required></label><label class="field"><span>كلمة المرور الجديدة</span><input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label><label class="field"><span>تأكيد كلمة المرور الجديدة</span><input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label><p class="platform-muted">12 محرفًا على الأقل، مع حرف كبير وصغير ورقم ورمز خاص.</p>${error ? `<p class="form-error" role="alert">${esc(error)}</p>` : ''}<button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ التغيير…' : 'تغيير كلمة المرور'}</button></form></section>`;
  }

  async function loadTenants() {
    state.loading = true;
    state.error = '';
    state.screen = 'workspace';
    state.permissions = [];
    state.tenants = [];
    state.subscriptions = [];
    state.catalogRecord = null;
    state.catalogLoaded = false;
    state.catalogError = '';
    state.tenantsLoaded = false;
    state.subscriptionsLoaded = false;
    state.memberships = [];
    state.membershipsLoading = false;
    state.detailsLoadedFor = '';
    state.storage = null;
    state.storageLoading = false;
    render();
    try {
      const access = await api.getCurrentPlatformPermissions();
      state.currentUserId = typeof access.userId === 'string' ? access.userId : '';
      state.permissions = Array.isArray(access.permissionCodes) ? access.permissionCodes : [];
      state.roleCodes = Array.isArray(access.roleCodes) ? access.roleCodes : [];
      render();
      const progressiveOverview = routeFromHash().page === 'overview';
      const tenantRequest = hasPermission('platform.read')
        ? api.listPlatformTenants({ limit: PAGE_SIZE, offset: 0 })
        : Promise.resolve({ items: [] });
      const subscriptionRequest =
        hasPermission('subscriptions.read') && typeof api.listPlatformSubscriptions === 'function'
          ? api.listPlatformSubscriptions({ limit: PAGE_SIZE, offset: 0 })
          : Promise.resolve({ items: [] });
      if (progressiveOverview) {
        state.loading = false;
        render();
      }
      await Promise.all([
        tenantRequest.then((value) => {
          state.tenants = value.items || [];
          state.tenantsLoaded = true;
          if (!state.tenants.some((tenant) => tenant.id === state.selectedId)) {
            state.selectedId = state.tenants[0]?.id || '';
          }
          if (!state.selectedId) {
            state.memberships = [];
            state.storage = null;
          }
          if (progressiveOverview) render();
          return value;
        }),
        subscriptionRequest.then((value) => {
          state.subscriptions = value.items || [];
          state.subscriptionsLoaded = true;
          if (progressiveOverview) render();
          return value;
        }),
      ]);
      state.loading = false;
      render();
    } catch (error) {
      state.error = message(error);
      state.screen =
        error?.status === 401 ? 'signin' : error?.status === 403 ? 'denied' : 'workspace';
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

  async function loadPlatformUsers() {
    state.error = '';
    try {
      const result = await api.listPlatformAdminUsers({
        page: state.platformUsersPage,
        pageSize: ADMIN_PAGE_SIZE,
        search: state.platformUsersSearch,
      });
      state.platformUsers = Array.isArray(result.items) ? result.items : [];
      state.platformUsersTotal = Number.isFinite(result.total) ? result.total : 0;
      state.platformUsersLoaded = true;
    } catch (error) {
      state.platformUsers = [];
      state.platformUsersTotal = 0;
      state.error = message(error);
    }
  }

  async function loadPlatformRoles() {
    state.error = '';
    try {
      const result = await api.listPlatformAdminRoles();
      state.platformRoles = Array.isArray(result) ? result : [];
      state.platformRolesLoaded = true;
    } catch (error) {
      state.platformRoles = [];
      state.error = message(error);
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
    const allowed = new Set([
      'overview',
      'clinics',
      'subscriptions',
      'catalog',
      'whatsapp',
      'permissions',
      'platform-users',
      'platform-roles',
    ]);
    return { page: allowed.has(parts[0]) ? parts[0] : 'overview', tenantId: '' };
  }

  function routeHash(page, tenantId = '') {
    if (page === 'clinic-detail' && tenantId) return `#/clinics/${encodeURIComponent(tenantId)}`;
    return `#/${page}`;
  }

  function onRouteChange() {
    if (document.body?.classList?.contains('platform-nav-open')) setNavigationOpen(false);
    if (state.screen === 'workspace') void activateCurrentPage();
  }

  function setNavigationOpen(open, restoreFocus = false, focusNavigation = true) {
    state.navigationOpen = open;
    const compact = isCompactViewport();
    document.body?.classList?.toggle('platform-nav-open', open && compact);
    document.body?.classList?.toggle('platform-nav-collapsed', !open && !compact);
    const toggle = document.querySelector('.thanarah-platform-nav-toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(open));
      const english = document.documentElement.lang === 'en';
      toggle.setAttribute(
        'aria-label',
        english
          ? `${open ? 'Close' : 'Open'} platform navigation`
          : `${open ? 'إغلاق' : 'فتح'} قائمة إدارة المنصة`,
      );
      if (!open && restoreFocus) toggle.focus({ preventScroll: true });
    }
    app.querySelector('.sidebar-backdrop')?.classList?.toggle('is-visible', open && compact);
    if (open && focusNavigation)
      app.querySelector('.side-nav .nav-item')?.focus({ preventScroll: true });
  }

  function onNavigationKeydown(event) {
    if (event.key === 'Escape' && document.body?.classList?.contains('platform-nav-open')) {
      setNavigationOpen(false, true);
    }
  }

  async function activateCurrentPage() {
    if (state.screen !== 'workspace') return;
    const route = routeFromHash();
    const requiredPermission = {
      clinics: 'platform.read',
      'clinic-detail': 'platform.read',
      subscriptions: 'subscriptions.read',
      catalog: 'platform.manage',
      whatsapp: 'platform.manage',
      'platform-users': 'platform_users.read',
      'platform-roles': 'roles.read',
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
    const needsWhatsApp = route.page === 'whatsapp';
    if (route.page !== 'whatsapp') stopWhatsAppPolling();
    const needsPlatformUsers = route.page === 'platform-users' && !state.platformUsersLoaded;
    const needsPlatformRoles =
      (route.page === 'platform-roles' ||
        (route.page === 'platform-users' && hasPermission('roles.read'))) &&
      !state.platformRolesLoaded;
    if (
      needsMemberships ||
      needsCatalog ||
      (needsWhatsApp && !state.whatsappLoaded) ||
      needsPlatformUsers ||
      needsPlatformRoles
    ) {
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
      if (needsWhatsApp) await loadWhatsAppStatus();
      if (needsPlatformUsers || needsPlatformRoles) {
        await Promise.all([
          needsPlatformUsers ? loadPlatformUsers() : Promise.resolve(),
          needsPlatformRoles ? loadPlatformRoles() : Promise.resolve(),
        ]);
      }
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
    if (state.screen === 'signin') return renderSignIn(state.error);
    if (state.screen === 'passwordChange') return renderPasswordChange();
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
    return renderWorkspace();
  }

  function renderWorkspace() {
    const canSeePlanBilling = ['plans.read', 'features.read', 'subscriptions.read'].some(
      hasPermission,
    );
    const canSeeCustomerService = [
      'customers.read',
      'customers.review',
      'customers.manage',
      'customers.manage_all',
      'customers.activate',
    ].some(hasPermission);
    const pages = [
      { key: 'overview', title: 'نظرة عامة', icon: '⌂' },
      ...(hasPermission('platform.read')
        ? [
            { key: 'clinics', title: 'العيادات والعملاء', icon: '▤' },
            ...(state.selectedId
              ? [{ key: 'clinic-detail', title: 'ملف العيادة', icon: '◉' }]
              : []),
          ]
        : []),
      ...(hasPermission('subscriptions.read')
        ? [{ key: 'subscriptions', title: 'الاشتراكات', icon: '◷' }]
        : []),
      ...(hasPermission('platform.manage')
        ? [
            { key: 'catalog', title: 'استقبال الطلبات', icon: '↗' },
            { key: 'clinic-workspace', title: 'مساحة العيادات', icon: '⚕', href: '/health-os/' },
            { key: 'whatsapp', title: 'واتساب (Baileys)', icon: '◎' },
          ]
        : []),
      ...(canSeeCustomerService
        ? [
            {
              key: 'customer-service',
              title: 'صندوق العملاء',
              icon: '▣',
              href: '/customer-admin/',
            },
          ]
        : []),
      ...(hasPermission('platform_users.read')
        ? [{ key: 'platform-users', title: 'حسابات المسؤولين', icon: '♙' }]
        : []),
      ...(hasPermission('roles.read')
        ? [{ key: 'platform-roles', title: 'أدوار المنصة', icon: '◈' }]
        : []),
      ...(canSeePlanBilling
        ? [{ key: 'plans-billing', title: 'الخطط والفوترة', icon: '▧', href: '/platform-saas/' }]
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
        whatsapp: 'واتساب (Baileys)',
        permissions: 'صلاحياتي',
        'customer-service': 'صندوق العملاء',
        'clinic-workspace': 'مساحة العيادات',
        'platform-users': 'حسابات المسؤولين',
        'platform-roles': 'أدوار المنصة',
      }[state.page] || 'نظرة عامة';
    const englishTitles = {
      overview: 'Overview',
      clinics: 'Clinics and customers',
      'clinic-detail': 'Clinic profile',
      subscriptions: 'Subscriptions',
      catalog: 'Customer intake',
      whatsapp: 'WhatsApp (Baileys)',
      permissions: 'My permissions',
      'platform-users': 'Administrator accounts',
      'platform-roles': 'Platform roles',
      'customer-service': 'Customer service inbox',
      'clinic-workspace': 'Clinic workspace',
    };
    const pageTitle =
      window.ThanarahI18n?.language === 'en' ? englishTitles[state.page] || 'Overview' : title;
    document.title = `${pageTitle} · Thanarah`;
    const navOpen = state.navigationOpen;
    const nav = pages
      .map((page) => {
        const href =
          page.href ||
          (page.key === 'clinic-detail'
            ? routeHash('clinic-detail', state.selectedId)
            : routeHash(page.key));
        return `<a class="nav-item ${state.page === page.key ? 'active' : ''}" href="${href}" ${
          state.page === page.key ? 'aria-current="page"' : ''
        }><span class="workspace-nav-icon" aria-hidden="true">${page.icon}</span><span>${page.title}</span></a>`;
      })
      .join('');
    const waitingForPageData =
      (['clinics', 'clinic-detail'].includes(state.page) && !state.tenantsLoaded) ||
      (state.page === 'subscriptions' && !state.subscriptionsLoaded);
    const content =
      state.loading || waitingForPageData
        ? '<div class="workspace-loading" role="status" aria-busy="true"><span class="loading-indicator"></span><span>جارٍ تحميل بيانات المنصة…</span></div>'
        : state.routeLoading
          ? '<div class="workspace-loading" role="status" aria-busy="true"><span class="loading-indicator"></span><span>جارٍ فتح الصفحة…</span></div>'
          : renderWorkspacePage();

    app.innerHTML = `<div class="app-frame platform-workspace platform-page-${esc(state.page)}">
      <aside class="sidebar" id="platform-sidebar">
        <a class="brand" href="#/overview"><img src="/assets/logo-transparent.png" alt=""><span class="brand-copy"><strong>ثنارة</strong><small>THANARAH</small></span></a>
        <div class="side-kicker">إدارة المنصة</div>
        <nav class="side-nav" aria-label="التنقل الرئيسي">${nav}</nav>
        <div class="side-bottom">
          <div class="scope-note"><span class="scope-dot"></span>مساحة العمل<span class="workspace-name">مسؤول المنصة</span></div>
          <div class="side-actions"><button type="button" data-action="logout">تسجيل الخروج</button></div>
        </div>
      </aside>
      <button class="sidebar-backdrop ${navOpen ? 'is-visible' : ''}" type="button" data-action="close-nav" aria-label="إغلاق القائمة"></button>
      <section class="main-area">
        <div class="page-content">
          ${state.error ? `<div class="platform-alert error" role="alert">${esc(state.error)}</div>` : ''}
          ${state.success ? `<div class="platform-success" role="status">${esc(state.success)}</div>` : ''}
          ${content}
        </div>
      </section>
    </div>`;
    setNavigationOpen(navOpen, false, false);
  }

  function renderWorkspacePage() {
    if (state.page === 'clinics') return renderClinicsPage();
    if (state.page === 'clinic-detail') return renderClinicDetailPage();
    if (state.page === 'subscriptions') return renderSubscriptionsPage();
    if (state.page === 'catalog') return renderCatalogPage();
    if (state.page === 'whatsapp') return renderWhatsAppPage();
    if (state.page === 'platform-users') return renderPlatformUsersPage();
    if (state.page === 'platform-roles') return renderPlatformRolesPage();
    if (state.page === 'permissions') return renderPermissionsPage();
    return renderOverviewPage();
  }

  function renderOverviewPage() {
    const canSeePlanBilling = ['plans.read', 'features.read', 'subscriptions.read'].some(
      hasPermission,
    );
    const canSeeCustomerService = [
      'customers.read',
      'customers.review',
      'customers.manage',
      'customers.manage_all',
      'customers.activate',
    ].some(hasPermission);
    const metrics = [];
    if (hasPermission('platform.read')) {
      metrics.push(
        `<article class="pw-metric" aria-busy="${!state.tenantsLoaded}"><span>العيادات المحمّلة</span><strong>${state.tenantsLoaded ? state.tenants.length : '…'}</strong><small>${state.tenantsLoaded ? 'حتى ١٠٠ سجل في الصفحة' : 'جارٍ تحميل العيادات…'}</small></article>`,
      );
    }
    if (hasPermission('subscriptions.read')) {
      const active = state.subscriptions.filter((item) => item.effectiveStatus === 'ACTIVE').length;
      metrics.push(
        `<article class="pw-metric" aria-busy="${!state.subscriptionsLoaded}"><span>الاشتراكات الفعالة</span><strong>${state.subscriptionsLoaded ? active : '…'}</strong><small>${state.subscriptionsLoaded ? 'حسب الحالة الفعلية للخادم' : 'جارٍ تحميل الاشتراكات…'}</small></article>`,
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
      canSeePlanBilling
        ? '<a class="pw-quick-link" href="/platform-saas/"><span><strong>الخطط والفوترة</strong><small>الخطط والميزات والتحويلات البنكية</small></span><b aria-hidden="true">←</b></a>'
        : '',
      hasPermission('platform.manage')
        ? `<a class="pw-quick-link" href="${routeHash('catalog')}"><span><strong>استقبال الطلبات</strong><small>الباقات والشروط وحالة الاستقبال</small></span><b aria-hidden="true">←</b></a>`
        : '',
      canSeeCustomerService
        ? '<a class="pw-quick-link" href="/customer-admin/"><span><strong>صندوق العملاء</strong><small>راجع الطلبات المرسلة والمستندات حسب صلاحياتك</small></span><b aria-hidden="true">←</b></a>'
        : '',
      hasPermission('platform_users.read')
        ? `<a class="pw-quick-link" href="${routeHash('platform-users')}"><span><strong>حسابات المسؤولين</strong><small>الدعوات والأدوار وحالة الحساب</small></span><b aria-hidden="true">←</b></a>`
        : '',
      hasPermission('roles.read')
        ? `<a class="pw-quick-link" href="${routeHash('platform-roles')}"><span><strong>أدوار المنصة</strong><small>عرض الصلاحيات المعرّفة لكل دور</small></span><b aria-hidden="true">←</b></a>`
        : '',
      `<a class="pw-quick-link" href="${routeHash('permissions')}"><span><strong>صلاحياتي</strong><small>نطاق الوصول الممنوح لحسابك</small></span><b aria-hidden="true">←</b></a>`,
    ].filter(Boolean);
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">مساحة المنصة</span><h1>نظرة عامة</h1><p>ملخص واضح وروابط مباشرة؛ كل مهمة لها صفحة مستقلة.</p></div></div>
      <div class="pw-metrics">${metrics.join('')}</div>
      <div class="pw-overview-grid">
        <section class="platform-card pw-panel"><div class="platform-card-head"><div><h2>الوصول السريع</h2><p class="platform-muted">انتقل مباشرة إلى المهمة المطلوبة.</p></div></div><div class="pw-quick-list">${quickLinks.join('')}</div></section>
        <aside class="pw-boundary"><strong>نطاق إدارة المنصة</strong><p>تظهر روابط الصفحات حسب صلاحيات الخادم. افتح صندوق العملاء لمراجعة الطلبات المرسلة والمستندات؛ لا تظهر المسودات ولا تتاح البيانات إلا للحسابات المخوّلة.</p><a href="${routeHash('permissions')}">عرض الصلاحيات ←</a></aside>
      </div>
    </section>`;
  }

  function renderClinicsPage() {
    const directory = state.tenants.length
      ? `<div class="platform-list pw-tenant-list">${state.tenants.map(renderTenant).join('')}</div><div class="platform-empty search-empty" hidden>لا توجد عيادة مطابقة لعبارة البحث.</div>`
      : '<div class="platform-empty">لا توجد عيادات لعرضها.</div>';
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">دليل المنصة</span><h1>العيادات والعملاء</h1><p>قائمة عملاء ثنارة من العيادات، مع حالة كل مؤسسة وملفها.</p></div></div>
      ${
        hasPermission('platform.manage')
          ? `<details class="platform-card pw-create-panel"><summary>إنشاء عيادة جديدة</summary><form class="platform-form pw-create-form" data-form="tenant">
            <label class="field"><span>المعرّف المختصر *</span><input name="slug" maxlength="63" required dir="ltr" autocomplete="off" placeholder="clinic-name"></label>
            <label class="field"><span>الاسم القانوني *</span><input name="legalName" maxlength="191" required></label>
            <label class="field"><span>الاسم الظاهر</span><input name="displayName" maxlength="191"></label>
            <label class="field"><span>جوال مسؤول العيادة *</span><input name="clinicAdminPhone" type="tel" dir="ltr" autocomplete="tel" required maxlength="40" placeholder="+9665xxxxxxxx"></label>
            <label class="field"><span>بريد مسؤول العيادة</span><input name="clinicAdminEmail" type="email" dir="ltr" autocomplete="email" maxlength="254" placeholder="admin@clinic.sa"></label>
            <p class="platform-muted">ينشئ هذا الطلب حساب مسؤول ويحفظ موقع العيادة كمسودة غير منشورة. لا ينشئ اشتراكًا أو فاتورة. احفظ كلمة المرور المؤقتة التي ستظهر بعد الإنشاء؛ لا تُرسل تلقائيًا.</p>
            <button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ إنشاء العيادة والحساب…' : 'إنشاء العيادة والحساب'}</button>
          </form></details>`
          : ''
      }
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
    const launchKit = state.clinicLaunchKit?.tenantId === tenant.id ? state.clinicLaunchKit : null;
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">ملف المؤسسة</span><h1><bdi data-locale-skip>${esc(tenant.displayName || tenant.legalName)}</bdi></h1><p><bdi data-locale-skip>${esc(tenant.legalName)}</bdi> · <bdi dir="ltr">${esc(tenant.slug)}</bdi></p></div><a class="btn btn-secondary" href="${routeHash('clinics')}">العودة إلى العيادات</a></div>
      ${launchKit ? `<section class="platform-card" aria-live="polite"><div class="platform-card-head"><div><h2>تم تجهيز حساب المسؤول ومسودة الموقع</h2><p class="platform-muted">بيانات كلمة المرور المؤقتة موجودة في ذاكرة هذه الصفحة فقط؛ انسخها واحفظها في مكان آمن الآن.</p></div></div>${launchKit.clinicSlug ? `<p>النطاق الفرعي المقترح: <code dir="ltr">https://${esc(launchKit.clinicSlug)}.thanarah.com</code></p><p class="platform-muted">أضف هذا النطاق يدويًا في Replit Publishing، ثم طبّق سجلات DNS التي يعرضها Replit. لا ينشئ النظام نطاقًا أو شهادة تلقائيًا.</p>` : ''}${launchKit.clinicSiteStatus === 'PUBLISHED' && launchKit.clinicSiteUrl ? `<p>موقع العيادة المنشور عبر المسار الداخلي: <a href="${esc(launchKit.clinicSiteUrl)}" target="_blank" rel="noopener" dir="ltr">${esc(window.location.origin + launchKit.clinicSiteUrl)}</a></p>${launchKit.clinicAdminLoginUrl ? `<p>دخول مسؤول العيادة: <a href="${esc(launchKit.clinicAdminLoginUrl)}" target="_blank" rel="noopener" dir="ltr">${esc(window.location.origin + launchKit.clinicAdminLoginUrl)}</a></p>` : ''}` : '<p class="platform-muted">حالة الموقع: مسودة غير منشورة. لن يظهر للزوار حتى يراجعه المسؤول وينشره من محرر الموقع.</p>'}<p>البريد: <code dir="ltr">${esc(launchKit.adminCredentials.email)}</code></p><p>الجوال: <code dir="ltr">${esc(launchKit.adminCredentials.clinicPhone)}</code></p><p>كلمة المرور المؤقتة: <code dir="ltr">${esc(launchKit.adminCredentials.temporaryPassword)}</code></p><p class="platform-muted">يُطلب تغيير كلمة المرور عند أول دخول. لم يُرسل البريد أو رسالة الجوال آليًا.</p></section>` : ''}
      <div class="pw-tenant-summary"><span>حالة المؤسسة <strong>${esc(tenantStatus(tenant.status))}</strong></span><span>المعرّف <code dir="ltr">${esc(tenant.slug)}</code></span><span>النطاق المقترح <code dir="ltr">https://${esc(tenant.slug)}.thanarah.com</code> · يتطلب ربطًا يدويًا في Replit</span></div>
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
        const text =
          `${tenantLabel} ${item.planId || ''} ${subscriptionStatus(item.effectiveStatus)}`.toLocaleLowerCase();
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
        ${
          state.subscriptions.length
            ? `<div class="pw-table-wrap"><table class="pw-table"><thead><tr><th>العيادة</th><th>الخطة</th><th>الحالة الفعلية</th><th>بداية الفترة</th><th>نهاية الفترة</th></tr></thead><tbody>${rows}</tbody></table></div><div class="platform-empty pw-search-empty" hidden>لا توجد اشتراكات مطابقة لعبارة البحث.</div>`
            : '<div class="platform-empty">لا توجد اشتراكات لعرضها.</div>'
        }
      </section>
    </section>`;
  }

  function renderCatalogPage() {
    if (state.catalogLoaded || state.catalogLoading) {
      return `<section class="platform-page"><div class="platform-head pw-page-head"><div><span class="eyebrow">إدارة المنصة</span><h1>استقبال الطلبات</h1><p>مسودة الشروط والباقات وحالة استقبال الطلبات.</p></div></div>${window.PlatformCustomerCatalog.render(
        state.catalogRecord,
        {
          loading: state.catalogLoading,
          error: state.catalogError,
          success: state.catalogSuccess,
          saving: state.catalogSaving,
          operation: state.catalogOperation,
        },
      )}</section>`;
    }
    return `<section class="platform-page"><div class="platform-head pw-page-head"><div><span class="eyebrow">إدارة المنصة</span><h1>استقبال الطلبات</h1><p>إعداد مسار الطلبات الأولية والكتالوج التجاري.</p></div></div><section class="platform-card"><p class="platform-muted">يتم تحميل الإعدادات عند فتح هذه الصفحة فقط.</p><button class="btn btn-secondary" type="button" data-action="catalog-load">تحميل إعدادات استقبال الطلبات</button></section></section>`;
  }

  function stopWhatsAppPolling() {
    if (state.whatsappPollTimer) {
      clearTimeout(state.whatsappPollTimer);
      state.whatsappPollTimer = null;
    }
  }

  function syncWhatsAppPolling() {
    stopWhatsAppPolling();
    const ws = state.whatsappStatus;
    if (
      state.page === 'whatsapp' &&
      ws?.enabled &&
      (ws.state === 'CONNECTING' || ws.state === 'QR_READY')
    ) {
      state.whatsappPollTimer = setTimeout(async () => {
        state.whatsappPollTimer = null;
        if (state.page !== 'whatsapp') return;
        await loadWhatsAppStatus();
        render();
      }, 4000);
    }
  }

  async function loadWhatsAppStatus() {
    state.whatsappLoading = true;
    state.whatsappError = '';
    try {
      state.whatsappStatus = await api.getPlatformWhatsAppBaileysStatus();
      state.whatsappLoaded = true;
    } catch (error) {
      state.whatsappError = message(error);
    } finally {
      state.whatsappLoading = false;
      syncWhatsAppPolling();
    }
  }

  function renderWhatsAppPage() {
    const ws = state.whatsappStatus || {
      enabled: false,
      state: 'DISABLED',
      qrDataUrl: null,
      connectedPhone: null,
      lastError: null,
      updatedAt: null,
    };
    const stateLabel =
      {
        DISABLED: 'معطّل',
        DISCONNECTED: 'غير متصل',
        CONNECTING: 'جارٍ الاتصال…',
        QR_READY: 'بانتظار مسح رمز QR',
        CONNECTED: 'متصل وجاهز للإرسال',
      }[ws.state] || ws.state;
    const statusClass =
      ws.state === 'CONNECTED'
        ? ''
        : ws.state === 'QR_READY' || ws.state === 'CONNECTING'
          ? 'suspended'
          : 'deactivated';
    return `<section class="platform-page">
      <div class="platform-head pw-page-head">
        <div>
          <span class="eyebrow">إدارة المنصة · قناة الرسائل</span>
          <h1>واتساب عبر Baileys</h1>
          <p>تفعيل إرسال رموز التحقق لبوابة المريض عبر واتساب من لوحة الأدمن مع حفظ الجلسة في MongoDB.</p>
        </div>
        <button class="btn btn-secondary" type="button" data-action="whatsapp-refresh" ${state.whatsappSaving ? 'disabled' : ''}>تحديث الحالة</button>
      </div>
      ${state.whatsappError ? `<div class="platform-alert error" role="alert">${esc(state.whatsappError)}</div>` : ''}
      <section class="platform-card">
        <div class="platform-card-head">
          <div>
            <h2>حالة الاتصال</h2>
            <p class="platform-muted">${ws.connectedPhone ? `الرقم المرتبط: <span dir="ltr">${esc(ws.connectedPhone)}</span>` : 'لا يوجد رقم مرتبط حالياً.'}</p>
          </div>
          <span class="platform-status ${statusClass}">${esc(stateLabel)}</span>
        </div>
        ${ws.lastError ? `<p class="platform-alert error" role="alert">${esc(ws.lastError)}</p>` : ''}
        <div class="platform-actions" style="margin-top:16px;display:flex;flex-wrap:wrap;gap:10px;">
          <button class="btn ${ws.enabled ? 'btn-secondary' : 'btn-primary'}" type="button" data-action="whatsapp-toggle" data-enabled="${ws.enabled ? 'false' : 'true'}" ${state.whatsappSaving ? 'disabled' : ''}>
            ${state.whatsappSaving ? 'جارٍ التنفيذ…' : ws.enabled ? 'إيقاف واتساب (Baileys)' : 'تفعيل واتساب (Baileys)'}
          </button>
          ${ws.enabled ? `<button class="btn btn-secondary" type="button" data-action="whatsapp-reconnect" ${state.whatsappSaving ? 'disabled' : ''}>إعادة الاتصال / رمز QR جديد</button>` : ''}
          ${ws.enabled || ws.connectedPhone ? `<button class="btn btn-quiet" type="button" data-action="whatsapp-logout" ${state.whatsappSaving ? 'disabled' : ''}>تسجيل الخروج ومسح الجلسة</button>` : ''}
        </div>
        ${
          ws.qrDataUrl
            ? `<div style="margin-top:20px;padding:18px;border:1px solid rgba(28,92,60,0.16);border-radius:14px;background:#fff;display:inline-flex;flex-direction:column;align-items:center;gap:10px;">
                <strong>امسح رمز QR من تطبيق واتساب (الأجهزة المرتبطة)</strong>
                <img src="${esc(ws.qrDataUrl)}" alt="WhatsApp Baileys QR" width="260" height="260" style="display:block;border-radius:8px;" />
                <small class="platform-muted">تتحدث الحالة تلقائياً فور إتمام الربط.</small>
              </div>`
            : ws.state === 'CONNECTING'
              ? '<p class="platform-muted" style="margin-top:14px;">جارٍ تجهيز جلسة واتساب وتوليد رمز QR…</p>'
              : ''
        }
      </section>
    </section>`;
  }

  const platformRoleLabels = {
    OWNER: 'مالك المنصة',
    SUPER_ADMIN: 'مسؤول أعلى',
    PLATFORM_ADMIN: 'مسؤول المنصة',
    SECURITY_ADMIN: 'مسؤول الأمان',
    SUPPORT_ADMIN: 'دعم المنصة',
  };

  function platformRoleLabel(code) {
    return platformRoleLabels[code] || code;
  }

  function platformUserStatus(status) {
    return (
      {
        ACTIVE: ['نشط', ''],
        INACTIVE: ['بانتظار التفعيل', 'pending'],
        SUSPENDED: ['موقوف', 'suspended'],
      }[status] || [status || 'غير معروف', '']
    );
  }

  function canAssignPlatformRole(role) {
    if (!role || !role.permissionCodes?.every((code) => hasPermission(code))) return false;
    return role.code !== 'OWNER' || state.roleCodes.includes('OWNER');
  }

  function platformRoleCheckboxes(selected = []) {
    const options = state.platformRoles.filter(canAssignPlatformRole);
    if (!options.length) {
      return '<p class="platform-muted">لا يوجد دور يمكنك إسناده وفق صلاحيات حسابك الحالية.</p>';
    }
    return `<div class="platform-role-options">${options
      .map(
        (role) => `
      <label class="platform-role-option">
        <input type="checkbox" name="roleCodes" value="${esc(role.code)}" ${selected.includes(role.code) ? 'checked' : ''}>
        <span><strong>${esc(platformRoleLabel(role.code))}</strong><small>${esc(role.code)}</small></span>
      </label>`,
      )
      .join('')}</div>`;
  }

  function renderPlatformUsersPage() {
    const canInvite =
      hasPermission('platform_users.create') &&
      hasPermission('platform_users.assign_roles') &&
      hasPermission('roles.assign');
    const canAssignRoles =
      hasPermission('platform_users.assign_roles') && hasPermission('roles.assign');
    const canEditUserRoles = (user) =>
      canAssignRoles &&
      user.id !== state.currentUserId &&
      (!user.roleCodes.includes('OWNER') || state.roleCodes.includes('OWNER')) &&
      user.roleCodes.every((code) =>
        canAssignPlatformRole(state.platformRoles.find((role) => role.code === code)),
      );
    const users = state.platformUsers.length
      ? `<div class="platform-admin-users">${state.platformUsers
          .map((user) => {
            const [statusLabel, statusClass] = platformUserStatus(user.status);
            const roleBadges = (user.roleCodes || [])
              .map(
                (code) =>
                  `<span class="platform-role-badge">${esc(platformRoleLabel(code))}</span>`,
              )
              .join('');
            const canSuspend =
              hasPermission('platform_users.disable') &&
              user.status === 'ACTIVE' &&
              user.id !== state.currentUserId;
            const canEnable =
              hasPermission('platform_users.enable') &&
              user.status === 'SUSPENDED' &&
              user.id !== state.currentUserId;
            const canReissue = hasPermission('platform_users.update') && user.status === 'INACTIVE';
            return `<article class="platform-admin-user">
            <div class="platform-admin-user-main">
              <div><h3>${esc(user.fullName)}</h3><p dir="ltr">${esc(user.email)}</p></div>
              <span class="platform-status ${statusClass}">${esc(statusLabel)}</span>
            </div>
            <div class="platform-admin-user-meta"><span>الأدوار</span><div class="platform-role-badges">${roleBadges || '<span class="platform-muted">لا يوجد دور مسند</span>'}</div></div>
            <div class="platform-admin-user-actions">
              ${canEditUserRoles(user) ? `<details class="platform-inline-editor"><summary>تعديل الأدوار</summary><form data-form="platform-user-roles" data-user-id="${esc(user.id)}">${platformRoleCheckboxes(user.roleCodes)}<button class="btn btn-secondary" type="submit" ${state.saving ? 'disabled' : ''}>حفظ الأدوار</button></form></details>` : ''}
              ${canSuspend ? `<button class="btn btn-quiet" type="button" data-action="platform-user-status" data-id="${esc(user.id)}" data-status="SUSPENDED">إيقاف الحساب</button>` : ''}
              ${canEnable ? `<button class="btn btn-quiet" type="button" data-action="platform-user-status" data-id="${esc(user.id)}" data-status="ACTIVE">إعادة تفعيل</button>` : ''}
              ${canReissue ? `<button class="btn btn-quiet" type="button" data-action="platform-user-reissue" data-id="${esc(user.id)}">إعادة إصدار رابط التفعيل</button>` : ''}
            </div>
            <small class="platform-muted">أُنشئ ${esc(formatPlatformDate(user.createdAt))}</small>
          </article>`;
          })
          .join('')}</div>`
      : '<div class="platform-empty">لا توجد حسابات مطابقة.</div>';
    const pageCount = Math.max(1, Math.ceil(state.platformUsersTotal / ADMIN_PAGE_SIZE));
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">إدارة الوصول</span><h1>حسابات مسؤولي المنصة</h1><p>إدارة فريق المنصة فقط؛ لا تعرض هذه الصفحة بيانات المرضى أو طلبات العيادات.</p></div><button class="btn btn-secondary" type="button" data-action="platform-users-refresh">تحديث</button></div>
      ${state.setupLink ? `<section class="platform-card platform-invite-result" role="status"><div><strong>رابط تفعيل لمرة واحدة</strong><p>انسخه وأرسله للمسؤول خارج النظام. ينتهي بعد ٤٨ ساعة ولا يمكن استرجاعه بعد مغادرة الصفحة.</p></div><div class="platform-copy-link"><input dir="ltr" readonly value="${esc(state.setupLink)}" aria-label="رابط التفعيل"><button class="btn btn-secondary" type="button" data-action="copy-platform-invite">نسخ الرابط</button></div></section>` : ''}
      ${
        canInvite
          ? `<details class="platform-card platform-invite-panel"><summary>دعوة مسؤول جديد</summary><form class="platform-form" data-form="platform-admin-invite">
        <label class="field"><span>الاسم الكامل *</span><input name="fullName" maxlength="191" autocomplete="name" required></label>
        <label class="field"><span>البريد الإلكتروني *</span><input name="email" type="email" maxlength="254" dir="ltr" autocomplete="email" required></label>
        <fieldset class="platform-role-fieldset"><legend>الدور المبدئي *</legend>${state.platformRolesLoaded ? platformRoleCheckboxes() : '<p class="platform-muted">تعذّر تحميل قائمة الأدوار.</p>'}</fieldset>
        <p class="platform-muted">لن تُعرض كلمة مرور. سينشأ رابط تفعيل مؤقت، ويختار المسؤول كلمة مروره بنفسه.</p>
        <button class="btn btn-primary" type="submit" ${state.saving || !state.platformRolesLoaded ? 'disabled' : ''}>${state.saving ? 'جارٍ إنشاء الدعوة…' : 'إنشاء رابط التفعيل'}</button>
      </form></details>`
          : ''
      }
      <section class="platform-card platform-users-directory">
        <div class="platform-card-head"><div><h2>الحسابات</h2><p class="platform-muted">${state.platformUsersTotal} حسابًا · صفحة ${state.platformUsersPage} من ${pageCount}</p></div></div>
        <form class="platform-user-search" data-form="platform-user-search"><label class="field"><span>بحث بالاسم أو البريد</span><input type="search" name="search" maxlength="120" value="${esc(state.platformUsersSearch)}" autocomplete="off"></label><button class="btn btn-secondary" type="submit">بحث</button></form>
        ${users}
        ${pageCount > 1 ? `<div class="platform-pagination"><button class="btn btn-secondary" type="button" data-action="platform-users-page" data-page="${state.platformUsersPage - 1}" ${state.platformUsersPage <= 1 ? 'disabled' : ''}>السابق</button><span>${state.platformUsersPage} / ${pageCount}</span><button class="btn btn-secondary" type="button" data-action="platform-users-page" data-page="${state.platformUsersPage + 1}" ${state.platformUsersPage >= pageCount ? 'disabled' : ''}>التالي</button></div>` : ''}
      </section>
    </section>`;
  }

  function renderPlatformRolesPage() {
    const roles = state.platformRoles
      .map((role) => {
        const permissions = role.permissionCodes
          .map(
            (code) => `<span class="platform-permission-chip">${esc(permissionLabel(code))}</span>`,
          )
          .join('');
        return `<article class="platform-role-card"><div class="platform-role-card-head"><div><span class="eyebrow">${esc(role.code)}</span><h2>${esc(platformRoleLabel(role.code))}</h2></div><span class="platform-status">${role.permissionCodes.length} صلاحية</span></div><div class="platform-role-permissions">${permissions || '<span class="platform-muted">لا توجد صلاحيات مسجلة.</span>'}</div></article>`;
      })
      .join('');
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">التحكم في الوصول</span><h1>أدوار المنصة</h1><p>الأدوار الحالية وصلاحياتها الفعلية من الخادم. تعريفات الأدوار محمية من التعديل من هذه الصفحة.</p></div></div>
      ${roles ? `<div class="platform-role-directory">${roles}</div>` : '<div class="platform-empty">لا توجد أدوار مهيأة في قاعدة البيانات.</div>'}
    </section>`;
  }

  function permissionScope(permission) {
    return (
      {
        'platform.read': 'قراءة دليل العيادات وبياناتها التشغيلية الأساسية.',
        'subscriptions.read': 'قراءة حالة الاشتراكات والفترات الفعلية.',
        'plans.read': 'قراءة تعريفات الخطط المتاحة.',
        'features.read': 'قراءة مزايا الخطط وإعداداتها.',
        'platform.manage':
          'إنشاء العيادات وإدارة حالتها وعضوياتها وتخزينها وكتالوجها وفق قيود الخادم.',
        'subscriptions.manage': 'إسناد الاشتراكات وتغييرها وفق قيود الخادم.',
      }[permission] || 'صلاحية يحدد نطاقها الخادم.'
    );
  }

  function renderPermissionsPage() {
    const granted = new Set(state.permissions);
    const allPermissions = Object.keys(window.PlatformPermissionLabels || {});
    const permissions = allPermissions.length
      ? allPermissions
          .map((permission) => {
            const isGranted = granted.has(permission);
            return `<article class="pw-permission-row ${isGranted ? 'is-granted' : 'is-denied'}">
            <div><strong>${esc(permissionLabel(permission))}</strong><p>${esc(permissionScope(permission))}</p></div>
            <div class="pw-permission-meta"><span class="pw-access-status">${isGranted ? 'ممنوحة' : 'غير ممنوحة'}</span><code dir="ltr">${esc(permission)}</code></div>
          </article>`;
          })
          .join('')
      : '<div class="platform-empty">تعذّر تحميل قائمة الصلاحيات.</div>';
    return `<section class="platform-page">
      <div class="platform-head pw-page-head"><div><span class="eyebrow">حساب مسؤول المنصة</span><h1>صلاحياتي</h1><p>عرض للقراءة فقط لما يسمح به حسابك داخل لوحة المنصة.</p></div></div>
      <section class="platform-card pw-permissions"><div class="platform-card-head"><div><h2>الصلاحيات الحالية</h2><p class="platform-muted">تُقرأ من جلسة المنصة ولا يمكن تعديلها من هذه الصفحة.</p></div><span class="platform-status">${state.permissions.length}</span></div>${permissions}</section>
      <p class="platform-muted pw-scope-note">الخادم يتحقق من كل إجراء. ظهور رابط لا يمنح صلاحية جديدة؛ راجع طلبات العملاء من صندوق العملاء إذا كانت صلاحيات حسابك تسمح بذلك.</p>
    </section>`;
  }

  function renderSubscriptionSnapshot() {
    const rows = state.subscriptions.filter((item) => item.effectiveStatus === 'ACTIVE');
    if (state.loading)
      return '<section class="platform-card overview-subscriptions"><h2>الاشتراكات الفعالة</h2><div class="platform-empty" aria-busy="true">جارٍ تحميل حالة الاشتراكات…</div></section>';
    return `<section class="platform-card overview-subscriptions"><div class="platform-card-head"><div><h2>الاشتراكات الفعالة</h2><p class="platform-muted">الحالة الفعلية كما أعادها الخادم، لا الحالة المسجلة فقط.</p></div><span class="platform-status">${rows.length} فعالة</span></div>${
      rows.length
        ? `<div class="active-subscription-list">${rows
            .map((item) => {
              const clinic = state.tenants.find((tenantItem) => tenantItem.id === item.tenantId);
              return `<article class="active-subscription"><div><strong>${esc(clinic?.displayName || clinic?.legalName || 'عيادة غير مدرجة في الصفحة')}</strong></div><span class="platform-status">${esc(subscriptionStatus(item.effectiveStatus))}</span><a class="subscription-details-link" href="/platform-saas/#subscriptions">تفاصيل الاشتراك</a></article>`;
            })
            .join('')}</div>`
        : '<div class="platform-empty">لا توجد اشتراكات فعالة حاليًا.</div>'
    }</section>`;
  }

  function onInput(event) {
    const input = event.target;
    if (input?.matches?.('[data-tenant-search]')) {
      const query = input.value.trim().toLocaleLowerCase();
      const items = Array.from(app.querySelectorAll('.platform-item'));
      items.forEach((item) => {
        item.hidden = !item.textContent.toLocaleLowerCase().includes(query);
      });
      const empty = app.querySelector('.search-empty');
      if (empty) empty.hidden = !query || items.some((item) => !item.hidden);
    }
    if (input?.matches?.('[data-subscription-search]')) {
      const query = input.value.trim().toLocaleLowerCase();
      const rows = Array.from(app.querySelectorAll('[data-subscription-item]'));
      rows.forEach((row) => {
        row.hidden = !row.dataset.search.includes(query);
      });
      const empty = app.querySelector('.pw-search-empty');
      if (empty) empty.hidden = !query || rows.some((row) => !row.hidden);
    }
  }

  function renderTenant(tenant) {
    const action =
      tenant.status === 'ACTIVE' ? 'suspend' : tenant.status === 'SUSPENDED' ? 'activate' : '';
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
    return `${renderTenantStorage(tenant)}<section class="platform-card" style="margin-top:16px"><div class="platform-card-head"><div><h2>عضويات <bdi data-locale-skip>${esc(tenant.displayName || tenant.legalName)}</bdi></h2><p class="platform-muted"><bdi data-locale-skip>${esc(tenant.slug)}</bdi> · ${state.memberships.length} عضوية</p></div></div>${hasPermission('platform.manage') ? `<form class="platform-form" data-form="membership"><label class="field"><span>بريد الحساب أو معرّف المنصة *</span><input name="platformUser" required maxlength="254" dir="ltr" autocomplete="off" placeholder="name@example.com أو UUID"></label><button class="btn btn-primary" type="submit" ${state.saving || tenant.status !== 'ACTIVE' ? 'disabled' : ''}>إضافة عضوية</button><p class="platform-muted">أدخل بريد حساب موجود أو معرّف الحساب. تبدأ العضوية بانتظار التفعيل ولا تمنح دورًا تلقائيًا.</p>${tenant.status !== 'ACTIVE' ? '<p class="platform-muted">فعّل المؤسسة قبل إضافة عضويات.</p>' : ''}</form>` : ''}<p class="platform-muted">يمكن لمسؤول المنصة تعيين المالك الأول لعضوية نشطة فقط إذا لم يكن للعيادة مالك حالي؛ يرفض الخادم التكرار.</p><div class="platform-members">${state.membershipsLoading ? '<div class="platform-empty" aria-busy="true">جارٍ تحميل العضويات…</div>' : state.memberships.length ? state.memberships.map(renderMembership).join('') : '<div class="platform-empty">لا توجد عضويات لهذه المؤسسة.</div>'}</div></section>`;
  }

  function renderMembership(membership) {
    const actions =
      {
        INVITED: [
          ['activate', 'تفعيل'],
          ['remove', 'إزالة'],
        ],
        ACTIVE: [
          ['suspend', 'إيقاف'],
          ['remove', 'إزالة'],
        ],
        SUSPENDED: [
          ['activate', 'إعادة تفعيل'],
          ['remove', 'إزالة'],
        ],
        REMOVED: [],
      }[membership.status] || [];
    const visibleActions = hasPermission('platform.manage') ? actions : [];
    const tenant = selectedTenant();
    const canBootstrapOwner =
      hasPermission('platform.manage') &&
      tenant?.status === 'ACTIVE' &&
      membership.status === 'ACTIVE' &&
      Boolean(state.currentUserId) &&
      membership.platformUserId !== state.currentUserId;
    const ownerAction = canBootstrapOwner
      ? `<button class="btn btn-quiet" type="button" data-action="bootstrap-tenant-owner" data-membership-id="${esc(membership.id)}" data-user-id="${esc(membership.platformUserId)}" ${state.ownerBootstrapSavingId ? 'disabled' : ''}>${state.ownerBootstrapSavingId === membership.id ? 'جارٍ الإعداد…' : 'تعيين المالك الأول'}</button>`
      : '';
    return `<article class="platform-member" data-id="${esc(membership.id)}"><div><strong>${membershipStatus(membership.status)}</strong><br><code>${esc(membership.platformUserId)}</code></div>${visibleActions.length || ownerAction ? `<div class="platform-actions">${visibleActions.map(([action, label]) => `<button class="btn btn-quiet" type="button" data-action="membership-status" data-id="${esc(membership.id)}" data-status="${action}">${label}</button>`).join('')}${ownerAction}</div>` : ''}</article>`;
  }

  async function onSubmit(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    const data = new FormData(form);
    if (form.dataset.form === 'platform-login') {
      const email = String(data.get('email') || '').trim();
      const password = String(data.get('password') || '');
      state.notice = '';
      state.saving = true;
      renderSignIn('', email);
      try {
        await api.login(email, password);
        state.saving = false;
        if (api.lastLoginMeta?.mustChangePassword) {
          state.passwordChangeEmail = email;
          state.passwordChangeError = '';
          renderPasswordChange();
          return;
        }
        await loadTenants();
        await activateCurrentPage();
      } catch (error) {
        state.saving = false;
        renderSignIn(signInMessage(error), email);
      }
      return;
    }
    if (form.dataset.form === 'platform-password-change') {
      const currentPassword = String(data.get('currentPassword') || '');
      const newPassword = String(data.get('newPassword') || '');
      const confirmPassword = String(data.get('confirmPassword') || '');
      if (
        !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{12,128}$/u.test(newPassword) ||
        newPassword !== confirmPassword
      ) {
        renderPasswordChange('تحقق من تطابق كلمة المرور الجديدة ومتطلبات قوتها.');
        return;
      }
      const button = form.querySelector('button[type="submit"]');
      state.saving = true;
      if (button) {
        button.disabled = true;
        button.textContent = 'جارٍ التغيير…';
      }
      try {
        await api.changePassword(currentPassword, newPassword);
        await api.clearSession();
        state.saving = false;
        state.passwordChangeError = '';
        state.notice = 'تم تغيير كلمة المرور. سجّل الدخول الآن بالكلمة الجديدة.';
        const email = state.passwordChangeEmail;
        state.passwordChangeEmail = '';
        renderSignIn('', email);
      } catch (error) {
        state.saving = false;
        const errorMessage =
          error?.code === 'AUTH_INVALID_CREDENTIALS'
            ? 'كلمة المرور المؤقتة غير صحيحة.'
            : error?.message || 'تعذر تغيير كلمة المرور.';
        renderPasswordChange(errorMessage);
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
      if (form.dataset.form === 'platform-user-search') {
        state.platformUsersSearch = String(data.get('search') || '').trim();
        state.platformUsersPage = 1;
        await loadPlatformUsers();
        state.saving = false;
        render();
        return;
      } else if (form.dataset.form === 'platform-admin-invite') {
        const roleCodes = data.getAll('roleCodes').map((value) => String(value));
        if (!roleCodes.length) throw new Error('اختر دورًا واحدًا على الأقل.');
        const invitation = await api.invitePlatformAdminUser({
          email: String(data.get('email') || ''),
          fullName: String(data.get('fullName') || ''),
          roleCodes,
        });
        state.setupLink = `${window.location.origin}/platform-user-setup/#${encodeURIComponent(invitation.setupToken)}`;
        state.success = 'تم إنشاء الحساب المعلّق. انسخ رابط التفعيل وأرسله للمسؤول.';
        state.platformUsersLoaded = false;
        await loadPlatformUsers();
        state.saving = false;
        render();
        return;
      } else if (form.dataset.form === 'platform-user-roles') {
        const roleCodes = data.getAll('roleCodes').map((value) => String(value));
        if (!roleCodes.length) throw new Error('يجب اختيار دور واحد على الأقل.');
        await api.replacePlatformAdminUserRoles(form.dataset.userId, roleCodes);
        state.success = 'تم تحديث أدوار الحساب وإبطال جلساته السابقة.';
        state.platformUsersLoaded = false;
        await loadPlatformUsers();
        state.saving = false;
        render();
        return;
      } else if (form.dataset.form === 'tenant') {
        const tenant = await api.createPlatformTenant({
          slug: String(data.get('slug') || ''),
          legalName: String(data.get('legalName') || ''),
          displayName: String(data.get('displayName') || '').trim() || undefined,
          clinicAdminPhone: String(data.get('clinicAdminPhone') || ''),
          clinicAdminEmail: String(data.get('clinicAdminEmail') || '').trim() || undefined,
        });
        state.clinicLaunchKit = tenant.clinicLaunch || null;
        state.selectedId = tenant.id;
        state.success = tenant.clinicLaunch
          ? 'تم إنشاء العيادة والحساب؛ انسخ كلمة المرور المؤقتة من أعلى ملف العيادة الآن.'
          : 'تم إنشاء المؤسسة، لكن حساب العيادة لم يُنشأ. راجع حالة التهيئة.';
        nextRoute = routeHash('clinic-detail', tenant.id);
      } else if (form.dataset.form === 'membership' && state.selectedId) {
        await api.invitePlatformTenantMembership(
          state.selectedId,
          String(data.get('platformUser') || '').trim(),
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
    if (action === 'toggle-nav') {
      setNavigationOpen(!state.navigationOpen);
      return;
    }
    if (action === 'close-nav') {
      setNavigationOpen(false, true);
      return;
    }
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
    if (action === 'whatsapp-refresh') {
      state.whatsappSaving = true;
      state.whatsappError = '';
      render();
      await loadWhatsAppStatus();
      state.whatsappSaving = false;
      return render();
    }
    if (action === 'whatsapp-toggle') {
      const nextEnabled = button.dataset.enabled === 'true';
      state.whatsappSaving = true;
      state.whatsappError = '';
      state.success = '';
      render();
      try {
        state.whatsappStatus = await api.togglePlatformWhatsAppBaileys(nextEnabled);
        state.whatsappLoaded = true;
        state.success = nextEnabled
          ? 'تم تفعيل واتساب (Baileys). امسح رمز QR لإتمام الربط.'
          : 'تم إيقاف قناة واتساب (Baileys).';
      } catch (error) {
        state.whatsappError = message(error);
      } finally {
        state.whatsappSaving = false;
        syncWhatsAppPolling();
        render();
      }
      return;
    }
    if (action === 'whatsapp-reconnect') {
      state.whatsappSaving = true;
      state.whatsappError = '';
      state.success = '';
      render();
      try {
        state.whatsappStatus = await api.reconnectPlatformWhatsAppBaileys();
        state.whatsappLoaded = true;
        state.success = 'تمت إعادة الاتصال بجلسة واتساب.';
      } catch (error) {
        state.whatsappError = message(error);
      } finally {
        state.whatsappSaving = false;
        syncWhatsAppPolling();
        render();
      }
      return;
    }
    if (action === 'whatsapp-logout') {
      if (!window.confirm('سيتم تسجيل الخروج من واتساب ومسح الجلسة المحفوظة. متابعة؟')) {
        return;
      }
      state.whatsappSaving = true;
      state.whatsappError = '';
      state.success = '';
      render();
      try {
        state.whatsappStatus = await api.logoutPlatformWhatsAppBaileys();
        state.whatsappLoaded = true;
        state.success = 'تم تسجيل الخروج ومسح جلسة واتساب.';
      } catch (error) {
        state.whatsappError = message(error);
      } finally {
        state.whatsappSaving = false;
        syncWhatsAppPolling();
        render();
      }
      return;
    }
    if (action === 'platform-users-refresh') {
      state.platformUsersLoaded = false;
      state.saving = true;
      render();
      await loadPlatformUsers();
      state.saving = false;
      return render();
    }
    if (action === 'platform-user-reissue') {
      if (!window.confirm('سيُلغى أي رابط تفعيل سابق ويُنشأ رابط جديد صالح لمدة ٤٨ ساعة. متابعة؟')) {
        return;
      }
      state.saving = true;
      state.error = '';
      state.success = '';
      render();
      try {
        const invitation = await api.reissuePlatformAdminInvitation(button.dataset.id);
        state.setupLink = `${window.location.origin}/platform-user-setup/#${encodeURIComponent(invitation.setupToken)}`;
        state.success = 'تم إصدار رابط جديد. الرابط السابق لم يعد صالحًا.';
      } catch (error) {
        state.error = message(error);
      } finally {
        state.saving = false;
        render();
      }
      return;
    }
    if (action === 'platform-users-page') {
      const page = Number(button.dataset.page);
      const pageCount = Math.max(1, Math.ceil(state.platformUsersTotal / ADMIN_PAGE_SIZE));
      if (!Number.isInteger(page) || page < 1 || page > pageCount) return;
      state.platformUsersPage = page;
      state.saving = true;
      render();
      await loadPlatformUsers();
      state.saving = false;
      return render();
    }
    if (action === 'copy-platform-invite') {
      const input = app.querySelector('.platform-copy-link input');
      if (!input) return;
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
        state.success = 'تم نسخ رابط التفعيل.';
      } catch {
        state.success = 'حدّد الرابط وانسخه يدويًا.';
      }
      return render();
    }
    if (action === 'platform-user-status') {
      const status = button.dataset.status;
      const confirmation =
        status === 'SUSPENDED'
          ? 'سيتم إيقاف الحساب وإبطال جلساته الحالية. هل تريد المتابعة؟'
          : 'سيتم إعادة تفعيل الحساب. هل تريد المتابعة؟';
      if (!window.confirm(confirmation)) return;
      state.saving = true;
      state.error = '';
      state.success = '';
      render();
      try {
        await api.changePlatformAdminUserStatus(button.dataset.id, status);
        state.success =
          status === 'SUSPENDED' ? 'تم إيقاف الحساب وإبطال جلساته.' : 'تمت إعادة تفعيل الحساب.';
        state.platformUsersLoaded = false;
        await loadPlatformUsers();
      } catch (error) {
        state.error = message(error);
      } finally {
        state.saving = false;
        render();
      }
      return;
    }
    if (action === 'catalog-refresh') {
      await loadCustomerCatalog();
      return render();
    }
    if (action === 'catalog-insert-terms-draft') {
      const textarea = document.querySelector(
        '#customer-catalog [name="termsText"]',
      );
      window.ThanarahCatalogTermsDraft?.apply(textarea);
      return;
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
      state.roleCodes = [];
      state.currentUserId = '';
      state.platformUsers = [];
      state.platformUsersTotal = 0;
      state.platformUsersLoaded = false;
      state.platformRoles = [];
      state.platformRolesLoaded = false;
      state.setupLink = '';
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
      if (nextAction === 'remove' && !window.confirm('ستُزال العضوية نهائيًا. هل تريد المتابعة؟'))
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
    if (action === 'bootstrap-tenant-owner') {
      const tenant = selectedTenant();
      const membership = state.memberships.find(
        (item) => item.id === button.dataset.membershipId,
      );
      if (
        !hasPermission('platform.manage') ||
        !tenant ||
        tenant.status !== 'ACTIVE' ||
        membership?.status !== 'ACTIVE' ||
        membership.platformUserId !== button.dataset.userId ||
        membership.platformUserId === state.currentUserId ||
        state.ownerBootstrapSavingId
      )
        return;
      if (
        !window.confirm(
          'سيُعيَّن هذا الحساب مالكًا أولًا وتُجهّز الأدوار الافتراضية للعيادة. يرفض النظام الإجراء إذا كان هناك مالك حالي. متابعة؟',
        )
      )
        return;
      state.ownerBootstrapSavingId = membership.id;
      state.error = '';
      state.success = '';
      render();
      try {
        await api.bootstrapPlatformTenantOwner(tenant.id, membership.platformUserId);
        state.success = 'تم إنشاء الأدوار الافتراضية وتعيين مالك العيادة الأول.';
        state.detailsLoadedFor = '';
        await activateCurrentPage();
      } catch (error) {
        state.error = message(error);
      } finally {
        state.ownerBootstrapSavingId = '';
        render();
      }
      return;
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
          typeof window.prompt === 'function' ? window.prompt('سبب النشر المستقل:') || '' : '';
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
