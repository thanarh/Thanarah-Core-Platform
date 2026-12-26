(function startPatientDirectory() {
  'use strict';

  const api = window.ThanarahApi;
  const historyView = window.ThanarahPatientHistory;
  window.addEventListener('thanarah:authenticated', event => {
    if (event.detail.audience === 'staff') void bootstrap();
  });
  const app = document.getElementById('app');
  const toastRegion = document.getElementById('toast-region');
  const READ = 'tenant.patients.read';
  const MANAGE = 'tenant.patients.manage';
  const HISTORY_PERMISSIONS = [
    'tenant.encounters.patient-history.read',
    'tenant.encounters.diagnoses.read',
    'tenant.encounters.services.read',
  ];
  const ORDER_PERMISSIONS = [
    'tenant.prescriptions.read',
    'tenant.labs.orders.read',
    'tenant.imaging.orders.read',
    'tenant.insurance.read',
  ];
  const HISTORY_PAGE_SIZE = 10;
  const ORDER_PAGE_SIZE = 10;
  const TIMELINE_PAGE_SIZE = 10;
  const PATIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  const PAGE_SIZE = 20;
  const LAST_WORKSPACE_KEY = 'thanarah.last-workspace';
  let workspacePrefetch = null;
  let workspacePrefetchTenantId = null;
  const state = {
    screen: 'boot', workspaces: [], workspace: null, view: 'directory',
    items: [], total: 0, offset: 0, hasNext: false, search: '', status: '',
    loading: false, error: null, requestId: 0, patient: null, detailLoading: false,
    detailError: null, formError: null, formDraft: null, saving: false, profileId: null,
    pendingAction: false, email: '', screenMessage: '',
    patientHistory: null, historyLoading: false, historyError: null, historyOffset: 0,
    clinicalOrders: null, clinicalOrdersLoading: false, clinicalOrdersError: null,
    clinicalOrdersOffset: 0, timelineLimit: TIMELINE_PAGE_SIZE,
    treatmentPlans: null, treatmentPlansLoading: false, treatmentPlansError: null,
    timelineRetryPending: false,
  };

  const escapeHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const itemsOf = (response) => response && Array.isArray(response.items) ? response.items : [];
  const can = (code) => !!state.workspace && Array.isArray(state.workspace.permissionCodes) && state.workspace.permissionCodes.includes(code);
  const hasRead = () => can(READ);
  const hasManage = () => can(MANAGE);
  const canReadHistory = () => HISTORY_PERMISSIONS.every(can);
  const canReadClinicalOrders = () => ORDER_PERMISSIONS.some(can);
  const canReadTreatmentPlans = () => can('tenant.treatment-plans.read');
  const safeMessage = (error) => error && typeof error.message === 'string' ? error.message : 'تعذّر إكمال الطلب. حاول مرة أخرى.';
  const fullName = (patient) => [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(' ');
  const patientName = (patient) => patient.preferredName || fullName(patient) || 'مريض';
  const statusLabel = (status) => status === 'ACTIVE' ? 'نشط' : status === 'INACTIVE' ? 'غير نشط' : status === 'ARCHIVED' ? 'مؤرشف' : 'غير محدد';

  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('change', onChange);
  void bootstrap();

  async function bootstrap() {
    if (!api) return renderScreenCard('تعذّر تحميل الخدمة', 'أعد تحميل الصفحة للتحقق من الاتصال بالخدمة.', false, 'retry-boot');
    try {
      if (!(await api.restoreSession())) { state.screen = 'signin'; render(); return; }
      await loadWorkspaces();
    } catch (error) {
      state.screen = 'boot-error'; state.screenMessage = safeMessage(error); render();
    }
  }

  async function loadWorkspaces() {
    state.screen = 'workspace-loading'; render();
    const candidate = readLastWorkspace();
    workspacePrefetchTenantId = candidate;
    workspacePrefetch = candidate
      ? api.listPatients(candidate, { limit: PAGE_SIZE, offset: 0 })
          .then((response) => ({ tenantId: candidate, response }))
          .catch(() => null)
      : null;
    try {
      state.workspaces = itemsOf(await api.listWorkspaces());
      if (!state.workspaces.length) state.screen = 'no-workspaces';
      else if (state.workspaces.length === 1) { await chooseWorkspace(state.workspaces[0]); return; }
      else state.screen = 'workspace-select';
    } catch (error) {
      if (error && error.status === 401) { expireSession(); return; }
      state.screen = 'workspaces-error'; state.screenMessage = safeMessage(error);
    }
    render();
  }

  async function chooseWorkspace(workspace) {
    if (!workspace || typeof workspace.tenantId !== 'string' || !Array.isArray(workspace.permissionCodes)) {
      state.screen = 'no-workspaces'; render(); return;
    }
    clearPatientState();
    state.workspace = workspace;
    try {
      if (workspace.permissionCodes.includes(READ)) {
        window.sessionStorage.setItem(LAST_WORKSPACE_KEY, workspace.tenantId);
      } else {
        window.sessionStorage.removeItem(LAST_WORKSPACE_KEY);
      }
    } catch (_) {
      /* Workspace persistence is an optional navigation hint only. */
    }
    window.ThanarahWorkspaceNavigation?.setPermissions(
      workspace.permissionCodes,
      workspace.displayName || workspace.slug || '',
    );
    state.screen = 'workspace';
    state.view = hasRead() ? 'directory' : 'no-access';
    state.loading = hasRead() &&
      workspacePrefetchTenantId === workspace.tenantId &&
      !!workspacePrefetch;
    render();
    if (hasRead()) {
      const prefetched = workspacePrefetchTenantId === workspace.tenantId && workspacePrefetch
        ? await workspacePrefetch
        : null;
      if (prefetched && prefetched.tenantId === workspace.tenantId) {
        applyPatientPage(prefetched.response);
        render();
      } else {
        await loadPatients();
      }
      await openRequestedPatient();
    }
  }

  function readLastWorkspace() {
    try {
      const candidate = window.sessionStorage.getItem(LAST_WORKSPACE_KEY) || '';
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(candidate)
        ? candidate
        : null;
    } catch (_) {
      return null;
    }
  }

  function applyPatientPage(response) {
    state.items = itemsOf(response);
    state.total = Number.isFinite(response.total) ? response.total : state.items.length;
    state.offset = Number.isFinite(response.offset)
      ? Math.min(100000, Math.max(0, response.offset))
      : state.offset;
    state.hasNext = !!response.hasNext;
    state.loading = false;
    state.error = null;
  }

  function clearPatientState() {
    state.requestId += 1;
    state.items = []; state.total = 0; state.offset = 0; state.hasNext = false;
    state.search = ''; state.status = ''; state.loading = false; state.error = null;
    state.patient = null; state.profileId = null; state.detailError = null;
    state.formError = null; state.formDraft = null; state.saving = false; state.pendingAction = false;
    state.patientHistory = null; state.historyLoading = false; state.historyError = null; state.historyOffset = 0;
    state.clinicalOrders = null; state.clinicalOrdersLoading = false;
    state.clinicalOrdersError = null; state.clinicalOrdersOffset = 0;
    state.treatmentPlans = null; state.treatmentPlansLoading = false; state.treatmentPlansError = null;
    state.timelineLimit = TIMELINE_PAGE_SIZE;
    state.timelineRetryPending = false;
  }

  function expireSession() {
    clearPatientState();
    state.workspace = null; state.workspaces = []; state.screen = 'signin';
    state.screenMessage = 'انتهت جلسة الدخول. سجّل الدخول مجددًا.';
    render();
  }

  async function loadPatients() {
    if (!hasRead() || !state.workspace) return;
    const requestId = ++state.requestId;
    state.loading = true; state.error = null; render();
    try {
      const response = await api.listPatients(state.workspace.tenantId, {
        search: state.search.trim() || undefined,
        status: state.status || undefined,
        limit: PAGE_SIZE,
        offset: Math.min(100000, Math.max(0, state.offset)),
      });
      if (requestId !== state.requestId) return;
      applyPatientPage(response);
    } catch (error) {
      if (requestId !== state.requestId) return;
      if (error && error.status === 401) { expireSession(); return; }
      state.loading = false; state.error = error;
    }
    render();
  }

  async function openPatient(id) {
    if (!hasRead() || !state.workspace || !id) return;
    state.view = 'profile'; state.profileId = String(id);
    state.patient = null; state.detailLoading = true; state.detailError = null; render();
    state.patientHistory = null;
    state.historyLoading = canReadHistory();
    state.historyError = null;
    state.historyOffset = 0;
    state.clinicalOrders = null;
    state.clinicalOrdersLoading = canReadClinicalOrders();
    state.clinicalOrdersError = null;
    state.clinicalOrdersOffset = 0;
    state.treatmentPlans = null;
    state.treatmentPlansLoading = canReadTreatmentPlans();
    state.treatmentPlansError = null;
    state.timelineLimit = TIMELINE_PAGE_SIZE;
    state.timelineRetryPending = false;
    const requestId = ++state.requestId;
    try {
      const patient = await api.getPatient(state.workspace.tenantId, id);
      if (requestId !== state.requestId) return;
      state.patient = patient; state.detailLoading = false;
    } catch (error) {
      if (requestId !== state.requestId) return;
      if (error && error.status === 401) { expireSession(); return; }
      state.detailLoading = false; state.detailError = error;
    }
    render();
    if (state.patient && state.profileId === String(id)) {
      const loads = [];
      if (canReadHistory()) loads.push(loadPatientHistory(String(id), 0));
      if (canReadClinicalOrders()) loads.push(loadPatientClinicalOrders(String(id), 0));
      if (canReadTreatmentPlans()) loads.push(loadPatientTreatmentPlans(String(id)));
      await Promise.all(loads);
    }
  }

  function requestedPatientId() {
    try {
      const value = new URL(window.location.href).searchParams.get('patientId') || '';
      return PATIENT_ID_PATTERN.test(value) ? value : '';
    } catch (_) {
      return '';
    }
  }

  async function openRequestedPatient() {
    const patientId = requestedPatientId();
    if (!patientId || !hasRead()) return;
    await openPatient(patientId);
    if (state.patient && state.profileId === patientId) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('patientId');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      } catch (_) {
        /* Removing the navigation hint is optional; the API still authorizes every read. */
      }
    }
  }

  async function loadPatientHistory(patientId, offset = 0, append = false) {
    if (!canReadHistory() || !state.workspace || !patientId) return true;
    const requestId = state.requestId;
    state.historyLoading = true;
    state.historyError = null;
    render();
    try {
      const response = await api.listPatientEncounterHistory(
        state.workspace.tenantId,
        patientId,
        { limit: HISTORY_PAGE_SIZE, offset },
      );
      if (requestId !== state.requestId || state.profileId !== patientId) return false;
      const previousItems = append && state.patientHistory && Array.isArray(state.patientHistory.items)
        ? state.patientHistory.items
        : [];
      state.patientHistory = {
        ...response,
        items: [...previousItems, ...(Array.isArray(response.items) ? response.items : [])],
      };
      state.historyOffset = offset;
      return true;
    } catch (error) {
      if (requestId !== state.requestId || state.profileId !== patientId) return false;
      if (error && error.status === 401) { expireSession(); return false; }
      state.historyError = error;
      return false;
    } finally {
      if (requestId === state.requestId && state.profileId === patientId) {
        state.historyLoading = false;
        render();
      }
    }
  }

  async function loadPatientClinicalOrders(patientId, offset = 0, append = false) {
    if (!canReadClinicalOrders() || !state.workspace || !patientId) return true;
    const requestId = state.requestId;
    state.clinicalOrdersLoading = true;
    state.clinicalOrdersError = null;
    render();
    try {
      const response = await api.listPatientClinicalOrders(
        state.workspace.tenantId,
        patientId,
        { limit: ORDER_PAGE_SIZE, offset },
      );
      if (requestId !== state.requestId || state.profileId !== patientId) return false;
      const previous = append && state.clinicalOrders ? state.clinicalOrders : {};
      state.clinicalOrders = Object.fromEntries(
        ['prescriptions', 'laboratory', 'imaging', 'insurance'].map((key) => {
          const current = response && response[key] ? response[key] : {
            authorized: false,
            items: [],
            total: 0,
            hasNext: false,
          };
          const previousItems = previous[key] && Array.isArray(previous[key].items)
            ? previous[key].items
            : [];
          return [
            key,
            {
              ...current,
              items: [...previousItems, ...(Array.isArray(current.items) ? current.items : [])],
            },
          ];
        }),
      );
      state.clinicalOrdersOffset = offset;
      return true;
    } catch (error) {
      if (requestId !== state.requestId || state.profileId !== patientId) return false;
      if (error && error.status === 401) { expireSession(); return false; }
      state.clinicalOrdersError = error;
      return false;
    } finally {
      if (requestId === state.requestId && state.profileId === patientId) {
        state.clinicalOrdersLoading = false;
        render();
      }
    }
  }

  async function loadPatientTreatmentPlans(patientId) {
    if (!canReadTreatmentPlans() || !state.workspace || !patientId) return true;
    const requestId = state.requestId;
    state.treatmentPlansLoading = true;
    state.treatmentPlansError = null;
    render();
    try {
      const response = await api.listPatientTreatmentPlans(
        state.workspace.tenantId,
        patientId,
        { limit: 100, offset: 0 },
      );
      if (requestId !== state.requestId || state.profileId !== patientId) return false;
      state.treatmentPlans = response && response.authorized === true
        ? response
        : { authorized: false, items: [] };
      return true;
    } catch (error) {
      if (requestId !== state.requestId || state.profileId !== patientId) return false;
      if (error && error.status === 401) { expireSession(); return false; }
      state.treatmentPlansError = error;
      return false;
    } finally {
      if (requestId === state.requestId && state.profileId === patientId) {
        state.treatmentPlansLoading = false;
        render();
      }
    }
  }

  async function loadMorePatientTimeline() {
    if (
      state.historyLoading ||
      state.clinicalOrdersLoading ||
      ((!state.timelineRetryPending) && (state.historyError || state.clinicalOrdersError))
    ) return;

    const patientId = state.profileId;
    const canLoadHistory =
      canReadHistory() && !!(state.patientHistory && state.patientHistory.hasNext);
    const canLoadOrders =
      canReadClinicalOrders() &&
      !!state.clinicalOrders &&
      Object.values(state.clinicalOrders).some((page) => page && page.hasNext);
    if (!canLoadHistory && !canLoadOrders) return;

    const previous = {
      patientHistory: state.patientHistory,
      historyOffset: state.historyOffset,
      clinicalOrders: state.clinicalOrders,
      clinicalOrdersOffset: state.clinicalOrdersOffset,
    };
    const targetOffset = state.timelineLimit;
    state.timelineRetryPending = false;
    const requests = [];
    if (canLoadHistory) {
      requests.push(
        ['history', loadPatientHistory(patientId, targetOffset, true)],
      );
    }
    if (canLoadOrders) {
      requests.push(
        ['orders', loadPatientClinicalOrders(patientId, targetOffset, true)],
      );
    }
    const outcomes = await Promise.all(
      requests.map(async ([key, request]) => [key, await request]),
    );
    if (state.profileId !== patientId) return;
    if (outcomes.every(([, loaded]) => loaded)) {
      state.timelineLimit = targetOffset + TIMELINE_PAGE_SIZE;
      state.timelineRetryPending = false;
      render();
      return;
    }

    const historyError = state.historyError;
    const ordersError = state.clinicalOrdersError;
    state.patientHistory = previous.patientHistory;
    state.historyOffset = previous.historyOffset;
    state.clinicalOrders = previous.clinicalOrders;
    state.clinicalOrdersOffset = previous.clinicalOrdersOffset;
    state.historyError = outcomes.some(([key, loaded]) => key === 'history' && !loaded)
      ? historyError
      : null;
    state.clinicalOrdersError = outcomes.some(([key, loaded]) => key === 'orders' && !loaded)
      ? ordersError
      : null;
    state.timelineRetryPending = true;
    render();
  }

  function render() {
    if (state.screen === 'signin') return renderSignIn();
    if (state.screen === 'workspace-loading' || state.screen === 'boot') {
      app.innerHTML = screenCard('جارٍ تحميل مساحة العمل', 'نتحقق من جلسة الدخول وصلاحيات الوصول.', true); return;
    }
    if (state.screen === 'workspace-select') return renderWorkspaceSelect();
    if (state.screen === 'no-workspaces') return renderScreenCard('لا توجد مساحة متاحة', 'لا توجد مساحة عمل مرتبطة بحسابك حاليًا. تواصل مع مسؤول المنشأة إذا كان هذا غير متوقع.', false, 'logout');
    if (state.screen === 'boot-error' || state.screen === 'workspaces-error') return renderScreenCard('تعذّر الوصول إلى مساحة العمل', state.screenMessage, false, 'retry-workspaces');
    if (!state.workspace) return renderScreenCard('تعذّر فتح مساحة العمل', 'أعد المحاولة أو سجّل الدخول من جديد.', false, 'retry-boot');
    if (!hasRead()) {
      app.innerHTML = `<section class="workspace-screen"><div class="workspace-card">${brandMarkup()}<span class="eyebrow">الوصول محدود</span><h1>لا توجد صلاحية لدليل المرضى</h1><p class="auth-intro">تتطلب هذه المساحة صلاحية <bdi dir="ltr">tenant.patients.read</bdi>. لن يتم تحميل بيانات المرضى.</p><button class="btn btn-secondary" type="button" data-action="switch-workspace">اختيار مساحة أخرى</button><button class="btn btn-quiet" type="button" data-action="logout">تسجيل الخروج</button></div></section>`;
      return;
    }
    app.innerHTML = shellMarkup();
    if (state.view === 'form') renderForm();
    else if (state.view === 'import') renderImport();
    else if (state.view === 'profile') renderProfile();
    else renderDirectory();
  }

  function brandMarkup() {
    return `<div class="auth-brand"><img src="/assets/logo-transparent.png" alt=""><div><strong>ثنارة</strong><span>THANARAH · PATIENTS</span></div></div>`;
  }

  function screenCard(title, message, loading, action) {
    const button = action ? `<button class="btn btn-secondary" type="button" data-action="${escapeHtml(action)}">${action === 'logout' ? 'تسجيل الخروج' : 'إعادة المحاولة'}</button>` : '';
    app.innerHTML = `<section class="workspace-screen"><div class="workspace-card">${brandMarkup()}<span class="eyebrow">دليل المرضى</span><h1>${escapeHtml(title)}</h1><p class="auth-intro">${escapeHtml(message)}</p>${loading ? '<div class="loading-state"><div class="skeleton-row"></div><div class="skeleton-row"></div><p class="form-note">لحظات من فضلك…</p></div>' : button}<p class="screen-footer">تظل صلاحيات الموظفين ونطاقات الوصول بيد الخادم.</p></div></section>`;
  }

  function renderScreenCard(title, message, loading, action) { screenCard(title, message, loading, action); }

  function renderSignIn() {
    app.innerHTML = `<section class="auth-screen"><div class="auth-card">${brandMarkup()}<span class="eyebrow">مساحة العمل السريرية</span><h1>مرحبًا بعودتك</h1><p class="auth-intro">سجّل الدخول للوصول إلى دليل المرضى ضمن صلاحيات مساحة العمل.</p>${state.screenMessage ? `<p class="inline-message" role="alert">${escapeHtml(state.screenMessage)}</p>` : ''}<form class="auth-form" data-form="signin"><div class="field"><label for="signin-email">البريد الإلكتروني</label><input class="control" id="signin-email" name="email" type="email" autocomplete="username" required value="${escapeHtml(state.email)}"></div><div class="field"><label for="signin-password">كلمة المرور</label><input class="control" id="signin-password" name="password" type="password" autocomplete="current-password" required></div><div id="signin-error" class="inline-message" role="alert" hidden></div><button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ تسجيل الدخول…' : 'دخول إلى مساحة العمل'}</button></form><p class="screen-footer">لا تحفظ هذه الصفحة بيانات المرضى على هذا الجهاز.</p></div></section>`;
  }

  function renderWorkspaceSelect() {
    app.innerHTML = `<section class="workspace-screen"><div class="workspace-card">${brandMarkup()}<span class="eyebrow">اختيار المساحة</span><h1>إلى أين تتجه؟</h1><p class="auth-intro">اختر مساحة العمل التي منحك فريقها حق الوصول إليها.</p><div class="workspace-list">${state.workspaces.map((workspace, index) => `<button class="workspace-option" type="button" data-action="choose-workspace" data-index="${index}"><span><strong>${escapeHtml(workspace.displayName || 'مساحة عمل')}</strong><small>${escapeHtml(workspace.slug || workspace.tenantId || '')}</small></span><span aria-hidden="true">←</span></button>`).join('')}</div><button class="btn btn-quiet" style="margin-top:16px" type="button" data-action="logout">تسجيل الخروج</button><p class="screen-footer">لا تتم مشاركة بيانات المرضى بين مساحات العمل.</p></div></section>`;
  }

  function shellMarkup() {
    const name = escapeHtml(state.workspace.displayName || state.workspace.slug || 'مساحة العمل');
    const viewLabel = state.view === 'profile' ? 'ملف المريض' : state.view === 'import' ? 'استيراد المرضى' : state.view === 'form' ? (state.profileId ? 'تعديل البيانات' : 'تسجيل مريض') : 'دليل المرضى';
    return `<div class="app-frame"><aside class="sidebar" aria-label="التنقل الرئيسي"><a class="brand" href="/appointments/" aria-label="ثنارة — مساحة العمل"><img src="/assets/logo-transparent.png" alt=""><span class="brand-copy"><strong>ثنارة</strong><small>THANARAH</small></span></a><div class="side-kicker">العمليات السريرية</div><nav class="side-nav"><div class="nav-item active" aria-current="page"><span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3.5 20v-1.5a5.5 5.5 0 0 1 11 0V20M16 5.5a3 3 0 0 1 0 5.8M18 15a4.5 4.5 0 0 1 2.5 4v1"/></svg></span><span>المرضى</span></div></nav><div class="side-bottom"><div class="scope-note"><span class="scope-dot"></span>مساحة نشطة<span class="workspace-name">${name}</span></div><div class="side-actions"><button type="button" data-action="switch-workspace">تبديل المساحة</button><button type="button" data-action="logout">خروج</button></div></div></aside><section class="main-area"><header class="topbar"><div class="breadcrumbs"><span>العمليات السريرية</span><span aria-hidden="true"> / </span><strong>${viewLabel}</strong></div><div class="top-actions"><span class="user-chip">${name}</span></div></header><div class="page-content" id="page-content"></div></section></div>`;
  }

  function renderDirectory() {
    const content = document.getElementById('page-content');
    const rows = state.items.map((patient) => `<tr><td><span class="patient-name">${escapeHtml(patientName(patient))}</span><span class="cell-sub">${escapeHtml(patient.patientNumber || '—')}</span></td><td>${escapeHtml([patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(' ') || '—')}</td><td><bdi dir="ltr">${escapeHtml(patient.phone || '—')}</bdi></td><td><bdi dir="ltr">${escapeHtml(patient.email || '—')}</bdi></td><td><span class="status-pill ${patient.status === 'ACTIVE' ? '' : 'inactive'}">${escapeHtml(statusLabel(patient.status))}</span></td><td><button class="row-open" type="button" data-action="open-patient" data-id="${escapeHtml(patient.id)}">فتح الملف</button></td></tr>`).join('');
    const from = state.total ? state.offset + 1 : 0;
    const to = Math.min(state.offset + state.items.length, state.total);
    content.innerHTML = `<div class="page-heading"><div><span class="eyebrow">إدارة السجلات</span><h1>دليل المرضى</h1><p>ابحث في السجلات الأساسية وتابع حالة كل ملف.</p></div><div class="heading-actions">${hasManage() ? '<button class="btn btn-secondary" type="button" data-action="open-import">استيراد ملف (CSV / JSON)</button><button class="btn btn-primary" type="button" data-action="new-patient"><span aria-hidden="true">＋</span> تسجيل مريض</button>' : ''}</div></div><section class="panel" aria-label="قائمة المرضى"><form class="filters-panel" data-form="filters"><div class="field search-field"><label for="patient-search">البحث في الدليل</label><input class="control" id="patient-search" name="search" type="search" maxlength="100" value="${escapeHtml(state.search)}" placeholder="الاسم أو رقم المريض أو وسيلة التواصل"></div><div class="field"><label for="patient-status">حالة الملف</label><select class="control" id="patient-status" name="status"><option value="" ${state.status === '' ? 'selected' : ''}>كل الحالات</option><option value="ACTIVE" ${state.status === 'ACTIVE' ? 'selected' : ''}>نشط</option><option value="INACTIVE" ${state.status === 'INACTIVE' ? 'selected' : ''}>غير نشط</option><option value="ARCHIVED" ${state.status === 'ARCHIVED' ? 'selected' : ''}>مؤرشف</option></select></div><div class="filter-actions"><button class="btn btn-primary" type="submit" ${state.loading ? 'disabled' : ''}>${state.loading ? 'جارٍ البحث…' : 'بحث'}</button><button class="btn btn-secondary" type="button" data-action="reset-filters">مسح</button></div></form><div class="list-status"><span>${state.loading ? 'جارٍ تحميل نتائج الدليل…' : `إجمالي النتائج: ${state.total}`}</span><span>تعرض القائمة بيانات الدليل الأساسية فقط.</span></div>${state.loading && !state.items.length ? `<div class="loading-state" aria-label="جارٍ التحميل">${[1,2,3].map(() => '<div class="skeleton-row"></div>').join('')}</div>` : ''}${state.error ? `<div class="error-state" role="alert"><div class="empty-mark" aria-hidden="true">!</div><h2>تعذّر تحميل القائمة</h2><p>${escapeHtml(safeMessage(state.error))}</p><button class="btn btn-secondary" type="button" data-action="retry-list">إعادة المحاولة</button></div>` : ''}${!state.loading && !state.error && !state.items.length ? `<div class="empty-state"><div class="empty-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3.5 20v-1.5a5.5 5.5 0 0 1 11 0V20M17 9h4M19 7v4"/></svg></div><h2>${state.search || state.status ? 'لا توجد نتائج مطابقة' : 'لا توجد سجلات مرضى بعد'}</h2><p>${state.search || state.status ? 'جرّب تعديل عبارة البحث أو حالة الملف.' : hasManage() ? 'يمكنك تسجيل مريض جديد لبدء بناء دليل المنشأة.' : 'ستظهر السجلات هنا عند توفرها ضمن صلاحياتك.'}</p>${hasManage() && !state.search && !state.status ? '<button class="btn btn-primary" type="button" data-action="new-patient">تسجيل مريض</button>' : ''}</div>` : ''}${state.items.length ? `<div class="table-wrap"><table class="patients-table"><thead><tr><th scope="col">المريض / الرقم</th><th scope="col">الاسم المسجل</th><th scope="col">الهاتف</th><th scope="col">البريد الإلكتروني</th><th scope="col">الحالة</th><th scope="col"><span class="sr-only">إجراء</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}<div class="pagination"><span>عرض ${from}–${to} من ${state.total}</span><div class="pagination-controls"><button class="btn btn-secondary btn-small" type="button" data-action="previous-page" ${state.offset === 0 || state.loading ? 'disabled' : ''}>السابق</button><button class="btn btn-secondary btn-small" type="button" data-action="next-page" ${!state.hasNext || state.loading || state.offset >= 100000 ? 'disabled' : ''}>التالي</button></div></div></section>`;
    if (state.workspace?.platformAdminAccess !== true) {
      content.querySelector('option[value="ARCHIVED"]')?.remove();
    }
  }

  function renderProfile() {
    const content = document.getElementById('page-content');
    if (state.detailLoading) {
      content.innerHTML = `<div class="page-heading"><div><span class="eyebrow">دليل المرضى</span><h1>ملف المريض</h1><p>جارٍ تحميل التفاصيل المصرح بها…</p></div><button class="btn btn-secondary" type="button" data-action="back-directory">العودة إلى الدليل</button></div><section class="panel loading-state"><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div></section>`;
      return;
    }
    if (!state.patient) {
      content.innerHTML = `<div class="page-heading"><div><span class="eyebrow">دليل المرضى</span><h1>ملف المريض</h1></div><button class="btn btn-secondary" type="button" data-action="back-directory">العودة إلى الدليل</button></div><section class="error-state" role="alert"><div class="empty-mark" aria-hidden="true">!</div><h2>تعذّر فتح الملف</h2><p>${escapeHtml(safeMessage(state.detailError))}</p><div class="heading-actions" style="justify-content:center"><button class="btn btn-secondary" type="button" data-action="retry-profile">إعادة المحاولة</button><button class="btn btn-quiet" type="button" data-action="back-directory">العودة إلى الدليل</button></div></section>`;
      return;
    }
    const p = state.patient;
    const active = p.status === 'ACTIVE';
    const archived = p.status === 'ARCHIVED';
    const platformSupport = state.workspace && state.workspace.platformAdminAccess === true;
    const fields = [
      ['رقم المريض', p.patientNumber, true], ['الاسم الأول', p.firstName], ['الاسم الأوسط', p.middleName],
      ['اسم العائلة', p.lastName], ['الاسم المفضل', p.preferredName], ['تاريخ الميلاد', p.dateOfBirth, true],
      ['النوع', p.gender], ['الهاتف', p.phone, true], ['البريد الإلكتروني', p.email, true],
      ['رقم الهوية', p.nationalId, true], ['العنوان', p.address], ['تاريخ إنشاء السجل', formatDate(p.createdAt), true],
    ];
    const patientHistoryHtml = historyView && (canReadHistory() || canReadClinicalOrders() || canReadTreatmentPlans())
      ? historyView.render(
          {
            authorized: canReadHistory(),
            loading: state.historyLoading,
            error: state.historyError ? safeMessage(state.historyError) : '',
            history: state.patientHistory,
            ordersAuthorized: canReadClinicalOrders(),
            ordersLoading: state.clinicalOrdersLoading,
            ordersError: state.clinicalOrdersError
              ? safeMessage(state.clinicalOrdersError)
              : '',
            orders: state.clinicalOrders,
            plansAuthorized: canReadTreatmentPlans(),
            plansLoading: state.treatmentPlansLoading,
            plansError: state.treatmentPlansError ? safeMessage(state.treatmentPlansError) : '',
            treatmentPlans: state.treatmentPlans,
            timelineLimit: state.timelineLimit,
            timelineRetryPending: state.timelineRetryPending,
            formatDate: formatEncounterDate,
            formatNumber: (value) => window.ThanarahLocale
              ? window.ThanarahLocale.formatNumber(value)
              : Number(value).toLocaleString('ar'),
          },
          escapeHtml,
        )
      : '';
    content.innerHTML = `<div class="page-heading"><div><span class="eyebrow">دليل المرضى / الملف</span><h1>بيانات المريض</h1><p>تُعرض التفاصيل بعد التحقق من صلاحية قراءة المرضى.</p></div><button class="btn btn-secondary" type="button" data-action="back-directory">العودة إلى الدليل</button></div><section class="panel"><div class="profile-hero"><div class="profile-identity"><div class="avatar-mark" aria-hidden="true">${escapeHtml((patientName(p).trim()[0] || 'م'))}</div><div><span class="eyebrow">ملف المريض</span><h1>${escapeHtml(patientName(p))}</h1><div class="profile-meta"><bdi dir="ltr">${escapeHtml(p.patientNumber || '—')}</bdi><span class="status-pill ${active ? '' : 'inactive'}">${escapeHtml(statusLabel(p.status))}</span></div></div></div><div class="detail-actions"><button class="btn btn-secondary" type="button" data-action="back-directory">العودة إلى الدليل</button>${hasManage() && !archived ? `<button class="btn btn-primary" type="button" data-action="edit-patient">تعديل البيانات</button><button class="btn ${active ? 'btn-danger' : 'btn-secondary'}" type="button" data-action="${active ? 'deactivate-patient' : 'activate-patient'}" ${state.pendingAction ? 'disabled' : ''}>${state.pendingAction ? 'جارٍ التحديث…' : active ? 'إيقاف التفعيل' : 'إعادة التفعيل'}</button>` : ''}${platformSupport ? archived ? `<button class="btn btn-primary" type="button" data-action="restore-patient" ${state.pendingAction ? 'disabled' : ''}>استعادة الملف</button>` : `<button class="btn btn-danger" type="button" data-action="archive-patient" ${state.pendingAction ? 'disabled' : ''}>أرشفة الملف</button>` : ''}</div></div><div class="profile-body"><div class="detail-grid">${fields.map(([label,value,mono]) => `<div class="detail-item"><small>${escapeHtml(label)}</small><strong class="${mono ? 'mono' : ''}">${value == null || value === '' ? '—' : escapeHtml(value)}</strong></div>`).join('')}</div><p class="form-note" style="margin:16px 0 0">آخر تحديث: <bdi dir="ltr">${escapeHtml(formatDate(p.updatedAt))}</bdi></p>${archived ? '<p class="form-note">هذا الملف مؤرشف وقابل للاستعادة بواسطة مسؤول المنصة.</p>' : ''}${!hasManage() ? '<p class="form-note">لديك صلاحية قراءة الملف فقط. إجراءات التعديل وإدارة الحالة غير متاحة.</p>' : ''}</div></section>${patientHistoryHtml}`;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : new Intl.DateTimeFormat(
          window.ThanarahLocale ? window.ThanarahLocale.dateLocale('ar') : 'ar',
          { year: 'numeric', month: 'short', day: 'numeric' },
        ).format(date);
  }

  function formatEncounterDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : new Intl.DateTimeFormat(
          window.ThanarahLocale ? window.ThanarahLocale.dateLocale('ar') : 'ar',
          { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
        ).format(date);
  }

  function renderForm() {
    const content = document.getElementById('page-content');
    if (!hasManage()) { state.view = 'directory'; render(); return; }
    const p = state.formDraft || state.patient || {};
    const editing = !!state.profileId;
    content.innerHTML = `<div class="page-heading"><div><span class="eyebrow">دليل المرضى</span><h1>${editing ? 'تعديل بيانات المريض' : 'تسجيل مريض'}</h1><p>${editing ? 'حدّث بيانات الملف. تُراجع المدخلات من الخدمة قبل الحفظ.' : 'أدخل البيانات الأساسية المطلوبة لفتح سجل جديد.'}</p></div><button class="btn btn-secondary" type="button" data-action="${editing ? 'cancel-edit' : 'back-directory'}">${editing ? 'العودة إلى الملف' : 'العودة إلى الدليل'}</button></div><section class="panel form-panel"><div class="form-heading"><h1>${editing ? escapeHtml(patientName(p)) : 'بيانات التسجيل'}</h1><p>الحقول ذات العلامة (*) مطلوبة. لا تُطبق هذه الصفحة قواعد إضافية على البيانات.</p></div>${state.formError ? `<div class="inline-message" role="alert">${escapeHtml(safeMessage(state.formError))}${state.formError && state.formError.rule ? ` (${escapeHtml(state.formError.rule)})` : ''}</div>` : ''}<form data-form="patient" autocomplete="off"><div class="form-grid">${inputField('patientNumber','رقم المريض',p.patientNumber,'text',!editing,true)}${inputField('firstName','الاسم الأول',p.firstName,'text',true)}${inputField('middleName','الاسم الأوسط',p.middleName)}${inputField('lastName','اسم العائلة',p.lastName,'text',true)}${inputField('preferredName','الاسم المفضل',p.preferredName)}${inputField('dateOfBirth','تاريخ الميلاد',p.dateOfBirth,'date')}${inputField('gender','النوع',p.gender)}${inputField('phone','الهاتف',p.phone,'tel')}${inputField('email','البريد الإلكتروني',p.email,'email')}${inputField('nationalId','رقم الهوية',p.nationalId,'text',false,true)}<div class="field span-all"><label for="address">العنوان</label><textarea class="control" id="address" name="address" rows="3">${escapeHtml(p.address || '')}</textarea></div></div><div class="form-footer"><span class="form-note">تُحفظ البيانات بعد استجابة الخدمة بنجاح.</span><div class="heading-actions"><button class="btn btn-secondary" type="button" data-action="${editing ? 'cancel-edit' : 'back-directory'}">إلغاء</button><button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديلات' : 'تسجيل المريض'}</button></div></div></form></section>`;
  }

  function inputField(name, label, value, type, required, mono) {
    const id = `patient-${name}`;
    return `<div class="field"><label for="${id}">${escapeHtml(label)}${required ? ' *' : ''}</label><input class="control ${mono ? 'mono' : ''}" id="${id}" name="${name}" type="${type || 'text'}" value="${escapeHtml(value || '')}" ${required ? 'required' : ''} ${name === 'patientNumber' ? 'maxlength="100"' : ''}></div>`;
  }

  function renderImport() {
    const content = document.getElementById('page-content');
    const preview = state.importPreview;
    const commit = state.importCommit;
    const readyRows = preview ? preview.rows.filter((r) => r.status === 'ready' && r.data) : [];
    const previewTable = preview && preview.rows.length
      ? `<div class="table-wrap" style="margin-top:14px"><table class="patients-table"><thead><tr><th>الصف</th><th>الحالة</th><th>رقم الملف</th><th>الاسم</th><th>الجوال</th><th>ملاحظة</th></tr></thead><tbody>${preview.rows.slice(0, 50).map((r) => `<tr><td>${r.rowNumber}</td><td><span class="status-pill ${r.status === 'ready' ? '' : 'inactive'}">${r.status === 'ready' ? 'جاهز' : r.status === 'duplicate' ? 'مكرر' : 'غير صالح'}</span></td><td><bdi dir="ltr">${escapeHtml(r.data?.patientNumber || '—')}</bdi></td><td>${escapeHtml(r.data ? [r.data.firstName, r.data.middleName, r.data.lastName].filter(Boolean).join(' ') : '—')}</td><td><bdi dir="ltr">${escapeHtml(r.data?.phone || '—')}</bdi></td><td>${escapeHtml(r.reason || '—')}</td></tr>`).join('')}</tbody></table></div>`
      : '';
    content.innerHTML = `<div class="page-heading"><div><span class="eyebrow">نقل بيانات العيادة</span><h1>استيراد ملف مرضى (CSV / JSON)</h1><p>ارفع ملف تصدير المرضى من نظامك السابق للمعاينة وفحص التكرار قبل الحفظ. لا نطلب كلمات مرور أي نظام خارجي.</p></div><button class="btn btn-secondary" type="button" data-action="back-directory">العودة إلى الدليل</button></div><section class="panel form-panel">${state.importError ? `<div class="inline-message" role="alert">${escapeHtml(state.importError)}</div>` : ''}${commit ? `<div class="inline-message" role="status">تم استيراد ${commit.createdCount} سجل مريض بنجاح · تخطي المكرر: ${commit.skippedDuplicateCount} · فشل: ${commit.failedCount}</div>` : ''}<div class="form-grid"><div class="field"><label for="import-format">صيغة الملف</label><select class="control" id="import-format"><option value="csv" ${(state.importFormat || 'csv') === 'csv' ? 'selected' : ''}>CSV (إكسل / جداول)</option><option value="json" ${state.importFormat === 'json' ? 'selected' : ''}>JSON</option></select></div><div class="field"><label for="import-file">اختيار ملف من جهازك</label><input class="control" id="import-file" type="file" accept=".csv,.json,text/csv,application/json"></div><div class="field span-all"><label for="import-raw">محتوى الملف (يدعم الأعمدة بالعربية أو الإنجليزية مثل: رقم الملف، الاسم الكامل، رقم الجوال، البريد الإلكتروني)</label><textarea class="control mono" id="import-raw" rows="6" dir="ltr" placeholder="رقم الملف,الاسم الكامل,رقم الجوال,البريد الإلكتروني&#10;P-2001,سارة أحمد العتيبي,+966501112233,sara@example.com">${escapeHtml(state.importRaw || '')}</textarea></div><div class="field span-all"><label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer"><input type="checkbox" id="import-consent" ${state.importConsent ? 'checked' : ''} style="margin-top:3px"><span>أقرّ بأنني مخوّل رسميًا بنقل سجلات المرضى هذه إلى عيادتي في ثنارة وفق سياسات الخصوصية.</span></label></div></div><div class="form-footer"><span class="form-note">الحد الأقصى 300 سجل في الدفعة الواحدة. تُفحص الأرقام والتكرارات قبل الحفظ.</span><div class="heading-actions"><button class="btn btn-secondary" type="button" data-action="preview-import" ${state.importBusy ? 'disabled' : ''}>${state.importBusy ? 'جارٍ الفحص…' : 'معاينة وفحص التكرار'}</button>${readyRows.length ? `<button class="btn btn-primary" type="button" data-action="commit-import" ${state.importBusy ? 'disabled' : ''}>اعتماد واستيراد (${readyRows.length})</button>` : ''}</div></div>${preview ? `<div class="list-status" style="margin-top:16px"><span>إجمالي الصفوف: ${preview.totalRows} · جاهز: ${preview.readyCount} · مكرر: ${preview.duplicateCount} · غير صالح: ${preview.invalidCount}</span></div>${previewTable}` : ''}</section>`;
  }

  function renderFormAfterGet(patient) {
    state.patient = patient; state.view = 'form'; state.formError = null; render();
  }

  function onChange(event) {
    if (event.target.matches('#patient-status')) {
      state.status = event.target.value; state.offset = 0; void loadPatients();
    }
    if (event.target.matches('#import-format')) {
      state.importFormat = event.target.value;
    }
    if (event.target.matches('#import-file')) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      if (file.name.toLowerCase().endsWith('.json')) state.importFormat = 'json';
      else state.importFormat = 'csv';
      const reader = new FileReader();
      reader.onload = () => {
        state.importRaw = String(reader.result || '');
        state.importPreview = null;
        state.importCommit = null;
        state.importError = '';
        render();
      };
      reader.readAsText(file, 'utf-8');
    }
  }

  async function onSubmit(event) {
    const form = event.target;
    const formType = form && form.dataset && form.dataset.form;
    if (!formType) return;
    event.preventDefault();
    const data = new FormData(form);
    if (formType === 'signin') {
      state.email = String(data.get('email') || '').trim();
      state.saving = true; state.screenMessage = ''; render();
      try {
        await api.login(state.email, String(data.get('password') || ''));
        state.saving = false; state.screenMessage = ''; await loadWorkspaces();
      } catch (error) {
        state.saving = false; state.screenMessage = safeMessage(error); render();
      }
      return;
    }
    if (formType === 'filters') {
      state.search = String(data.get('search') || '').slice(0, 100).trim();
      state.status = String(data.get('status') || '');
      state.offset = 0; await loadPatients(); return;
    }
    if (formType === 'patient') {
      if (!hasManage() || !state.workspace) return;
      const payload = {};
      ['patientNumber','firstName','middleName','lastName','preferredName','dateOfBirth','gender','phone','email','nationalId','address'].forEach((key) => {
        const raw = data.get(key);
        if (raw !== null) payload[key] = String(raw).trim() || null;
      });
      state.formDraft = payload;
      state.saving = true; state.formError = null; render();
      try {
        if (state.profileId) {
          await api.updatePatient(state.workspace.tenantId, state.profileId, payload);
          toast('تم حفظ تعديلات الملف.', false);
          state.saving = false; state.formDraft = null;
          await openPatient(state.profileId);
        } else {
          const created = await api.createPatient(state.workspace.tenantId, payload);
          toast('تم تسجيل المريض.', false);
          state.saving = false; state.formDraft = null;
          state.offset = 0; state.view = 'directory'; state.profileId = null; state.patient = null;
          await loadPatients();
          if (created && created.id) await openPatient(created.id);
        }
      } catch (error) {
        if (error && error.status === 401) { expireSession(); return; }
        state.saving = false; state.formError = error; render();
      }
    }
  }

  async function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'choose-workspace') { await chooseWorkspace(state.workspaces[Number(button.dataset.index)]); return; }
    if (action === 'logout') { await logout(); return; }
    if (action === 'switch-workspace') {
      workspacePrefetch = null;
      workspacePrefetchTenantId = null;
      try { window.sessionStorage.removeItem(LAST_WORKSPACE_KEY); } catch (_) {}
      clearPatientState(); state.workspace = null;
      if (state.workspaces.length > 1) { state.screen = 'workspace-select'; render(); }
      else await loadWorkspaces();
      return;
    }
    if (action === 'retry-boot') { await bootstrap(); return; }
    if (action === 'retry-workspaces') { await loadWorkspaces(); return; }
    if (action === 'new-patient') {
      if (!hasManage()) return;
      state.profileId = null; state.patient = null; state.formDraft = null; state.formError = null; state.view = 'form'; render(); return;
    }
    if (action === 'open-import') {
      if (!hasManage()) return;
      state.view = 'import';
      state.importFormat = state.importFormat || 'csv';
      state.importPreview = null;
      state.importCommit = null;
      state.importError = '';
      render();
      return;
    }
    if (action === 'preview-import') {
      if (!hasManage() || !state.workspace) return;
      state.importFormat = document.getElementById('import-format')?.value || 'csv';
      state.importRaw = document.getElementById('import-raw')?.value || '';
      state.importConsent = Boolean(document.getElementById('import-consent')?.checked);
      if (!state.importRaw.trim()) { state.importError = 'ارفع ملفًا أو الصق بيانات المرضى أولًا.'; render(); return; }
      if (!state.importConsent) { state.importError = 'يجب تأكيد الإقرار قبل المعاينة والاستيراد.'; render(); return; }
      state.importBusy = true; state.importError = ''; state.importCommit = null; render();
      try {
        state.importPreview = await api.previewPatientMigration(
          state.workspace.tenantId,
          state.importFormat,
          state.importRaw,
          true,
        );
      } catch (error) {
        state.importError = safeMessage(error);
      } finally {
        state.importBusy = false;
        render();
      }
      return;
    }
    if (action === 'commit-import') {
      if (!hasManage() || !state.workspace || !state.importPreview) return;
      // The preview returns the birth date as a timestamp; saving takes the date only.
      const readyRows = state.importPreview.rows.filter((r) => r.status === 'ready' && r.data).map((r) =>
        r.data.dateOfBirth ? { ...r.data, dateOfBirth: r.data.dateOfBirth.slice(0, 10) } : r.data);
      if (!readyRows.length) return;
      state.importBusy = true; state.importError = ''; render();
      try {
        state.importCommit = await api.commitPatientMigration(state.workspace.tenantId, readyRows, true);
        state.importPreview = null;
        await loadPatients();
      } catch (error) {
        state.importError = safeMessage(error);
      } finally {
        state.importBusy = false;
        render();
      }
      return;
    }
    if (action === 'open-patient') { await openPatient(button.dataset.id); return; }
    if (action === 'retry-history') {
      await loadPatientHistory(
        state.profileId,
        state.historyOffset,
        state.historyOffset > 0 && !!state.patientHistory,
      );
      return;
    }
    if (action === 'retry-clinical-orders') {
      await loadPatientClinicalOrders(
        state.profileId,
        state.clinicalOrdersOffset,
        state.clinicalOrdersOffset > 0 && !!state.clinicalOrders,
      );
      return;
    }
    if (action === 'retry-treatment-plans') {
      await loadPatientTreatmentPlans(state.profileId);
      return;
    }
    if (action === 'retry-patient-timeline') {
      await loadMorePatientTimeline();
      return;
    }
    if (action === 'more-patient-timeline') {
      await loadMorePatientTimeline();
      return;
    }
    if (action === 'back-directory') { state.view = 'directory'; state.patient = null; state.profileId = null; state.formError = null; state.formDraft = null; render(); return; }
    if (action === 'retry-list') { await loadPatients(); return; }
    if (action === 'reset-filters') { state.search = ''; state.status = ''; state.offset = 0; render(); await loadPatients(); return; }
    if (action === 'previous-page') { state.offset = Math.max(0, state.offset - PAGE_SIZE); await loadPatients(); return; }
    if (action === 'next-page') { if (state.hasNext && state.offset < 100000) { state.offset = Math.min(100000, state.offset + PAGE_SIZE); await loadPatients(); } return; }
    if (action === 'retry-profile') { await openPatient(state.profileId); return; }
    if (action === 'edit-patient') {
      if (!hasManage() || !state.profileId) return;
      state.view = 'form'; state.formDraft = null; state.formError = null; render(); return;
    }
    if (action === 'cancel-edit') { state.view = 'profile'; state.formError = null; state.formDraft = null; render(); return; }
    if (action === 'activate-patient' || action === 'deactivate-patient') {
      if (!hasManage() || !state.profileId || state.pendingAction) return;
      const activate = action === 'activate-patient';
      const ok = window.confirm(activate ? 'هل تريد إعادة تفعيل سجل المريض؟' : 'هل تريد إيقاف تفعيل سجل المريض؟');
      if (!ok) return;
      state.pendingAction = true; render();
      try {
        if (activate) await api.activatePatient(state.workspace.tenantId, state.profileId);
        else await api.deactivatePatient(state.workspace.tenantId, state.profileId);
        toast(activate ? 'تمت إعادة تفعيل الملف.' : 'تم إيقاف تفعيل الملف.', false);
        state.pendingAction = false; await openPatient(state.profileId); await loadPatients();
      } catch (error) {
        if (error && error.status === 401) { expireSession(); return; }
        state.pendingAction = false; state.detailError = error; toast(safeMessage(error), true); render();
      }
    }
    if (action === 'archive-patient' || action === 'restore-patient') {
      if (!state.workspace || state.workspace.platformAdminAccess !== true || !state.profileId || state.pendingAction) return;
      const archive = action === 'archive-patient';
      if (archive && !window.confirm('سيبقى الملف محفوظًا ويمكن استعادته. هل تريد أرشفته؟')) return;
      const reason = window.prompt(archive ? 'اكتب سبب أرشفة الملف الطبي:' : 'اكتب سبب استعادة الملف الطبي:');
      if (!reason || reason.trim().length < 3) {
        toast('اكتب سببًا من ثلاثة أحرف على الأقل.', true);
        return;
      }
      state.pendingAction = true; render();
      try {
        if (archive) await api.archivePatient(state.workspace.tenantId, state.profileId, reason.trim());
        else await api.restorePatient(state.workspace.tenantId, state.profileId, reason.trim());
        toast(archive ? 'تمت أرشفة الملف ويمكن استعادته.' : 'تمت استعادة الملف.');
        state.pendingAction = false; await openPatient(state.profileId); await loadPatients();
      } catch (error) {
        if (error && error.status === 401) { expireSession(); return; }
        state.pendingAction = false; state.detailError = error; toast(safeMessage(error), true); render();
      }
    }
  }

  async function logout() {
    try { await api.logout(); } catch (_) { /* Session is cleared by the API client. */ }
    workspacePrefetch = null;
    workspacePrefetchTenantId = null;
    try { window.sessionStorage.removeItem(LAST_WORKSPACE_KEY); } catch (_) {}
    clearPatientState(); state.workspace = null; state.workspaces = []; state.screen = 'signin'; state.screenMessage = ''; render();
  }

  function toast(message, isError) {
    const node = document.createElement('div');
    node.className = `toast${isError ? ' error' : ''}`;
    node.setAttribute('role', isError ? 'alert' : 'status');
    node.textContent = message;
    toastRegion.appendChild(node);
    window.setTimeout(() => node.remove(), 4200);
  }
})();
