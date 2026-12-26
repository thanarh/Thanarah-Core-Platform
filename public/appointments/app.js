(function () {
  'use strict';

  const api = window.ThanarahApi;
  window.addEventListener('thanarah:authenticated', event => {
    if (event.detail.audience === 'staff') void boot();
  });
  const timezone = window.ThanarahTimezone;
  const dashboard = window.ThanarahClinicDashboard;
  const serviceAvailability = window.ThanarahAppointmentServiceAvailability;
  const serviceAvailabilityRequests =
    serviceAvailability && serviceAvailability.createRequestGuard();
  const app = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toastRegion = document.getElementById('toast-region');
  const PERMISSIONS = {
    appointmentsRead: 'tenant.appointments.read',
    create: 'tenant.appointments.create',
    update: 'tenant.appointments.update',
    reschedule: 'tenant.appointments.reschedule',
    cancel: 'tenant.appointments.cancel',
    patientsRead: 'tenant.patients.read',
    doctorsRead: 'tenant.doctors.read',
    facilitiesRead: 'tenant.facilities.read',
    branchesRead: 'tenant.branches.read',
    servicesRead: 'tenant.services.read',
    departmentsRead: 'tenant.departments.read',
    specialtiesRead: 'tenant.specialties.read',
    policyManage: 'tenant.appointments.policy.manage',
    subscriptionsRead: 'tenant.subscriptions.read',
    subscriptionPaymentsSubmit: 'tenant.subscriptions.payments.submit',
  };
  const OVERVIEW_PERMISSIONS = [
    'tenant.appointments.read',
    'tenant.patients.read',
    'tenant.encounters.read',
    'tenant.facilities.read',
    'tenant.branches.read',
    'tenant.doctors.read',
    'tenant.services.read',
    'tenant.departments.read',
    'tenant.specialties.read',
    'tenant.members.read',
    'tenant.staff.read',
    'tenant.finance.read',
    'tenant.communications.read',
    'tenant.ai.read',
    'tenant.subscriptions.read',
  ];
  const PAGE_SIZE = 20;
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  const formatNumber = (value) =>
    window.ThanarahLocale
      ? window.ThanarahLocale.formatNumber(value)
      : Number(value).toLocaleString('ar');
  const dateLocale = () =>
    window.ThanarahLocale ? window.ThanarahLocale.dateLocale('ar') : 'ar';
  const state = {
    screen: 'boot',
    workspaces: [],
    workspace: null,
    view: 'overview',
    appointments: [],
    total: 0,
    offset: 0,
    hasNext: false,
    filters: {
      search: '',
      from: '',
      to: '',
      status: '',
      facilityId: '',
      doctorId: '',
      branchId: '',
      serviceId: '',
    },
    patients: [],
    doctors: [],
    facilities: [],
    branches: [],
    services: [],
    subscriptionPortal: null,
    subscriptionError: null,
    subscriptionTransferOperationId: '',
    subscriptionTransferFile: null,
    subscriptionTransferMessage: '',
    resourceErrors: {},
    listError: null,
    listLoading: false,
    overviewFacilityId: '',
    overviewAgenda: {
      loading: false,
      error: null,
      items: [],
      total: 0,
      localDate: '',
      timeZone: '',
      facilityId: '',
    },
    timeZones: {},
    timeZoneError: null,
    policy: null,
    policyLoaded: false,
    policyHistory: [],
    policyHistoryError: null,
    policyError: null,
    policyLoading: false,
    policyFacilityId: '',
    workspaceEpoch: 0,
    listRequestId: 0,
    listTimeZoneRequestId: 0,
    timeZoneRequestId: 0,
    policyRequestId: 0,
    detailRequestId: 0,
    overviewAgendaRequestId: 0,
    filterBranchRequestId: 0,
    receptionFacilityId: '',
    receptionBranchId: '',
    receptionDate: '',
    receptionQueueOffset: 0,
    receptionQueueHasNext: false,
    receptionAppointmentsOffset: 0,
    receptionAppointmentsHasNext: false,
    receptionBranches: [],
    receptionAppointments: [],
    receptionQueue: [],
    receptionResources: [],
    receptionError: null,
    receptionLoading: false,
    receptionRequestId: 0,
    createBranchRequestId: 0,
    createServiceAvailableIds: [],
    createServiceScope: null,
    patientSearchRequestId: 0,
    patientSearchTimer: null,
  };

  const escapeHtml = (value) =>
    String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const permission = (code) =>
    !!state.workspace &&
    Array.isArray(state.workspace.permissionCodes) &&
    state.workspace.permissionCodes.includes(code);
  const hasWorkspace = () => !!state.workspace && typeof state.workspace.tenantId === 'string';
  const itemList = (response) => (response && Array.isArray(response.items) ? response.items : []);
  const humanName = (item) => {
    if (!item) return '';
    const professional = item.professionalDisplayName
      ? [item.professionalTitle, item.professionalDisplayName].filter(Boolean).join(' ')
      : '';
    return (
      professional ||
      item.displayName ||
      item.staff?.displayName ||
      item.fullName ||
      item.name ||
      item.preferredName ||
      [item.firstName, item.middleName, item.lastName].filter(Boolean).join(' ') ||
      item.title ||
      item.email ||
      item.id ||
      ''
    );
  };
  const byId = (items, id) => items.find((item) => item && String(item.id) === String(id));
  const labelOf = (items, id) => {
    const found = byId(items, id);
    return found ? humanName(found) : id ? String(id) : '—';
  };
  const authorizedLabel = (items, id, permissionCode, unavailableLabel) => {
    if (!id) return '—';
    if (!permission(permissionCode)) return unavailableLabel;
    const found = byId(items, id);
    return found ? humanName(found) : 'غير متاح ضمن القائمة المحمّلة';
  };
  const patientLabel = (appointment) => {
    if (!permission(PERMISSIONS.patientsRead)) return 'بيانات المريض غير متاحة';
    const patient = byId(state.patients, appointment && appointment.patientId);
    return patient ? humanName(patient) : 'مريض';
  };
  const apiMessage = (error) => {
    const safe =
      error && typeof error.message === 'string'
        ? error.message
        : 'تعذّر إكمال الطلب. حاول مرة أخرى.';
    return error && error.rule ? `${safe} (${error.rule})` : safe;
  };
  const statusLabel = (status) =>
    ({ SCHEDULED: 'مجدول', CANCELLED: 'ملغي' })[status] || 'غير محدد';
  const timeZoneFor = (facilityId) => {
    const policyZone = facilityId && state.timeZones[String(facilityId)];
    return (policyZone && policyZone.timeZone) || browserZone;
  };
  const timeZoneLabel = (facilityId) => {
    const zone = facilityId && state.timeZones[String(facilityId)];
    if (zone && zone.status === 'ACTIVE_POLICY') return `توقيت المنشأة · ${zone.timeZone}`;
    if (zone && zone.status === 'NO_ACTIVE_POLICY')
      return browserZone
        ? `لا توجد سياسة نشطة · توقيت الجهاز · ${browserZone}`
        : 'لا توجد سياسة نشطة، والمنطقة الزمنية غير متاحة';
    if (state.timeZoneError) return 'تعذّر تحميل المنطقة الزمنية';
    return browserZone ? `توقيت الجهاز · ${browserZone}` : 'المنطقة الزمنية غير متاحة';
  };
  const formatTime = (stamp, facilityId) => {
    if (!stamp) return '—';
    const date = new Date(stamp);
    if (Number.isNaN(date.getTime())) return String(stamp);
    const timeZone = timeZoneFor(facilityId);
    if (!timeZone) return 'المنطقة الزمنية غير متاحة';
    try {
      return new Intl.DateTimeFormat(dateLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
      }).format(date);
    } catch (_) {
      return 'المنطقة الزمنية غير متاحة';
    }
  };
  const formatCompactTime = (stamp, facilityId) => {
    if (!stamp) return '—';
    const date = new Date(stamp);
    if (Number.isNaN(date.getTime())) return String(stamp);
    const timeZone = timeZoneFor(facilityId);
    if (!timeZone) return 'المنطقة الزمنية غير متاحة';
    try {
      return new Intl.DateTimeFormat(dateLocale(), {
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
      }).format(date);
    } catch (_) {
      return 'المنطقة الزمنية غير متاحة';
    }
  };
  const localInputValue = (stamp, facilityId) =>
    stamp && timezone && timeZoneFor(facilityId)
      ? timezone.instantToLocalInput(stamp, timeZoneFor(facilityId))
      : '';
  const toIso = (localValue, facilityId) => {
    const zone = timeZoneFor(facilityId);
    if (!localValue || !timezone || !zone) return null;
    return timezone.localDateTimeToIso(localValue, zone);
  };
  const icon = (name) => {
    const icons = {
      calendar:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h6"/></svg>',
      policy:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 20 6v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
      empty:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M9 14h6M9 17h3"/></svg>',
    };
    return icons[name] || '';
  };
  const toast = (message, isError) => {
    const node = document.createElement('div');
    node.className = `toast${isError ? ' error' : ''}`;
    node.setAttribute('role', isError ? 'alert' : 'status');
    node.textContent = message;
    toastRegion.appendChild(node);
    window.setTimeout(() => node.remove(), 4200);
  };
  const readOptions = async (method, ...args) => {
    const response = await api[method](...args);
    return itemList(response);
  };
  const clearTenantData = () => {
    stopPatientSearch();
    state.workspaceEpoch += 1;
    state.overviewAgendaRequestId += 1;
    state.appointments = [];
    state.total = 0;
    state.offset = 0;
    state.hasNext = false;
    state.filters = {
      search: '',
      from: '',
      to: '',
      status: '',
      facilityId: '',
      doctorId: '',
      branchId: '',
      serviceId: '',
    };
    state.timeZones = {};
    state.timeZoneError = null;
    state.patients = [];
    state.doctors = [];
    state.facilities = [];
    state.overviewFacilityId = '';
    state.overviewAgenda = {
      loading: false,
      error: null,
      items: [],
      total: 0,
      localDate: '',
      timeZone: '',
      facilityId: '',
    };
    state.branches = [];
    state.receptionFacilityId = '';
    state.receptionBranchId = '';
    state.receptionDate = '';
    state.receptionBranches = [];
    state.receptionAppointments = [];
    state.receptionQueue = [];
    state.receptionResources = [];
    state.receptionError = null;
    state.receptionLoading = false;
    state.receptionRequestId += 1;
    state.receptionQueueOffset = 0;
    state.receptionQueueHasNext = false;
    state.receptionAppointmentsOffset = 0;
    state.receptionAppointmentsHasNext = false;
    state.services = [];
    state.subscriptionPortal = null;
    state.subscriptionError = null;
    state.subscriptionTransferOperationId = '';
    state.subscriptionTransferFile = null;
    state.subscriptionTransferMessage = '';
    if (serviceAvailabilityRequests) serviceAvailabilityRequests.invalidate();
    state.createServiceAvailableIds = [];
    state.createServiceScope = null;
    state.resourceErrors = {};
    state.listError = null;
    state.policy = null;
    state.policyLoaded = false;
    state.policyHistory = [];
    state.policyHistoryError = null;
    state.policyError = null;
    state.policyFacilityId = '';
    modalRoot.innerHTML = '';
  };

  function expireSession() {
    clearTenantData();
    state.workspace = null;
    state.screen = 'signin';
    render();
  }

  async function boot() {
    if (!api) {
      renderFatal('تعذّر تحميل موصل الخدمة. أعد تحميل الصفحة.');
      return;
    }
    try {
      const restored = await api.restoreSession();
      if (!restored) {
        state.screen = 'signin';
        render();
        return;
      }
      await loadWorkspaces();
    } catch (error) {
      state.screen = 'boot-error';
      render();
    }
  }

  async function loadWorkspaces() {
    state.screen = 'workspace-loading';
    render();
    try {
      const response = await api.listWorkspaces();
      state.workspaces = itemList(response);
      if (!state.workspaces.length) {
        state.screen = 'no-workspaces';
      } else if (state.workspaces.length === 1) {
        await chooseWorkspace(state.workspaces[0]);
        return;
      } else {
        state.screen = 'workspace-select';
      }
      render();
    } catch (error) {
      if (error.status === 401) {
        state.screen = 'signin';
      } else {
        state.screen = 'workspaces-error';
        state.listError = error;
      }
      render();
    }
  }

  async function chooseWorkspace(workspace) {
    if (
      !workspace ||
      typeof workspace.tenantId !== 'string' ||
      !Array.isArray(workspace.permissionCodes)
    ) {
      state.screen = 'no-workspaces';
      render();
      return;
    }
    clearTenantData();
    const epoch = state.workspaceEpoch;
    state.workspace = workspace;
    window.ThanarahWorkspaceNavigation?.setPermissions(
      workspace.permissionCodes,
      workspace.displayName || workspace.slug || '',
    );
    state.view = OVERVIEW_PERMISSIONS.some(permission) ? 'overview' : 'no-access';
    if (state.view === 'no-access') {
      state.screen = 'workspace';
      render();
      return;
    }
    state.screen = 'workspace';
    render();
    await loadReferences();
    if (epoch !== state.workspaceEpoch || !hasWorkspace()) return;
    if (state.view === 'appointments') await loadAppointments();
    else if (state.view === 'policy') await loadPolicyFacilities();
    else if (state.view === 'reception') await loadReception();
    else if (state.view === 'overview') await loadOverviewAgenda();
  }

  async function loadReferences() {
    const tenantId = state.workspace.tenantId;
    const epoch = state.workspaceEpoch;
    const jobs = [];
    const load = (allowed, key, method, ...args) => {
      if (!allowed) return;
      jobs.push(
        readOptions(method, tenantId, ...args)
          .then((items) => {
            if (epoch === state.workspaceEpoch) state[key] = items;
          })
          .catch((error) => {
            if (epoch !== state.workspaceEpoch) return;
            state.resourceErrors[key] = error;
          }),
      );
    };
    load(permission(PERMISSIONS.patientsRead), 'patients', 'listPatients', {
      limit: 100,
      offset: 0,
    });
    load(permission(PERMISSIONS.doctorsRead), 'doctors', 'listDoctors', { limit: 100, offset: 0 });
    load(permission(PERMISSIONS.facilitiesRead), 'facilities', 'listFacilities', {
      limit: 100,
      offset: 0,
    });
    load(permission(PERMISSIONS.servicesRead), 'services', 'listServices', {
      limit: 100,
      offset: 0,
    });
    if (permission(PERMISSIONS.subscriptionsRead)) {
      jobs.push(
        api.getTenantSubscriptionPortal(tenantId)
          .then((result) => {
            if (epoch === state.workspaceEpoch) state.subscriptionPortal = result;
          })
          .catch((error) => {
            if (epoch === state.workspaceEpoch) state.subscriptionError = error;
          }),
      );
    }
    await Promise.all(jobs);
    if (epoch !== state.workspaceEpoch) return;
    if (
      Object.values(state.resourceErrors).some((error) => error && error.status === 401) ||
      (state.subscriptionError && state.subscriptionError.status === 401)
    ) {
      expireSession();
      return;
    }
    if (!state.policyFacilityId && state.facilities.length)
      state.policyFacilityId = String(state.facilities[0].id);
    if (
      !state.overviewFacilityId ||
      !state.facilities.some((facility) => String(facility.id) === state.overviewFacilityId)
    ) {
      state.overviewFacilityId = state.facilities.length ? String(state.facilities[0].id) : '';
    }
    if (state.screen === 'workspace') render();
  }

  function queryOptions() {
    const filters = state.filters;
    return {
      limit: PAGE_SIZE,
      offset: state.offset,
      fromDate: filters.from || undefined,
      toDate: filters.to || undefined,
      search: filters.search || undefined,
      status: filters.status || undefined,
      facilityId: filters.facilityId || undefined,
      doctorId: filters.doctorId || undefined,
      branchId: filters.branchId || undefined,
      serviceId: filters.serviceId || undefined,
    };
  }

  async function fetchEffectiveTimeZones(facilityIds) {
    const unique = [...new Set(facilityIds.filter(Boolean).map(String))];
    const batches = [];
    for (let index = 0; index < unique.length; index += 20) {
      batches.push(unique.slice(index, index + 20));
    }
    const responses = await Promise.all(
      batches.map((batch) => api.getAppointmentTimeZones(state.workspace.tenantId, batch)),
    );
    return responses.flatMap(itemList);
  }

  async function ensureFacilityTimeZone(facilityId, forceRefresh) {
    if (!facilityId) throw new Error('اختر منشأة قبل إدخال وقت محلي.');
    const key = String(facilityId);
    const previous = state.timeZones[key];
    if (previous && !forceRefresh) return previous;
    const epoch = state.workspaceEpoch;
    const requestId = ++state.timeZoneRequestId;
    const zones = await fetchEffectiveTimeZones([key]);
    if (epoch !== state.workspaceEpoch)
      throw new Error('تغيّرت مساحة العمل أثناء تحميل المنطقة الزمنية.');
    if (requestId !== state.timeZoneRequestId && state.timeZones[key]) return state.timeZones[key];
    const result = zones.find((item) => String(item.facilityId) === key);
    if (!result) throw new Error('تعذّر التحقق من المنطقة الزمنية لهذه المنشأة.');
    state.timeZones = { ...state.timeZones, [key]: result };
    state.timeZoneError = null;
    const note = document.getElementById('appointment-timezone-note');
    if (note) note.textContent = timeZoneLabel(key);
    if (
      previous &&
      forceRefresh &&
      (previous.timeZone !== result.timeZone || previous.status !== result.status)
    ) {
      throw new Error(
        'تغيّرت المنطقة الزمنية النشطة للمنشأة. راجع الوقت المحلي الظاهر ثم أعد الإرسال.',
      );
    }
    return result;
  }

  async function loadOverviewAgenda(forceRefresh) {
    if (!permission(PERMISSIONS.appointmentsRead) || !hasWorkspace()) return;
    const epoch = state.workspaceEpoch;
    const requestId = ++state.overviewAgendaRequestId;
    const facilityId =
      state.overviewFacilityId ||
      (state.facilities.length ? String(state.facilities[0].id) : '');
    state.overviewFacilityId = facilityId;
    state.overviewAgenda = {
      loading: true,
      error: null,
      items: [],
      total: 0,
      localDate: '',
      timeZone: '',
      facilityId,
    };
    render();
    try {
      if (!facilityId || !permission(PERMISSIONS.facilitiesRead)) {
        throw new Error('لا تتوفر منشأة ضمن صلاحيات الحساب لتحديد توقيت جدول اليوم.');
      }
      const effectiveZone = await ensureFacilityTimeZone(facilityId, forceRefresh);
      if (epoch !== state.workspaceEpoch || requestId !== state.overviewAgendaRequestId) return;
      if (effectiveZone.status !== 'ACTIVE_POLICY' || !effectiveZone.timeZone) {
        throw new Error(
          'لا توجد سياسة توقيت نشطة للمنشأة. فعّل سياسة الجدولة قبل عرض طابور اليوم.',
        );
      }
      if (!dashboard || typeof dashboard.getFacilityDayWindow !== 'function') {
        throw new Error('تعذّر تحميل أدوات جدول العيادة اليومي.');
      }
      const range = dashboard.getFacilityDayWindow(new Date(), effectiveZone.timeZone);
      const response = await api.listAppointments(state.workspace.tenantId, {
        facilityId,
        from: range.from,
        to: range.to,
        status: 'SCHEDULED',
        limit: 8,
        offset: 0,
      });
      if (epoch !== state.workspaceEpoch || requestId !== state.overviewAgendaRequestId) return;
      state.overviewAgenda = {
        loading: false,
        error: null,
        items: itemList(response),
        total: Number.isFinite(Number(response && response.total))
          ? Number(response.total)
          : itemList(response).length,
        localDate: range.localDate,
        timeZone: effectiveZone.timeZone,
        facilityId,
      };
    } catch (error) {
      if (epoch !== state.workspaceEpoch || requestId !== state.overviewAgendaRequestId) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      state.overviewAgenda = {
        loading: false,
        error: error.code === 'APPOINTMENT_TIME_ZONE_UNAVAILABLE'
          ? 'لا توجد سياسة توقيت نشطة للمنشأة. فعّل سياسة الجدولة قبل عرض طابور اليوم.'
          : apiMessage(error),
        items: [],
        total: 0,
        localDate: '',
        timeZone: '',
        facilityId,
      };
    }
    render();
  }

  async function loadAppointments() {
    if (!permission(PERMISSIONS.appointmentsRead) || !hasWorkspace()) return;
    const epoch = state.workspaceEpoch;
    const requestId = ++state.listRequestId;
    state.listLoading = true;
    state.listError = null;
    render();
    try {
      const response = await api.listAppointments(state.workspace.tenantId, queryOptions());
      if (epoch !== state.workspaceEpoch || requestId !== state.listRequestId) return;
      state.appointments = itemList(response);
      state.total = Number.isFinite(response.total) ? response.total : state.appointments.length;
      state.offset = Number.isFinite(response.offset) ? response.offset : state.offset;
      state.hasNext = !!response.hasNext;
      state.timeZoneError = null;
      state.timeZones = {};
      const timeZoneRequestId = ++state.listTimeZoneRequestId;
      const facilityIds = [
        ...new Set([
          ...state.appointments.map((item) => item.facilityId).filter(Boolean),
          state.filters.facilityId,
        ]),
      ];
      if (facilityIds.length) {
        try {
          const zones = await fetchEffectiveTimeZones(facilityIds);
          if (
            epoch !== state.workspaceEpoch ||
            requestId !== state.listRequestId ||
            timeZoneRequestId !== state.listTimeZoneRequestId
          )
            return;
          state.timeZones = {
            ...state.timeZones,
            ...Object.fromEntries(zones.map((item) => [String(item.facilityId), item])),
          };
        } catch (error) {
          if (
            epoch !== state.workspaceEpoch ||
            requestId !== state.listRequestId ||
            timeZoneRequestId !== state.listTimeZoneRequestId
          )
            return;
          state.timeZoneError = error;
          if (error.status === 401) {
            expireSession();
            return;
          }
        }
      }
      state.listLoading = false;
    } catch (error) {
      if (epoch !== state.workspaceEpoch || requestId !== state.listRequestId) return;
      state.listLoading = false;
      state.listError = error;
      if (error.status === 401) {
        expireSession();
        return;
      }
    }
    render();
  }

  async function loadReceptionBranches() {
    if (
      !state.receptionFacilityId ||
      !permission(PERMISSIONS.branchesRead) ||
      !permission(PERMISSIONS.facilitiesRead)
    ) {
      state.receptionBranches = [];
      return;
    }
    const epoch = state.workspaceEpoch;
    try {
      state.receptionBranches = await readOptions(
        'listBranches',
        state.workspace.tenantId,
        state.receptionFacilityId,
        { limit: 100, offset: 0 },
      );
      if (epoch !== state.workspaceEpoch) return;
      if (
        state.receptionBranchId &&
        !state.receptionBranches.some((branch) => String(branch.id) === state.receptionBranchId)
      ) {
        state.receptionBranchId = '';
      }
    } catch (error) {
      if (epoch !== state.workspaceEpoch) return;
      state.receptionBranches = [];
      if (error.status === 401) expireSession();
      else state.resourceErrors.receptionBranches = error;
    }
  }

  async function loadReception() {
    if (!permission(PERMISSIONS.appointmentsRead) || !hasWorkspace()) return;
    if (!state.receptionFacilityId) {
      state.receptionError = { message: 'لا توجد منشأة متاحة ضمن نطاق حسابك.' };
      state.receptionAppointments = [];
      state.receptionQueue = [];
      state.receptionResources = [];
      state.receptionLoading = false;
      render();
      return;
    }
    const epoch = state.workspaceEpoch;
    const requestId = ++state.receptionRequestId;
    state.receptionLoading = true;
    state.receptionError = null;
    render();
    try {
      const zone = await ensureFacilityTimeZone(state.receptionFacilityId, false);
      if (epoch !== state.workspaceEpoch || requestId !== state.receptionRequestId) return;
      if (!zone || zone.status !== 'ACTIVE_POLICY' || !zone.timeZone) {
        throw new Error('لا توجد سياسة توقيت نشطة للمنشأة. فعّل سياسة الجدولة قبل عرض الاستقبال.');
      }
      if (!state.receptionDate) state.receptionDate = localDateForTimezone(zone.timeZone);
      const date = state.receptionDate;
      const branchId = state.receptionBranchId || undefined;
      const [appointmentsResponse, queueResponse, resourcesResponse] = await Promise.all([
        api.listAppointments(state.workspace.tenantId, {
          facilityId: state.receptionFacilityId,
          ...(branchId ? { branchId } : {}),
          fromDate: date,
          toDate: date,
          status: 'SCHEDULED',
          limit: 100,
          offset: state.receptionAppointmentsOffset || 0,
        }),
        api.listReceptionQueue(state.workspace.tenantId, {
          facilityId: state.receptionFacilityId,
          ...(branchId ? { branchId } : {}),
          fromDate: date,
          toDate: date,
          limit: 100,
          offset: state.receptionQueueOffset || 0,
        }),
        api.listOperationalResources(state.workspace.tenantId, {
          facilityId: state.receptionFacilityId,
          ...(branchId ? { branchId } : {}),
        }),
      ]);
      if (epoch !== state.workspaceEpoch || requestId !== state.receptionRequestId) return;
      state.receptionAppointments = itemList(appointmentsResponse);
      state.receptionAppointmentsHasNext = !!appointmentsResponse.hasNext;
      state.receptionQueue = itemList(queueResponse);
      state.receptionQueueHasNext = !!queueResponse.hasNext;
      state.receptionResources = itemList(resourcesResponse);
      state.timeZones = {
        ...state.timeZones,
        [String(state.receptionFacilityId)]: zone,
      };
      state.receptionLoading = false;
    } catch (error) {
      if (epoch !== state.workspaceEpoch || requestId !== state.receptionRequestId) return;
      state.receptionLoading = false;
      state.receptionError = error;
      state.receptionAppointments = [];
      state.receptionQueue = [];
      state.receptionResources = [];
      if (error.status === 401) {
        expireSession();
        return;
      }
    }
    render();
  }

  function localDateForTimezone(timeZone) {
    const parts = new Map(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        calendar: 'iso8601',
        numberingSystem: 'latn',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(new Date())
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, part.value]),
    );
    return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
  }

  async function loadPolicyFacilities() {
    if (!permission(PERMISSIONS.policyManage)) return;
    if (!permission(PERMISSIONS.facilitiesRead)) {
      state.policyError = { message: 'تتطلب إدارة السياسة صلاحية قراءة المنشآت لاختيار المنشأة.' };
      state.policyLoaded = true;
      render();
      return;
    }
    const epoch = state.workspaceEpoch;
    if (!state.facilities.length && !state.resourceErrors.facilities) {
      try {
        const facilities = await readOptions('listFacilities', state.workspace.tenantId, {
          limit: 100,
          offset: 0,
        });
        if (epoch !== state.workspaceEpoch) return;
        state.facilities = facilities;
      } catch (error) {
        if (epoch !== state.workspaceEpoch) return;
        if (error.status === 401) {
          expireSession();
          return;
        }
        state.resourceErrors.facilities = error;
      }
    }
    if (epoch !== state.workspaceEpoch) return;
    if (!state.policyFacilityId && state.facilities.length)
      state.policyFacilityId = String(state.facilities[0].id);
    if (state.policyFacilityId) await loadPolicy(state.policyFacilityId);
    else {
      state.policyLoaded = true;
      render();
    }
  }

  async function loadPolicy(facilityId) {
    if (!permission(PERMISSIONS.policyManage) || !facilityId) return;
    state.policyFacilityId = String(facilityId);
    state.policyLoading = true;
    state.policyLoaded = false;
    state.policy = null;
    state.policyError = null;
    state.policyHistory = [];
    state.policyHistoryError = null;
    render();
    const tenantId = state.workspace.tenantId;
    const epoch = state.workspaceEpoch;
    const requestId = ++state.policyRequestId;
    const [policyResult, historyResult] = await Promise.allSettled([
      api.getSchedulingPolicy(tenantId, facilityId),
      api.getSchedulingPolicyHistory(tenantId, facilityId, { limit: 20, offset: 0 }),
    ]);
    if (epoch !== state.workspaceEpoch || requestId !== state.policyRequestId) return;
    if (
      [policyResult, historyResult].some(
        (result) => result.status === 'rejected' && result.reason && result.reason.status === 401,
      )
    ) {
      expireSession();
      return;
    }
    if (policyResult.status === 'fulfilled') {
      state.policy = policyResult.value;
    } else if (policyResult.reason && policyResult.reason.status !== 404) {
      state.policyError = policyResult.reason;
    }
    if (historyResult.status === 'fulfilled') {
      state.policyHistory = itemList(historyResult.value);
    } else {
      state.policyHistoryError = historyResult.reason;
    }
    state.policyLoading = false;
    state.policyLoaded = true;
    render();
  }

  async function changeView(view) {
    if (view === 'overview' && OVERVIEW_PERMISSIONS.some(permission)) {
      state.view = 'overview';
      render();
      await loadOverviewAgenda();
    } else if (view === 'appointments' && permission(PERMISSIONS.appointmentsRead)) {
      state.view = 'appointments';
      render();
      await loadAppointments();
    } else if (view === 'reception' && permission(PERMISSIONS.appointmentsRead)) {
      state.view = 'reception';
      if (
        !state.receptionFacilityId ||
        !state.facilities.some((facility) => String(facility.id) === state.receptionFacilityId)
      ) {
        state.receptionFacilityId = state.facilities.length
          ? String(state.facilities[0].id)
          : '';
        state.receptionBranchId = '';
        state.receptionDate = '';
      }
      render();
      await loadReceptionBranches();
      await loadReception();
    } else if (view === 'policy' && permission(PERMISSIONS.policyManage)) {
      state.view = 'policy';
      render();
      if (!state.facilities.length && !state.resourceErrors.facilities)
        await loadPolicyFacilities();
      else if (state.policyFacilityId) await loadPolicy(state.policyFacilityId);
      else await loadPolicyFacilities();
    }
  }

  function render() {
    if (state.screen === 'signin') return renderSignIn();
    if (state.screen === 'workspace-loading')
      return renderScreenCard(
        'جارٍ تحميل مساحات العمل',
        'نتحقق من صلاحيات الوصول المرتبطة بجلسة الدخول.',
        true,
      );
    if (state.screen === 'workspace-select') return renderWorkspaceSelect();
    if (state.screen === 'no-workspaces')
      return renderScreenCard(
        'لا توجد مساحة متاحة',
        'لا توجد مساحة عمل مرتبطة بحسابك حاليًا. تواصل مع مسؤول المنشأة إذا كان هذا غير متوقع.',
        false,
        true,
      );
    if (state.screen === 'boot-error' || state.screen === 'workspaces-error')
      return renderScreenCard(
        'تعذّر الوصول إلى مساحة العمل',
        apiMessage(state.listError),
        false,
        true,
      );
    if (state.screen !== 'workspace' || !state.workspace)
      return renderScreenCard(
        'تعذّر فتح المساحة',
        'أعد المحاولة أو سجّل الدخول من جديد.',
        false,
        true,
      );
    if (state.view === 'no-access') return renderNoAccess();
    app.innerHTML = shellMarkup();
    if (state.view === 'overview') renderOverview();
    else if (state.view === 'appointments') renderAppointments();
    else if (state.view === 'reception') renderReception();
    else renderPolicy();
  }

  function renderSignIn() {
    app.innerHTML = `
      <section class="auth-screen">
        <div class="auth-card">
          ${brandMarkup()}
          <span class="eyebrow">مساحة العمل السريرية</span>
          <h1>مرحبًا بعودتك</h1>
          <p class="auth-intro">سجّل الدخول لمتابعة المواعيد اليومية وإجراءات المنشأة ضمن نطاق وصولك.</p>
          <form id="signin-form" class="auth-form">
            <div class="field"><label for="email">البريد الإلكتروني</label><input class="control" id="email" name="email" type="email" autocomplete="username" required></div>
            <div class="field"><label for="password">كلمة المرور</label><input class="control" id="password" name="password" type="password" autocomplete="current-password" required></div>
            <div id="signin-error" class="inline-message" hidden></div>
            <button class="btn btn-primary" type="submit">دخول إلى مساحة العمل</button>
          </form>
          <p class="screen-footer">تُدار صلاحيات الوصول بواسطة المنشأة. بيانات الجلسة لا تُحفظ على هذا الجهاز.</p>
        </div>
      </section>`;
  }

  function brandMarkup() {
    return `<div class="auth-brand"><img src="/assets/logo-transparent.png" alt=""><div><strong>ثنارة</strong><span>THANARAH · APPOINTMENTS</span></div></div>`;
  }

  function renderScreenCard(title, message, loading, retry) {
    const action = retry
      ? `<button class="btn btn-secondary" type="button" data-action="${state.screen === 'workspaces-error' ? 'retry-workspaces' : 'retry-boot'}">إعادة المحاولة</button>`
      : state.screen === 'no-workspaces'
        ? '<button class="btn btn-quiet" type="button" data-action="logout">تسجيل الخروج</button>'
        : '';
    app.innerHTML = `<section class="workspace-screen"><div class="workspace-card">${brandMarkup()}<span class="eyebrow">المواعيد</span><h1>${escapeHtml(title)}</h1><p class="auth-intro">${escapeHtml(message)}</p>${loading ? '<div class="loading-state"><div class="skeleton-row"></div><div class="skeleton-row"></div><p class="form-note">لحظات من فضلك…</p></div>' : action}<p class="screen-footer">تظل صلاحيات الموظفين ونطاقات الوصول بيد الخادم.</p></div></section>`;
  }

  function renderWorkspaceSelect() {
    app.innerHTML = `
      <section class="workspace-screen">
        <div class="workspace-card">${brandMarkup()}
          <span class="eyebrow">اختيار المساحة</span>
          <h1>إلى أين تتجه؟</h1>
          <p class="auth-intro">اختر مساحة العمل التي منحك فريقها حق الوصول إليها.</p>
          <div class="workspace-list">${state.workspaces
            .map(
              (workspace, index) => `
            <button class="workspace-option" type="button" data-action="choose-workspace" data-index="${index}">
              <span><strong>${escapeHtml(workspace.displayName || 'مساحة عمل')}</strong><small>${escapeHtml(workspace.slug || workspace.tenantId || '')}</small></span>
              <span class="workspace-arrow" aria-hidden="true">←</span>
            </button>`,
            )
            .join('')}
          </div>
          <button class="btn btn-quiet" style="margin-top:16px" type="button" data-action="logout">تسجيل الخروج</button>
          <p class="screen-footer">لا تتم مشاركة بيانات المواعيد بين مساحات العمل.</p>
        </div>
      </section>`;
  }

  function renderNoAccess() {
    app.innerHTML = `
      <section class="workspace-screen"><div class="workspace-card">${brandMarkup()}
        <span class="eyebrow">الوصول محدود</span><h1>لا توجد صلاحية للمواعيد</h1>
        <p class="auth-intro">لم تُمنح هذه المساحة صلاحية <bdi dir="ltr">tenant.appointments.read</bdi>. لن يتم تحميل أي بيانات مواعيد.</p>
        <button class="btn btn-secondary" type="button" data-action="switch-workspace">اختيار مساحة أخرى</button>
        <button class="btn btn-quiet" type="button" data-action="logout">تسجيل الخروج</button>
      </div></section>`;
  }

  function shellMarkup() {
    const showOverview = OVERVIEW_PERMISSIONS.some(permission);
    const showAppointments = permission(PERMISSIONS.appointmentsRead);
    const showReception = showAppointments;
    const showPolicy = permission(PERMISSIONS.policyManage);
    return `
      <div class="app-frame">
        <aside class="sidebar" aria-label="التنقل الرئيسي">
          <a class="brand" href="/appointments/" aria-label="ثنارة — مساحة المواعيد">
            <img src="/assets/logo-transparent.png" alt="">
            <span class="brand-copy"><strong>ثنارة</strong><small>THANARAH</small></span>
          </a>
          <div class="side-kicker">العمليات السريرية</div>
          <nav class="side-nav">
            ${showOverview || showAppointments ? `<section class="side-nav-local-group" aria-label="سير العمل اليومي">
              <span class="side-nav-group-title">الرئيسية</span>
              ${showOverview ? `<button class="nav-item ${state.view === 'overview' ? 'active' : ''}" type="button" data-action="view-overview" data-workspace-path="/appointments" ${state.view === 'overview' ? 'aria-current="page"' : ''}><span class="nav-icon">${icon('policy')}</span><span>لوحة العيادة</span></button>` : ''}
              ${showAppointments ? `<button class="nav-item ${state.view === 'appointments' ? 'active' : ''}" type="button" data-action="view-appointments" data-workspace-path="/appointments" ${state.view === 'appointments' ? 'aria-current="page"' : ''}><span class="nav-icon">${icon('calendar')}</span><span>المواعيد</span></button>` : ''}
              ${showReception ? `<button class="nav-item ${state.view === 'reception' ? 'active' : ''}" type="button" data-action="view-reception" data-workspace-path="/appointments" ${state.view === 'reception' ? 'aria-current="page"' : ''}><span class="nav-icon">${icon('calendar')}</span><span>الاستقبال</span></button>` : ''}
            </section>` : ''}
            ${showPolicy ? `<section class="side-nav-local-group" aria-label="إعداد الجدولة">
              <span class="side-nav-group-title">إعداد الجدولة</span>
              <button class="nav-item ${state.view === 'policy' ? 'active' : ''}" type="button" data-action="view-policy" data-workspace-path="/appointments" ${state.view === 'policy' ? 'aria-current="page"' : ''}><span class="nav-icon">${icon('policy')}</span><span>سياسة المواعيد</span></button>
            </section>` : ''}
          </nav>
          <div class="side-bottom">
            <div class="scope-note"><span class="scope-dot"></span>مساحة نشطة<span class="workspace-name">${escapeHtml(state.workspace.displayName || state.workspace.slug || 'مساحة العمل')}</span></div>
            <div class="side-actions"><button type="button" data-action="switch-workspace">تبديل المساحة</button><button type="button" data-action="logout">خروج</button></div>
          </div>
        </aside>
        <section class="main-area">
          <header class="topbar">
            <div class="breadcrumbs"><span>العمليات</span><span aria-hidden="true"> / </span><strong>${state.view === 'overview' ? 'لوحة العيادة' : state.view === 'policy' ? 'سياسة الجدولة' : state.view === 'reception' ? 'الاستقبال' : 'المواعيد'}</strong></div>
            <div class="top-actions"><span class="zone-label">الأوقات حسب سياسة كل منشأة عند توفرها، وإلا توقيت الجهاز${browserZone ? ` · ${escapeHtml(browserZone)}` : ''}</span><span class="user-chip">${escapeHtml(state.workspace.displayName || state.workspace.slug || 'مساحة العمل')}</span><div class="mobile-session-actions"><button type="button" data-action="switch-workspace">تبديل</button><button type="button" data-action="logout">خروج</button></div></div>
          </header>
          <div class="page-content" id="page-content"></div>
        </section>
      </div>`;
  }

  function renderOverview() {
    const content = document.getElementById('page-content');
    if (!content) return;
    const portal = state.subscriptionPortal || {};
    const subscription = portal.subscription;
    const transfers = Array.isArray(portal.transfers) ? portal.transfers : [];
    const bankTransfer = portal.bankTransfer;
    const subscriptionStatus = subscription
      ? ({
          ACTIVE: 'نشطة',
          SUSPENDED: 'موقوفة',
          CANCELLED: 'ملغاة',
          EXPIRED: 'منتهية',
          PENDING: 'بانتظار التفعيل',
        })[subscription.status] || subscription.status || 'غير محددة'
      : '';
    const formatSubscriptionDate = (value) => {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return new Intl.DateTimeFormat(dateLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: browserZone || 'UTC',
      }).format(date);
    };
    const formatTransferDate = (value) => {
      if (!value) return 'تاريخ غير متاح';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return 'تاريخ غير متاح';
      return new Intl.DateTimeFormat(dateLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: browserZone || 'UTC',
      }).format(date);
    };
    const startsAt = Date.parse(subscription?.startsAt || '');
    const endsAt = subscription?.endsAt ? Date.parse(subscription.endsAt) : null;
    const subscriptionPayable =
      subscription?.status === 'ACTIVE' &&
      Number.isFinite(startsAt) &&
      startsAt <= Date.now() &&
      (endsAt === null || (Number.isFinite(endsAt) && endsAt > Date.now()));
    const bankDetailsAvailable =
      bankTransfer?.enabled === true &&
      Boolean(bankTransfer.bankName && bankTransfer.accountHolder && bankTransfer.iban);
    const monthlyAmountMinor = Number(subscription?.monthlyAmountMinor);
    const monthlyCurrencyCode = subscription?.monthlyCurrencyCode;
    const monthlyAmountAvailable =
      Number.isSafeInteger(monthlyAmountMinor) &&
      monthlyAmountMinor > 0 &&
      monthlyCurrencyCode === 'SAR' &&
      bankTransfer?.currencyCode === monthlyCurrencyCode;
    const formatMoneyMinor = (amountMinor, currencyCode) => {
      const amount = Number(amountMinor);
      if (!Number.isSafeInteger(amount) || amount <= 0) return '';
      const formatted = new Intl.NumberFormat(dateLocale(), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount / 100);
      return `${formatted} ${currencyCode}`;
    };
    const monthlyAmountContent =
      subscriptionPayable && monthlyAmountAvailable
        ? `<div class="overview-monthly-amount"><span>${({ SEMI_ANNUAL: 'مبلغ الستة أشهر المعتمد', ANNUAL: 'المبلغ السنوي المعتمد', LIFETIME: 'مبلغ مدى الحياة المعتمد' })[subscription.billingTerm] || 'المبلغ الشهري المعتمد'}</span><strong dir="ltr">${escapeHtml(formatMoneyMinor(monthlyAmountMinor, monthlyCurrencyCode))}</strong></div>`
        : '';
    const blockingTransfer = transfers.find((transfer) =>
      ['PENDING_REVIEW', 'APPROVED'].includes(transfer.status),
    );
    const transferStatuses = {
      PENDING_REVIEW: 'بانتظار مراجعة الإيصال',
      APPROVED: 'تم اعتماد الإيصال',
      REJECTED: 'مرفوض — راجع سبب الرفض',
    };
    const transferHistory = transfers.length
      ? `<ul class="overview-transfer-list">${transfers
          .map(
            (transfer) => `<li>
              <div><strong>${escapeHtml(transferStatuses[transfer.status] || 'حالة غير محددة')}</strong>
                <small>${escapeHtml(formatTransferDate(transfer.submittedAt))} · ${escapeHtml(transfer.receiptFileName || 'إيصال تحويل')}</small>
                ${transfer.amountMinor && transfer.currencyCode ? `<small>المبلغ المسجل: ${escapeHtml(formatMoneyMinor(transfer.amountMinor, transfer.currencyCode))}</small>` : ''}
                ${transfer.reviewReason ? `<p>${escapeHtml(transfer.reviewReason)}</p>` : ''}
              </div>
            </li>`,
          )
          .join('')}</ul>`
      : '';
    const canSubmitTransfer =
      permission(PERMISSIONS.subscriptionPaymentsSubmit) &&
      subscriptionPayable &&
      bankDetailsAvailable &&
      monthlyAmountAvailable &&
      !blockingTransfer;
    const bankDetailsContent =
      subscriptionPayable && bankDetailsAvailable
        ? `<dl class="overview-bank-details">
            <div><dt>البنك</dt><dd>${escapeHtml(bankTransfer.bankName)}</dd></div>
            <div><dt>اسم المستفيد</dt><dd>${escapeHtml(bankTransfer.accountHolder)}</dd></div>
            <div><dt>رقم الآيبان</dt><dd dir="ltr">${escapeHtml(bankTransfer.iban)}</dd></div>
            <div><dt>العملة</dt><dd dir="ltr">${escapeHtml(bankTransfer.currencyCode || '—')}</dd></div>
          </dl>`
        : '';
    const transferActionContent = canSubmitTransfer
      ? `<form id="subscription-transfer-form" class="overview-transfer-form">
          <label for="subscription-transfer-receipt">إيصال التحويل البنكي</label>
          <input id="subscription-transfer-receipt" name="receipt" type="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" ${state.subscriptionTransferOperationId ? 'disabled' : ''} required>
          <small>PDF أو JPG أو PNG، بحد أقصى 4 ميغابايت. رفع الإيصال لا يعني اعتماد السداد.</small>
          <small>المبلغ الذي سيسجله النظام: ${escapeHtml(formatMoneyMinor(monthlyAmountMinor, monthlyCurrencyCode))}</small>
          ${state.subscriptionTransferOperationId && state.subscriptionTransferFile ? `<small>ملف إعادة المحاولة: ${escapeHtml(state.subscriptionTransferFile.name)}</small>` : ''}
          <p class="overview-transfer-message" data-subscription-transfer-message role="alert">${escapeHtml(state.subscriptionTransferMessage || '')}</p>
          <button class="btn btn-secondary" type="submit">${state.subscriptionTransferOperationId ? 'إعادة المحاولة بالملف نفسه' : 'إرسال الإيصال للمراجعة'}</button>
        </form>`
      : blockingTransfer
        ? `<p class="overview-muted">${escapeHtml(transferStatuses[blockingTransfer.status] || 'يوجد تحويل مسجل بالفعل.')}. راجع سجل التحويلات أدناه.</p>`
        : permission(PERMISSIONS.subscriptionPaymentsSubmit) &&
            subscriptionPayable &&
            !bankDetailsAvailable
          ? '<p class="overview-muted">التحويل البنكي غير مفعّل أو لم تُستكمل بياناته. لم يتم تسجيل أي سداد.</p>'
          : permission(PERMISSIONS.subscriptionPaymentsSubmit) &&
              subscriptionPayable &&
              bankDetailsAvailable &&
              !monthlyAmountAvailable
            ? '<p class="overview-muted">لا يوجد مبلغ شهري موثوق مرتبط بطلب هذه الباقة أو أن العملة لا تطابق بيانات التحويل. لن يمكن إرسال إيصال حتى تُراجع الإدارة الطلب.</p>'
          : permission(PERMISSIONS.subscriptionPaymentsSubmit) && !subscriptionPayable
            ? '<p class="overview-muted">لا يمكن إرسال إيصال قبل تفعيل اشتراك ساري.</p>'
            : '';
    const subscriptionContent = !permission(PERMISSIONS.subscriptionsRead)
      ? '<p class="overview-muted">لا تتوفر لحسابك صلاحية عرض بيانات الباقة.</p>'
      : state.subscriptionError
        ? `<div class="overview-alert" role="status">تعذر تحميل الباقة. ${escapeHtml(apiMessage(state.subscriptionError))}</div>`
        : subscription
          ? `<div class="overview-plan-name">${escapeHtml(subscription.planName || subscription.planKey || 'الباقة الحالية')}</div>
             <div class="overview-plan-status"><span class="status-pill">${escapeHtml(subscriptionStatus)}</span>
             ${subscription.endsAt ? `<span>تنتهي في ${escapeHtml(formatSubscriptionDate(subscription.endsAt) || 'تاريخ غير متاح')}</span>` : '<span>لا يوجد تاريخ انتهاء مسجل</span>'}</div>
             ${monthlyAmountContent}
             ${bankDetailsContent}
             ${state.subscriptionTransferMessage ? `<p class="overview-transfer-success" role="status">${escapeHtml(state.subscriptionTransferMessage)}</p>` : ''}
             ${state.subscriptionTransferOperationId ? `<p class="overview-alert" role="alert">${escapeHtml(state.subscriptionTransferMessage || 'نتيجة الإرسال غير محسومة. أعد المحاولة بالملف نفسه أو حدّث الصفحة لمراجعة سجل التحويل.')}</p>` : ''}
             ${transferHistory}
             ${transferActionContent}`
          : `<p class="overview-muted">لا توجد باقة مرتبطة بهذه العيادة حتى الآن.</p>${transferHistory}`;
    const moduleDescriptions = {
      '/patients/': 'ملفات المرضى والبحث في السجلات',
      '/encounters/': 'توثيق الزيارات والتشخيصات',
      '/clinical-work/': 'الوصفات وطلبات المختبر والأشعة والتأمين',
      '/health-os/': 'الملف الموحّد والصيدلية والمختبر والطوارئ والنطاق',
      '/clinic-setup/': 'إدارة المنشآت والفروع ومواقع العمل',
      '/doctor-setup/': 'ملفات الأطباء وتخصصاتهم',
      '/catalog-setup/': 'الأقسام والتخصصات والخدمات',
      '/team-setup/': 'الموظفون والأدوار والصلاحيات',
      '/website-builder/': 'تخصيص ونشر موقع العيادة',
      '/studio/': 'إدارة المتاجر والأنظمة المنشأة',
      '/finance/': 'الفواتير والتحويلات وإعدادات المالية',
      '/communications/': 'قنوات التواصل والرسائل',
      '/ai-admin/': 'إعداد المساعد الذكي ومعرفة العيادة',
    };
    const groupedModules = {
      care: [],
      setup: [],
      operations: [],
    };
    if (permission(PERMISSIONS.appointmentsRead)) {
      groupedModules.care.push(
        '<button class="overview-link overview-link-detailed" type="button" data-action="view-appointments"><span><strong>قائمة المواعيد</strong><small>جدول اليوم والحجوزات والإجراءات</small></span><span aria-hidden="true">←</span></button>',
      );
    }
    if (permission(PERMISSIONS.policyManage)) {
      groupedModules.setup.push(
        '<button class="overview-link overview-link-detailed" type="button" data-action="view-policy"><span><strong>سياسة الجدولة</strong><small>أوقات العمل والمنطقة الزمنية للمواعيد</small></span><span aria-hidden="true">←</span></button>',
      );
    }
    const navItems =
      typeof window !== 'undefined' && window.ThanarahWorkspaceNavigation?.getItems
        ? window.ThanarahWorkspaceNavigation.getItems()
        : [
            { path: '/patients/', group: 'care', label: 'المرضى', allow: permission(PERMISSIONS.patientsRead) },
            { path: '/encounters/', group: 'care', label: 'الزيارات الطبية', allow: permission('tenant.encounters.read') },
            { path: '/health-os/', group: 'care', label: 'ثنارة Health OS', allow: permission(PERMISSIONS.patientsRead) },
            { path: '/clinic-setup/', group: 'setup', label: 'المنشآت والفروع', allow: permission(PERMISSIONS.facilitiesRead) || permission(PERMISSIONS.branchesRead) },
            { path: '/doctor-setup/', group: 'setup', label: 'الأطباء', allow: permission(PERMISSIONS.doctorsRead) },
            { path: '/catalog-setup/', group: 'setup', label: 'التخصصات والخدمات', allow: permission(PERMISSIONS.departmentsRead) || permission(PERMISSIONS.specialtiesRead) || permission(PERMISSIONS.servicesRead) },
            { path: '/team-setup/', group: 'setup', label: 'الفريق والصلاحيات', allow: permission('tenant.members.read') || permission('tenant.staff.read') },
            { path: '/website-builder/', group: 'operations', label: 'موقع العيادة', allow: permission('tenant.websites.manage') },
            { path: '/studio/', group: 'operations', label: 'المتاجر وبناء الأنظمة', allow: permission('tenant.websites.manage') },
            { path: '/finance/', group: 'operations', label: 'المالية', allow: permission('tenant.finance.read') },
            { path: '/communications/', group: 'operations', label: 'التواصل', allow: permission('tenant.communications.read') },
            { path: '/ai-admin/', group: 'operations', label: 'المساعد الذكي', allow: permission('tenant.ai.read') },
          ].filter((entry) => entry.allow);
    for (const item of navItems) {
      if (item.path === '/appointments/') continue;
      const bucket = groupedModules[item.group] || groupedModules.operations;
      const desc = moduleDescriptions[item.path] || '';
      bucket.push(
        `<a class="overview-link overview-link-detailed" href="${escapeHtml(item.path)}"><span><strong>${escapeHtml(item.label)}</strong>${desc ? `<small>${escapeHtml(desc)}</small>` : ''}</span><span aria-hidden="true">←</span></a>`,
      );
    }
    const moduleGroupMeta = [
      { key: 'care', title: 'الرعاية والمرضى', subtitle: 'العمل اليومي مع المواعيد والمرضى والزيارات' },
      { key: 'setup', title: 'إدارة العيادة', subtitle: 'المنشآت والأطباء والخدمات وفريق العمل' },
      { key: 'operations', title: 'التشغيل والخدمات', subtitle: 'الموقع الإلكتروني والمالية والتواصل والذكاء الاصطناعي' },
    ];
    const renderedModuleGroups = moduleGroupMeta
      .filter((group) => groupedModules[group.key].length)
      .map(
        (group) => `<section class="overview-module-group" aria-label="${escapeHtml(group.title)}">
          <div class="overview-module-group-head"><h3>${escapeHtml(group.title)}</h3><p>${escapeHtml(group.subtitle)}</p></div>
          <div class="overview-module-grid">${groupedModules[group.key].join('')}</div>
        </section>`,
      );
    const hasModules = renderedModuleGroups.length > 0;
    const startingLinks = [];
    const hasAppointmentAccess = permission(PERMISSIONS.appointmentsRead);
    if (hasAppointmentAccess)
      startingLinks.push('<button class="clinic-start-link clinic-start-link-primary" type="button" data-action="view-appointments"><span class="clinic-start-index">01</span><span><strong>افتح قائمة المواعيد</strong><small>راجع المواعيد وإجراءاتها</small></span><span aria-hidden="true">←</span></button>');
    if (permission(PERMISSIONS.patientsRead))
      startingLinks.push('<a class="clinic-start-link" href="/patients/"><span class="clinic-start-index">02</span><span><strong>افتح ملفات المرضى</strong><small>ابحث في السجلات المصرح بها</small></span><span aria-hidden="true">←</span></a>');
    if (permission(PERMISSIONS.facilitiesRead) || permission(PERMISSIONS.branchesRead))
      startingLinks.push('<a class="clinic-start-link" href="/clinic-setup/"><span class="clinic-start-index">03</span><span><strong>راجع منشآت العيادة</strong><small>تابع المواقع والفروع المتاحة</small></span><span aria-hidden="true">←</span></a>');
    const clinicName = state.workspace.displayName || state.workspace.slug || 'مساحة العمل';
    const introduction = hasAppointmentAccess
      ? 'ابدأ من قائمة المواعيد أو انتقل إلى القسم الذي تحتاجه.'
      : 'اختر أحد الأقسام المتاحة لحسابك.';
    content.innerHTML = `
      <div class="page-heading">
        <div><span class="eyebrow">مساحة العيادة · نقطة البداية</span><h1>لوحة العيادة</h1><p><span>العيادة الحالية:</span> <strong>${escapeHtml(clinicName)}</strong></p><p>${escapeHtml(introduction)}</p></div>
      </div>
      ${startingLinks.length ? `<section class="clinic-start-panel" aria-labelledby="clinic-start-title"><div class="clinic-start-heading"><span class="eyebrow">وجهاتك المتاحة</span><h2 id="clinic-start-title">ابدأ من هنا</h2><p>اختر القسم الذي تحتاج إليه الآن.</p></div><div class="clinic-start-list">${startingLinks.join('')}</div></section>` : ''}
      <section class="overview-grid" aria-label="ملخص مساحة العيادة">
        <article class="overview-card overview-clinic-card">
          <span class="overview-label">العيادة الحالية</span>
          <h2>${escapeHtml(state.workspace.displayName || state.workspace.slug || 'مساحة العمل')}</h2>
          <p>تُعرض الوظائف المتاحة بحسب الصلاحيات المرتبطة بحسابك.</p>
          <span class="overview-state"><span class="scope-dot"></span>مساحة العمل متاحة</span>
        </article>
        <article class="overview-card overview-subscription-card" id="clinic-subscription">
          <span class="overview-label">الباقة والاشتراك</span>
          ${subscriptionContent}
        </article>
      </section>
      ${dashboard && permission(PERMISSIONS.appointmentsRead)
        ? dashboard.renderAgenda(
            {
              visible: true,
              loading: state.overviewAgenda.loading,
              error: state.overviewAgenda.error,
              items: state.overviewAgenda.items.map((appointment) => ({
                id: appointment.id,
                time: formatTime(appointment.startsAt, appointment.facilityId),
                patientName: patientLabel(appointment),
                patientHref:
                  permission(PERMISSIONS.patientsRead) && appointment.patientId
                    ? `/patients/?patientId=${encodeURIComponent(appointment.patientId)}`
                    : '',
                doctorName: permission(PERMISSIONS.doctorsRead)
                  ? authorizedLabel(
                      state.doctors,
                      appointment.doctorId,
                      PERMISSIONS.doctorsRead,
                      'بيانات الممارس غير متاحة',
                    )
                  : '',
                serviceName: permission(PERMISSIONS.servicesRead)
                  ? authorizedLabel(
                      state.services,
                      appointment.serviceId,
                      PERMISSIONS.servicesRead,
                      'الخدمة غير متاحة',
                    )
                  : '',
              })),
              total: state.overviewAgenda.total,
              countLabel: formatNumber(state.overviewAgenda.total),
              facilities: permission(PERMISSIONS.facilitiesRead)
                ? state.facilities.map((facility) => ({
                    id: facility.id,
                    label: humanName(facility) || 'منشأة',
                  }))
                : [],
              facilityId: state.overviewFacilityId,
              localDate: state.overviewAgenda.localDate,
              timeZoneLabel: state.overviewAgenda.timeZone
                ? `توقيت المنشأة · ${state.overviewAgenda.timeZone}`
                : '',
              canCreate: permission(PERMISSIONS.create),
            },
            escapeHtml,
          )
        : ''}
      <section class="overview-modules" aria-labelledby="overview-modules-title">
        <div class="overview-section-heading"><div><span class="eyebrow">خريطة النظام</span><h2 id="overview-modules-title">أقسام العيادة</h2></div><span class="overview-muted">نفس الترتيب الظاهر في القائمة الجانبية بحسب صلاحياتك</span></div>
        ${hasModules
          ? `<div class="overview-module-groups">${renderedModuleGroups.join('')}</div>`
          : '<p class="overview-muted">لا توجد أدوات متاحة لهذا الحساب حاليًا. اطلب من مسؤول العيادة مراجعة صلاحياتك.</p>'}
      </section>`;
  }

  function renderAppointments() {
    const content = document.getElementById('page-content');
    if (!content) return;
    const countLabel = state.listLoading
      ? 'جارٍ تحديث النتائج…'
      : state.filters.search
        ? `${formatNumber(state.total)} نتيجة مطابقة عبر النتائج المتاحة`
        : `${formatNumber(state.total)} موعد`;
    content.innerHTML = `
      <div class="page-heading">
        <div><span class="eyebrow">تنسيق اليوم، بوضوح</span><h1>المواعيد</h1><p>تابع حركة المواعيد ضمن صلاحيات مساحة العمل.</p></div>
        <div class="heading-actions">${permission(PERMISSIONS.create) ? '<button class="btn btn-primary" type="button" data-action="new-appointment"><span class="btn-symbol" aria-hidden="true">+</span>موعد جديد</button>' : '<button class="btn btn-secondary" type="button" disabled title="تتطلب الإضافة صلاحية tenant.appointments.create">موعد جديد · غير متاح</button>'}</div>
      </div>
      ${filterMarkup()}
      <section aria-label="قائمة المواعيد">
        <div class="list-status"><span>${countLabel}</span><span>${escapeHtml(state.filters.facilityId ? timeZoneLabel(state.filters.facilityId) : 'توقيت كل منشأة حسب سياستها')}</span></div>
        <div class="records">${recordsMarkup()}</div>
      </section>`;
  }

  function renderReception() {
    const content = document.getElementById('page-content');
    if (!content) return;
    const facilityOptions = state.facilities
      .map(
        (facility) =>
          `<option value="${escapeHtml(facility.id)}" ${String(facility.id) === state.receptionFacilityId ? 'selected' : ''}>${escapeHtml(humanName(facility))}</option>`,
      )
      .join('');
    const branchField =
      permission(PERMISSIONS.branchesRead) && permission(PERMISSIONS.facilitiesRead)
        ? `<div class="field"><label for="reception-branch">الفرع</label><select id="reception-branch" name="branchId" class="control" ${!state.receptionFacilityId ? 'disabled' : ''}><option value="">كل فروع المنشأة</option>${state.receptionBranches
            .map(
              (branch) =>
                `<option value="${escapeHtml(branch.id)}" ${String(branch.id) === state.receptionBranchId ? 'selected' : ''}>${escapeHtml(humanName(branch))}</option>`,
            )
            .join('')}</select></div>`
        : '';
    const resourceAdmin = permission(PERMISSIONS.policyManage)
      ? renderReceptionResourceAdmin()
      : '';
    content.innerHTML = `
      <div class="page-heading">
        <div><span class="eyebrow">وصول المريض إلى العيادة</span><h1>الاستقبال</h1><p>سجّل الوصول، تابع الانتظار، وخصص موارد العيادة ضمن نطاقك.</p></div>
        <div class="heading-actions"><button class="btn btn-secondary" type="button" data-action="retry-reception" ${state.receptionLoading ? 'disabled' : ''}>تحديث القائمة</button></div>
      </div>
      <form id="reception-filter-form" class="reception-filter-panel">
        <div class="field"><label for="reception-facility">المنشأة</label><select id="reception-facility" name="facilityId" class="control" required ${!state.facilities.length ? 'disabled' : ''}><option value="">اختر المنشأة</option>${facilityOptions}</select></div>
        ${branchField}
        <div class="field"><label for="reception-date">تاريخ اليوم</label><input id="reception-date" name="date" class="control" type="date" required value="${escapeHtml(state.receptionDate)}"></div>
        <div class="filter-actions"><button class="btn btn-primary btn-small" type="submit" ${!state.receptionFacilityId ? 'disabled' : ''}>عرض اليوم</button></div>
      </form>
      <p class="form-note" id="reception-timezone-note">${escapeHtml(state.receptionFacilityId ? timeZoneLabel(state.receptionFacilityId) : 'اختر منشأة لعرض الاستقبال حسب توقيتها المعتمد.')}</p>
      ${state.receptionError ? `<div class="error-state reception-error" role="alert"><h2>تعذّر تحميل الاستقبال</h2><p>${escapeHtml(apiMessage(state.receptionError))}</p><button class="btn btn-secondary btn-small" type="button" data-action="retry-reception">إعادة المحاولة</button></div>` : ''}
      <section class="reception-section" aria-labelledby="reception-arrivals-title">
        <div class="reception-section-head"><div><span class="eyebrow">الخطوة الأولى</span><h2 id="reception-arrivals-title">مواعيد بانتظار الوصول</h2></div><span class="reception-count">${formatNumber(state.receptionAppointments.filter((item) => !item.reception).length)} موعد</span></div>
        ${renderReceptionCandidates()}
      </section>
      <section class="reception-section" aria-labelledby="reception-queue-title">
        <div class="reception-section-head"><div><span class="eyebrow">حركة اليوم</span><h2 id="reception-queue-title">قائمة الانتظار</h2></div><span class="reception-count">${formatNumber(state.receptionQueue.length)} في هذه الصفحة</span></div>
        ${renderReceptionQueue()}
      </section>
      ${resourceAdmin}`;
  }

  function renderReceptionCandidates() {
    if (state.receptionLoading && !state.receptionAppointments.length) {
      return `<div aria-label="تحميل مواعيد الاستقبال" aria-busy="true">${'<div class="skeleton-row"></div>'.repeat(3)}</div>`;
    }
    const candidates = state.receptionAppointments.filter((item) => !item.reception);
    if (!candidates.length) {
      return '<div class="empty-state reception-empty"><h3>لا توجد مواعيد بانتظار تسجيل الوصول</h3><p>ستظهر هنا المواعيد المجدولة لهذا التاريخ والمنشأة.</p></div>';
    }
    return `<div class="table-wrap"><table class="appointments-table reception-table">
      <thead><tr><th scope="col">المريض</th><th scope="col">الوقت</th><th scope="col">الممارس</th><th scope="col">الحالة</th><th scope="col"><span class="sr-only">إجراء</span></th></tr></thead>
      <tbody>${candidates
        .map(
          (appointment) => `<tr>
            <td><span class="patient-name">${escapeHtml(patientLabel(appointment))}</span></td>
            <td><span class="time-primary">${escapeHtml(formatCompactTime(appointment.startsAt, appointment.facilityId))}</span><span class="time-secondary">${escapeHtml(formatCompactTime(appointment.startsAt, appointment.facilityId))} – ${escapeHtml(formatCompactTime(appointment.endsAt, appointment.facilityId))}</span></td>
            <td>${escapeHtml(authorizedLabel(state.doctors, appointment.doctorId, PERMISSIONS.doctorsRead, 'بيانات الممارس غير متاحة'))}</td>
            <td><span class="status-pill" data-status="SCHEDULED">موعد مجدول</span></td>
            <td>${permission(PERMISSIONS.update) ? `<button class="btn btn-primary btn-small" type="button" data-action="reception-check-in" data-id="${escapeHtml(appointment.id)}">تسجيل الوصول</button>` : '<span class="form-note">لا تتوفر صلاحية تحديث المواعيد</span>'}</td>
          </tr>`,
        )
        .join('')}</tbody>
    </table></div>
    ${state.receptionAppointmentsHasNext || state.receptionAppointmentsOffset > 0 ? `<div class="pagination"><span>${formatNumber(state.receptionAppointmentsOffset + 1)}–${formatNumber(state.receptionAppointmentsOffset + state.receptionAppointments.length)}</span><div class="pagination-controls"><button class="btn btn-secondary btn-small" type="button" data-action="reception-candidates-prev" ${state.receptionAppointmentsOffset <= 0 ? 'disabled' : ''}>السابق</button><button class="btn btn-secondary btn-small" type="button" data-action="reception-candidates-next" ${!state.receptionAppointmentsHasNext ? 'disabled' : ''}>التالي</button></div></div>` : ''}`;
  }

  function renderReceptionQueue() {
    if (state.receptionLoading && !state.receptionQueue.length) {
      return `<div aria-label="تحميل قائمة الانتظار" aria-busy="true">${'<div class="skeleton-row"></div>'.repeat(3)}</div>`;
    }
    if (!state.receptionQueue.length) {
      return '<div class="empty-state reception-empty"><h3>قائمة الانتظار فارغة</h3><p>سجّل وصول موعد لبدء متابعة حالة المريض وتخصيص مورد.</p></div>';
    }
    const rows = state.receptionQueue.map((appointment) => {
      const reception = appointment.reception;
      const currentResource = byId(state.receptionResources, reception && reception.resourceId);
      const resourceChoices = state.receptionResources
        .filter((resource) => resource.status === 'ACTIVE')
        .map(
          (resource) =>
            `<option value="${escapeHtml(resource.id)}" ${resource.id === reception.resourceId ? 'selected' : ''}>${escapeHtml(resource.name)} · ${escapeHtml(resourceTypeLabel(resource.type))}</option>`,
        )
        .join('');
      const resourceSelect =
        permission(PERMISSIONS.update) &&
        reception &&
        !['COMPLETED', 'LEFT'].includes(reception.status)
          ? `<select class="control reception-resource-select" aria-label="تخصيص مورد للمريض" data-reception-resource data-id="${escapeHtml(appointment.id)}"><option value="">بدون تخصيص</option>${resourceChoices}${reception.resourceId && !currentResource ? `<option value="${escapeHtml(reception.resourceId)}" selected>مورد غير متاح</option>` : ''}</select>`
          : `<span class="reception-resource-label">${escapeHtml(currentResource ? currentResource.name : reception.resourceId ? 'مورد غير متاح' : 'غير مخصص')}</span>`;
      return `<article class="reception-card">
        <div class="reception-card-main">
          <div class="reception-card-top"><span class="status-pill reception-status" data-status="${escapeHtml(reception.status)}">${escapeHtml(receptionStatusLabel(reception.status))}</span><span class="reception-arrival-time">وصل ${escapeHtml(formatTime(reception.checkedInAt, appointment.facilityId))}</span></div>
          <h3>${escapeHtml(patientLabel(appointment))}</h3>
          <p>${escapeHtml(formatCompactTime(appointment.startsAt, appointment.facilityId))} – ${escapeHtml(formatCompactTime(appointment.endsAt, appointment.facilityId))} · ${escapeHtml(authorizedLabel(state.doctors, appointment.doctorId, PERMISSIONS.doctorsRead, 'الممارس غير متاح'))}</p>
        </div>
        <div class="reception-card-resource"><label>الغرفة أو المورد</label>${resourceSelect}</div>
        <div class="reception-card-actions">${renderReceptionActions(appointment)}</div>
      </article>`;
    });
    return `<div class="reception-queue">${rows.join('')}</div>
      <p class="form-note">إنهاء الاستقبال لا يغلق الزيارة الطبية أو السجل السريري.</p>
      ${state.receptionQueueHasNext || state.receptionQueueOffset > 0 ? `<div class="pagination"><span>${formatNumber(state.receptionQueueOffset + 1)}–${formatNumber(state.receptionQueueOffset + state.receptionQueue.length)}</span><div class="pagination-controls"><button class="btn btn-secondary btn-small" type="button" data-action="reception-queue-prev" ${state.receptionQueueOffset <= 0 ? 'disabled' : ''}>السابق</button><button class="btn btn-secondary btn-small" type="button" data-action="reception-queue-next" ${!state.receptionQueueHasNext ? 'disabled' : ''}>التالي</button></div></div>` : ''}`;
  }

  function renderReceptionActions(appointment) {
    if (!permission(PERMISSIONS.update)) return '<span class="form-note">للقراءة فقط</span>';
    const status = appointment.reception && appointment.reception.status;
    const actions = {
      WAITING: [['CALLED', 'نداء المريض'], ['LEFT', 'تسجيل المغادرة']],
      CALLED: [
        ['WAITING', 'إعادة للانتظار'],
        ['IN_ROOM', 'دخول الغرفة وبدء الزيارة'],
        ['LEFT', 'تسجيل المغادرة'],
      ],
      IN_ROOM: [
        ['IN_ROOM', 'استكمال أو فتح الزيارة'],
        ['COMPLETED', 'إنهاء الاستقبال'],
        ['LEFT', 'تسجيل المغادرة'],
      ],
      COMPLETED: [],
      LEFT: [],
    }[status] || [];
    return actions
      .map(
        ([nextStatus, label]) =>
          `<button class="btn ${nextStatus === 'LEFT' ? 'btn-quiet' : 'btn-secondary'} btn-small" type="button" data-action="reception-status" data-id="${escapeHtml(appointment.id)}" data-status="${nextStatus}">${label}</button>`,
      )
      .join('');
  }

  function renderReceptionResourceAdmin() {
    const resources = state.receptionResources.length
      ? `<div class="reception-resource-list">${state.receptionResources
          .map(
            (resource) => `<div class="reception-resource-item">
              <span><strong>${escapeHtml(resource.name)}</strong><small>${escapeHtml(resourceTypeLabel(resource.type))} · ${resource.status === 'ACTIVE' ? 'متاح' : 'متوقف'}</small></span>
              <button class="btn btn-quiet btn-small" type="button" data-action="toggle-reception-resource" data-id="${escapeHtml(resource.id)}" data-version="${resource.version}" data-status="${resource.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'}">${resource.status === 'ACTIVE' ? 'إيقاف' : 'تفعيل'}</button>
            </div>`,
          )
          .join('')}</div>`
      : '<p class="form-note">لم تُعرّف موارد لهذه المنشأة بعد.</p>';
    const branchOptions = state.receptionBranches
      .map((branch) => `<option value="${escapeHtml(branch.id)}">${escapeHtml(humanName(branch))}</option>`)
      .join('');
    return `<section class="reception-section reception-resource-admin" aria-labelledby="reception-resource-title">
      <div class="reception-section-head"><div><span class="eyebrow">إعداد الموقع</span><h2 id="reception-resource-title">موارد الاستقبال</h2></div></div>
      <p class="form-note">أضف الغرف والكراسي والأجهزة مرة واحدة. إيقاف مورد مستخدم حاليًا غير مسموح حتى يتحرر.</p>
      <form id="reception-resource-form" class="reception-resource-form">
        <div class="field"><label for="reception-resource-name">اسم المورد</label><input id="reception-resource-name" name="name" class="control" maxlength="80" required placeholder="مثال: غرفة 1"></div>
        <div class="field"><label for="reception-resource-type">النوع</label><select id="reception-resource-type" name="type" class="control"><option value="ROOM">غرفة</option><option value="CHAIR">كرسي</option><option value="EQUIPMENT">جهاز</option></select></div>
        <div class="field"><label for="reception-resource-branch">الفرع</label><select id="reception-resource-branch" name="branchId" class="control"><option value="">على مستوى المنشأة</option>${branchOptions}</select></div>
        <div class="filter-actions"><button class="btn btn-secondary btn-small" type="submit" ${!state.receptionFacilityId ? 'disabled' : ''}>إضافة مورد</button></div>
      </form>
      ${resources}
    </section>`;
  }

  function receptionStatusLabel(status) {
    return ({
      WAITING: 'بانتظار الخدمة',
      CALLED: 'تم النداء',
      IN_ROOM: 'داخل الغرفة',
      COMPLETED: 'انتهى الاستقبال',
      LEFT: 'غادر',
    })[status] || 'حالة غير معروفة';
  }

  function resourceTypeLabel(type) {
    return ({ ROOM: 'غرفة', CHAIR: 'كرسي', EQUIPMENT: 'جهاز' })[type] || 'مورد';
  }

  function filterMarkup() {
    const f = state.filters;
    const searchPlaceholder = permission(PERMISSIONS.patientsRead)
      ? 'اسم المريض أو رقم الملف أو معرّف الموعد'
      : 'معرّف الموعد أو معرّف مرجع مرتبط';
    const localDateNote = f.facilityId
      ? timeZoneLabel(f.facilityId)
      : 'اختر منشأة لتفسير التاريخ حسب منطقتها الزمنية.';
    return `
      <form id="filter-form">
        <div class="filters-panel">
          <div class="field search-field"><label for="filter-search">بحث في المواعيد</label><input id="filter-search" name="search" class="control" type="search" maxlength="128" value="${escapeHtml(f.search)}" placeholder="${escapeHtml(searchPlaceholder)}" autocomplete="off"></div>
          <div class="field"><label for="filter-status">الحالة</label><select id="filter-status" name="status" class="control"><option value="">كل الحالات</option>${['SCHEDULED', 'CANCELLED'].map((v) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${statusLabel(v)}</option>`).join('')}</select></div>
          ${permission(PERMISSIONS.facilitiesRead) ? `<div class="field"><label for="filter-facility">المنشأة</label><select id="filter-facility" name="facilityId" class="control"><option value="">كل المنشآت</option>${state.facilities.map((item) => `<option value="${escapeHtml(item.id)}" ${String(f.facilityId) === String(item.id) ? 'selected' : ''}>${escapeHtml(humanName(item))}</option>`).join('')}</select></div>` : ''}
          ${permission(PERMISSIONS.doctorsRead) ? `<div class="field"><label for="filter-doctor">الممارس</label><select id="filter-doctor" name="doctorId" class="control"><option value="">كل الممارسين</option>${state.doctors.map((item) => `<option value="${escapeHtml(item.id)}" ${String(f.doctorId) === String(item.id) ? 'selected' : ''}>${escapeHtml(humanName(item))}</option>`).join('')}</select></div>` : ''}
          ${permission(PERMISSIONS.branchesRead) && permission(PERMISSIONS.facilitiesRead) ? `<div class="field"><label for="filter-branch">الفرع</label><select id="filter-branch" name="branchId" class="control" ${!f.facilityId || !state.branches.length ? 'disabled' : ''}><option value="">${f.facilityId ? (state.branches.length ? 'كل الفروع' : 'اختر منشأة ثم حمّل الفروع') : 'اختر منشأة أولًا'}</option>${state.branches.map((item) => `<option value="${escapeHtml(item.id)}" ${String(f.branchId) === String(item.id) ? 'selected' : ''}>${escapeHtml(humanName(item))}</option>`).join('')}</select></div>` : ''}
          ${permission(PERMISSIONS.servicesRead) ? `<div class="field"><label for="filter-service">الخدمة</label><select id="filter-service" name="serviceId" class="control"><option value="">كل الخدمات</option>${state.services.map((item) => `<option value="${escapeHtml(item.id)}" ${String(f.serviceId) === String(item.id) ? 'selected' : ''}>${escapeHtml(humanName(item))}</option>`).join('')}</select></div>` : ''}
          <div class="filter-actions"><button class="btn btn-secondary btn-small" type="submit">تطبيق</button><button class="btn btn-quiet btn-small" type="button" data-action="clear-filters">مسح</button></div>
        </div>
        <div class="date-range">
          <div class="field"><label for="filter-from">من تاريخ</label><input id="filter-from" name="from" class="control" type="date" value="${escapeHtml(f.from)}"></div>
          <div class="field"><label for="filter-to">إلى تاريخ</label><input id="filter-to" name="to" class="control" type="date" value="${escapeHtml(f.to)}"></div>
        </div>
        <p class="form-note" id="filter-timezone-note">${escapeHtml(localDateNote)}</p>
      </form>`;
  }

  function recordsMarkup() {
    if (state.listLoading)
      return `<div aria-label="تحميل المواعيد" aria-busy="true">${'<div class="skeleton-row"></div>'.repeat(6)}</div>`;
    if (state.listError)
      return `<div class="error-state"><div class="empty-mark">${icon('empty')}</div><h2>تعذّر تحميل المواعيد</h2><p>${escapeHtml(apiMessage(state.listError))}</p><button class="btn btn-secondary" type="button" data-action="retry-appointments">إعادة المحاولة</button></div>`;
    const appointments = filterCurrentPageAppointments();
    if (!appointments.length) {
      const filtered = Object.values(state.filters).some(Boolean);
      return `<div class="empty-state"><div class="empty-mark">${icon('empty')}</div><h2>${filtered ? 'لا توجد نتائج مطابقة' : 'لا توجد مواعيد لعرضها'}</h2><p>${filtered ? 'عدّل المرشحات أو امسحها لعرض النتائج المتاحة ضمن نطاق وصولك.' : 'ستظهر المواعيد هنا عندما تكون متاحة ضمن نطاق وصولك.'}</p>${filtered ? '<button class="btn btn-secondary btn-small" type="button" data-action="clear-filters">مسح المرشحات</button>' : ''}</div>`;
    }
    const table = `
      <div class="table-wrap"><table class="appointments-table">
        <thead><tr><th scope="col">المريض</th><th scope="col">الموعد</th><th scope="col">الممارس</th><th scope="col">المنشأة</th><th scope="col">الحالة</th><th scope="col"><span class="sr-only">إجراء</span></th></tr></thead>
        <tbody>${appointments
          .map(
            (item) => `
          <tr>
            <td><span class="patient-name">${escapeHtml(patientLabel(item))}</span></td>
            <td><span class="time-primary">${escapeHtml(formatTime(item.startsAt, item.facilityId))}</span><span class="time-secondary">${escapeHtml(formatCompactTime(item.startsAt, item.facilityId))} – ${escapeHtml(formatCompactTime(item.endsAt, item.facilityId))}</span><small class="time-zone-note">${escapeHtml(timeZoneLabel(item.facilityId))}</small></td>
            <td>${escapeHtml(authorizedLabel(state.doctors, item.doctorId, PERMISSIONS.doctorsRead, 'بيانات الممارس غير متاحة'))}</td>
            <td>${escapeHtml(authorizedLabel(state.facilities, item.facilityId, PERMISSIONS.facilitiesRead, 'بيانات المنشأة غير متاحة'))}</td>
            <td><span class="status-pill" data-status="${escapeHtml(item.status)}">${escapeHtml(statusLabel(item.status))}</span></td>
            <td><button class="row-open" type="button" data-action="open-appointment" data-id="${escapeHtml(item.id)}">التفاصيل <span aria-hidden="true">←</span></button></td>
          </tr>`,
          )
          .join('')}</tbody>
      </table></div>
      <div class="pagination">
        <span>${state.total ? `${formatNumber(state.offset + 1)}–${formatNumber(Math.min(state.offset + state.appointments.length, state.total))} من ${formatNumber(state.total)}` : '—'}</span>
        <div class="pagination-controls">
          <button class="btn btn-secondary btn-small" type="button" data-action="page-prev" ${state.offset <= 0 ? 'disabled' : ''}>السابق</button>
          <button class="btn btn-secondary btn-small" type="button" data-action="page-next" ${!state.hasNext ? 'disabled' : ''}>التالي</button>
        </div>
      </div>`;
    return table;
  }

  function filterCurrentPageAppointments() {
    return state.appointments;
  }

  function renderPolicy() {
    const content = document.getElementById('page-content');
    if (!content) return;
    content.innerHTML = `
      <div class="page-heading">
        <div><span class="eyebrow">قواعد المنشأة</span><h1>سياسة الجدولة</h1><p>إدارة شروط الحجز والتوفر للمنشأة المختارة.</p></div>
      </div>
      <div class="notice" style="margin-bottom:18px">تُحمّل السياسة وتاريخها وتُعدّل فقط مع صلاحية إدارة سياسة الجدولة. الخادم هو المرجع النهائي للتحقق من القواعد ونطاق الوصول.</div>
      <div class="policy-toolbar">
        <div class="field"><label for="policy-facility">المنشأة</label><select class="control" id="policy-facility" ${!state.facilities.length || state.policyLoading ? 'disabled' : ''}>
          ${state.facilities.length ? state.facilities.map((item) => `<option value="${escapeHtml(item.id)}" ${String(item.id) === String(state.policyFacilityId) ? 'selected' : ''}>${escapeHtml(humanName(item))}</option>`).join('') : '<option value="">لا توجد منشآت متاحة</option>'}
        </select></div>
        <button class="btn btn-secondary" type="button" data-action="reload-policy" ${!state.policyFacilityId || state.policyLoading ? 'disabled' : ''}>تحديث</button>
      </div>
      ${policyBodyMarkup()}`;
  }

  function policyBodyMarkup() {
    if (state.policyLoading)
      return `<section class="policy-section" aria-busy="true"><div class="policy-section-head"><h2>السياسة الحالية</h2></div><div class="skeleton-row"></div><div class="skeleton-row"></div></section>`;
    if (state.policyError)
      return `<div class="error-state"><div class="empty-mark">${icon('policy')}</div><h2>تعذّر تحميل السياسة</h2><p>${escapeHtml(apiMessage(state.policyError))}</p><button class="btn btn-secondary" type="button" data-action="reload-policy">إعادة المحاولة</button></div>`;
    if (state.resourceErrors.facilities && !state.facilities.length)
      return `<div class="error-state"><h2>تعذّر تحميل المنشآت</h2><p>${escapeHtml(apiMessage(state.resourceErrors.facilities))}</p><button class="btn btn-secondary" type="button" data-action="reload-facilities">إعادة المحاولة</button></div>`;
    if (!state.policyFacilityId)
      return `<div class="empty-state"><div class="empty-mark">${icon('policy')}</div><h2>اختر منشأة</h2><p>لا توجد منشآت متاحة ضمن صلاحياتك، لذلك لم يتم طلب أو إنشاء سياسة.</p></div>`;
    if (!state.policyLoaded) return '';
    if (!state.policy) {
      const error = state.resourceErrors.facilities;
      if (error)
        return `<div class="error-state"><h2>تعذّر تحميل المنشآت</h2><p>${escapeHtml(apiMessage(error))}</p><button class="btn btn-secondary" type="button" data-action="reload-facilities">إعادة المحاولة</button></div>`;
      return `<section class="policy-section">
        <div class="policy-section-head"><h2>لا توجد سياسة مهيأة</h2><span class="policy-status inactive">غير مهيأة</span></div>
        <div class="policy-section-body">
          <div class="policy-empty">لم تُرجع الخدمة سياسة لهذه المنشأة. لا توجد قيم افتراضية معروضة؛ أدخل إعدادات المنشأة المعتمدة فقط ثم احفظها.</div>
          <div class="policy-meta" style="margin-top:14px"><span>المنشأة <strong>${escapeHtml(labelOf(state.facilities, state.policyFacilityId))}</strong></span></div>
        </div>
      </section>
      ${policyEditorMarkup(null)}
      ${historyMarkup()}`;
    }
    const policy = state.policy;
    return `
      <section class="policy-section">
        <div class="policy-section-head"><h2>السياسة الحالية</h2><span class="policy-status ${policy.status === 'ACTIVE' ? '' : 'inactive'}">${escapeHtml(policy.status === 'ACTIVE' ? 'مفعّلة' : policy.status || 'غير مفعّلة')}</span></div>
        <div class="policy-section-body">
          <div class="policy-meta"><span>المنشأة <strong>${escapeHtml(labelOf(state.facilities, policy.facilityId))}</strong></span>${policy.timeZone ? `<span>المنطقة الزمنية <strong>${escapeHtml(policy.timeZone)}</strong></span>` : ''}<span>الإصدار <strong>${escapeHtml(policy.version)}</strong></span></div>
          <div class="detail-actions">
            <button class="btn ${policy.status === 'ACTIVE' ? 'btn-secondary' : 'btn-primary'} btn-small" type="button" data-action="${policy.status === 'ACTIVE' ? 'deactivate-policy' : 'activate-policy'}">${policy.status === 'ACTIVE' ? 'إيقاف السياسة' : 'تفعيل السياسة'}</button>
            <button class="btn btn-secondary btn-small" type="button" data-action="toggle-policy-editor">تعديل الإعدادات</button>
          </div>
        </div>
      </section>
      <div id="policy-editor-wrap" hidden>${policyEditorMarkup(policy)}</div>
      <section class="policy-section">
        <div class="policy-section-head"><h2>القواعد الفعلية</h2></div>
        <div class="policy-section-body"><pre class="policy-json control">${escapeHtml(JSON.stringify(policy.rules, null, 2))}</pre></div>
      </section>
      ${historyMarkup()}`;
  }

  function policyEditorMarkup(policy) {
    const rulesValue = policy && policy.rules ? JSON.stringify(policy.rules, null, 2) : '';
    return `<section class="policy-section" id="policy-editor">
      <div class="policy-section-head"><h2>${policy ? 'تعديل السياسة' : 'إعداد سياسة'}</h2>${policy ? `<span class="policy-status inactive">الإصدار ${escapeHtml(policy.version)}</span>` : ''}</div>
      <div class="policy-section-body">
        <form id="policy-form">
          <div class="form-grid">
            <div class="field span-all"><label for="policy-timezone">المنطقة الزمنية للمنشأة (IANA)</label><input class="control" id="policy-timezone" name="timeZone" value="${escapeHtml((policy && policy.timeZone) || '')}" placeholder="أدخل المنطقة الزمنية المعتمدة" required><small class="form-note">تُعرض القيمة بعد استلامها من الخدمة؛ لا تستخدم المنطقة الزمنية للجهاز بدلًا عنها.</small></div>
            <div class="field span-all"><label for="policy-rules">القواعد (JSON)</label><textarea class="control policy-json" id="policy-rules" name="rules" spellcheck="false" placeholder="أدخل كائن القواعد المعتمد بصيغة JSON">${escapeHtml(rulesValue)}</textarea>
              <details class="schema-details"><summary>بنية القواعد المطلوبة</summary><ul>
                <li><code>operatingHours</code>: خريطة أيام الأسبوع إلى قوائم فترات <code>{ start, end }</code>.</li>
                <li><code>providerAvailability</code>: قائمة عناصر الطبيب، والتوفر الأسبوعي، والاستثناءات حسب التاريخ والفترات.</li>
                <li><code>allowedDurationsMinutes</code>: قائمة أعداد صحيحة؛ و<code>serviceDurationRules</code> يربط الخدمات بمددها المسموحة.</li>
                <li>حدود الحجز والإشعار الأربع تقبل عددًا صحيحًا أو <code>null</code>.</li>
              </ul></details>
              <small class="form-note">أدخل القيم المعتمدة فقط؛ لا تُضاف ساعات أو مراجع تلقائيًا. التحقق النهائي من التداخل والمنطقة الزمنية والمراجع يتم عبر الخدمة.</small></div>
          </div>
          <div id="policy-form-error" class="inline-message" style="margin-top:14px" hidden></div>
          <div class="dialog-footer"><span class="form-note">${policy ? `سيُرسل الإصدار المتوقع ${escapeHtml(policy.version)} للتحقق من عدم تغيّر السياسة.` : 'سيتم إرسال القيم التي أدخلتها فقط.'}</span><button class="btn btn-primary" type="submit">حفظ السياسة</button></div>
        </form>
      </div>
    </section>`;
  }

  function historyMarkup() {
    const rows = state.policyHistory
      .map(
        (entry) => `
      <div class="history-entry"><div><strong>${escapeHtml(entry.status || entry.action || 'تغيير')}</strong><span> · إصدار ${escapeHtml(entry.version || '—')}</span></div><span>${escapeHtml(formatTime(entry.createdAt || entry.updatedAt || entry.activatedAt))}</span></div>`,
      )
      .join('');
    return `<section class="policy-section"><div class="policy-section-head"><h2>سجل السياسة</h2><button class="btn btn-quiet btn-small" type="button" data-action="reload-history">تحديث السجل</button></div><div class="policy-section-body">${state.policyHistoryError ? `<div class="inline-message">${escapeHtml(apiMessage(state.policyHistoryError))}</div>` : rows ? `<div class="history-list">${rows}</div>` : '<p class="form-note">لا توجد تغييرات في السجل المتاح.</p>'}</div></section>`;
  }

  function showModal(markup, focusSelector) {
    stopPatientSearch();
    modalRoot.innerHTML = `<div class="overlay" data-overlay="true"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">${markup}</section></div>`;
    const dialog = modalRoot.querySelector('[role="dialog"]');
    if (focusSelector) dialog.querySelector(focusSelector)?.focus();
    else dialog.querySelector('button, input, select, textarea')?.focus();
    document.addEventListener('keydown', onModalKey);
  }
  function closeModal() {
    stopPatientSearch();
    if (serviceAvailabilityRequests) serviceAvailabilityRequests.invalidate();
    state.createServiceAvailableIds = [];
    state.createServiceScope = null;
    modalRoot.innerHTML = '';
    document.removeEventListener('keydown', onModalKey);
  }
  function stopPatientSearch() {
    if (state.patientSearchTimer) window.clearTimeout(state.patientSearchTimer);
    state.patientSearchTimer = null;
    state.patientSearchRequestId += 1;
  }
  function onModalKey(event) {
    if (event.key === 'Escape') closeModal();
    if (event.key === 'Tab') {
      const dialog = modalRoot.querySelector('[role="dialog"]');
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href]',
        ),
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function resourceSelect(fieldName, label, items, required, readAllowed, error) {
    if (!readAllowed)
      return `<div class="field"><label for="${fieldName}">${label}</label><select class="control" id="${fieldName}" name="${fieldName}" disabled><option>تتطلب الخيارات صلاحية قراءة مناسبة</option></select><small class="form-note">يتطلب عرض الاختيارات صلاحية القراءة ذات الصلة.</small></div>`;
    if (error)
      return `<div class="field"><label for="${fieldName}">${label}</label><select class="control" id="${fieldName}" name="${fieldName}" disabled><option>تعذّر تحميل الاختيارات</option></select><small class="form-note">${escapeHtml(apiMessage(error))}</small><button class="btn btn-quiet btn-small" type="button" data-action="reload-create-references">إعادة تحميل الخيارات</button></div>`;
    return `<div class="field"><label for="${fieldName}">${label}</label><select class="control" id="${fieldName}" name="${fieldName}" ${required ? 'required' : ''}><option value="">${required ? 'اختر ' + label : 'بدون تحديد'}</option>${items.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(humanName(item))}</option>`).join('')}</select>${!items.length ? '<small class="form-note">لا توجد خيارات محمّلة ضمن نطاق الوصول.</small>' : ''}</div>`;
  }

  function patientPickerMarkup() {
    if (!permission(PERMISSIONS.patientsRead)) {
      return resourceSelect('patientId', 'المريض', [], true, false, null);
    }
    return `<div class="field span-all">
      <label for="patient-search">ابحث عن المريض بالاسم أو رقم الملف</label>
      <input class="control" id="patient-search" type="search" maxlength="64" autocomplete="off" placeholder="أدخل اسمًا أو رقم ملف للبحث">
      <label for="patientId">المريض المحدد</label>
      <select class="control" id="patientId" name="patientId" required>
        <option value="">ابدأ البحث لاختيار مريض</option>
      </select>
      <small class="form-note" id="patient-search-help" aria-live="polite">تظهر النتائج من دليل المرضى المسموح لحسابك بقراءته.</small>
    </div>`;
  }

  function servicePickerMarkup() {
    return `<div class="field">
      <label for="serviceId">الخدمة (اختياري)</label>
      <select class="control" id="serviceId" name="serviceId" disabled>
        <option value="">اختر الطبيب والمنشأة أولًا</option>
      </select>
      <small class="form-note" id="service-availability-note" aria-live="polite">اختر الطبيب والمنشأة لعرض الخدمات المتاحة.</small>
      <button class="btn btn-quiet btn-small" type="button" data-action="reload-create-services" hidden>إعادة تحميل الخدمات</button>
    </div>`;
  }

  function createServiceScope(form) {
    return {
      doctorId: String(form.querySelector('[name="doctorId"]')?.value || ''),
      facilityId: String(form.querySelector('[name="facilityId"]')?.value || ''),
      branchId: String(form.querySelector('[name="branchId"]')?.value || ''),
    };
  }

  function applyCreateServiceView(form, scope, view) {
    const select = form.querySelector('[name="serviceId"]');
    const status = form.querySelector('#service-availability-note');
    const retry = form.querySelector('[data-action="reload-create-services"]');
    if (!select || !status || !serviceAvailability) return;
    serviceAvailability.apply(select, status, retry, view, escapeHtml);
    state.createServiceAvailableIds = view.services.map((service) => String(service.id));
    state.createServiceScope =
      view.status === 'ready' || view.status === 'empty' ? { ...scope } : null;
  }

  async function refreshCreateServiceAvailability(form) {
    if (!form || form.dataset.kind !== 'create' || !serviceAvailability) return;
    const requestId = serviceAvailabilityRequests.next();
    const epoch = state.workspaceEpoch;
    const scope = createServiceScope(form);
    const authorized = [
      PERMISSIONS.doctorsRead,
      PERMISSIONS.servicesRead,
      PERMISSIONS.facilitiesRead,
      PERMISSIONS.branchesRead,
    ].every(permission);
    const input = { ...scope, authorized };
    const initialView = serviceAvailability.view(input);
    if (!authorized || !scope.doctorId || !scope.facilityId) {
      applyCreateServiceView(form, scope, initialView);
      return;
    }

    applyCreateServiceView(form, scope, serviceAvailability.view({ ...input, loading: true }));
    const isCurrent = () =>
      serviceAvailabilityRequests.isCurrent(requestId) &&
      epoch === state.workspaceEpoch &&
      form.isConnected &&
      modalRoot.querySelector('#appointment-form') === form &&
      JSON.stringify(createServiceScope(form)) === JSON.stringify(scope);

    try {
      const response = await api.listDoctorServices(state.workspace.tenantId, scope.doctorId);
      if (!isCurrent()) return;
      applyCreateServiceView(
        form,
        scope,
        serviceAvailability.view({ ...input, assignments: itemList(response) }),
      );
    } catch (error) {
      if (!isCurrent()) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      applyCreateServiceView(
        form,
        scope,
        serviceAvailability.view({
          ...input,
          forbidden: error.status === 403,
          errorMessage: apiMessage(error),
        }),
      );
    }
  }

  function rememberPatients(patients) {
    const byPatientId = new Map(state.patients.map((patient) => [String(patient.id), patient]));
    patients.forEach((patient) => byPatientId.set(String(patient.id), patient));
    state.patients = Array.from(byPatientId.values());
  }

  function searchPatients(input) {
    stopPatientSearch();
    const requestId = state.patientSearchRequestId;
    const epoch = state.workspaceEpoch;
    const term = input.value.trim();
    const form = input.closest('#appointment-form');
    const select = form && form.querySelector('#patientId');
    const help = form && form.querySelector('#patient-search-help');
    if (!select || !help) return;

    select.innerHTML = '<option value="">ابدأ البحث لاختيار مريض</option>';
    if (term.length < 2) {
      help.textContent = term
        ? 'أدخل حرفين على الأقل لبدء البحث.'
        : 'تظهر النتائج من دليل المرضى المسموح لحسابك بقراءته.';
      return;
    }

    help.textContent = 'جارٍ البحث في دليل المرضى…';
    select.innerHTML = '<option value="">جارٍ البحث…</option>';
    state.patientSearchTimer = window.setTimeout(async () => {
      state.patientSearchTimer = null;
      try {
        const response = await api.listPatients(state.workspace.tenantId, {
          search: term,
          status: 'ACTIVE',
          limit: 20,
          offset: 0,
        });
        if (
          epoch !== state.workspaceEpoch ||
          requestId !== state.patientSearchRequestId ||
          !form.isConnected ||
          input.value.trim() !== term
        ) {
          return;
        }
        const patients = itemList(response);
        rememberPatients(patients);
        select.innerHTML = `<option value="">${patients.length ? 'اختر مريضًا' : 'لا توجد نتائج'}</option>${patients
          .map((patient) => {
            const label = `${humanName(patient)}${patient.patientNumber ? ` · ${patient.patientNumber}` : ''}`;
            return `<option value="${escapeHtml(patient.id)}">${escapeHtml(label)}</option>`;
          })
          .join('')}`;
        help.textContent = patients.length
          ? `${formatNumber(patients.length)} نتيجة مطابقة. اختر المريض للمتابعة.`
          : 'لا توجد نتائج مطابقة ضمن دليل المرضى المسموح.';
      } catch (error) {
        if (epoch !== state.workspaceEpoch || requestId !== state.patientSearchRequestId) return;
        if (error.status === 401) {
          expireSession();
          return;
        }
        select.innerHTML = '<option value="">تعذّر تحميل النتائج</option>';
        help.textContent = apiMessage(error);
      }
    }, 250);
  }

  function appointmentFormMarkup(kind, appointment) {
    const editing = kind === 'edit';
    const reschedule = kind === 'reschedule';
    const title = editing ? 'تعديل تفاصيل الموعد' : reschedule ? 'إعادة جدولة الموعد' : 'موعد جديد';
    const description = editing
      ? 'يمكن تحديث سبب الموعد دون تغيير بيانات الجدولة.'
      : reschedule
        ? 'اختر وقتًا جديدًا؛ ستتحقق الخدمة من قواعد الجدولة.'
        : 'أدخل البيانات المطلوبة. ستُراجع المراجع والتوفر من قبل الخدمة.';
    const appointmentFacilityId = appointment && appointment.facilityId;
    const prefillStart = appointment
      ? localInputValue(appointment.startsAt, appointmentFacilityId)
      : '';
    const prefillEnd = appointment
      ? localInputValue(appointment.endsAt, appointmentFacilityId)
      : '';
    const missingCreatePermission =
      !permission(PERMISSIONS.patientsRead) ||
      !permission(PERMISSIONS.doctorsRead) ||
      !permission(PERMISSIONS.facilitiesRead);
    const createReferenceError = state.resourceErrors.doctors || state.resourceErrors.facilities;
    const missingCreateRecords = !state.doctors.length || !state.facilities.length;
    const createBlocked =
      kind === 'create' &&
      (missingCreatePermission || !!createReferenceError || missingCreateRecords);
    const createBlockReason = missingCreatePermission
      ? 'يتطلب إنشاء الموعد صلاحية قراءة المرضى والممارسين والمنشآت لاختيار المراجع.'
      : createReferenceError
        ? 'تعذّر تحميل مرجع مطلوب. لا يمكن إرسال موعد بمراجع غير محمّلة.'
        : missingCreateRecords
          ? 'لا توجد سجلات محمّلة لممارس أو منشأة، لذلك لا يمكن إرسال الموعد.'
          : '';
    const actionButtons = editing
      ? `<button class="btn btn-primary" type="submit">حفظ التعديل</button>`
      : reschedule
        ? `<button class="btn btn-primary" type="submit">تأكيد الوقت الجديد</button>`
        : `<button class="btn btn-primary" type="submit" ${createBlocked ? 'disabled title="' + escapeHtml(createBlockReason) + '"' : ''}>إنشاء الموعد</button>`;
    let fields = '';
    if (kind === 'create') {
      fields = `
        ${patientPickerMarkup()}
        ${resourceSelect('doctorId', 'الممارس', state.doctors, true, permission(PERMISSIONS.doctorsRead), state.resourceErrors.doctors)}
        ${resourceSelect('facilityId', 'المنشأة', state.facilities, true, permission(PERMISSIONS.facilitiesRead), state.resourceErrors.facilities)}
        ${resourceSelect('branchId', 'الفرع', [], false, permission(PERMISSIONS.branchesRead), null)}
        ${servicePickerMarkup()}
        <div class="field"><label for="startsAt">بداية الموعد</label><input class="control" id="startsAt" name="startsAt" type="datetime-local" required></div>
        <div class="field"><label for="endsAt">نهاية الموعد</label><input class="control" id="endsAt" name="endsAt" type="datetime-local" required><small class="form-note">تُضبط النهاية تلقائياً بعد 30 دقيقة من البداية (ضمن ساعات عمل المنشأة).</small></div>
        <div class="notice span-all" id="appointment-timezone-note">${escapeHtml(browserZone ? `اختر المنشأة لتحميل منطقتها الزمنية. عند غياب سياسة نشطة، سيُستخدم توقيت الجهاز ${browserZone} ويظهر ذلك بوضوح.` : 'لا تتوفر منطقة زمنية من سياسة المنشأة أو الجهاز.')}</div>
        <div class="field span-all"><label for="reason">سبب الموعد (اختياري)</label><textarea class="control" id="reason" name="reason" rows="2"></textarea></div>`;
    } else if (editing) {
      fields = `<div class="field span-all"><label for="reason">سبب الموعد</label><textarea class="control" id="reason" name="reason" rows="3" placeholder="يمكن تركه فارغًا لإزالة السبب">${escapeHtml(appointment.reason || '')}</textarea><small class="form-note">تحديث غير متعلق بالجدولة؛ لن تتغير المواعيد أو المراجع.</small></div>`;
    } else {
      fields = `<div class="field"><label for="startsAt">البداية الجديدة</label><input class="control" id="startsAt" name="startsAt" type="datetime-local" value="${escapeHtml(prefillStart)}" required></div>
        <div class="field"><label for="endsAt">النهاية الجديدة</label><input class="control" id="endsAt" name="endsAt" type="datetime-local" value="${escapeHtml(prefillEnd)}" required></div>
        <div class="notice span-all" id="appointment-timezone-note">${escapeHtml(timeZoneLabel(appointmentFacilityId))}. الوقت المحلي يحوّل إلى لحظة محددة حسب هذه المنطقة.</div>`;
    }
    return `<div class="dialog-header"><div><h2 id="dialog-title">${title}</h2><p>${description}</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="إغلاق">×</button></div>
      <div class="dialog-body"><form id="appointment-form" data-kind="${kind}" ${kind === 'create' ? 'data-idempotency=""' : ''}>
        <div id="appointment-form-error" class="inline-message" style="margin-bottom:15px" hidden></div>
        <div class="form-grid">${fields}</div>
        ${createBlocked ? `<p class="form-note" role="status" style="margin-top:16px">${escapeHtml(createBlockReason)}</p>` : ''}
        <div class="dialog-footer dialog-footer-end"><button class="btn btn-quiet" type="button" data-action="close-modal">إلغاء</button>${actionButtons}</div>
      </form></div>`;
  }

  async function openAppointment(id) {
    if (!permission(PERMISSIONS.appointmentsRead)) return;
    const epoch = state.workspaceEpoch;
    const requestId = ++state.detailRequestId;
    showModal(
      `<div class="dialog-header"><div><h2 id="dialog-title">تفاصيل الموعد</h2><p>جارٍ تحميل أحدث بيانات الموعد…</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="إغلاق">×</button></div><div class="dialog-body"><div class="skeleton-row"></div><div class="skeleton-row"></div></div>`,
    );
    try {
      const appointment = await api.getAppointment(state.workspace.tenantId, id);
      if (epoch !== state.workspaceEpoch || requestId !== state.detailRequestId) return;
      if (!modalRoot.querySelector('[role="dialog"]')) return;
      renderAppointmentDetail(appointment);
    } catch (error) {
      if (epoch !== state.workspaceEpoch || requestId !== state.detailRequestId) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      if (!modalRoot.querySelector('[role="dialog"]')) return;
      showModal(
        `<div class="dialog-header"><div><h2 id="dialog-title">تعذّر تحميل الموعد</h2><p>${escapeHtml(apiMessage(error))}</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="إغلاق">×</button></div><div class="dialog-body"><button class="btn btn-secondary" type="button" data-action="retry-detail" data-id="${escapeHtml(id)}">إعادة المحاولة</button></div>`,
      );
    }
  }

  function renderAppointmentDetail(a) {
    const terminal = a.status === 'CANCELLED';
    const details = [
      ['المريض', patientLabel(a)],
      [
        'الممارس',
        authorizedLabel(
          state.doctors,
          a.doctorId,
          PERMISSIONS.doctorsRead,
          'بيانات الممارس غير متاحة',
        ),
      ],
      [
        'المنشأة',
        authorizedLabel(
          state.facilities,
          a.facilityId,
          PERMISSIONS.facilitiesRead,
          'بيانات المنشأة غير متاحة',
        ),
      ],
      [
        'الفرع',
        authorizedLabel(
          state.branches,
          a.branchId,
          PERMISSIONS.branchesRead,
          'بيانات الفرع غير متاحة',
        ),
      ],
      [
        'الخدمة',
        authorizedLabel(
          state.services,
          a.serviceId,
          PERMISSIONS.servicesRead,
          'بيانات الخدمة غير متاحة',
        ),
      ],
      ['الحالة', statusLabel(a.status)],
      ['البداية', formatTime(a.startsAt, a.facilityId)],
      ['النهاية', formatTime(a.endsAt, a.facilityId)],
      ['أُنشئ في', formatTime(a.createdAt, a.facilityId)],
      ['آخر تحديث', formatTime(a.updatedAt, a.facilityId)],
      ...(a.cancelledAt ? [['أُلغي في', formatTime(a.cancelledAt, a.facilityId)]] : []),
      ['سبب الموعد', a.reason || '—'],
      ['معرّف الموعد', a.id],
    ];
    const controls = [
      permission(PERMISSIONS.update) && !terminal
        ? `<button class="btn btn-secondary btn-small" type="button" data-action="edit-appointment">تعديل التفاصيل</button>`
        : '',
      permission(PERMISSIONS.reschedule) && !terminal
        ? `<button class="btn btn-secondary btn-small" type="button" data-action="reschedule-appointment">إعادة جدولة</button>`
        : '',
      permission(PERMISSIONS.cancel) && !terminal
        ? `<button class="btn btn-danger btn-small" type="button" data-action="confirm-cancel">إلغاء الموعد</button>`
        : '',
    ]
      .filter(Boolean)
      .join('');
    showModal(`<div class="dialog-header"><div><h2 id="dialog-title">تفاصيل الموعد</h2><p>${escapeHtml(a.id || '')} · ${escapeHtml(statusLabel(a.status))}</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="إغلاق">×</button></div>
      <div class="dialog-body"><div class="detail-grid">${details.map(([label, value]) => `<div class="detail-item"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}</strong></div>`).join('')}</div>
        <p class="form-note" style="margin:12px 0 0">${escapeHtml(timeZoneLabel(a.facilityId))}. الحالة والتغييرات تُحسم بواسطة الخدمة.</p>
        ${controls ? `<div class="detail-actions">${controls}</div>` : '<p class="form-note" style="margin-top:15px">لا توجد إجراءات متاحة على هذا الموعد ضمن صلاحياتك أو حالته الحالية.</p>'}
      </div>`);
    const dialog = modalRoot.querySelector('[role="dialog"]');
    dialog.dataset.appointment = JSON.stringify(a);
  }

  function openCancelConfirm(appointment) {
    showModal(`<div class="dialog-header"><div><h2 id="dialog-title">تأكيد إلغاء الموعد</h2><p>هذا الإجراء نهائي ولا يمكن التراجع عنه من هذه الشاشة.</p></div><button class="icon-button" type="button" data-action="close-modal" aria-label="إغلاق">×</button></div>
      <div class="dialog-body"><div class="notice">سيتم إرسال طلب الإلغاء للخدمة، وقد ترفضه قواعد الحالة أو نطاق الوصول. لن يتغير الموعد حتى تؤكد الخدمة نجاح الطلب.</div><div id="cancel-error" class="inline-message" style="margin-top:14px" hidden></div><div class="dialog-footer dialog-footer-end"><button class="btn btn-quiet" type="button" data-action="close-modal">العودة</button><button class="btn btn-danger" type="button" data-action="cancel-confirmed" data-id="${escapeHtml(appointment.id)}">تأكيد الإلغاء</button></div></div>`);
  }

  function randomIdempotencyKey() {
    return window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : `appt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function setFormError(id, error) {
    const node = document.getElementById(id);
    if (!node) return;
    node.textContent = typeof error === 'string' ? error : apiMessage(error);
    node.hidden = false;
  }

  async function submitAppointment(form) {
    const kind = form.dataset.kind;
    const epoch = state.workspaceEpoch;
    const tenantId = state.workspace.tenantId;
    const data = new FormData(form);
    const errorNode = document.getElementById('appointment-form-error');
    if (errorNode) errorNode.hidden = true;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      let result;
      if (kind === 'create') {
        if (!form.dataset.idempotency) form.dataset.idempotency = randomIdempotencyKey();
        const patientId = String(data.get('patientId') || '');
        if (!patientId) throw new Error('ابحث عن مريض واختره قبل إنشاء الموعد.');
        const facilityId = String(data.get('facilityId') || '');
        const zone = await ensureFacilityTimeZone(facilityId, true);
        const inputTimeZone = zone.timeZone || browserZone;
        if (!inputTimeZone) throw new Error('لا توجد منطقة زمنية صالحة للمنشأة أو الجهاز.');
        const input = {
          patientId,
          doctorId: String(data.get('doctorId') || ''),
          facilityId,
          startsAt: toIso(data.get('startsAt'), facilityId),
          endsAt: toIso(data.get('endsAt'), facilityId),
          reason: String(data.get('reason') || '').trim() || null,
        };
        if (data.get('branchId')) input.branchId = String(data.get('branchId'));
        const serviceId = String(data.get('serviceId') || '');
        if (serviceId) {
          const currentScope = createServiceScope(form);
          if (
            !state.createServiceScope ||
            JSON.stringify(state.createServiceScope) !== JSON.stringify(currentScope) ||
            !state.createServiceAvailableIds.includes(serviceId)
          ) {
            throw new Error(
              'الخدمة المختارة غير معينة للطبيب في المنشأة والفرع المحددين. اخترها مجددًا.',
            );
          }
          input.serviceId = serviceId;
        }
        if (!input.startsAt || !input.endsAt) throw new Error('أدخل وقت بداية ونهاية صالحين.');
        if (new Date(input.endsAt).getTime() <= new Date(input.startsAt).getTime()) {
          throw new Error('يجب أن يكون وقت النهاية بعد وقت البداية.');
        }
        result = await api.createAppointment(tenantId, input, form.dataset.idempotency);
      } else if (kind === 'edit') {
        const appointment = JSON.parse(
          modalRoot.querySelector('[role="dialog"]').dataset.appointment,
        );
        result = await api.updateAppointment(tenantId, appointment.id, {
          reason: String(data.get('reason') || '').trim() || null,
        });
      } else {
        const appointment = JSON.parse(
          modalRoot.querySelector('[role="dialog"]').dataset.appointment,
        );
        const zone = await ensureFacilityTimeZone(appointment.facilityId, true);
        if (!zone.timeZone && !browserZone)
          throw new Error('لا توجد منطقة زمنية صالحة للمنشأة أو الجهاز.');
        const startsAt = toIso(data.get('startsAt'), appointment.facilityId);
        const endsAt = toIso(data.get('endsAt'), appointment.facilityId);
        if (!startsAt || !endsAt) throw new Error('أدخل وقت بداية ونهاية صالحين.');
        if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
          throw new Error('يجب أن يكون وقت النهاية بعد وقت البداية.');
        }
        result = await api.rescheduleAppointment(tenantId, appointment.id, { startsAt, endsAt });
      }
      if (epoch !== state.workspaceEpoch) return;
      closeModal();
      toast(
        kind === 'create'
          ? 'تم إرسال إنشاء الموعد وتأكيده من الخدمة.'
          : kind === 'edit'
            ? 'حُفظ تحديث الموعد.'
            : 'تم تأكيد إعادة الجدولة من الخدمة.',
      );
      await loadAppointments();
      if (kind !== 'create' && result && result.id) await openAppointment(result.id);
    } catch (error) {
      if (epoch !== state.workspaceEpoch) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      if (submit) submit.disabled = false;
      setFormError('appointment-form-error', error);
    }
  }

  async function cancelAppointment(id) {
    const epoch = state.workspaceEpoch;
    const tenantId = state.workspace.tenantId;
    const button = modalRoot.querySelector('[data-action="cancel-confirmed"]');
    if (button) button.disabled = true;
    try {
      await api.cancelAppointment(tenantId, id);
      if (epoch !== state.workspaceEpoch) return;
      closeModal();
      toast('تم تأكيد إلغاء الموعد من الخدمة.');
      await loadAppointments();
    } catch (error) {
      if (epoch !== state.workspaceEpoch) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      if (button) button.disabled = false;
      setFormError('cancel-error', error);
    }
  }

  function parsePolicyPayload(form) {
    const data = new FormData(form);
    let rules;
    try {
      rules = JSON.parse(String(data.get('rules') || ''));
    } catch (error) {
      throw new Error('صيغة JSON للقواعد غير صالحة.');
    }
    if (!rules || typeof rules !== 'object' || Array.isArray(rules))
      throw new Error('يجب إدخال كائن قواعد بصيغة JSON.');
    const input = {
      timeZone: String(data.get('timeZone') || '').trim(),
      rules,
    };
    if (!input.timeZone) throw new Error('أدخل المنطقة الزمنية المعتمدة للمنشأة.');
    if (state.policy && Number.isInteger(state.policy.version))
      input.expectedVersion = state.policy.version;
    return input;
  }

  async function savePolicy(form) {
    const epoch = state.workspaceEpoch;
    const tenantId = state.workspace.tenantId;
    const button = form.querySelector('[type="submit"]');
    const errorNode = document.getElementById('policy-form-error');
    if (errorNode) errorNode.hidden = true;
    if (button) button.disabled = true;
    try {
      const input = parsePolicyPayload(form);
      const result = await api.saveSchedulingPolicy(tenantId, state.policyFacilityId, input);
      if (epoch !== state.workspaceEpoch) return;
      state.policy = result;
      toast('حُفظت السياسة وفق تأكيد الخدمة.');
      await loadPolicy(state.policyFacilityId);
    } catch (error) {
      if (epoch !== state.workspaceEpoch) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      if (button) button.disabled = false;
      setFormError('policy-form-error', error);
    }
  }

  async function setPolicyStatus(action) {
    if (!state.policy || !Number.isInteger(state.policy.version)) return;
    const epoch = state.workspaceEpoch;
    const tenantId = state.workspace.tenantId;
    const facilityId = state.policyFacilityId;
    const expectedVersion = state.policy.version;
    try {
      if (action === 'activate')
        await api.activateSchedulingPolicy(tenantId, facilityId, expectedVersion);
      else await api.deactivateSchedulingPolicy(tenantId, facilityId, expectedVersion);
      if (epoch !== state.workspaceEpoch) return;
      toast(action === 'activate' ? 'أكدت الخدمة تفعيل السياسة.' : 'أكدت الخدمة إيقاف السياسة.');
      await loadPolicy(facilityId);
    } catch (error) {
      if (epoch !== state.workspaceEpoch) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      toast(apiMessage(error), true);
    }
  }

  async function logout() {
    closeModal();
    try {
      await api.logout();
    } catch (_) {
      /* session is cleared by the client */
    }
    clearTenantData();
    state.workspace = null;
    state.workspaces = [];
    state.screen = 'signin';
    render();
  }

  async function switchWorkspace() {
    clearTenantData();
    state.workspace = null;
    state.view = 'overview';
    await loadWorkspaces();
  }

  async function submitSubscriptionTransfer(form) {
    const input = form.querySelector('input[name="receipt"]');
    const button = form.querySelector('button[type="submit"]');
    const messageNode = form.querySelector('[data-subscription-transfer-message]');
    const tenantId = state.workspace?.tenantId;
    const workspaceEpoch = state.workspaceEpoch;
    const file = input?.files?.[0] || state.subscriptionTransferFile;
    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!tenantId || !permission(PERMISSIONS.subscriptionPaymentsSubmit)) {
      if (messageNode) messageNode.textContent = 'لا تملك صلاحية إرسال إيصال اشتراك.';
      return;
    }
    if (!file || file.size <= 0 || file.size > 4 * 1024 * 1024 || !allowedTypes.includes(file.type)) {
      if (messageNode)
        messageNode.textContent = 'اختر ملف PDF أو JPG أو PNG لا يتجاوز حجمه 4 ميغابايت.';
      return;
    }
    if (!state.subscriptionTransferOperationId) {
      state.subscriptionTransferOperationId = window.crypto.randomUUID();
      state.subscriptionTransferFile = file;
    }
    state.subscriptionTransferMessage = '';
    if (button) {
      button.disabled = true;
      button.textContent = 'جارٍ إرسال الإيصال…';
    }
    if (messageNode) messageNode.textContent = '';
    try {
      const transfer = await api.submitTenantSubscriptionTransfer(
        tenantId,
        file,
        state.subscriptionTransferOperationId,
      );
      if (
        workspaceEpoch !== state.workspaceEpoch ||
        state.workspace?.tenantId !== tenantId
      ) return;
      const currentTransfers = Array.isArray(state.subscriptionPortal?.transfers)
        ? state.subscriptionPortal.transfers
        : [];
      state.subscriptionPortal = {
        ...state.subscriptionPortal,
        transfers: [transfer, ...currentTransfers.filter((item) => item.id !== transfer.id)],
      };
      state.subscriptionTransferOperationId = '';
      state.subscriptionTransferFile = null;
      state.subscriptionTransferMessage =
        'تم إرسال الإيصال للمراجعة. لا يُسجَّل السداد قبل اعتماد التحويل.';
      renderOverview();
    } catch (error) {
      if (
        workspaceEpoch !== state.workspaceEpoch ||
        state.workspace?.tenantId !== tenantId
      ) return;
      if (error.status === 401) {
        expireSession();
        return;
      }
      if (error.code === 'SUBSCRIPTION_TRANSFER_STATE_CONFLICT') {
        state.subscriptionTransferOperationId = '';
        state.subscriptionTransferFile = null;
        try {
          state.subscriptionPortal = await api.getTenantSubscriptionPortal(tenantId);
        } catch (refreshError) {
          if (workspaceEpoch === state.workspaceEpoch) state.subscriptionError = refreshError;
        }
        if (
          workspaceEpoch !== state.workspaceEpoch ||
          state.workspace?.tenantId !== tenantId
        ) return;
        state.subscriptionTransferMessage = '';
        renderOverview();
        return;
      }
      const retryUncertain = !error.status || error.status >= 500;
      if (!retryUncertain) {
        state.subscriptionTransferOperationId = '';
        state.subscriptionTransferFile = null;
      }
      if (retryUncertain && input) input.disabled = true;
      if (messageNode) {
        messageNode.textContent = retryUncertain
          ? `${apiMessage(error)} أعد المحاولة بالملف نفسه.`
          : apiMessage(error);
      }
      if (button && retryUncertain) button.textContent = 'إعادة المحاولة بالملف نفسه';
    } finally {
      if (button?.isConnected) {
        button.disabled = false;
        if (!state.subscriptionTransferOperationId) {
          button.textContent = 'إرسال الإيصال للمراجعة';
        }
      }
    }
  }

  async function submitReceptionResource(form) {
    if (!permission(PERMISSIONS.policyManage) || !state.receptionFacilityId) return;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    const data = new FormData(form);
    try {
      await api.createOperationalResource(state.workspace.tenantId, {
        facilityId: state.receptionFacilityId,
        branchId: String(data.get('branchId') || '') || null,
        name: String(data.get('name') || '').trim(),
        type: String(data.get('type') || 'ROOM'),
      });
      toast('تمت إضافة المورد.');
      form.reset();
      await loadReception();
    } catch (error) {
      if (error.status === 401) {
        expireSession();
        return;
      }
      toast(apiMessage(error), true);
    } finally {
      if (submit && submit.isConnected) submit.disabled = false;
    }
  }

  const handleSubmit = async (event) => {
    const form = event.target;
    if (form.id === 'signin-form') {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const errorNode = document.getElementById('signin-error');
      if (errorNode) errorNode.hidden = true;
      if (button) {
        button.disabled = true;
        button.textContent = 'جارٍ تسجيل الدخول…';
      }
      const data = new FormData(form);
      try {
        await api.login(String(data.get('email') || '').trim(), String(data.get('password') || ''));
        state.workspace = null;
        state.workspaces = [];
        await loadWorkspaces();
      } catch (error) {
        setFormError('signin-error', error);
        if (button) {
          button.disabled = false;
          button.textContent = 'دخول إلى مساحة العمل';
        }
      }
    } else if (form.id === 'subscription-transfer-form') {
      event.preventDefault();
      await submitSubscriptionTransfer(form);
    } else if (form.id === 'filter-form') {
      event.preventDefault();
      const data = new FormData(form);
      const from = String(data.get('from') || '');
      const to = String(data.get('to') || '');
      const facilityId = String(data.get('facilityId') || '');
      if (from && to && from > to) {
        toast('يجب أن يكون تاريخ البداية قبل تاريخ النهاية أو مساويًا له.', true);
        return;
      }
      if ((from || to) && !facilityId) {
        toast('اختر منشأة قبل تطبيق مرشح التاريخ حتى يُستخدم توقيتها الصحيح.', true);
        return;
      }
      state.filters = {
        search: String(data.get('search') || '').trim(),
        from,
        to,
        status: String(data.get('status') || ''),
        facilityId,
        doctorId: String(data.get('doctorId') || ''),
        branchId: String(data.get('branchId') || ''),
        serviceId: String(data.get('serviceId') || ''),
      };
      state.offset = 0;
      await loadAppointments();
    } else if (form.id === 'reception-filter-form') {
      event.preventDefault();
      const data = new FormData(form);
      state.receptionFacilityId = String(data.get('facilityId') || '');
      state.receptionBranchId = String(data.get('branchId') || '');
      state.receptionDate = String(data.get('date') || '');
      state.receptionQueueOffset = 0;
      state.receptionAppointmentsOffset = 0;
      await loadReception();
    } else if (form.id === 'reception-resource-form') {
      event.preventDefault();
      await submitReceptionResource(form);
    } else if (form.id === 'appointment-form') {
      event.preventDefault();
      await submitAppointment(form);
    } else if (form.id === 'policy-form') {
      event.preventDefault();
      await savePolicy(form);
    }
  };
  app.addEventListener('submit', handleSubmit);
  modalRoot.addEventListener('submit', handleSubmit);
  modalRoot.addEventListener('input', (event) => {
    if (event.target && event.target.id === 'patient-search') {
      searchPatients(event.target);
    }
  });

  const handleClick = async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'choose-workspace')
      await chooseWorkspace(state.workspaces[Number(button.dataset.index)]);
    else if (action === 'logout') await logout();
    else if (action === 'switch-workspace') await switchWorkspace();
    else if (action === 'retry-boot') await boot();
    else if (action === 'retry-workspaces') await loadWorkspaces();
    else if (action === 'view-overview') await changeView('overview');
    else if (action === 'view-appointments') await changeView('appointments');
    else if (action === 'view-reception') await changeView('reception');
    else if (action === 'view-policy') await changeView('policy');
    else if (action === 'retry-reception') await loadReception();
    else if (action === 'reception-check-in') {
      try {
        await api.checkInAppointment(state.workspace.tenantId, button.dataset.id);
        toast('تم تسجيل وصول الموعد.');
        await loadReception();
      } catch (error) {
        if (error.status === 401) expireSession();
        else toast(apiMessage(error), true);
      }
    } else if (action === 'reception-status') {
      try {
        await api.updateAppointmentReception(state.workspace.tenantId, button.dataset.id, {
          status: button.dataset.status,
        });
        toast(
          button.dataset.status === 'IN_ROOM'
            ? 'تم تسجيل دخول المريض وبدء مسودة الزيارة للطبيب.'
            : 'تم تحديث حالة الاستقبال.',
        );
        await loadReception();
      } catch (error) {
        if (error.status === 401) expireSession();
        else {
          toast(apiMessage(error), true);
          if (button.dataset.status === 'IN_ROOM') await loadReception();
        }
      }
    } else if (action === 'toggle-reception-resource') {
      if (!permission(PERMISSIONS.policyManage)) return;
      try {
        await api.updateOperationalResource(state.workspace.tenantId, button.dataset.id, {
          expectedVersion: Number(button.dataset.version),
          status: button.dataset.status,
        });
        toast('تم تحديث حالة المورد.');
        await loadReception();
      } catch (error) {
        if (error.status === 401) expireSession();
        else toast(apiMessage(error), true);
      }
    } else if (action === 'reception-candidates-prev') {
      state.receptionAppointmentsOffset = Math.max(0, state.receptionAppointmentsOffset - 100);
      await loadReception();
    } else if (action === 'reception-candidates-next') {
      if (state.receptionAppointmentsHasNext) {
        state.receptionAppointmentsOffset += 100;
        await loadReception();
      }
    } else if (action === 'reception-queue-prev') {
      state.receptionQueueOffset = Math.max(0, state.receptionQueueOffset - 100);
      await loadReception();
    } else if (action === 'reception-queue-next') {
      if (state.receptionQueueHasNext) {
        state.receptionQueueOffset += 100;
        await loadReception();
      }
    }
    else if (action === 'retry-appointments') await loadAppointments();
    else if (action === 'retry-overview-agenda') await loadOverviewAgenda(true);
    else if (action === 'view-today-appointments') {
      if (!state.overviewAgenda.localDate || !state.overviewFacilityId) return;
      state.filters = {
        search: '',
        from: state.overviewAgenda.localDate,
        to: state.overviewAgenda.localDate,
        status: 'SCHEDULED',
        facilityId: state.overviewFacilityId,
        doctorId: '',
        branchId: '',
        serviceId: '',
      };
      state.offset = 0;
      await changeView('appointments');
    }
    else if (action === 'clear-filters') {
      state.filters = {
        search: '',
        from: '',
        to: '',
        status: '',
        facilityId: '',
        doctorId: '',
        branchId: '',
        serviceId: '',
      };
      state.branches = [];
      state.offset = 0;
      await loadAppointments();
    } else if (action === 'page-prev') {
      state.offset = Math.max(0, state.offset - PAGE_SIZE);
      await loadAppointments();
    } else if (action === 'page-next') {
      if (state.hasNext) {
        state.offset += PAGE_SIZE;
        await loadAppointments();
      }
    } else if (action === 'new-appointment') {
      if (!permission(PERMISSIONS.create)) return;
      showModal(appointmentFormMarkup('create'), '#patientId');
      const form = modalRoot.querySelector('#appointment-form');
      form.dataset.idempotency = randomIdempotencyKey();
      state.createServiceAvailableIds = [];
      state.createServiceScope = null;
      void refreshCreateServiceAvailability(form);
    } else if (action === 'reload-create-references') {
      if (!permission(PERMISSIONS.create)) return;
      const epoch = state.workspaceEpoch;
      state.resourceErrors = {};
      closeModal();
      await loadReferences();
      if (epoch !== state.workspaceEpoch || !hasWorkspace()) return;
      showModal(appointmentFormMarkup('create'), '#patientId');
      const form = modalRoot.querySelector('#appointment-form');
      form.dataset.idempotency = randomIdempotencyKey();
      void refreshCreateServiceAvailability(form);
    } else if (action === 'reload-create-services') {
      const form = modalRoot.querySelector('#appointment-form');
      if (form) await refreshCreateServiceAvailability(form);
    } else if (action === 'open-appointment') await openAppointment(button.dataset.id);
    else if (action === 'retry-detail') await openAppointment(button.dataset.id);
    else if (action === 'close-modal') closeModal();
    else if (
      action === 'edit-appointment' ||
      action === 'reschedule-appointment' ||
      action === 'confirm-cancel'
    ) {
      const dialog = modalRoot.querySelector('[role="dialog"]');
      if (!dialog) return;
      const appointment = JSON.parse(dialog.dataset.appointment || '{}');
      if (action === 'edit-appointment' && permission(PERMISSIONS.update)) {
        showModal(appointmentFormMarkup('edit', appointment));
        modalRoot.querySelector('[role="dialog"]').dataset.appointment =
          JSON.stringify(appointment);
      }
      if (action === 'reschedule-appointment' && permission(PERMISSIONS.reschedule)) {
        try {
          await ensureFacilityTimeZone(appointment.facilityId, true);
        } catch (error) {
          if (error.status === 401) {
            expireSession();
            return;
          }
          toast(apiMessage(error), true);
          return;
        }
        showModal(appointmentFormMarkup('reschedule', appointment));
        modalRoot.querySelector('[role="dialog"]').dataset.appointment =
          JSON.stringify(appointment);
      }
      if (action === 'confirm-cancel' && permission(PERMISSIONS.cancel))
        openCancelConfirm(appointment);
    } else if (action === 'cancel-confirmed') await cancelAppointment(button.dataset.id);
    else if (action === 'reload-policy') {
      if (state.policyFacilityId) await loadPolicy(state.policyFacilityId);
      else await loadPolicyFacilities();
    } else if (action === 'reload-facilities') {
      state.resourceErrors.facilities = null;
      const epoch = state.workspaceEpoch;
      try {
        const facilities = await readOptions('listFacilities', state.workspace.tenantId, {
          limit: 100,
          offset: 0,
        });
        if (epoch !== state.workspaceEpoch) return;
        state.facilities = facilities;
        state.policyFacilityId = state.facilities.length ? String(state.facilities[0].id) : '';
        await loadPolicyFacilities();
      } catch (error) {
        if (epoch !== state.workspaceEpoch) return;
        if (error.status === 401) {
          expireSession();
          return;
        }
        state.resourceErrors.facilities = error;
        render();
      }
    } else if (action === 'toggle-policy-editor') {
      const wrap = document.getElementById('policy-editor-wrap');
      if (wrap) {
        wrap.hidden = !wrap.hidden;
        if (!wrap.hidden) wrap.querySelector('input')?.focus();
      }
    } else if (action === 'activate-policy') await setPolicyStatus('activate');
    else if (action === 'deactivate-policy') await setPolicyStatus('deactivate');
    else if (action === 'reload-history') await loadPolicy(state.policyFacilityId);
  };
  app.addEventListener('click', handleClick);
  modalRoot.addEventListener('click', handleClick);

  const handleChange = async (event) => {
    const target = event.target;
    if (target.id === 'reception-facility') {
      state.receptionFacilityId = String(target.value || '');
      state.receptionBranchId = '';
      state.receptionDate = '';
      state.receptionQueueOffset = 0;
      state.receptionAppointmentsOffset = 0;
      state.receptionAppointments = [];
      state.receptionQueue = [];
      state.receptionResources = [];
      state.receptionError = null;
      render();
      await loadReceptionBranches();
      render();
      return;
    }
    if (target.id === 'reception-branch') {
      state.receptionBranchId = String(target.value || '');
      state.receptionAppointments = [];
      state.receptionQueue = [];
      state.receptionResources = [];
      state.receptionError = null;
      render();
      return;
    }
    if (target.id === 'reception-date') {
      state.receptionDate = String(target.value || '');
      state.receptionAppointments = [];
      state.receptionQueue = [];
      state.receptionResources = [];
      state.receptionError = null;
      render();
      return;
    }
    if (target.hasAttribute && target.hasAttribute('data-reception-resource')) {
      try {
        await api.updateAppointmentReception(state.workspace.tenantId, target.dataset.id, {
          resourceId: String(target.value || '') || null,
        });
        toast('تم تحديث تخصيص المورد.');
        await loadReception();
      } catch (error) {
        if (error.status === 401) expireSession();
        else toast(apiMessage(error), true);
      }
      return;
    }
    const createForm = target.closest && target.closest('#appointment-form');
    if (createForm && target.name === 'startsAt' && target.value) {
      const endInput = createForm.querySelector('[name="endsAt"]');
      const parsedStart = new Date(target.value);
      if (endInput && Number.isFinite(parsedStart.getTime())) {
        const parsedEnd = endInput.value ? new Date(endInput.value) : null;
        const diffMs = parsedEnd && Number.isFinite(parsedEnd.getTime())
          ? parsedEnd.getTime() - parsedStart.getTime()
          : -1;
        if (diffMs <= 0 || diffMs > 4 * 60 * 60 * 1000) {
          const nextEnd = new Date(parsedStart.getTime() + 30 * 60 * 1000);
          const pad = (n) => String(n).padStart(2, '0');
          endInput.value = `${nextEnd.getFullYear()}-${pad(nextEnd.getMonth() + 1)}-${pad(nextEnd.getDate())}T${pad(nextEnd.getHours())}:${pad(nextEnd.getMinutes())}`;
        }
      }
    }
    if (
      createForm &&
      ['doctorId', 'facilityId', 'branchId'].includes(String(target.name || ''))
    ) {
      if (target.name === 'facilityId') {
        const branch = createForm.querySelector('[name="branchId"]');
        state.createBranchRequestId += 1;
        if (branch) {
          branch.value = '';
          branch.innerHTML = '<option value="">بدون تحديد</option>';
          branch.disabled = false;
        }
      }
      void refreshCreateServiceAvailability(createForm);
    }
    if (target.id === 'policy-facility' && target.value) await loadPolicy(target.value);
    if (target.id === 'overview-facility') {
      state.overviewFacilityId = String(target.value || '');
      await loadOverviewAgenda();
    }
    if (target.id === 'filter-facility') {
      const facilityId = target.value;
      state.filters.facilityId = facilityId;
      state.filters.branchId = '';
      const dateNote = app.querySelector('#filter-timezone-note');
      if (!facilityId) {
        state.filters.from = '';
        state.filters.to = '';
        const fromInput = app.querySelector('#filter-from');
        const toInput = app.querySelector('#filter-to');
        if (fromInput) fromInput.value = '';
        if (toInput) toInput.value = '';
        if (dateNote) dateNote.textContent = 'اختر منشأة لتفسير التاريخ حسب منطقتها الزمنية.';
      } else {
        if (dateNote) dateNote.textContent = 'جارٍ التحقق من المنطقة الزمنية للمنشأة…';
        try {
          await ensureFacilityTimeZone(facilityId);
          if (dateNote) dateNote.textContent = timeZoneLabel(facilityId);
        } catch (error) {
          if (error.status === 401) {
            expireSession();
            return;
          }
          state.timeZoneError = error;
          if (dateNote)
            dateNote.textContent = 'تعذّر التحقق من المنطقة الزمنية؛ لا تطبق مرشح التاريخ الآن.';
        }
      }
    }
    if (target.id === 'filter-facility' && permission(PERMISSIONS.branchesRead)) {
      const branch = app.querySelector('#filter-branch');
      if (!branch) return;
      const facilityId = target.value;
      const epoch = state.workspaceEpoch;
      const requestId = ++state.filterBranchRequestId;
      branch.innerHTML = `<option value="">${facilityId ? 'جارٍ تحميل الفروع…' : 'اختر منشأة أولًا'}</option>`;
      branch.disabled = true;
      state.branches = [];
      if (!facilityId) return;
      try {
        const branches = await readOptions('listBranches', state.workspace.tenantId, facilityId, {
          limit: 100,
          offset: 0,
        });
        if (
          epoch !== state.workspaceEpoch ||
          requestId !== state.filterBranchRequestId ||
          target.value !== facilityId
        )
          return;
        state.branches = branches;
        branch.innerHTML = `<option value="">${branches.length ? 'كل الفروع' : 'لا توجد فروع متاحة'}</option>${branches.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(humanName(item))}</option>`).join('')}`;
        branch.disabled = !branches.length;
      } catch (error) {
        if (epoch !== state.workspaceEpoch || requestId !== state.filterBranchRequestId) return;
        if (error.status === 401) {
          expireSession();
          return;
        }
        branch.innerHTML = '<option value="">تعذّر تحميل الفروع</option>';
        branch.disabled = true;
        toast(apiMessage(error), true);
      }
    }
    if (target.id === 'facilityId' && target.closest('#appointment-form')) {
      const facilityId = target.value;
      const note = document.getElementById('appointment-timezone-note');
      if (!facilityId) {
        if (note)
          note.textContent = browserZone
            ? `اختر المنشأة لتحميل منطقتها الزمنية. عند غياب سياسة نشطة، سيُستخدم توقيت الجهاز ${browserZone}.`
            : 'لا توجد منطقة زمنية صالحة للمنشأة أو الجهاز.';
      } else {
        if (note) note.textContent = 'جارٍ التحقق من المنطقة الزمنية للمنشأة…';
        try {
          await ensureFacilityTimeZone(facilityId);
          if (note) note.textContent = timeZoneLabel(facilityId);
        } catch (error) {
          if (error.status === 401) {
            expireSession();
            return;
          }
          state.timeZoneError = error;
          if (note) note.textContent = 'تعذّر التحقق من المنطقة الزمنية لهذه المنشأة.';
        }
      }
    }
    if (target.id === 'facilityId' && target.closest('#appointment-form')) {
      const form = target.closest('#appointment-form');
      const branch = form.querySelector('[name="branchId"]');
      if (!branch || !permission(PERMISSIONS.branchesRead)) return;
      const facilityId = target.value;
      const epoch = state.workspaceEpoch;
      const requestId = ++state.createBranchRequestId;
      if (!facilityId) {
        branch.innerHTML = '<option value="">بدون تحديد</option>';
        branch.disabled = false;
        return;
      }
      branch.innerHTML = '<option value="">جارٍ تحميل الفروع…</option>';
      branch.disabled = true;
      try {
        const branches = await readOptions('listBranches', state.workspace.tenantId, facilityId, {
          limit: 100,
          offset: 0,
        });
        if (
          epoch !== state.workspaceEpoch ||
          requestId !== state.createBranchRequestId ||
          !form.isConnected ||
          form.querySelector('[name="facilityId"]').value !== facilityId
        )
          return;
        branch.innerHTML = `<option value="">بدون تحديد</option>${branches.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(humanName(item))}</option>`).join('')}`;
        branch.disabled = false;
      } catch (error) {
        if (epoch !== state.workspaceEpoch || requestId !== state.createBranchRequestId) return;
        if (error.status === 401) {
          expireSession();
          return;
        }
        branch.innerHTML = '<option value="">تعذّر تحميل الفروع</option>';
        branch.disabled = true;
        toast(apiMessage(error), true);
      }
    }
  };
  app.addEventListener('change', handleChange);
  modalRoot.addEventListener('change', handleChange);

  modalRoot.addEventListener('click', (event) => {
    if (event.target.matches('[data-overlay="true"]')) closeModal();
  });

  function renderFatal(message) {
    app.innerHTML = `<section class="workspace-screen"><div class="workspace-card">${brandMarkup()}<h1>تعذّر بدء مساحة العمل</h1><p class="auth-intro">${escapeHtml(message)}</p></div></section>`;
  }

  boot();
})();
