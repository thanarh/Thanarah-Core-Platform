(function attachThanarahApi(root) {
  'use strict';

  const API_ROOT = '/api/v1';
  const AUTH_ROOT = `${API_ROOT}/auth`;
  let accessToken = null;
  let pendingRefresh = null;
  let pendingRestore = null;
  let pendingSessionTenants = null;
  let cachedSessionTenantsAt = 0;
  let cachedSessionTenantsValue = null;
  const pendingMutationKeys = new Map();
  const SESSION_WORKER_URL = '/assets/thanarah-session-worker.js';
  const SESSION_TAB_ID_KEY = 'thanarah:session-tab-id';
  let sessionWorkerPort = null;
  let sessionWorkerUnavailable = false;
  let sessionWorkerRequestSequence = 0;
  const pendingSessionWorkerRequests = new Map();

  function sessionAudience() {
    const path = root.location?.pathname || '';
    if (path.startsWith('/patient-portal/')) return 'patient-portal';
    if (path.startsWith('/platform-user-setup/')) return 'account-setup';
    return 'workspace';
  }

  function createSessionTabId() {
    try {
      const storage = root.sessionStorage;
      const existing = storage.getItem(SESSION_TAB_ID_KEY);
      if (typeof existing === 'string' && /^[a-z0-9-]{16,80}$/iu.test(existing)) return existing;

      const randomUUID = root.crypto?.randomUUID;
      if (typeof randomUUID !== 'function') return null;
      const tabId = randomUUID.call(root.crypto);
      storage.setItem(SESSION_TAB_ID_KEY, tabId);
      return tabId;
    } catch {
      return null;
    }
  }

  function getSessionWorkerPort() {
    if (sessionWorkerPort) return sessionWorkerPort;
    if (sessionWorkerUnavailable || typeof root.SharedWorker !== 'function') return null;

    const tabId = createSessionTabId();
    if (!tabId) return null;

    try {
      const worker = new root.SharedWorker(SESSION_WORKER_URL, {
        name: `thanarah-session-${sessionAudience()}-${tabId}`,
      });
      worker.onerror = () => {
        sessionWorkerUnavailable = true;
        sessionWorkerPort = null;
        for (const [id, pending] of pendingSessionWorkerRequests.entries()) {
          root.clearTimeout(pending.timer);
          pendingSessionWorkerRequests.delete(id);
          pending.resolve(null);
        }
      };
      const port = worker.port;
      const onMessage = (event) => {
        const message = event.data;
        if (!message || typeof message.requestId !== 'string') return;
        const pending = pendingSessionWorkerRequests.get(message.requestId);
        if (!pending) return;
        pendingSessionWorkerRequests.delete(message.requestId);
        root.clearTimeout(pending.timer);
        pending.resolve(message);
      };
      if (typeof port.addEventListener === 'function') {
        port.addEventListener('message', onMessage);
      } else {
        port.onmessage = onMessage;
      }
      port.start?.();
      sessionWorkerPort = port;
      return port;
    } catch {
      sessionWorkerUnavailable = true;
      return null;
    }
  }

  function requestSessionWorker(type, token) {
    const port = getSessionWorkerPort();
    if (!port) return Promise.resolve(null);

    const requestId = `session-${++sessionWorkerRequestSequence}`;
    return new Promise((resolve) => {
      const timer = root.setTimeout(() => {
        pendingSessionWorkerRequests.delete(requestId);
        resolve(null);
      }, 220);
      pendingSessionWorkerRequests.set(requestId, { resolve, timer });
      try {
        port.postMessage({
          requestId,
          type,
          ...(typeof token === 'string' ? { token } : {}),
        });
      } catch {
        root.clearTimeout(timer);
        pendingSessionWorkerRequests.delete(requestId);
        resolve(null);
      }
    });
  }

  async function restoreSharedAccessToken() {
    const response = await requestSessionWorker('get');
    return typeof response?.accessToken === 'string' ? response.accessToken : null;
  }

  async function shareAccessToken(token) {
    await requestSessionWorker('set', token);
  }

  function clearSharedAccessToken() {
    return requestSessionWorker('clear');
  }

  const safeMessages = {
    MEMBERSHIP_EMAIL_VERIFICATION_REQUIRED: 'أُرسل رابط تحقق صالح لمدة 30 دقيقة. لم تُضف العضوية. أعد الإضافة بعد تأكيد صاحب البريد.',
    MEMBERSHIP_EMAIL_FAILED: 'تعذر إرسال رابط التحقق. راجع إعدادات البريد ورابط التطبيق الآمن. لم تُضف العضوية.',
    CUSTOMER_EMAIL_NOT_CONFIGURED: 'إرسال البريد غير مفعّل أو لم تكتمل إعداداته.',
    APPOINTMENT_INPUT_INVALID: 'راجع بيانات الموعد ثم حاول مرة أخرى.',
    APPOINTMENT_TIME_ZONE_UNAVAILABLE:
      'لا توجد سياسة جدولة نشطة تحدد منطقة زمنية للمنشأة؛ تعذّر تطبيق مرشح التاريخ.',
    APPOINTMENT_REFERENCE_INVALID: 'أحد الاختيارات لم يعد متاحًا. حدّث البيانات وحاول مرة أخرى.',
    APPOINTMENT_SCHEDULE_CONFLICT: 'هذا الوقت لم يعد متاحًا. اختر وقتًا آخر.',
    APPOINTMENT_IDEMPOTENCY_CONFLICT: 'تعذّر تأكيد إعادة المحاولة. حدّث المواعيد قبل المتابعة.',
    ENCOUNTER_IDEMPOTENCY_CONFLICT: 'استُخدم مفتاح إعادة المحاولة لطلب مختلف. ابدأ إجراءً جديدًا.',
    ENCOUNTER_IDEMPOTENCY_IN_PROGRESS: 'الطلب السابق ما زال قيد المعالجة. أعد المحاولة بعد قليل.',
    ENCOUNTER_IDEMPOTENCY_REVIEW_REQUIRED:
      'تعذّر تحديد نتيجة الطلب السابق. أوقف المحاولة واطلب المراجعة.',
    ENCOUNTER_VERSION_CONFLICT: 'تغيّر اللقاء منذ تحميله. حدّث البيانات قبل الحفظ.',
    APPOINTMENT_POLICY_VIOLATION: 'الموعد لا يطابق سياسة الجدولة الحالية.',
    APPOINTMENT_STATE_CONFLICT: 'تغيّرت حالة الموعد. حدّث الصفحة قبل المتابعة.',
    CLINIC_OPERATIONAL_RESOURCE_NOT_FOUND: 'المورد غير متاح ضمن نطاق المنشأة أو الفرع.',
    CLINIC_OPERATIONAL_RESOURCE_CONFLICT: 'المورد مرتبط بموعد نشط أو متداخل؛ حرّره قبل تغيير حالته.',
    CLINIC_OPERATIONAL_RESOURCE_NAME_CONFLICT: 'يوجد مورد بهذا الاسم في الموقع نفسه.',
    AUTH_INVALID_CREDENTIALS: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    TENANT_STORAGE_NOT_CONFIGURED: 'تخزين العيادات غير مضبوط في هذه البيئة.',
    TENANT_STORAGE_UNAVAILABLE: 'تخزين العيادة غير متاح مؤقتًا؛ لم يتغير توجيه البيانات.',
    TENANT_STORAGE_REVIEW_REQUIRED:
      'توجد أكثر من قاعدة مسجلة لهذه العيادة؛ لم يتم تغيير أي بيانات. يلزم مراجعة الإعداد.',
    PATIENT_INPUT_INVALID: 'تحقق من بيانات المريض المطلوبة وصيغ الحقول.',
    PATIENT_ID_INVALID: 'معرّف المريض غير صالح.',
    PATIENT_NOT_FOUND: 'لم يعد سجل المريض متاحًا.',
    PATIENT_NUMBER_CONFLICT: 'رقم المريض مستخدم بالفعل في هذه المنشأة.',
    PATIENT_DUPLICATE_POSSIBLE:
      'قد يوجد سجل مكرر ببيانات مشابهة. راجع السجلات قبل إنشاء مريض جديد.',
    PATIENT_STATUS_TRANSITION_INVALID: 'تغيّرت حالة المريض. حدّث القائمة قبل المتابعة.',
    FACILITY_INPUT_INVALID: 'تحقق من اسم المنشأة.',
    FACILITY_ID_INVALID: 'معرّف المنشأة غير صالح.',
    FACILITY_NOT_FOUND: 'لم تعد المنشأة متاحة.',
    FACILITY_STATUS_TRANSITION_INVALID: 'تغيّرت حالة المنشأة. حدّث القائمة قبل المتابعة.',
    BRANCH_INPUT_INVALID: 'تحقق من اسم الفرع.',
    BRANCH_FACILITY_ID_INVALID: 'معرّف المنشأة غير صالح.',
    BRANCH_ID_INVALID: 'معرّف الفرع غير صالح.',
    BRANCH_FACILITY_NOT_FOUND: 'المنشأة غير متاحة ضمن مساحة العمل.',
    BRANCH_NOT_FOUND: 'لم يعد الفرع متاحًا ضمن هذه المنشأة.',
    BRANCH_PARENT_UNAVAILABLE: 'فعّل المنشأة أولًا لإدارة فروعها.',
    BRANCH_STATUS_TRANSITION_INVALID: 'تغيّرت حالة الفرع. حدّث القائمة قبل المتابعة.',
    SCHEDULING_POLICY_INPUT_INVALID: 'تحقق من بيانات سياسة الجدولة.',
    SCHEDULING_POLICY_REFERENCE_INVALID: 'أحد الأطباء أو الخدمات في السياسة لم يعد متاحًا.',
    SCHEDULING_POLICY_VERSION_CONFLICT: 'تغيّرت السياسة منذ فتحها. أعد تحميلها قبل الحفظ.',
    SCHEDULING_POLICY_UNAVAILABLE: 'تعذّر التحقق من سياسة الجدولة. حاول لاحقًا.',
    CLINIC_FINANCE_INPUT_INVALID: 'تحقق من بيانات الإعداد أو الفاتورة.',
    CLINIC_FINANCE_SETTINGS_CONFLICT: 'تغيّرت إعدادات الفوترة. أعد تحميلها قبل الحفظ.',
    CLINIC_INVOICE_NOT_FOUND: 'لم تعد الفاتورة متاحة ضمن مساحة العمل.',
    CLINIC_INVOICE_STATE_CONFLICT: 'تغيّرت حالة الفاتورة. حدّثها قبل المتابعة.',
    CLINIC_INVOICE_NUMBER_CONFLICT: 'رقم الفاتورة مستخدم بالفعل ضمن هذه العيادة.',
    CLINIC_INVOICE_IDEMPOTENCY_CONFLICT: 'استخدم مفتاح إعادة المحاولة لطلب واحد فقط.',
    CLINIC_INVOICE_BRANCH_VISIT_REQUIRED:
      'اربط الفاتورة بزيارة مكتملة في فرع أو منشأة لديك صلاحية الوصول إليها.',
    CLINIC_INVOICE_PATIENT_SEARCH_TOO_BROAD:
      'تطابق البحث أكثر من 1,000 مريض نشط. أضف أحرفًا لتضييق البحث ثم حاول مرة أخرى.',
    CLINIC_INVOICE_PATIENT_SEARCH_CHANGED: 'تغيّرت بيانات المرضى أثناء تحميل النتائج. أعد البحث.',
    CLINIC_INVOICE_POLICY_UNAVAILABLE:
      'أكمل إعدادات العملة والضريبة والترقيم والحقول المطلوبة قبل المراجعة.',
    CLINIC_INVOICE_PAYMENT_UNAVAILABLE: 'التحويل البنكي غير مفعّل أو غير مضبوط لهذه الفاتورة.',
    CLINIC_INVOICE_TRANSFER_NOT_FOUND: 'لم يعد طلب التحويل متاحًا ضمن مساحة العمل.',
    CLINIC_INVOICE_TRANSFER_STATE_CONFLICT: 'تغيّرت حالة التحويل. حدّث البيانات قبل المتابعة.',
    SUBSCRIPTION_TRANSFER_UNAVAILABLE:
      'لا يوجد اشتراك نشط أو أن التحويل البنكي غير متاح لهذه العيادة.',
    SUBSCRIPTION_TRANSFER_STATE_CONFLICT:
      'يوجد إيصال قيد المراجعة أو معتمد بالفعل. حدّث بيانات الاشتراك.',
    SUBSCRIPTION_TRANSFER_NOT_FOUND: 'لم يعد طلب تحويل الاشتراك متاحًا.',
    SUBSCRIPTION_PAYMENT_INPUT_INVALID:
      'ملف الإيصال غير صالح. ارفع PDF أو JPG أو PNG بحجم لا يتجاوز 4 ميغابايت.',
    PAYMENT_RECEIPT_INVALID:
      'ملف الإيصال غير صالح. ارفع PDF أو JPG أو PNG بحجم لا يتجاوز 4 ميغابايت.',
    SUBSCRIPTION_TRANSFER_AMOUNT_UNAVAILABLE:
      'لا يوجد مبلغ شهري موثوق لهذا الاشتراك؛ راجع طلب الباقة أو دورة الاشتراك مع الإدارة.',
    SUBSCRIPTION_PAYMENT_SETTINGS_CONFLICT: 'تغيّرت إعدادات التحويل. أعد تحميلها قبل الحفظ.',
    CLINIC_FINANCE_AUDIT_CAPACITY:
      'بلغ سجل التدقيق الحد المسموح. يلزم مراجعة تشغيلية قبل المتابعة.',
    COMMUNICATION_RETENTION_POLICY_REQUIRED:
      'حدد سياسة الاحتفاظ قبل قبول أحداث التواصل أو تسجيلها.',
    COMMUNICATION_RETENTION_POLICY_INVALID:
      'قيمة مدة الاحتفاظ لا يمكن تمثيلها بأمان. تحقق من القيمة.',
    COMMUNICATION_SYNTHETIC_INPUT_REQUIRED:
      'تقبل المحاكاة مراجع اصطناعية فقط ولا ترسل أي رسالة أو مكالمة.',
    COMMUNICATION_PROVIDER_UNAVAILABLE:
      'موفرو التواصل الحي غير معتمدين أو غير مهيئين لهذه المساحة.',
    CLINIC_WEBSITE_INPUT_INVALID: 'تحقق من محتوى الموقع أو رقم الإصدار.',
    CLINIC_WEBSITE_VERSION_CONFLICT: 'تغيّر الموقع منذ فتحه. حدّث النسخة قبل الحفظ.',
    CLINIC_WEBSITE_SLUG_CONFLICT: 'هذا الرابط التجريبي مستخدم لموقع منشور آخر.',
    CLINIC_WEBSITE_VERSION_NOT_FOUND: 'إصدار الموقع المطلوب غير متاح.',
    CLINIC_WEBSITE_NOT_PUBLISHED: 'لا يوجد موقع منشور بهذا الرابط.',
    CLINICAL_WORK_INPUT_INVALID: 'راجع بيانات الطلب الطبي أو الموافقة.',
    CLINICAL_WORK_NOT_FOUND: 'لم يعد هذا الطلب متاحًا.',
    CLINICAL_WORK_STATE_CONFLICT: 'تغيّرت حالة الطلب. حدّث البيانات قبل المتابعة.',
    CLINICAL_WORK_SCOPE_FORBIDDEN: 'هذا الطلب خارج نطاق المنشأة أو الفرع المعيّن.',
  };

  class ApiError extends Error {
    constructor(status, code, message, rule) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.rule = rule;
    }
  }

  function responseError(response, payload) {
    const details = payload && typeof payload === 'object' ? payload.error || payload : {};
    const code = typeof details.code === 'string' ? details.code : 'REQUEST_FAILED';
    const message =
      safeMessages[code] ||
      (response.status === 401
        ? 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.'
        : response.status === 403
          ? 'ليس لديك صلاحية لتنفيذ هذا الإجراء.'
          : response.status === 404
            ? 'لم يعد هذا السجل متاحًا.'
            : response.status === 503
              ? 'الخدمة غير متاحة مؤقتًا. حاول لاحقًا.'
              : 'تعذّر إكمال الطلب. حاول مرة أخرى.');
    return new ApiError(
      response.status,
      code,
      message,
      typeof details.rule === 'string' ? details.rule : undefined,
    );
  }

  async function readPayload(response) {
    if (response.status === 204) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  async function rawRequest(path, options, token) {
    const headers = new Headers(options.headers || {});
    let body = options.body;
    const isFormData = typeof root.FormData === 'function' && body instanceof root.FormData;
    if (body !== undefined && body !== null && typeof body !== 'string' && !isFormData) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }
    if (token) headers.set('Authorization', `Bearer ${token}`);

    return root.fetch(`${API_ROOT}${path}`, {
      ...options,
      body,
      headers,
      credentials: 'include',
    });
  }

  function refreshAccessToken() {
    if (!pendingRefresh) {
      pendingRefresh = rotateAccessToken().finally(() => {
        pendingRefresh = null;
      });
    }
    return pendingRefresh;
  }

  async function rotateAccessToken() {
    const response = await rawRequest(
      `${AUTH_ROOT.slice(API_ROOT.length)}/refresh`,
      {
        method: 'POST',
      },
      null,
    );
    const payload = await readPayload(response);
    if (response.status >= 500) {
      throw new ApiError(
        response.status,
        'AUTH_DEPENDENCY_UNAVAILABLE',
        'خدمة الجلسات غير متاحة مؤقتًا؛ أعد المحاولة دون فقد النموذج.',
      );
    }
    if (!response.ok || !payload || typeof payload.accessToken !== 'string') {
      accessToken = null;
      clearSharedAccessToken();
      return false;
    }
    accessToken = payload.accessToken;
    api.lastLoginMeta = payload || null;
    await shareAccessToken(accessToken);
    return true;
  }

  async function request(path, options = {}, refreshOnUnauthorized = true) {
    const method = String(options.method || 'GET').toUpperCase();
    if (
      cachedSessionTenantsValue?.items?.some((workspace) => workspace.platformAdminAccess) &&
      method !== 'GET' &&
      method !== 'HEAD' &&
      method !== 'OPTIONS' &&
      isTenantClinicalWrite(path)
    ) {
      const supplied = new Headers(options.headers || {}).get('x-clinical-access-reason');
      const reason =
        supplied ||
        (typeof root.prompt === 'function'
          ? root.prompt('اكتب سبب الإجراء السريري لمسؤول المنصة:')
          : '');
      if (!reason || !reason.trim()) {
        throw new ApiError(
          400,
          'CLINICAL_ACCESS_REASON_REQUIRED',
          'أُلغي الإجراء لعدم إدخال سبب الوصول السريري.',
        );
      }
      const headers = new Headers(options.headers || {});
      headers.set('x-clinical-access-reason', reason.trim().slice(0, 500));
      options = { ...options, headers };
    }
    let response = await rawRequest(path, options, accessToken);

    if (
      response.status === 401 &&
      refreshOnUnauthorized &&
      path !== '/auth/login' &&
      path !== '/auth/refresh'
    ) {
      const refreshed = await refreshAccessToken();
      if (refreshed) response = await rawRequest(path, options, accessToken);
      else {
        accessToken = null;
        clearSharedAccessToken();
      }
    }

    const payload = await readPayload(response);
    if(response.status===403 && payload?.error?.code==='AUTH_MFA_FRESH' && !options.factorRetried){
      const code=await (await import('/account/factor.js')).freshCode();
      await request('/auth/step-up',{method:'POST',body:{code}},false);
      return request(path,{...options,factorRetried:true},refreshOnUnauthorized);
    }
    if(!response.ok && /^(AUTH_MFA_|AUTH_VERIFY_EMAIL|PATIENT_OTP_UNAVAILABLE|CUSTOMER_EMAIL_)/.test(payload?.error?.code)) throw new ApiError(response.status,payload.error.code,payload.error.message);
    if (!response.ok) throw responseError(response, payload);
    return payload;
  }

  function isTenantClinicalWrite(path) {
    const segments = String(path || '')
      .split('?')[0]
      .split('/')
      .filter(Boolean);
    if (segments[0] !== 'tenants' || segments.length < 3) return false;
    return [
      'patients',
      'appointments',
      'encounters',
      'treatment-plans',
      'prescriptions',
      'labs',
      'imaging',
      'finance',
      'clinic-operations',
      'insurance',
      'health-os',
    ].includes(segments[2]);
  }

  async function requestBlob(path) {
    let response = await rawRequest(path, {}, accessToken);
    if (response.status === 401) {
      if (await refreshAccessToken()) {
        response = await rawRequest(path, {}, accessToken);
      } else {
        accessToken = null;
        clearSharedAccessToken();
      }
    }
    if (!response.ok) throw responseError(response, await readPayload(response));
    return response.blob();
  }

  async function downloadAttachment(path, fileName) {
    const blob = await requestBlob(path);
    const url = root.URL.createObjectURL(blob);
    const anchor = root.document.createElement('a');
    anchor.href = url;
    anchor.download = fileName || 'receipt';
    anchor.click();
    root.setTimeout(() => root.URL.revokeObjectURL(url), 1000);
  }

  async function mutationRequest(path, options) {
    const fingerprint = JSON.stringify(options.body ?? null);
    const previous = pendingMutationKeys.get(path);
    if (previous?.uncertain && previous.fingerprint !== fingerprint) {
      const code = path.includes('/finance/')
        ? 'CLINIC_INVOICE_IDEMPOTENCY_CONFLICT'
        : 'ENCOUNTER_IDEMPOTENCY_REVIEW_REQUIRED';
      throw new ApiError(409, code, safeMessages[code]);
    }
    const key = previous?.fingerprint === fingerprint ? previous.key : createIdempotencyKey();
    const pending = { fingerprint, key, uncertain: previous?.uncertain || false };
    pendingMutationKeys.set(path, pending);
    try {
      const result = await request(path, {
        ...options,
        headers: { ...(options.headers || {}), 'Idempotency-Key': key },
      });
      pendingMutationKeys.delete(path);
      return result;
    } catch (error) {
      if (error && typeof error === 'object') {
        pending.uncertain =
          error.status >= 500 ||
          error.code === 'ENCOUNTER_IDEMPOTENCY_REVIEW_REQUIRED' ||
          error.code === 'ENCOUNTER_IDEMPOTENCY_IN_PROGRESS';
      }
      if (error && typeof error === 'object') {
        error.idempotencyKey = key;
        error.idempotencyRoute = mutationRoute(path);
      }
      throw error;
    }
  }

  function mutationRoute(path) {
    const routes = [
      ['/clinical', 'clinical_updated'],
      ['/diagnoses', 'diagnoses_updated'],
      ['/services', 'service_records_updated'],
      ['/amendments/finalize', 'amendment_finalized'],
      ['/amendments', 'amendment_opened'],
      ['/complete', 'completed'],
      ['/cancel', 'cancelled'],
    ];
    if (/\/amendments\/[^/]+$/u.test(path)) return 'amendment_updated';
    if (/\/amendments\/[^/]+\/finalize$/u.test(path)) return 'amendment_finalized';
    return routes.find(([suffix]) => path.endsWith(suffix))?.[1] || '';
  }

  function createIdempotencyKey() {
    return root.crypto?.randomUUID
      ? root.crypto.randomUUID()
      : `enc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function tenantPath(tenantId, suffix) {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new TypeError('A selected tenant workspace is required.');
    }
    return `/tenants/${encodeURIComponent(tenantId)}${suffix}`;
  }

  function platformTenantPath(tenantId, suffix = '') {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new TypeError('A platform tenant identifier is required.');
    }
    return `/platform/tenants/${encodeURIComponent(tenantId)}${suffix}`;
  }

  function patientPortalPath(tenantId, suffix = '') {
    if (typeof tenantId !== 'string' || !tenantId.trim()) {
      throw new TypeError('A clinic workspace is required.');
    }
    return `/patient-portal/tenants/${encodeURIComponent(tenantId)}${suffix}`;
  }

  function withQuery(path, values) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(values || {})) {
      if (value !== undefined && value !== null && value !== '') {
        query.set(key, String(value));
      }
    }
    const encoded = query.toString();
    return encoded ? `${path}?${encoded}` : path;
  }

  function listOptions(options) {
    return { limit: 50, offset: 0, ...options };
  }

  const api = {
    ApiError,

    async restoreSession() {
      if (accessToken) return true;
      if (pendingRestore) return pendingRestore;
      pendingRestore = (async () => {
        const sharedToken = await restoreSharedAccessToken();
        if (sharedToken) {
          accessToken = sharedToken;
          return true;
        }
        accessToken = null;
        return refreshAccessToken();
      })();
      try {
        return await pendingRestore;
      } finally {
        pendingRestore = null;
      }
    },

    async login(email, password) {
      cachedSessionTenantsValue = null;
      cachedSessionTenantsAt = 0;
      const post=(path,body)=>request(path,{method:'POST',body},false);
      const payload=await post('/auth/login',{email,password}).catch(async error=>{
        if(!['AUTH_MFA_SETUP','AUTH_MFA_REQUIRED','AUTH_MFA_OPERATOR'].includes(error.code)) throw error;
        return (await import('/account/factor.js')).completeLogin(error,email,password,post);
      });
      accessToken = payload.accessToken;
      api.lastLoginMeta = payload || null;
      await shareAccessToken(accessToken);
      return true;
    },
    lastLoginMeta: null,

    getCurrentPlatformPermissions() {
      return request('/auth/permissions');
    },

    async logout() {
      cachedSessionTenantsValue = null;
      cachedSessionTenantsAt = 0;
      try {
        if (accessToken) await request('/auth/logout', { method: 'POST' });
      } finally {
        accessToken = null;
        await clearSharedAccessToken();
      }
    },

    changePassword(currentPassword, newPassword) {
      return request('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
    },

    clearSession() {
      cachedSessionTenantsValue = null;
      cachedSessionTenantsAt = 0;
      accessToken = null;
      api.lastLoginMeta = null;
      return clearSharedAccessToken().then(() => undefined);
    },

    addTeamMember(tenantId, input) {
      return request(`/tenants/${encodeURIComponent(tenantId)}/team-members`, { method: 'POST', body: input });
    },

    listWorkspaces() {
      if (cachedSessionTenantsValue && Date.now() - cachedSessionTenantsAt < 1500) {
        return Promise.resolve(cachedSessionTenantsValue);
      }
      if (pendingSessionTenants) return pendingSessionTenants;
      pendingSessionTenants = request('/session/tenants')
        .then((result) => {
          cachedSessionTenantsValue = result;
          cachedSessionTenantsAt = Date.now();
          return result;
        })
        .finally(() => {
          pendingSessionTenants = null;
        });
      return pendingSessionTenants;
    },

    getClinicWebsite(tenantId) {
      return request(tenantPath(tenantId, '/clinic-website'));
    },

    getClinicWebsiteCatalog(tenantId) {
      return request(tenantPath(tenantId, '/clinic-website/catalog'));
    },

    saveClinicWebsiteDraft(tenantId, input) {
      return request(tenantPath(tenantId, '/clinic-website/draft'), {
        method: 'POST',
        body: input,
      });
    },

    publishClinicWebsite(tenantId, expectedVersion) {
      return request(tenantPath(tenantId, '/clinic-website/publish'), {
        method: 'POST',
        body: { expectedVersion },
      });
    },

    listClinicWebsiteVersions(tenantId) {
      return request(tenantPath(tenantId, '/clinic-website/versions'));
    },

    listClinicWebsiteBookingRequests(tenantId) {
      return request(tenantPath(tenantId, '/clinic-website/booking-requests'));
    },

    updateClinicWebsiteBookingRequest(tenantId, requestId, status) {
      return request(
        tenantPath(
          tenantId,
          `/clinic-website/booking-requests/${encodeURIComponent(requestId)}/status`,
        ),
        { method: 'POST', body: { status } },
      );
    },

    restoreClinicWebsiteVersion(tenantId, version, expectedVersion) {
      return request(
        tenantPath(tenantId, `/clinic-website/versions/${encodeURIComponent(version)}/restore`),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    previewWebsiteMigration(tenantId, url, ownerConsentConfirmed) {
      return request(tenantPath(tenantId, '/migration/website-preview'), {
        method: 'POST',
        body: { url, ownerConsentConfirmed },
      });
    },

    previewPatientMigration(tenantId, format, rawText, ownerConsentConfirmed) {
      return request(tenantPath(tenantId, '/migration/patients/preview'), {
        method: 'POST',
        body: { format, rawText, ownerConsentConfirmed },
      });
    },

    commitPatientMigration(tenantId, rows, ownerConsentConfirmed) {
      return request(tenantPath(tenantId, '/migration/patients/commit'), {
        method: 'POST',
        body: { rows, ownerConsentConfirmed },
      });
    },

    dryRunAiAgent(tenantId, agentId, prompt) {
      return request(tenantPath(tenantId, `/ai/agents/${encodeURIComponent(agentId)}/dry-run`), {
        method: 'POST',
        body: { prompt },
      });
    },

    getVoiceReceptionistConfig(tenantId) {
      return request(tenantPath(tenantId, '/communications/voice-config'));
    },

    saveVoiceReceptionistConfig(tenantId, input) {
      return request(tenantPath(tenantId, '/communications/voice-config'), {
        method: 'PUT',
        body: input,
      });
    },

    simulateVoiceCall(tenantId, input) {
      return request(tenantPath(tenantId, '/communications/voice-simulate'), {
        method: 'POST',
        body: input,
      });
    },

    listPlatformTenants(options = {}) {
      return request(withQuery('/platform/tenants', listOptions(options)));
    },

    listPlatformAdminUsers(options = {}) {
      return request(
        withQuery('/platform/admin/users', {
          page: 1,
          pageSize: 25,
          ...options,
        }),
      );
    },

    listPlatformAdminRoles() {
      return request('/platform/admin/roles');
    },

    invitePlatformAdminUser(input) {
      return request('/platform/admin/users/invitations', { method: 'POST', body: input });
    },

    reissuePlatformAdminInvitation(userId) {
      return request(`/platform/admin/users/${encodeURIComponent(userId)}/invitations`, {
        method: 'POST',
      });
    },

    replacePlatformAdminUserRoles(userId, roleCodes) {
      return request(`/platform/admin/users/${encodeURIComponent(userId)}/roles`, {
        method: 'PATCH',
        body: { roleCodes },
      });
    },

    changePlatformAdminUserStatus(userId, status) {
      if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
        throw new TypeError('A valid platform account status is required.');
      }
      return request(
        `/platform/admin/users/${encodeURIComponent(userId)}/${status === 'ACTIVE' ? 'enable' : 'disable'}`,
        {
          method: 'POST',
        },
      );
    },

    acceptPlatformAdminInvitation(token, password) {
      return request('/platform/admin/invitations/accept', {
        method: 'POST',
        body: { token, password },
      });
    },

    createPlatformTenant(input) {
      return request('/platform/tenants', { method: 'POST', body: input });
    },

    changePlatformTenantStatus(tenantId, status) {
      if (!['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(status)) {
        throw new TypeError('A valid tenant lifecycle status is required.');
      }
      return request(platformTenantPath(tenantId, '/status'), {
        method: 'PATCH',
        body: { status },
      });
    },

    getPlatformTenantStorage(tenantId) {
      return request(platformTenantPath(tenantId, '/storage'));
    },

    provisionPlatformTenantStorage(tenantId) {
      return request(platformTenantPath(tenantId, '/storage'), { method: 'POST' });
    },

    getPlatformCustomerCatalog() {
      return request('/platform/customer-catalog');
    },

    savePlatformCustomerCatalog(input) {
      return request('/platform/customer-catalog', { method: 'PUT', body: input });
    },

    publishPlatformCustomerCatalog(input) {
      return request('/platform/customer-catalog/publish', { method: 'POST', body: input });
    },

    listPlatformTenantMemberships(tenantId, options = {}) {
      return request(withQuery(platformTenantPath(tenantId, '/memberships'), listOptions(options)));
    },

    bootstrapPlatformTenantOwner(tenantId, platformUserId) {
      return request(platformTenantPath(tenantId, '/roles/bootstrap'), {
        method: 'POST',
        body: { platformUserId },
      });
    },

    invitePlatformTenantMembership(tenantId, platformUserIdOrEmail) {
      const account = String(platformUserIdOrEmail || '').trim();
      const body = account.includes('@')
        ? { platformUserEmail: account }
        : { platformUserId: account };
      return request(platformTenantPath(tenantId, '/memberships'), {
        method: 'POST',
        body,
      });
    },

    changePlatformTenantMembershipStatus(tenantId, membershipId, action) {
      if (!['activate', 'suspend', 'remove'].includes(action)) {
        throw new TypeError('A valid membership lifecycle action is required.');
      }
      return request(
        platformTenantPath(tenantId, `/memberships/${encodeURIComponent(membershipId)}/${action}`),
        { method: 'POST' },
      );
    },

    listPlatformPlans(options = {}) {
      return request(withQuery('/platform/plans', listOptions(options)));
    },
    createPlatformPlan(input) {
      return request('/platform/plans', { method: 'POST', body: input });
    },
    updatePlatformPlan(planId, input) {
      return request(`/platform/plans/${encodeURIComponent(planId)}`, {
        method: 'PATCH',
        body: input,
      });
    },
    changePlatformPlanStatus(planId, status) {
      if (!['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(status)) {
        throw new TypeError('A valid plan lifecycle status is required.');
      }
      return request(`/platform/plans/${encodeURIComponent(planId)}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    listPlatformFeatures(options = {}) {
      return request(withQuery('/platform/features', listOptions(options)));
    },
    createPlatformFeature(input) {
      return request('/platform/features', { method: 'POST', body: input });
    },
    updatePlatformFeature(featureId, input) {
      return request(`/platform/features/${encodeURIComponent(featureId)}`, {
        method: 'PATCH',
        body: input,
      });
    },
    changePlatformFeatureStatus(featureId, status) {
      if (!['ACTIVE', 'INACTIVE'].includes(status)) {
        throw new TypeError('A valid feature lifecycle status is required.');
      }
      return request(`/platform/features/${encodeURIComponent(featureId)}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    listPlanFeatures(planId) {
      return request(`/platform/plans/${encodeURIComponent(planId)}/features`);
    },
    attachPlanFeature(planId, featureId) {
      return request(`/platform/plans/${encodeURIComponent(planId)}/features`, {
        method: 'POST',
        body: { featureId },
      });
    },
    updatePlanFeature(planId, featureId, input) {
      return request(
        `/platform/plans/${encodeURIComponent(planId)}/features/${encodeURIComponent(featureId)}`,
        { method: 'PATCH', body: input },
      );
    },
    detachPlanFeature(planId, featureId) {
      return request(
        `/platform/plans/${encodeURIComponent(planId)}/features/${encodeURIComponent(featureId)}`,
        { method: 'DELETE' },
      );
    },
    listPlatformSubscriptions(options = {}) {
      return request(withQuery('/platform/subscriptions', listOptions(options)));
    },
    createPlatformSubscription(input) {
      return request('/platform/subscriptions', { method: 'POST', body: input });
    },
    changePlatformSubscriptionStatus(subscriptionId, action) {
      if (!['activate', 'suspend', 'cancel', 'expire'].includes(action)) {
        throw new TypeError('A valid subscription lifecycle action is required.');
      }
      return request(`/platform/subscriptions/${encodeURIComponent(subscriptionId)}/${action}`, {
        method: 'POST',
      });
    },
    getPlatformSubscriptionPaymentSettings() {
      return request('/platform/subscriptions/bank-transfer-settings');
    },
    getPlatformWhatsAppBaileysStatus() {
      return request('/platform/whatsapp-baileys/status');
    },
    togglePlatformWhatsAppBaileys(enabled) {
      return request('/platform/whatsapp-baileys/toggle', {
        method: 'PUT',
        body: { enabled: Boolean(enabled) },
      });
    },
    reconnectPlatformWhatsAppBaileys() {
      return request('/platform/whatsapp-baileys/reconnect', { method: 'POST' });
    },
    logoutPlatformWhatsAppBaileys() {
      return request('/platform/whatsapp-baileys/logout', { method: 'POST' });
    },
    updatePlatformSubscriptionPaymentSettings(input) {
      return request('/platform/subscriptions/bank-transfer-settings', {
        method: 'PUT',
        body: input,
      });
    },
    listPlatformSubscriptionTransfers(options = {}) {
      return request(withQuery('/platform/subscriptions/transfers', options));
    },
    submitPlatformSubscriptionTransfer(subscriptionId, file, details = {}) {
      const form = new root.FormData();
      form.append('receipt', file);
      if (details.amountMinor) form.append('amountMinor', details.amountMinor);
      if (details.currencyCode) form.append('currencyCode', details.currencyCode);
      return request(`/platform/subscriptions/${encodeURIComponent(subscriptionId)}/transfers`, {
        method: 'POST',
        headers: { 'Idempotency-Key': createIdempotencyKey() },
        body: form,
      });
    },
    reviewPlatformSubscriptionTransfer(transferId, action, expectedVersion, reason) {
      if (!['approve', 'reject'].includes(action)) {
        throw new TypeError('A valid transfer review action is required.');
      }
      return request(
        `/platform/subscriptions/transfers/${encodeURIComponent(transferId)}/${action}`,
        { method: 'POST', body: { expectedVersion, reason } },
      );
    },
    downloadPlatformSubscriptionTransferReceipt(transferId) {
      return downloadAttachment(
        `/platform/subscriptions/transfers/${encodeURIComponent(transferId)}/receipt`,
        'subscription-transfer-receipt',
      );
    },
    getTenantSubscriptionPortal(tenantId) {
      return request(tenantPath(tenantId, '/subscription-portal'));
    },
    submitTenantSubscriptionTransfer(tenantId, file, idempotencyKey = createIdempotencyKey()) {
      const form = new root.FormData();
      form.append('receipt', file);
      return request(tenantPath(tenantId, '/subscription-portal/transfers'), {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: form,
      });
    },

    getClinicFinanceSettings(tenantId) {
      return request(tenantPath(tenantId, '/finance/settings'));
    },

    updateClinicFinanceSettings(tenantId, input) {
      return request(tenantPath(tenantId, '/finance/settings'), {
        method: 'PUT',
        body: input,
      });
    },
    getClinicPaymentSettings(tenantId) {
      return request(tenantPath(tenantId, '/finance/payment-settings'));
    },
    updateClinicPaymentSettings(tenantId, input) {
      return request(tenantPath(tenantId, '/finance/payment-settings'), {
        method: 'PUT',
        body: input,
      });
    },

    listClinicInvoices(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/finance/invoices'), options));
    },

    listClinicServicePrices(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/finance/service-prices'), options));
    },
    listClinicFinanceServices(tenantId) {
      return request(tenantPath(tenantId, '/finance/service-catalog'));
    },
    setClinicServicePrice(tenantId, serviceId, input) {
      return request(
        tenantPath(tenantId, `/finance/service-prices/${encodeURIComponent(serviceId)}`),
        { method: 'PUT', body: input },
      );
    },
    listClinicExpenses(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/finance/expenses'), options));
    },
    createClinicExpense(tenantId, input) {
      return request(tenantPath(tenantId, '/finance/expenses'), { method: 'POST', body: input });
    },
    updateClinicExpense(tenantId, expenseId, input) {
      return request(tenantPath(tenantId, `/finance/expenses/${encodeURIComponent(expenseId)}`), {
        method: 'PATCH',
        body: input,
      });
    },
    reviewClinicExpense(tenantId, expenseId, input) {
      return request(
        tenantPath(tenantId, `/finance/expenses/${encodeURIComponent(expenseId)}/review`),
        { method: 'POST', body: input },
      );
    },
    getClinicInvoice(tenantId, invoiceId) {
      return request(tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}`));
    },
    listClinicInvoiceTransfers(tenantId, invoiceId) {
      return request(
        tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}/transfers`),
      );
    },
    recordClinicInvoiceManualPayment(tenantId, invoiceId, input) {
      return request(
        tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}/manual-payments`),
        { method: 'POST', body: input },
      );
    },
    submitClinicInvoiceTransfer(tenantId, invoiceId, file) {
      const form = new root.FormData();
      form.append('receipt', file);
      return request(
        tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}/transfers`),
        {
          method: 'POST',
          headers: { 'Idempotency-Key': createIdempotencyKey() },
          body: form,
        },
      );
    },
    startPatientPortalClaim(tenantId, operationId, consentAccepted) {
      return request(patientPortalPath(tenantId, '/claim'), {
        method: 'POST',
        body: { operationId, consentAccepted },
      });
    },
    verifyPatientPortalClaim(tenantId, challengeId, code) {
      return request(patientPortalPath(tenantId, '/claim/verify'), {
        method: 'POST',
        body: { challengeId, code },
      });
    },
    askPatientPortalAssistant(tenantId, prompt, consentAccepted) {
      return request(patientPortalPath(tenantId, '/assistant'), {
        method: 'POST',
        body: { prompt, consentAccepted },
      });
    },
    listPatientPortalInvoices(tenantId) {
      return request(patientPortalPath(tenantId, '/invoices'));
    },
    getPatientPortalInvoice(tenantId, invoiceId) {
      return request(patientPortalPath(tenantId, `/invoices/${encodeURIComponent(invoiceId)}`));
    },
    submitPatientPortalInvoiceTransfer(tenantId, invoiceId, file) {
      const form = new root.FormData();
      form.append('receipt', file);
      return request(
        patientPortalPath(tenantId, `/invoices/${encodeURIComponent(invoiceId)}/transfers`),
        {
          method: 'POST',
          headers: { 'Idempotency-Key': createIdempotencyKey() },
          body: form,
        },
      );
    },
    reviewClinicInvoiceTransfer(tenantId, transferId, action, expectedVersion, reason) {
      if (!['approve', 'reject'].includes(action)) {
        throw new TypeError('A valid transfer review action is required.');
      }
      return request(
        tenantPath(tenantId, `/finance/transfers/${encodeURIComponent(transferId)}/${action}`),
        { method: 'POST', body: { expectedVersion, reason } },
      );
    },
    downloadClinicInvoiceTransferReceipt(tenantId, transferId) {
      return downloadAttachment(
        tenantPath(tenantId, `/finance/transfers/${encodeURIComponent(transferId)}/receipt`),
        'invoice-transfer-receipt',
      );
    },

    createClinicInvoice(tenantId, input) {
      return mutationRequest(tenantPath(tenantId, '/finance/invoices'), {
        method: 'POST',
        body: input,
      });
    },

    listClinicInvoiceEncounters(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/finance/eligible-encounters'), listOptions(options)),
      );
    },

    updateClinicInvoice(tenantId, invoiceId, input) {
      return request(tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    reviewClinicInvoice(tenantId, invoiceId, expectedVersion) {
      return request(
        tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}/review`),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    returnClinicInvoiceToDraft(tenantId, invoiceId, expectedVersion, reason) {
      return request(
        tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}/return-to-draft`),
        { method: 'POST', body: { expectedVersion, reason } },
      );
    },

    issueClinicInvoice(tenantId, invoiceId, expectedVersion) {
      return request(
        tenantPath(tenantId, `/finance/invoices/${encodeURIComponent(invoiceId)}/issue`),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    listAppointments(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/appointments'), listOptions(options)));
    },

    listReceptionQueue(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/appointments/reception/queue'), {
          limit: 100,
          offset: 0,
          ...options,
        }),
      );
    },

    listOperationalResources(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/operational-resources'), options));
    },

    getAppointmentTimeZones(tenantId, facilityIds) {
      return request(
        withQuery(tenantPath(tenantId, '/appointments/effective-time-zones'), {
          facilityIds: [...new Set(facilityIds || [])].join(','),
        }),
      );
    },

    getAppointment(tenantId, appointmentId) {
      return request(tenantPath(tenantId, `/appointments/${encodeURIComponent(appointmentId)}`));
    },

    createEncounterFromAppointment(tenantId, input, idempotencyKey) {
      return request(tenantPath(tenantId, '/encounters/from-appointment'), {
        method: 'POST',
        body: input,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      });
    },

    createDirectEncounter(tenantId, input, idempotencyKey) {
      return request(tenantPath(tenantId, '/encounters/direct'), {
        method: 'POST',
        body: input,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      });
    },

    listPrescriptions(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/clinical-work/prescriptions'), listOptions(options)),
      );
    },

    createPrescription(tenantId, input) {
      return request(tenantPath(tenantId, '/clinical-work/prescriptions'), {
        method: 'POST',
        body: input,
      });
    },

    signPrescription(tenantId, prescriptionId) {
      return request(
        tenantPath(
          tenantId,
          `/clinical-work/prescriptions/${encodeURIComponent(prescriptionId)}/sign`,
        ),
        { method: 'POST' },
      );
    },

    dispensePrescription(tenantId, prescriptionId) {
      return request(
        tenantPath(
          tenantId,
          `/clinical-work/prescriptions/${encodeURIComponent(prescriptionId)}/dispense`,
        ),
        { method: 'POST' },
      );
    },

    cancelPrescription(tenantId, prescriptionId, reason) {
      return request(
        tenantPath(
          tenantId,
          `/clinical-work/prescriptions/${encodeURIComponent(prescriptionId)}/cancel`,
        ),
        { method: 'POST', body: { reason } },
      );
    },

    listLabOrders(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/clinical-work/laboratory'), listOptions(options)),
      );
    },

    createLabOrder(tenantId, input) {
      return request(tenantPath(tenantId, '/clinical-work/laboratory'), {
        method: 'POST',
        body: input,
      });
    },

    getLabResult(tenantId, orderId) {
      return request(
        tenantPath(tenantId, `/clinical-work/laboratory/${encodeURIComponent(orderId)}/results`),
      );
    },

    recordLabResult(tenantId, orderId, input) {
      return request(
        tenantPath(tenantId, `/clinical-work/laboratory/${encodeURIComponent(orderId)}/results`),
        { method: 'POST', body: input },
      );
    },

    listImagingOrders(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/clinical-work/imaging'), listOptions(options)),
      );
    },

    createImagingOrder(tenantId, input) {
      return request(tenantPath(tenantId, '/clinical-work/imaging'), {
        method: 'POST',
        body: input,
      });
    },

    getImagingReport(tenantId, orderId) {
      return request(
        tenantPath(tenantId, `/clinical-work/imaging/${encodeURIComponent(orderId)}/report`),
      );
    },

    recordImagingReport(tenantId, orderId, input) {
      return request(
        tenantPath(tenantId, `/clinical-work/imaging/${encodeURIComponent(orderId)}/report`),
        { method: 'POST', body: input },
      );
    },

    listInsuranceRequests(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/clinical-work/insurance'), listOptions(options)),
      );
    },

    listEligibleInsuranceEncounters(tenantId, options = {}) {
      return request(
        withQuery(
          tenantPath(tenantId, '/clinical-work/insurance/eligible-encounters'),
          listOptions(options),
        ),
      );
    },

    createInsuranceRequest(tenantId, input) {
      return request(tenantPath(tenantId, '/clinical-work/insurance'), {
        method: 'POST',
        body: input,
      });
    },

    submitInsuranceRequest(tenantId, orderId) {
      return request(
        tenantPath(tenantId, `/clinical-work/insurance/${encodeURIComponent(orderId)}/submit`),
        { method: 'POST' },
      );
    },

    reviewInsuranceRequest(tenantId, orderId, input) {
      return request(
        tenantPath(tenantId, `/clinical-work/insurance/${encodeURIComponent(orderId)}/review`),
        { method: 'POST', body: input },
      );
    },

    cancelInsuranceRequest(tenantId, orderId, reason) {
      return request(
        tenantPath(tenantId, `/clinical-work/insurance/${encodeURIComponent(orderId)}/cancel`),
        { method: 'POST', body: { reason } },
      );
    },

    listEncounters(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/encounters'), options));
    },

    listPatientEncounterHistory(tenantId, patientId, options = {}) {
      return request(
        withQuery(
          tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}/encounters`),
          options,
        ),
      );
    },

    listPatientClinicalOrders(tenantId, patientId, options = {}) {
      return request(
        withQuery(
          tenantPath(tenantId, `/clinical-work/patients/${encodeURIComponent(patientId)}/orders`),
          options,
        ),
      );
    },

    listTreatmentPlans(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/clinical-work/treatment-plans'), options));
    },

    listPatientTreatmentPlans(tenantId, patientId, options = {}) {
      return request(
        withQuery(
          tenantPath(
            tenantId,
            `/clinical-work/treatment-plans/patients/${encodeURIComponent(patientId)}`,
          ),
          options,
        ),
      );
    },

    createTreatmentPlan(tenantId, input) {
      return request(tenantPath(tenantId, '/clinical-work/treatment-plans'), {
        method: 'POST',
        body: input,
      });
    },

    updateTreatmentPlanPhase(tenantId, planId, phaseId, input) {
      return request(
        tenantPath(
          tenantId,
          `/clinical-work/treatment-plans/${encodeURIComponent(planId)}/phases/${encodeURIComponent(phaseId)}`,
        ),
        { method: 'PUT', body: input },
      );
    },

    transitionTreatmentPlanPhase(tenantId, planId, phaseId, input) {
      return request(
        tenantPath(
          tenantId,
          `/clinical-work/treatment-plans/${encodeURIComponent(planId)}/phases/${encodeURIComponent(phaseId)}/transition`,
        ),
        { method: 'POST', body: input },
      );
    },

    cancelTreatmentPlan(tenantId, planId, input) {
      return request(
        tenantPath(tenantId, `/clinical-work/treatment-plans/${encodeURIComponent(planId)}/cancel`),
        { method: 'POST', body: input },
      );
    },

    getEncounter(tenantId, encounterId) {
      return request(tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}`));
    },

    getEncounterMutationStatus(tenantId, encounterId, route, idempotencyKey) {
      return request(
        tenantPath(
          tenantId,
          `/encounters/${encodeURIComponent(encounterId)}/mutation-status/${encodeURIComponent(route)}`,
        ),
        { headers: { 'Idempotency-Key': idempotencyKey } },
      ).then((result) => {
        for (const [path, pending] of pendingMutationKeys) {
          if (pending.key !== idempotencyKey) continue;
          if (result.status === 'RETRY_SAFE') pending.uncertain = false;
          if (result.status === 'APPLIED') pendingMutationKeys.delete(path);
        }
        return result;
      });
    },

    updateEncounterClinical(tenantId, encounterId, input) {
      return mutationRequest(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/clinical`),
        { method: 'PATCH', body: input },
      );
    },

    replaceEncounterDiagnoses(tenantId, encounterId, input) {
      return mutationRequest(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/diagnoses`),
        { method: 'PUT', body: input },
      );
    },

    replaceEncounterServiceRecords(tenantId, encounterId, input) {
      return mutationRequest(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/services`),
        { method: 'PUT', body: input },
      );
    },

    createEncounterAmendment(tenantId, encounterId, input) {
      return mutationRequest(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/amendments`),
        { method: 'POST', body: input },
      );
    },

    updateEncounterAmendment(tenantId, encounterId, amendmentId, input) {
      return mutationRequest(
        tenantPath(
          tenantId,
          `/encounters/${encodeURIComponent(encounterId)}/amendments/${encodeURIComponent(amendmentId)}`,
        ),
        { method: 'PATCH', body: input },
      );
    },

    finalizeEncounterAmendment(tenantId, encounterId, amendmentId, expectedVersion) {
      return mutationRequest(
        tenantPath(
          tenantId,
          `/encounters/${encodeURIComponent(encounterId)}/amendments/${encodeURIComponent(amendmentId)}/finalize`,
        ),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    completeEncounter(tenantId, encounterId, expectedVersion) {
      return mutationRequest(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/complete`),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    cancelEncounter(tenantId, encounterId, expectedVersion, reason) {
      return mutationRequest(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/cancel`),
        {
          method: 'POST',
          body: { expectedVersion, ...(reason ? { reason } : {}) },
        },
      );
    },

    getEncounterHistory(tenantId, encounterId) {
      return request(
        tenantPath(tenantId, `/encounters/${encodeURIComponent(encounterId)}/history`),
      );
    },

    getEncounterTimeZones(tenantId, facilityIds) {
      return request(
        withQuery(tenantPath(tenantId, '/encounters/effective-time-zones'), {
          facilityIds: [...new Set(facilityIds || [])].join(','),
        }),
      );
    },

    createAppointment(tenantId, input, idempotencyKey) {
      if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
        throw new TypeError('A stable idempotency key is required for appointment creation.');
      }
      return request(tenantPath(tenantId, '/appointments'), {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: input,
      });
    },

    updateAppointment(tenantId, appointmentId, input) {
      return request(tenantPath(tenantId, `/appointments/${encodeURIComponent(appointmentId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    checkInAppointment(tenantId, appointmentId) {
      return request(
        tenantPath(tenantId, `/appointments/${encodeURIComponent(appointmentId)}/check-in`),
        { method: 'POST' },
      );
    },

    updateAppointmentReception(tenantId, appointmentId, input) {
      return request(
        tenantPath(tenantId, `/appointments/${encodeURIComponent(appointmentId)}/reception`),
        { method: 'PATCH', body: input },
      );
    },

    createOperationalResource(tenantId, input) {
      return request(tenantPath(tenantId, '/operational-resources'), {
        method: 'POST',
        body: input,
      });
    },

    updateOperationalResource(tenantId, resourceId, input) {
      return request(
        tenantPath(tenantId, `/operational-resources/${encodeURIComponent(resourceId)}`),
        { method: 'PATCH', body: input },
      );
    },

    rescheduleAppointment(tenantId, appointmentId, input) {
      return request(
        tenantPath(tenantId, `/appointments/${encodeURIComponent(appointmentId)}/reschedule`),
        { method: 'POST', body: input },
      );
    },

    cancelAppointment(tenantId, appointmentId) {
      return request(
        tenantPath(tenantId, `/appointments/${encodeURIComponent(appointmentId)}/cancel`),
        { method: 'POST' },
      );
    },

    listPatients(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/patients'), listOptions(options)));
    },

    getPatient(tenantId, patientId) {
      return request(tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}`));
    },

    createPatient(tenantId, input) {
      return request(tenantPath(tenantId, '/patients'), { method: 'POST', body: input });
    },

    updatePatient(tenantId, patientId, input) {
      return request(tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    activatePatient(tenantId, patientId) {
      return request(tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}/activate`), {
        method: 'POST',
      });
    },

    deactivatePatient(tenantId, patientId) {
      return request(
        tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}/deactivate`),
        { method: 'POST' },
      );
    },

    archivePatient(tenantId, patientId, reason) {
      return request(tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}/archive`), {
        method: 'POST',
        body: { reason },
      });
    },

    restorePatient(tenantId, patientId, reason) {
      return request(tenantPath(tenantId, `/patients/${encodeURIComponent(patientId)}/restore`), {
        method: 'POST',
        body: { reason },
      });
    },

    listDoctors(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/doctors'), { status: 'ACTIVE', ...listOptions(options) }),
      );
    },

    listSetupDoctors(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/doctors'), listOptions(options)));
    },

    createDoctor(tenantId, input) {
      return request(tenantPath(tenantId, '/doctors'), { method: 'POST', body: input });
    },

    updateDoctor(tenantId, doctorId, input) {
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    changeDoctorStatus(tenantId, doctorId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid doctor lifecycle action is required.');
      }
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}/${action}`), {
        method: 'POST',
      });
    },

    listDoctorDepartments(tenantId, doctorId) {
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}/departments`));
    },

    assignDoctorDepartment(tenantId, doctorId, departmentId) {
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}/departments`), {
        method: 'POST',
        body: { departmentId },
      });
    },

    unassignDoctorDepartment(tenantId, doctorId, departmentId) {
      return request(
        tenantPath(
          tenantId,
          `/doctors/${encodeURIComponent(doctorId)}/departments/${encodeURIComponent(departmentId)}`,
        ),
        { method: 'DELETE' },
      );
    },

    assignDoctorSpecialty(tenantId, doctorId, specialtyId) {
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}/specialties`), {
        method: 'POST',
        body: { specialtyId },
      });
    },

    unassignDoctorSpecialty(tenantId, doctorId, specialtyId) {
      return request(
        tenantPath(
          tenantId,
          `/doctors/${encodeURIComponent(doctorId)}/specialties/${encodeURIComponent(specialtyId)}`,
        ),
        { method: 'DELETE' },
      );
    },

    listDoctorServices(tenantId, doctorId) {
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}/services`));
    },

    assignDoctorService(tenantId, doctorId, input) {
      return request(tenantPath(tenantId, `/doctors/${encodeURIComponent(doctorId)}/services`), {
        method: 'POST',
        body: input,
      });
    },

    unassignDoctorService(tenantId, doctorId, serviceId, facilityId, branchId) {
      const path = tenantPath(
        tenantId,
        `/doctors/${encodeURIComponent(doctorId)}/services/${encodeURIComponent(serviceId)}`,
      );
      return request(withQuery(path, { facilityId, branchId }), { method: 'DELETE' });
    },

    listDepartments(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/departments'), listOptions(options)));
    },

    createDepartment(tenantId, input) {
      return request(tenantPath(tenantId, '/departments'), { method: 'POST', body: input });
    },

    updateDepartment(tenantId, departmentId, input) {
      return request(tenantPath(tenantId, `/departments/${encodeURIComponent(departmentId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    changeDepartmentStatus(tenantId, departmentId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid department lifecycle action is required.');
      }
      return request(
        tenantPath(tenantId, `/departments/${encodeURIComponent(departmentId)}/${action}`),
        { method: 'POST' },
      );
    },

    listSpecialties(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/specialties'), listOptions(options)));
    },

    createSpecialty(tenantId, input) {
      return request(tenantPath(tenantId, '/specialties'), { method: 'POST', body: input });
    },

    updateSpecialty(tenantId, specialtyId, input) {
      return request(tenantPath(tenantId, `/specialties/${encodeURIComponent(specialtyId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    changeSpecialtyStatus(tenantId, specialtyId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid specialty lifecycle action is required.');
      }
      return request(
        tenantPath(tenantId, `/specialties/${encodeURIComponent(specialtyId)}/${action}`),
        { method: 'POST' },
      );
    },

    listFacilities(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/facilities'), {
          status: 'ACTIVE',
          ...listOptions(options),
        }),
      );
    },

    listBranches(tenantId, facilityId, options = {}) {
      const path = tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}/branches`);
      return request(withQuery(path, { status: 'ACTIVE', ...listOptions(options) }));
    },

    listSetupBranches(tenantId, facilityId, options = {}) {
      const path = tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}/branches`);
      return request(withQuery(path, listOptions(options)));
    },

    createFacility(tenantId, input) {
      return request(tenantPath(tenantId, '/facilities'), { method: 'POST', body: input });
    },

    updateFacility(tenantId, facilityId, input) {
      return request(tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    changeFacilityStatus(tenantId, facilityId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid facility lifecycle action is required.');
      }
      return request(
        tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}/${action}`),
        { method: 'POST' },
      );
    },

    createBranch(tenantId, facilityId, input) {
      return request(
        tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}/branches`),
        { method: 'POST', body: input },
      );
    },

    updateBranch(tenantId, facilityId, branchId, input) {
      return request(
        tenantPath(
          tenantId,
          `/facilities/${encodeURIComponent(facilityId)}/branches/${encodeURIComponent(branchId)}`,
        ),
        { method: 'PATCH', body: input },
      );
    },

    changeBranchStatus(tenantId, facilityId, branchId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid branch lifecycle action is required.');
      }
      return request(
        tenantPath(
          tenantId,
          `/facilities/${encodeURIComponent(facilityId)}/branches/${encodeURIComponent(branchId)}/${action}`,
        ),
        { method: 'POST' },
      );
    },

    listTenantMemberships(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/memberships'), listOptions(options)));
    },

    listTenantRoles(tenantId) {
      return request(tenantPath(tenantId, '/roles'));
    },

    listTenantMembershipRoles(tenantId, membershipId) {
      return request(
        tenantPath(tenantId, `/memberships/${encodeURIComponent(membershipId)}/roles`),
      );
    },

    assignTenantMembershipRole(tenantId, membershipId, roleId) {
      return request(
        tenantPath(
          tenantId,
          `/memberships/${encodeURIComponent(membershipId)}/roles/${encodeURIComponent(roleId)}`,
        ),
        { method: 'POST' },
      );
    },

    removeTenantMembershipRole(tenantId, membershipId, roleId) {
      return request(
        tenantPath(
          tenantId,
          `/memberships/${encodeURIComponent(membershipId)}/roles/${encodeURIComponent(roleId)}`,
        ),
        { method: 'DELETE' },
      );
    },

    listTenantStaff(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/staff'), listOptions(options)));
    },

    createTenantStaff(tenantId, input) {
      return request(tenantPath(tenantId, '/staff'), { method: 'POST', body: input });
    },

    updateTenantStaff(tenantId, staffId, input) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    changeTenantStaffStatus(tenantId, staffId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid staff lifecycle action is required.');
      }
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/${action}`), {
        method: 'POST',
      });
    },

    listStaffRoles(tenantId, staffId) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/roles`));
    },

    assignStaffRole(tenantId, staffId, roleId) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/roles`), {
        method: 'POST',
        body: { roleId },
      });
    },

    removeStaffRole(tenantId, staffId, roleId) {
      return request(
        tenantPath(
          tenantId,
          `/staff/${encodeURIComponent(staffId)}/roles/${encodeURIComponent(roleId)}`,
        ),
        { method: 'DELETE' },
      );
    },

    listStaffFacilityScope(tenantId, staffId) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/facilities`));
    },

    assignStaffFacilityScope(tenantId, staffId, facilityId) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/facilities`), {
        method: 'POST',
        body: { facilityId },
      });
    },

    removeStaffFacilityScope(tenantId, staffId, facilityId) {
      return request(
        tenantPath(
          tenantId,
          `/staff/${encodeURIComponent(staffId)}/facilities/${encodeURIComponent(facilityId)}`,
        ),
        { method: 'DELETE' },
      );
    },

    listStaffBranchScope(tenantId, staffId) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/branches`));
    },

    assignStaffBranchScope(tenantId, staffId, branchId) {
      return request(tenantPath(tenantId, `/staff/${encodeURIComponent(staffId)}/branches`), {
        method: 'POST',
        body: { branchId },
      });
    },

    removeStaffBranchScope(tenantId, staffId, branchId) {
      return request(
        tenantPath(
          tenantId,
          `/staff/${encodeURIComponent(staffId)}/branches/${encodeURIComponent(branchId)}`,
        ),
        { method: 'DELETE' },
      );
    },

    listServices(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/services'), { status: 'ACTIVE', ...listOptions(options) }),
      );
    },

    listSetupServices(tenantId, options = {}) {
      return request(withQuery(tenantPath(tenantId, '/services'), listOptions(options)));
    },

    createService(tenantId, input) {
      return request(tenantPath(tenantId, '/services'), { method: 'POST', body: input });
    },

    updateService(tenantId, serviceId, input) {
      return request(tenantPath(tenantId, `/services/${encodeURIComponent(serviceId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    changeServiceStatus(tenantId, serviceId, action) {
      if (!['activate', 'suspend', 'deactivate'].includes(action)) {
        throw new TypeError('A valid service lifecycle action is required.');
      }
      return request(tenantPath(tenantId, `/services/${encodeURIComponent(serviceId)}/${action}`), {
        method: 'POST',
      });
    },

    listAiProviders(tenantId) {
      return request(tenantPath(tenantId, '/ai/providers'));
    },

    listAiTools(tenantId) {
      return request(tenantPath(tenantId, '/ai/tools'));
    },

    listAiAgents(tenantId) {
      return request(tenantPath(tenantId, '/ai/agents'));
    },

    createAiAgent(tenantId, input) {
      return request(tenantPath(tenantId, '/ai/agents'), { method: 'POST', body: input });
    },

    updateAiAgent(tenantId, agentId, input) {
      return request(tenantPath(tenantId, `/ai/agents/${encodeURIComponent(agentId)}`), {
        method: 'PATCH',
        body: input,
      });
    },

    listAiKnowledge(tenantId) {
      return request(tenantPath(tenantId, '/ai/knowledge'));
    },

    createAiKnowledge(tenantId, input) {
      return request(tenantPath(tenantId, '/ai/knowledge'), { method: 'POST', body: input });
    },

    deleteAiKnowledge(tenantId, knowledgeId) {
      return request(tenantPath(tenantId, `/ai/knowledge/${encodeURIComponent(knowledgeId)}`), {
        method: 'DELETE',
      });
    },

    getAiBudget(tenantId) {
      return request(tenantPath(tenantId, '/ai/budget'));
    },

    saveAiBudget(tenantId, input) {
      return request(tenantPath(tenantId, '/ai/budget'), { method: 'PUT', body: input });
    },

    getAiUsage(tenantId) {
      return request(tenantPath(tenantId, '/ai/usage'));
    },

    listAiAudit(tenantId) {
      return request(tenantPath(tenantId, '/ai/audit'));
    },

    runAiAgent(tenantId, agentId, prompt) {
      return request(tenantPath(tenantId, `/ai/agents/${encodeURIComponent(agentId)}/run`), {
        method: 'POST',
        body: { prompt },
      });
    },

    listCommunicationProviders(tenantId) {
      return request(tenantPath(tenantId, '/communications/providers'));
    },

    getCommunicationPolicy(tenantId) {
      return request(tenantPath(tenantId, '/communications/policy'));
    },

    saveCommunicationPolicy(tenantId, input) {
      return request(tenantPath(tenantId, '/communications/policy'), {
        method: 'PUT',
        body: input,
      });
    },

    getCommunicationConsent(tenantId, subjectRef, channel) {
      return request(
        tenantPath(
          tenantId,
          `/communications/consents/${encodeURIComponent(subjectRef)}/${encodeURIComponent(channel)}`,
        ),
      );
    },

    saveCommunicationConsent(tenantId, input) {
      return request(tenantPath(tenantId, '/communications/consents'), {
        method: 'PUT',
        body: input,
      });
    },

    listCommunicationEvents(tenantId, options = {}) {
      return request(
        withQuery(tenantPath(tenantId, '/communications/events'), listOptions(options)),
      );
    },

    simulateCommunication(tenantId, input) {
      return request(tenantPath(tenantId, '/communications/simulate'), {
        method: 'POST',
        body: input,
      });
    },

    getSchedulingPolicy(tenantId, facilityId) {
      return request(
        tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}/scheduling-policy`),
      );
    },

    saveSchedulingPolicy(tenantId, facilityId, input) {
      return request(
        tenantPath(tenantId, `/facilities/${encodeURIComponent(facilityId)}/scheduling-policy`),
        { method: 'PUT', body: input },
      );
    },

    activateSchedulingPolicy(tenantId, facilityId, expectedVersion) {
      return request(
        tenantPath(
          tenantId,
          `/facilities/${encodeURIComponent(facilityId)}/scheduling-policy/activate`,
        ),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    deactivateSchedulingPolicy(tenantId, facilityId, expectedVersion) {
      return request(
        tenantPath(
          tenantId,
          `/facilities/${encodeURIComponent(facilityId)}/scheduling-policy/deactivate`,
        ),
        { method: 'POST', body: { expectedVersion } },
      );
    },

    getSchedulingPolicyHistory(tenantId, facilityId, options = {}) {
      return request(
        withQuery(
          tenantPath(
            tenantId,
            `/facilities/${encodeURIComponent(facilityId)}/scheduling-policy/history`,
          ),
          listOptions(options),
        ),
      );
    },
  };

  api.clinicRequest = (tenantId, path, options) => request(tenantPath(tenantId, path), options);

  // Studio uses the same volatile session and refresh handling as clinic workspaces.
  const studioPath = (tenantId, suffix = '') => tenantPath(tenantId, '/studio' + suffix);
  Object.assign(api, {
    listStudioProjects: (tenantId) => request(studioPath(tenantId, '/projects')),
    createStudioProject: (tenantId, input) =>
      request(studioPath(tenantId, '/projects'), { method: 'POST', body: input }),
    updateStudioProject: (tenantId, id, input) =>
      request(studioPath(tenantId, `/projects/${encodeURIComponent(id)}`), {
        method: 'PATCH',
        body: input,
      }),
    listStudioProducts: (tenantId, id) =>
      request(studioPath(tenantId, `/projects/${encodeURIComponent(id)}/products`)),
    setStudioProductImage: (tenantId, projectId, productId, data) =>
      request(`/tenants/${encodeURIComponent(tenantId)}/studio/projects/${encodeURIComponent(projectId)}/products/${encodeURIComponent(productId)}/image`,
        { method: 'PUT', body: { data } }),
    createStudioProduct: (tenantId, id, input) =>
      request(studioPath(tenantId, `/projects/${encodeURIComponent(id)}/products`), {
        method: 'POST',
        body: input,
      }),
    updateStudioProduct: (tenantId, id, productId, input) =>
      request(
        studioPath(
          tenantId,
          `/projects/${encodeURIComponent(id)}/products/${encodeURIComponent(productId)}`,
        ),
        { method: 'PATCH', body: input },
      ),
    deleteStudioProduct: (tenantId, id, productId) =>
      request(
        studioPath(
          tenantId,
          `/projects/${encodeURIComponent(id)}/products/${encodeURIComponent(productId)}`,
        ),
        { method: 'DELETE' },
      ),
    listStudioOrders: (tenantId, id) =>
      request(studioPath(tenantId, `/projects/${encodeURIComponent(id)}/orders`)),
    updateStudioOrderStatus: (tenantId, id, orderId, input) =>
      request(
        studioPath(
          tenantId,
          `/projects/${encodeURIComponent(id)}/orders/${encodeURIComponent(orderId)}`,
        ),
        { method: 'PATCH', body: input },
      ),
    listStudioRecords: (tenantId, id) =>
      request(studioPath(tenantId, `/projects/${encodeURIComponent(id)}/records`)),
    createStudioRecord: (tenantId, id, input) =>
      request(studioPath(tenantId, `/projects/${encodeURIComponent(id)}/records`), {
        method: 'POST',
        body: input,
      }),
    updateStudioRecord: (tenantId, id, recordId, input) =>
      request(
        studioPath(
          tenantId,
          `/projects/${encodeURIComponent(id)}/records/${encodeURIComponent(recordId)}`,
        ),
        { method: 'PATCH', body: input },
      ),
    deleteStudioRecord: (tenantId, id, recordId) =>
      request(
        studioPath(
          tenantId,
          `/projects/${encodeURIComponent(id)}/records/${encodeURIComponent(recordId)}`,
        ),
        { method: 'DELETE' },
      ),
    getTenantWhatsAppStatus: (tenantId) =>
      request(tenantPath(tenantId, '/communications/whatsapp/status')),
    saveTenantWhatsAppConfig: (tenantId, input) =>
      request(tenantPath(tenantId, '/communications/whatsapp/config'), {
        method: 'PUT',
        body: input,
      }),
    reconnectTenantWhatsApp: (tenantId) =>
      request(tenantPath(tenantId, '/communications/whatsapp/reconnect'), {
        method: 'POST',
        body: {},
      }),
    logoutTenantWhatsApp: (tenantId) =>
      request(tenantPath(tenantId, '/communications/whatsapp/logout'), {
        method: 'POST',
        body: {},
      }),
    listTenantWhatsAppConversations: (tenantId) =>
      request(tenantPath(tenantId, '/communications/whatsapp/conversations')),
    testIncomingTenantWhatsApp: (tenantId, input) =>
      request(tenantPath(tenantId, '/communications/whatsapp/test-incoming'), {
        method: 'POST',
        body: input,
      }),
    sendTenantWhatsApp: (tenantId, input) =>
      request(tenantPath(tenantId, '/communications/whatsapp/send'), {
        method: 'POST',
        body: input,
      }),
    listTenantVoiceCalls: (tenantId) =>
      request(tenantPath(tenantId, '/communications/voice-calls')),
    getHealthOsPatientTimeline: (tenantId, patientId) =>
      request(
        tenantPath(tenantId, `/health-os/patients/${encodeURIComponent(patientId)}/timeline`),
      ),
    addHealthOsAllergy: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/allergies'), { method: 'POST', body: input }),
    recordHealthOsVitals: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/vitals'), { method: 'POST', body: input }),
    checkHealthOsMedicationSafety: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/medication-safety/check'), {
        method: 'POST',
        body: input,
      }),
    analyzeHealthOsLab: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/lab-intelligence/analyze'), {
        method: 'POST',
        body: input,
      }),
    listClinicInventoryLocations: (tenantId) =>
      request(tenantPath(tenantId, '/clinic-operations/locations')),
    listClinicInventory: (tenantId, query) =>
      request(withQuery(tenantPath(tenantId, '/clinic-operations/inventory'), query)),
    listClinicInventoryCatalog: (tenantId) =>
      request(tenantPath(tenantId, '/clinic-operations/inventory/catalog')),
    listClinicInventoryAvailability: (tenantId, query) =>
      request(withQuery(tenantPath(tenantId, '/clinic-operations/inventory/availability'), query)),
    createClinicInventoryItem: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/inventory/items'), {
        method: 'POST',
        body: input,
      }),
    setClinicInventoryItemStatus: (tenantId, itemId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/inventory/items/${encodeURIComponent(itemId)}/status`,
        ),
        { method: 'PATCH', body: input },
      ),
    createClinicInventoryBatch: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/inventory/batches'), {
        method: 'POST',
        body: input,
      }),
    updateClinicInventoryBatch: (tenantId, batchId, input) =>
      request(
        tenantPath(tenantId, `/clinic-operations/inventory/batches/${encodeURIComponent(batchId)}`),
        { method: 'PATCH', body: input },
      ),
    issueClinicInventory: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/inventory/issue'), {
        method: 'POST',
        body: input,
      }),
    returnClinicInventory: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/inventory/returns'), {
        method: 'POST',
        body: input,
      }),
    adjustClinicInventory: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/inventory/adjustments'), {
        method: 'POST',
        body: input,
      }),
    listClinicSuppliers: (tenantId) =>
      request(tenantPath(tenantId, '/clinic-operations/suppliers')),
    createClinicSupplier: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/suppliers'), {
        method: 'POST',
        body: input,
      }),
    setClinicSupplierStatus: (tenantId, supplierId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/suppliers/${encodeURIComponent(supplierId)}/status`,
        ),
        { method: 'PATCH', body: input },
      ),
    listClinicPurchaseOrders: (tenantId, query) =>
      request(withQuery(tenantPath(tenantId, '/clinic-operations/purchase-orders'), query)),
    createClinicPurchaseOrder: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/purchase-orders'), {
        method: 'POST',
        body: input,
      }),
    submitClinicPurchaseOrder: (tenantId, orderId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/purchase-orders/${encodeURIComponent(orderId)}/submit`,
        ),
        { method: 'POST', body: input },
      ),
    reviewClinicPurchaseOrder: (tenantId, orderId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/purchase-orders/${encodeURIComponent(orderId)}/review`,
        ),
        { method: 'POST', body: input },
      ),
    readyClinicPurchaseOrder: (tenantId, orderId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/purchase-orders/${encodeURIComponent(orderId)}/ready`,
        ),
        { method: 'POST', body: input },
      ),
    cancelClinicPurchaseOrder: (tenantId, orderId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/purchase-orders/${encodeURIComponent(orderId)}/cancel`,
        ),
        { method: 'POST', body: input },
      ),
    receiveClinicPurchaseOrder: (tenantId, orderId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/purchase-orders/${encodeURIComponent(orderId)}/receive`,
        ),
        { method: 'POST', body: input },
      ),
    listClinicInventoryTransfers: (tenantId, query) =>
      request(withQuery(tenantPath(tenantId, '/clinic-operations/transfers'), query)),
    createClinicInventoryTransfer: (tenantId, input) =>
      request(tenantPath(tenantId, '/clinic-operations/transfers'), {
        method: 'POST',
        body: input,
      }),
    transitionClinicInventoryTransfer: (tenantId, transferId, input) =>
      request(
        tenantPath(
          tenantId,
          `/clinic-operations/transfers/${encodeURIComponent(transferId)}/transition`,
        ),
        { method: 'POST', body: input },
      ),
    generateHealthOsCopilot: (tenantId, patientId) =>
      request(
        tenantPath(
          tenantId,
          `/health-os/patients/${encodeURIComponent(patientId)}/copilot-summary`,
        ),
        { method: 'POST', body: {} },
      ),
    listHealthOsTriage: (tenantId) => request(tenantPath(tenantId, '/health-os/hms/triage')),
    createHealthOsTriage: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/hms/triage'), { method: 'POST', body: input }),
    listHealthOsBeds: (tenantId) => request(tenantPath(tenantId, '/health-os/hms/beds')),
    upsertHealthOsBed: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/hms/beds'), { method: 'POST', body: input }),
    updateHealthOsBedStatus: (tenantId, bedId, input) =>
      request(tenantPath(tenantId, `/health-os/hms/beds/${encodeURIComponent(bedId)}/status`), {
        method: 'POST',
        body: input,
      }),
    listHealthOsClaims: (tenantId) => request(tenantPath(tenantId, '/health-os/rcm/claims')),
    createHealthOsClaim: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/rcm/claims'), { method: 'POST', body: input }),
    updateHealthOsClaimStatus: (tenantId, claimId, input) =>
      request(tenantPath(tenantId, `/health-os/rcm/claims/${encodeURIComponent(claimId)}/status`), {
        method: 'POST',
        body: input,
      }),
    getHealthOsFhirBundle: (tenantId, patientId) =>
      request(tenantPath(tenantId, `/health-os/fhir/patients/${encodeURIComponent(patientId)}`)),
    getHealthOsAnalytics: (tenantId, query) =>
      request(withQuery(tenantPath(tenantId, '/health-os/analytics/overview'), query)),
    searchHealthOsRecords: (tenantId, query) =>
      request(withQuery(tenantPath(tenantId, '/health-os/analytics/search'), query)),
    exportHealthOsAnalytics: (tenantId, query, fileName) =>
      downloadAttachment(
        withQuery(tenantPath(tenantId, '/health-os/analytics/export'), query),
        fileName,
      ),
    recordHealthOsPrint: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/analytics/print'), { method: 'POST', body: input }),
    getClinicLaunchStatus: (tenantId) =>
      request(tenantPath(tenantId, '/health-os/clinic-launch/status')),
    provisionStandaloneClinic: (tenantId, input) =>
      request(tenantPath(tenantId, '/health-os/clinic-launch/provision'), {
        method: 'POST',
        body: input,
      }),
    bindClinicCustomDomain: (tenantId, customDomain) =>
      request(tenantPath(tenantId, '/health-os/clinic-launch/custom-domain'), {
        method: 'POST',
        body: { customDomain },
      }),
    verifyClinicCustomDomain: (tenantId) =>
      request(tenantPath(tenantId, '/health-os/clinic-launch/custom-domain/verify'), {
        method: 'POST',
      }),
    changePassword: (currentPassword, newPassword) =>
      request('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
  });
  root.ThanarahApi = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
