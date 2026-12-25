(function (root) {
  'use strict';

  const appEl = document.getElementById('health-os-app');
  if (!appEl || !root.ThanarahApi) return;

  const api = root.ThanarahApi;
  const state = {
    screen: 'loading',
    workspaces: [],
    workspace: null,
    tenantId: '',
    patients: [],
    selectedPatientId: '',
    tab: 'overview',
    timelineData: null,
    copilotResult: null,
    safetyResult: null,
    labAnalysis: null,
    inventoryLocations: [],
    selectedLocationKey: '',
    inventoryData: null,
    inventoryCatalog: [],
    inventoryAvailability: null,
    inventoryTransfers: [],
    suppliers: [],
    triageQueue: [],
    beds: [],
    claims: [],
    purchaseOrders: [],
    analytics: null,
    analyticsFilters: null,
    analyticsLocationKey: '',
    analyticsBusy: false,
    analyticsDirty: false,
    analyticsSearchResults: null,
    analyticsSearchBusy: false,
    fhirBundle: null,
    launchStatus: null,
    provisionedKit: null,
    busy: false,
    loadingWorkspaceData: false,
    workspaceDataLoaded: false,
    message: '',
    error: '',
  };
  let workspaceRequestId = 0;

  function english() {
    return document.documentElement.lang === 'en';
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function can(permission) {
    return Array.isArray(state.workspace?.permissionCodes) &&
      state.workspace.permissionCodes.includes(permission);
  }

  function locationKey(location) {
    return `${location.facilityId}|${location.branchId || ''}`;
  }

  function selectedLocation() {
    return state.inventoryLocations.find((location) => locationKey(location) === state.selectedLocationKey) || null;
  }

  function clearWorkspaceData() {
    state.workspace = null;
    state.tenantId = '';
    state.patients = [];
    state.selectedPatientId = '';
    state.timelineData = null;
    state.copilotResult = null;
    state.safetyResult = null;
    state.labAnalysis = null;
    state.inventoryLocations = [];
    state.selectedLocationKey = '';
    state.inventoryData = null;
    state.inventoryCatalog = [];
    state.inventoryAvailability = null;
    state.inventoryTransfers = [];
    state.suppliers = [];
    state.triageQueue = [];
    state.beds = [];
    state.claims = [];
    state.purchaseOrders = [];
    state.analytics = null;
    state.analyticsFilters = null;
    state.analyticsLocationKey = '';
    state.analyticsBusy = false;
    state.analyticsDirty = false;
    state.analyticsSearchResults = null;
    state.analyticsSearchBusy = false;
    state.fhirBundle = null;
    state.launchStatus = null;
    state.provisionedKit = null;
    state.tab = 'overview';
    state.busy = false;
    state.loadingWorkspaceData = false;
    state.workspaceDataLoaded = false;
    state.message = '';
    state.error = '';
  }

  async function init() {
    const requestId = ++workspaceRequestId;
    clearWorkspaceData();
    state.workspaces = [];
    root.ThanarahWorkspaceNavigation?.setPermissions([], '');
    state.screen = 'loading';
    state.error = '';
    render();
    try {
      if (!(await api.restoreSession())) {
        if (requestId !== workspaceRequestId) return;
        state.screen = 'signin';
        render();
        return;
      }
      const ws = await api.listWorkspaces();
      const workspaces = Array.isArray(ws?.items) ? ws.items : Array.isArray(ws) ? ws : [];
      if (requestId !== workspaceRequestId) return;
      state.workspaces = workspaces;
      if (!workspaces.length) {
        state.screen = 'empty';
        render();
        return;
      }
      if (workspaces.length === 1) {
        await chooseWorkspace(workspaces[0]);
        return;
      }
      state.screen = 'select';
      render();
    } catch (err) {
      if (requestId !== workspaceRequestId) return;
      state.screen = err.status === 401 ? 'signin' : 'error';
      state.error = err.message || '';
      render();
    }
  }

  async function chooseWorkspace(workspace) {
    const requestId = ++workspaceRequestId;
    if (!workspace || typeof workspace.tenantId !== 'string' ||
        !Array.isArray(workspace.permissionCodes)) {
      state.screen = 'error';
      state.error = english()
        ? 'This clinic workspace is missing its access information. Reload and try again.'
        : 'تعذّر التحقق من صلاحيات مساحة العيادة. أعد المحاولة.';
      render();
      return;
    }
    clearWorkspaceData();
    state.workspace = workspace;
    state.tenantId = workspace.tenantId;
    root.ThanarahWorkspaceNavigation?.setPermissions(
      workspace.permissionCodes,
      workspace.displayName || workspace.slug || '',
    );
    state.screen = 'opening';
    render();
    if (requestId !== workspaceRequestId) return;
    state.screen = 'workspace';
    render();
  }

  function showWorkspaceSelection() {
    if (state.workspaces.length < 2) return;
    workspaceRequestId += 1;
    clearWorkspaceData();
    root.ThanarahWorkspaceNavigation?.setPermissions([], '');
    state.screen = 'select';
    render();
  }

  async function loadInitialData(requestId = workspaceRequestId) {
    const tenantId = state.tenantId;
    const [pRes, trRes, bedRes, clRes, lnRes, locationRes] = await Promise.allSettled([
      can('tenant.patients.read') ? api.listPatients(tenantId, { limit: 30 }) : Promise.resolve(null),
      can('tenant.patients.read') ? api.listHealthOsTriage(tenantId) : Promise.resolve(null),
      can('tenant.patients.read') ? api.listHealthOsBeds(tenantId) : Promise.resolve(null),
      can('tenant.patients.read') ? api.listHealthOsClaims(tenantId) : Promise.resolve(null),
      can('tenant.patients.read') ? api.getClinicLaunchStatus(tenantId) : Promise.resolve(null),
      can('tenant.facilities.read') && can('tenant.branches.read')
        ? api.listClinicInventoryLocations(tenantId)
        : Promise.resolve(null),
    ]);
    if (requestId !== workspaceRequestId) return;
    state.patients =
      pRes.status === 'fulfilled'
        ? Array.isArray(pRes.value?.items)
          ? pRes.value.items
          : Array.isArray(pRes.value)
            ? pRes.value
            : []
        : [];
    state.inventoryLocations = locationRes.status === 'fulfilled' && Array.isArray(locationRes.value?.items) ? locationRes.value.items : [];
    state.triageQueue = trRes.status === 'fulfilled' && Array.isArray(trRes.value) ? trRes.value : [];
    state.beds = bedRes.status === 'fulfilled' && Array.isArray(bedRes.value) ? bedRes.value : [];
    state.claims = clRes.status === 'fulfilled' && Array.isArray(clRes.value) ? clRes.value : [];
    state.launchStatus = lnRes.status === 'fulfilled' ? lnRes.value : null;
    if (!state.selectedLocationKey && state.inventoryLocations[0]) {
      state.selectedLocationKey = locationKey(state.inventoryLocations[0]);
    }
    if (!state.analyticsLocationKey && state.inventoryLocations[0]) {
      state.analyticsLocationKey = locationKey(state.inventoryLocations[0]);
    }
    await loadClinicOperations(requestId);
    if (!state.selectedPatientId && state.patients[0]) {
      state.selectedPatientId = state.patients[0].id;
    }
    if (state.selectedPatientId) {
      await loadPatientTimeline(state.selectedPatientId, requestId);
    }
  }

  async function loadClinicOperations(requestId = workspaceRequestId) {
    const location = selectedLocation();
    if (!location) return;
    const query = { facilityId: location.facilityId, branchId: location.branchId };
    const tasks = [];
    if (can('tenant.inventory.read')) {
      tasks.push(api.listClinicInventory(state.tenantId, query).then((value) => { state.inventoryData = value; }));
    } else if (can('tenant.inventory.availability.read')) {
      tasks.push(api.listClinicInventoryAvailability(state.tenantId, query).then((value) => { state.inventoryAvailability = value; }));
    }
    if (can('tenant.inventory.catalog.read') && !can('tenant.inventory.read')) {
      tasks.push(api.listClinicInventoryCatalog(state.tenantId).then((value) => { state.inventoryCatalog = Array.isArray(value?.items) ? value.items : []; }));
    }
    if (can('tenant.suppliers.read')) {
      tasks.push(api.listClinicSuppliers(state.tenantId).then((value) => { state.suppliers = Array.isArray(value) ? value : []; }));
    }
    if (can('tenant.procurement.read')) {
      tasks.push(api.listClinicPurchaseOrders(state.tenantId, query).then((value) => { state.purchaseOrders = Array.isArray(value) ? value : []; }));
    }
    if (can('tenant.inventory.transfer')) {
      tasks.push(api.listClinicInventoryTransfers(state.tenantId, query).then((value) => { state.inventoryTransfers = Array.isArray(value) ? value : []; }));
    }
    const results = await Promise.allSettled(tasks);
    if (requestId !== workspaceRequestId) return;
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) state.error = failed.reason?.message || 'تعذّر تحميل بيانات المخزون.';
  }

  async function performOperation(operation) {
    state.busy = true;
    state.error = '';
    state.message = '';
    render();
    try {
      await operation();
    } catch (err) {
      state.error = err.message || 'تعذّر تنفيذ العملية.';
    } finally {
      state.busy = false;
      render();
    }
  }

  async function loadPatientTimeline(patientId, requestId = workspaceRequestId) {
    state.selectedPatientId = patientId;
    state.copilotResult = null;
    state.safetyResult = null;
    const tenantId = state.tenantId;
    try {
      const timeline = await api.getHealthOsPatientTimeline(tenantId, patientId);
      if (requestId !== workspaceRequestId) return;
      state.timelineData = timeline;
    } catch (err) {
      if (requestId !== workspaceRequestId) return;
      state.error = err.message || 'تعذر تحميل الخط الزمني للمريض.';
    }
  }

  function renderEhrTab() {
    const td = state.timelineData;
    const allergies = td?.allergies || [];
    const latestVitals = td?.latestVitals;
    const timeline = td?.timeline || [];

    return `
      <div class="hos-grid">
        <section class="hos-card">
          <h3>القياسات الحيوية (Vitals + BMI + تنبيهات تلقائية)</h3>
          ${
            latestVitals
              ? `<div class="hos-row" style="margin-bottom:10px">
                  <strong>آخر قياس:</strong>
                  ضغط ${esc(latestVitals.systolicBp ?? '—')}/${esc(latestVitals.diastolicBp ?? '—')} ·
                  نبض ${esc(latestVitals.heartRate ?? '—')} ·
                  حرارة ${esc(latestVitals.temperatureC ?? '—')}°C ·
                  أكسجين ${esc(latestVitals.spo2 ?? '—')}% ·
                  BMI ${esc(latestVitals.bmi ?? '—')}
                  ${(latestVitals.flags || []).map((f) => `<div><span class="hos-badge ${esc(f.level)}">${esc(f.messageAr)}</span></div>`).join('')}
                </div>`
              : '<p style="font-size:13px;color:#556">لا توجد قياسات مسجلة لهذا المريض بعد.</p>'
          }
          ${can('tenant.patients.manage') ? `<form class="hos-form" id="hos-vitals-form">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>الانقباضي (Systolic)<input name="systolicBp" type="number" placeholder="120"></label>
              <label>الانبساطي (Diastolic)<input name="diastolicBp" type="number" placeholder="80"></label>
              <label>النبض (HR)<input name="heartRate" type="number" placeholder="76"></label>
              <label>الحرارة (°C)<input name="temperatureC" type="number" step="0.1" placeholder="36.8"></label>
              <label>الأكسجين (SpO2 %)<input name="spo2" type="number" placeholder="98"></label>
              <label>الوزن (kg)<input name="weightKg" type="number" step="0.1" placeholder="74"></label>
              <label>الطول (cm)<input name="heightCm" type="number" placeholder="175"></label>
            </div>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>حفظ القياسات الحيوية</button>
          </form>` : '<div class="hos-note">القراءة متاحة لدورك. تسجيل القياسات يحتاج صلاحية إدارة بيانات المريض.</div>'}
        </section>

        <section class="hos-card">
          <h3>سجل الحساسيات (Allergies &amp; Intolerances)</h3>
          <div class="hos-list">
            ${
              allergies.length
                ? allergies
                    .map(
                      (a) =>
                        `<div class="hos-row"><span class="hos-badge ${a.severity === 'SEVERE' || a.severity === 'LIFE_THREATENING' ? 'CRITICAL' : 'MAJOR'}">${esc(a.severity)}</span> <strong>${esc(a.allergen)}</strong> — ${esc(a.reaction)}</div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد حساسيات موثقة لهذا المريض.</p>'
            }
          </div>
          ${can('tenant.patients.manage') ? `<form class="hos-form" id="hos-allergy-form" style="margin-top:12px">
            <label>المادة المسببة للحساسية<input name="allergen" required placeholder="مثال: Penicillin أو Aspirin"></label>
            <label>التفاعل السريري<input name="reaction" required placeholder="مثال: طفح جلدي أو ضيق تنفس"></label>
            <label>الشدة
              <select name="severity">
                <option value="MILD">خفيفة (MILD)</option>
                <option value="MODERATE" selected>متوسطة (MODERATE)</option>
                <option value="SEVERE">شديدة (SEVERE)</option>
                <option value="LIFE_THREATENING">مهددة للحياة (LIFE_THREATENING)</option>
              </select>
            </label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>توثيق الحساسية</button>
          </form>` : '<div class="hos-note">إضافة حساسية جديدة تحتاج صلاحية إدارة بيانات المريض.</div>'}
        </section>
      </div>

      <section class="hos-card" style="margin-top:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <h3>مساعد الطبيب السريري (AI Clinical Copilot)</h3>
          <button class="hos-btn" type="button" id="hos-copilot-btn" ${state.busy ? 'disabled' : ''}>توليد ملخص ما قبل الزيارة</button>
        </div>
        ${
          state.copilotResult
            ? `<div class="hos-note">
                <p style="margin:0 0 8px"><strong>الملخص (${esc(state.copilotResult.mode)}):</strong> ${esc(state.copilotResult.summaryAr)}</p>
                <ul style="margin:0 0 8px;padding-inline-start:18px">${(state.copilotResult.checklistAr || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
                <small>${esc(state.copilotResult.disclaimerAr)}</small>
              </div>`
            : '<p style="font-size:13px;color:#556">يجمع المساعد السريري الحساسيات والقياسات والزيارات الأخيرة في ملخص تحضيري سريع للطبيب.</p>'
        }
      </section>

      <section class="hos-card" style="margin-top:16px">
        <h3>الخط الزمني الطبي الحي (Living Medical Timeline · ${timeline.length})</h3>
        <div class="hos-list">
          ${
            timeline.length
              ? timeline
                  .slice(0, 20)
                  .map(
                    (t) =>
                      `<div class="hos-row"><strong>${esc(t.title)}</strong> <span class="hos-badge ${t.status === 'FLAGGED' ? 'MAJOR' : 'SAFE'}">${esc(t.category)}</span><div>${esc(t.summary)}</div><small style="color:#667">${esc(t.source)} · ${esc(new Date(t.occurredAt).toLocaleString('ar-SA'))}</small></div>`,
                  )
                  .join('')
              : '<p style="font-size:13px;color:#556">لا توجد أحداث مسجلة في الخط الزمني بعد.</p>'
          }
        </div>
      </section>
    `;
  }

  function renderPharmacyTab() {
    const sr = state.safetyResult;
    return `
      <div class="hos-grid">
        ${can('tenant.patients.read') ? `
        <section class="hos-card">
          <h3>طبقة سلامة الدواء (Medication Safety Layer)</h3>
          <p style="font-size:13px;color:#556">فحص فوري لتعارض الحساسيات الدوائية (شاملاً المجموعات المتقاطعة مثل البنسلين/الأموكسيسيلين)، التكرار الدوائي، والتداخلات الدوائية الحرجة.</p>
          <form class="hos-form" id="hos-safety-form">
            <label>اسم الدواء المقترح صرفه<input name="proposedMedication" required placeholder="مثال: Amoxicillin 500mg أو Aspirin 81mg"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>فحص سلامة الدواء الآن</button>
          </form>
          ${
            sr
              ? `<div style="margin-top:12px">
                  <span class="hos-badge ${esc(sr.overallStatus)}">الحالة: ${esc(sr.overallStatus)}</span>
                  <div class="hos-list">
                    ${
                      sr.alerts.length
                        ? sr.alerts
                            .map(
                              (al) =>
                                `<div class="hos-row"><span class="hos-badge ${esc(al.severity)}">${esc(al.severity)}</span> <strong>${esc(al.titleAr)}</strong><div>${esc(al.detailAr)}</div></div>`,
                            )
                            .join('')
                        : '<div class="hos-row">لم يتم رصد تعارض حساسية أو تداخل دوائي معروف مع السجل الحالي.</div>'
                    }
                  </div>
                  <div class="hos-note">${esc(sr.disclaimerAr)}</div>
                </div>`
              : ''
          }
        </section>
        ` : ''}

        ${renderInventorySection()}
      </div>
    `;
  }

  function renderInventorySection() {
    const location = selectedLocation();
    const inventory = state.inventoryData;
    const catalog = inventory?.catalog || state.inventoryCatalog || [];
    const batches = inventory?.items || [];
    const availability = state.inventoryAvailability?.items || [];
    const movementOptions = [
      can('tenant.inventory.issue') ? '<option value="ISSUE">صرف</option>' : '',
      can('tenant.inventory.return') ? '<option value="RETURN">إرجاع</option>' : '',
      can('tenant.inventory.adjust') ? '<option value="ADJUSTMENT">تسوية</option>' : '',
    ].filter(Boolean).join('');
    const locationOptions = state.inventoryLocations.map((entry) =>
      `<option value="${esc(locationKey(entry))}" ${locationKey(entry) === state.selectedLocationKey ? 'selected' : ''}>${esc(entry.facilityName)}${entry.branchName ? ` · ${esc(entry.branchName)}` : ' · مستوى المنشأة'}</option>`,
    ).join('');
    if (!location) {
      return `<section class="hos-card"><h3>مخزون العيادة</h3><p>لا توجد منشأة أو فرع نشط ضمن نطاق صلاحيتك.</p></section>`;
    }
    return `
      <section class="hos-card">
        <h3>مخزون العيادة وحركة الأصناف</h3>
        <label>الموقع التشغيلي<select id="hos-inventory-location">${locationOptions}</select></label>
        ${inventory ? `<div class="hos-note" style="margin:10px 0">الأصناف: ${esc(inventory.overview?.itemCount ?? 0)} · وحدات الرصيد: ${esc(inventory.overview?.totalUnits ?? 0)} · دفعات منخفضة: ${esc(inventory.overview?.lowStockBatchCount ?? 0)} · منتهية: ${esc(inventory.overview?.expiredBatchCount ?? 0)} · قاربت على الانتهاء: ${esc(inventory.overview?.expiringSoonBatchCount ?? 0)}</div>` : ''}
        ${can('tenant.inventory.manage') ? `
          <form class="hos-form" id="hos-inventory-item-form">
            <h4>إضافة صنف إلى الكتالوج</h4>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>رمز الصنف<input name="sku" minlength="2" maxlength="64" required></label>
              <label>اسم الصنف<input name="name" minlength="2" maxlength="180" required></label>
              <label>النوع<select name="kind"><option value="MEDICATION">دواء</option><option value="GENERAL_SUPPLY">مستلزم عام</option></select></label>
              <label>وحدة القياس<input name="unitOfMeasure" maxlength="32" required placeholder="علبة، قطعة، مل"></label>
            </div>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>حفظ الصنف</button>
          </form>
          ${catalog.length ? `
            <form class="hos-form" id="hos-inventory-batch-form">
              <h4>فتح دفعة فارغة للتسجيل</h4>
              <label>الصنف<select name="itemId" required>${catalog.filter((item) => item.active).map((item) => `<option value="${esc(item.id)}">${esc(item.name)} · ${esc(item.sku)}</option>`).join('')}</select></label>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <label>رقم الدفعة<input name="batchNumber" maxlength="80"></label>
                <label>تاريخ الانتهاء<input name="expiryDate" type="date"></label>
                <label>حد التنبيه<input name="reorderLevel" type="number" min="0" max="100000" value="0" required></label>
                <label>تكلفة الوحدة (ريال)<input name="unitCostSar" type="number" min="0" step="0.01" value="0" required></label>
              </div>
              <p class="hos-note">فتح الدفعة لا يضيف رصيدًا. أضف الكمية عبر استلام أمر شراء أو تسوية موثقة.</p>
              <button class="hos-btn outline" type="submit" ${state.busy ? 'disabled' : ''}>فتح دفعة برصيد صفر</button>
            </form>
          ` : ''}
        ` : ''}
        ${state.inventoryAvailability ? `
          <div class="hos-list">${availability.length ? availability.map((row) => `<div class="hos-row"><strong>${esc(row.name)}</strong> · ${esc(row.quantityAvailable)} ${esc(row.unitOfMeasure)} <span class="hos-badge ${row.availability === 'AVAILABLE' ? 'SAFE' : 'MAJOR'}">${esc(row.availability)}</span></div>`).join('') : '<p>لا توجد أصناف متاحة في الموقع.</p>'}</div>
        ` : ''}
        ${can('tenant.inventory.read') ? `
          ${movementOptions && batches.length ? `
            <form class="hos-form" id="hos-inventory-movement-form">
              <h4>تسجيل حركة مخزون</h4>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <label>نوع الحركة<select name="kind">${movementOptions}</select></label>
                <label>الدفعة<select name="batchId" required>${batches.map((row) => `<option value="${esc(row.id)}" data-version="${esc(row.version)}">${esc(row.item?.name || 'صنف')} · ${esc(row.batchNumber || 'دون رقم')} · رصيد ${esc(row.quantityOnHand)}</option>`).join('')}</select></label>
                <label>الكمية<input name="quantity" type="number" min="1" max="100000" required></label>
                <label class="hos-adjust-direction">اتجاه التسوية<select name="adjustmentDirection"><option value="INCREASE">زيادة</option><option value="DECREASE">نقص</option></select></label>
              </div>
              <label>سبب الحركة<input name="reason" minlength="2" maxlength="240" required></label>
              <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>حفظ الحركة</button>
            </form>
          ` : ''}
          <div class="hos-list">
            ${batches.length ? batches.map((row) => `
              <div class="hos-row">
                <strong>${esc(row.item?.name || 'صنف غير معروف')}</strong> · ${esc(row.item?.sku || '')} · ${esc(row.quantityOnHand)} ${esc(row.item?.unitOfMeasure || '')}
                <div>الدفعة: ${esc(row.batchNumber || 'غير محددة')} · الانتهاء: ${esc(row.expiryDate || 'غير محدد')} · تكلفة الوحدة: ${esc(row.unitCostSar)} ر.س</div>
                ${(row.alerts || []).map((alert) => `<span class="hos-badge ${alert === 'EXPIRED' ? 'CRITICAL' : 'MAJOR'}">${esc(alert)}</span>`).join(' ')}
                ${can('tenant.inventory.manage') ? `
                <form class="hos-form hos-inline" data-batch-update="${esc(row.id)}">
                  <input name="reorderLevel" type="number" min="0" max="100000" value="${esc(row.reorderLevel)}" required>
                  <input type="hidden" name="expectedVersion" value="${esc(row.version)}">
                  <button class="hos-btn outline" type="submit">حفظ حد التنبيه</button>
                </form>` : ''}
              </div>`).join('') : '<p>لا توجد دفعات لهذا الموقع. أضف صنفًا ثم افتح دفعة أو استلم أمر شراء.</p>'}
          </div>
          <h4>آخر الحركات</h4>
          <div class="hos-list">${(inventory?.movements || []).slice(0, 20).map((movement) => `<div class="hos-row">${esc(movement.kind)} · ${esc(movement.quantity)} · ${esc(movement.reason)} <small>${esc(new Date(movement.occurredAt).toLocaleString('ar-SA'))}</small></div>`).join('') || '<p>لا توجد حركات مسجلة.</p>'}</div>
          ${can('tenant.inventory.transfer') && batches.length ? `
            <form class="hos-form" id="hos-inventory-transfer-form">
              <h4>إنشاء تحويل داخلي بين المواقع</h4>
              <label>الدفعة<select name="batchId" required>${batches.filter((row) => row.quantityOnHand > 0).map((row) => `<option value="${esc(row.id)}" data-version="${esc(row.version)}">${esc(row.item?.name || 'صنف')} · رصيد ${esc(row.quantityOnHand)}</option>`).join('')}</select></label>
              <label>الموقع المستلم<select name="destinationKey" required>${state.inventoryLocations.filter((entry) => locationKey(entry) !== state.selectedLocationKey).map((entry) => `<option value="${esc(locationKey(entry))}">${esc(entry.facilityName)}${entry.branchName ? ` · ${esc(entry.branchName)}` : ' · مستوى المنشأة'}</option>`).join('')}</select></label>
              <label>الكمية<input name="quantity" type="number" min="1" required></label>
              <label>سبب التحويل<input name="reason" minlength="2" maxlength="240" required></label>
              <button class="hos-btn outline" type="submit" ${state.busy ? 'disabled' : ''}>إنشاء التحويل</button>
            </form>` : ''}
          ${can('tenant.inventory.transfer') ? `
            <h4>التحويلات الداخلية</h4>
            <div class="hos-list">${state.inventoryTransfers.length ? state.inventoryTransfers.map((transfer) => {
              const destinationHere = transfer.destinationFacilityId === location.facilityId && transfer.destinationBranchId === location.branchId;
              return `<div class="hos-row"><strong>${esc(transfer.status)}</strong> · ${esc(transfer.lines.map((line) => `${line.itemName}: ${line.quantity}`).join(', '))} <div>${esc(transfer.reason)}</div>
                ${transfer.status === 'DRAFT' ? `<button class="hos-btn outline" type="button" data-transfer-action="DISPATCH" data-id="${esc(transfer.id)}" data-version="${esc(transfer.version)}">إرسال من الموقع المصدر</button>` : ''}
                ${transfer.status === 'IN_TRANSIT' && destinationHere ? `<button class="hos-btn outline" type="button" data-transfer-action="RECEIVE" data-id="${esc(transfer.id)}" data-version="${esc(transfer.version)}">تأكيد الوصول</button>` : ''}
                ${transfer.status === 'DRAFT' ? `<button class="hos-btn outline" type="button" data-transfer-action="CANCEL" data-id="${esc(transfer.id)}" data-version="${esc(transfer.version)}">إلغاء</button>` : ''}
              </div>`;
            }).join('') : '<p>لا توجد تحويلات مسجلة لهذا الموقع.</p>'}</div>` : ''}
        ` : ''}
      </section>
    `;
  }

  function renderLabTab() {
    const la = state.labAnalysis;
    return `
      <section class="hos-card">
        <h3>ذكاء نتائج المختبر (Lab Result Intelligence)</h3>
        <p style="font-size:13px;color:#556">تحليل فوري لنتائج التحاليل مقابل النطاق المرجعي واكتشاف القيم الحرجة (مثل البوتاسيوم، سكر الدم، الهيموجلوبين).</p>
        <form class="hos-form" id="hos-lab-form">
          <div style="display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:8px">
            <label>اسم الفحص<input name="testName" required value="Potassium (K)"></label>
            <label>النتيجة<input name="value" required value="6.3"></label>
            <label>الوحدة<input name="unit" value="mmol/L"></label>
            <label>النطاق المرجعي<input name="referenceRange" value="3.5-5.1"></label>
          </div>
          <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>تحليل النتيجة الآن</button>
        </form>
        ${
          la
            ? `<div style="margin-top:12px">
                <div class="hos-list">
                  ${la.findings
                    .map(
                      (f) =>
                        `<div class="hos-row"><span class="hos-badge ${esc(f.status)}">${esc(f.status)}</span> <strong>${esc(f.testName)}</strong>: ${esc(f.value)} ${esc(f.unit || '')} (المرجع: ${esc(f.referenceRange || '—')})<div>${esc(f.noteAr)}</div></div>`,
                    )
                    .join('')}
                </div>
                <div class="hos-note">${esc(la.disclaimerAr)}</div>
              </div>`
            : ''
        }
      </section>
    `;
  }

  function renderHmsTab() {
    return `
      <div class="hos-grid">
        <section class="hos-card">
          <h3>فرز الطوارئ (Emergency Triage · CTAS 1–5)</h3>
          ${can('tenant.patients.manage') ? `<form class="hos-form" id="hos-triage-form">
            <label>الشكوى الرئيسية<input name="chiefComplaint" required placeholder="مثال: ألم صدر حاد أو ضيق تنفس"></label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>تصنيف الفرز (CTAS)
                <select name="ctasLevel">
                  <option value="1">1 — إنعاش فوري</option>
                  <option value="2">2 — طارئ جداً</option>
                  <option value="3" selected>3 — عاجل</option>
                  <option value="4">4 — أقل استعجالاً</option>
                  <option value="5">5 — غير عاجل</option>
                </select>
              </label>
              <label>طريقة الوصول
                <select name="arrivalMode">
                  <option value="WALK_IN">حضور مباشر</option>
                  <option value="AMBULANCE">إسعاف</option>
                  <option value="REFERRAL">تحويل طبي</option>
                </select>
              </label>
            </div>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>إضافة لقائمة الطوارئ</button>
          </form>` : '<div class="hos-note">يمكنك مراجعة الحالات. إضافة حالة طوارئ تحتاج صلاحية إدارة بيانات المريض.</div>'}
          <div class="hos-list">
            ${
              state.triageQueue.length
                ? state.triageQueue
                    .map(
                      (t) =>
                        `<div class="hos-row"><span class="hos-badge ${t.ctasLevel <= 2 ? 'CRITICAL' : t.ctasLevel === 3 ? 'MAJOR' : 'SAFE'}">${esc(t.ctasLabelAr)}</span> <strong>${esc(t.chiefComplaint)}</strong> · ${esc(t.arrivalMode)}</div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد حالات انتظار طوارئ حالياً.</p>'
            }
          </div>
        </section>

        <section class="hos-card">
          <h3>إدارة الأسرّة والأجنحة (Beds &amp; Capacity)</h3>
          ${can('tenant.patients.manage') ? `<form class="hos-form" id="hos-bed-form">
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
              <label>الجناح<input name="wardName" required placeholder="الجناح أ"></label>
              <label>الغرفة<input name="roomNumber" required placeholder="101"></label>
              <label>رمز السرير<input name="bedCode" required placeholder="A-101-1"></label>
            </div>
            <label>النوع
              <select name="bedType">
                <option value="GENERAL">عام</option>
                <option value="ICU">عناية مركزة (ICU)</option>
                <option value="ER">طوارئ (ER)</option>
                <option value="VIP">جناح خاص (VIP)</option>
              </select>
            </label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>تسجيل السرير</button>
          </form>` : '<div class="hos-note">إضافة سرير أو تحديث حالته تحتاج صلاحية إدارة بيانات المريض.</div>'}
          <div class="hos-list">
            ${
              state.beds.length
                ? state.beds
                    .map(
                      (b) =>
                        `<div class="hos-row">
                          <strong>${esc(b.wardName)} · غرفة ${esc(b.roomNumber)} · ${esc(b.bedCode)}</strong>
                          <span class="hos-badge ${b.status === 'OCCUPIED' ? 'MAJOR' : b.status === 'AVAILABLE' ? 'SAFE' : 'CRITICAL'}">${esc(b.status)}</span>
                          <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
                            ${can('tenant.patients.manage') ? `<button class="hos-btn outline" type="button" data-bed="${esc(b.id)}" data-status="OCCUPIED">تنويم</button>
                            <button class="hos-btn outline" type="button" data-bed="${esc(b.id)}" data-status="AVAILABLE">إتاحة</button>
                            <button class="hos-btn outline" type="button" data-bed="${esc(b.id)}" data-status="CLEANING">تعقيم</button>` : ''}
                          </div>
                        </div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد أسرّة مسجلة بعد.</p>'
            }
          </div>
        </section>
      </div>
    `;
  }

  function renderRcmTab() {
    return `
      <div class="hos-grid">
        ${can('tenant.patients.read') ? `<section class="hos-card">
          <h3>مطالبات التأمين الطبي (RCM Claims)</h3>
          ${can('tenant.patients.manage') ? `<form class="hos-form" id="hos-claim-form">
            <label>شركة التأمين<input name="payerName" required placeholder="مثال: بوبا العربية أو التعاونية"></label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>رقم الوثيقة<input name="policyNumber" required placeholder="POL-99881"></label>
              <label>المبلغ (ريال)<input name="claimedAmountSar" type="number" required value="450"></label>
            </div>
            <label>وصف الخدمة / كود ICD-10<input name="serviceSummary" required placeholder="كشف تخصصي + تحاليل شاملة"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>رفع المطالبة</button>
          </form>` : '<div class="hos-note">عرض المطالبات متاح لدورك. إنشاء المطالبة أو تحديثها يحتاج صلاحية إدارة بيانات المريض.</div>'}
          <div class="hos-list">
            ${
              state.claims.length
                ? state.claims
                    .map(
                      (c) =>
                        `<div class="hos-row">
                          <strong>${esc(c.payerName)}</strong> · ${esc(c.claimedAmountSar)} ر.س
                          <span class="hos-badge ${c.status === 'APPROVED' ? 'SAFE' : c.status === 'DENIED' ? 'CRITICAL' : 'MAJOR'}">${esc(c.status)}</span>
                          <div>${esc(c.serviceSummary)}</div>
                          ${can('tenant.patients.manage') ? `<div style="margin-top:6px;display:flex;gap:6px">
                            <button class="hos-btn outline" type="button" data-claim="${esc(c.id)}" data-cstatus="APPROVED">اعتماد</button>
                            <button class="hos-btn outline" type="button" data-claim="${esc(c.id)}" data-cstatus="DENIED">رفض</button>
                          </div>` : ''}
                        </div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد مطالبات تأمين مسجلة بعد.</p>'
            }
          </div>
        </section>` : ''}

        ${can('tenant.procurement.read') ? `
          <section class="hos-card">
            <h3>الموردون وأوامر الشراء</h3>
            ${can('tenant.suppliers.manage') ? `
              <form class="hos-form" id="hos-supplier-form">
                <label>اسم المورد<input name="name" minlength="2" maxlength="160" required></label>
                <button class="hos-btn outline" type="submit" ${state.busy ? 'disabled' : ''}>إضافة مورد</button>
              </form>` : ''}
            <div class="hos-list">${state.suppliers.length ? state.suppliers.map((supplier) => `<div class="hos-row"><strong>${esc(supplier.name)}</strong> · ${supplier.active ? 'نشط' : 'غير نشط'} ${can('tenant.suppliers.manage') && supplier.active ? `<button class="hos-btn outline" type="button" data-supplier-disable="${esc(supplier.id)}" data-version="${esc(supplier.version)}">إيقاف</button>` : ''}</div>`).join('') : '<p>لا يوجد موردون مسجلون.</p>'}</div>
            ${can('tenant.procurement.create') ? `
              <form class="hos-form" id="hos-po-form">
                <h4>إنشاء طلب شراء داخلي</h4>
                <label>المورد<select name="supplierId" required>${state.suppliers.filter((supplier) => supplier.active).map((supplier) => `<option value="${esc(supplier.id)}">${esc(supplier.name)}</option>`).join('')}</select></label>
                <label>الصنف<select name="itemId" required>${(state.inventoryData?.catalog || state.inventoryCatalog || []).filter((item) => item.active !== false).map((item) => `<option value="${esc(item.id)}">${esc(item.name)} · ${esc(item.sku)} (${esc(item.unitOfMeasure)})</option>`).join('')}</select></label>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <label>الكمية المطلوبة<input name="quantity" type="number" min="1" max="100000" required></label>
                  <label>تكلفة الوحدة التقديرية (ريال)<input name="unitCostSar" type="number" min="0" max="1000000" step="0.01" required></label>
                </div>
                <button class="hos-btn" type="submit" ${state.busy || !state.suppliers.some((supplier) => supplier.active) || !(state.inventoryData?.catalog || state.inventoryCatalog || []).some((item) => item.active !== false) ? 'disabled' : ''}>إنشاء مسودة طلب</button>
                <p class="hos-note">الطلب مسودة داخلية فقط؛ لا يرسل طلبًا للمورد ولا يسدد قيمة.</p>
              </form>` : ''}
            <div class="hos-list">
              ${state.purchaseOrders.length ? state.purchaseOrders.map((po) => `
                <div class="hos-row">
                  <strong>${esc(po.supplierName)}</strong> · <span class="hos-badge">${esc(po.status)}</span> · ${esc(po.totalCostSar)} ر.س
                  <div>${(po.lines || []).map((line) => `${esc(line.itemName)} · ${esc(line.receivedQuantity)}/${esc(line.orderedQuantity)} ${esc(line.unitOfMeasure)} · ${esc(line.unitCostSar)} ر.س`).join('<br>')}</div>
                  ${can('tenant.procurement.create') && po.status === 'DRAFT' ? `<button class="hos-btn outline" type="button" data-po-action="SUBMIT" data-id="${esc(po.id)}" data-version="${esc(po.version)}">إرسال للمراجعة</button>` : ''}
                  ${can('tenant.procurement.review') && po.status === 'SUBMITTED' ? `<button class="hos-btn outline" type="button" data-po-action="APPROVE" data-id="${esc(po.id)}" data-version="${esc(po.version)}">اعتماد</button><button class="hos-btn outline" type="button" data-po-action="REJECT" data-id="${esc(po.id)}" data-version="${esc(po.version)}">رفض مع سبب</button>` : ''}
                  ${can('tenant.procurement.ready') && po.status === 'APPROVED' ? `<button class="hos-btn outline" type="button" data-po-action="READY_TO_PURCHASE" data-id="${esc(po.id)}" data-version="${esc(po.version)}">تأكيد الجاهزية للشراء اليدوي</button>` : ''}
                  ${can('tenant.procurement.cancel') && ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(po.status) ? `<button class="hos-btn outline" type="button" data-po-action="CANCEL" data-id="${esc(po.id)}" data-version="${esc(po.version)}">إلغاء الطلب</button>` : ''}
                  ${can('tenant.procurement.receive') && ['READY_TO_PURCHASE', 'PARTIALLY_RECEIVED'].includes(po.status) ? `
                    <form class="hos-form" data-po-receive="${esc(po.id)}" data-version="${esc(po.version)}">
                      <h4>تسجيل كمية مستلمة</h4>
                      <label>بند الطلب<select name="lineId" required>${po.lines.filter((line) => line.receivedQuantity < line.orderedQuantity).map((line) => `<option value="${esc(line.id)}" data-remaining="${esc(line.orderedQuantity - line.receivedQuantity)}">${esc(line.itemName)} · المتبقي ${esc(line.orderedQuantity - line.receivedQuantity)}</option>`).join('')}</select></label>
                      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                        <label>الكمية المستلمة<input name="quantity" type="number" min="1" required></label>
                        <label>رقم الدفعة إن وجد<input name="batchNumber" maxlength="80"></label>
                        <label>الانتهاء عند انطباقه<input name="expiryDate" type="date"></label>
                      </div>
                      <button class="hos-btn outline" type="submit">تسجيل الاستلام الفعلي</button>
                    </form>` : ''}
                </div>`).join('') : '<p>لا توجد طلبات شراء في هذا الموقع.</p>'}
            </div>
          </section>` : ''}
      </div>
    `;
  }

  function renderAnalyticsTab() {
    const an = state.analytics;
    const selectedKey = state.analyticsLocationKey || (state.inventoryLocations[0] ? locationKey(state.inventoryLocations[0]) : '');
    const reportDate = (key) => esc(state.analyticsFilters?.[key] || '');
    const searchResults = state.analyticsSearchResults?.results;
    const allResults = searchResults
      ? Object.values(searchResults).flat()
      : [];
    return `
      <div class="hos-grid">
        <section class="hos-card hos-report-print-area">
          <h3>${english() ? 'Clinic operational report' : 'تقرير تشغيل العيادة'}</h3>
          <p>${english()
            ? 'Appointment and invoice dates use the selected facility’s active scheduling time zone. Inventory is a current snapshot, not historical stock.'
            : 'تُفسّر تواريخ المواعيد والفواتير وفق المنطقة الزمنية النشطة للمنشأة. المخزون لقطة حالية وليس رصيدًا تاريخيًا.'}</p>
          <form id="hos-analytics-form" class="hos-form hos-print-hidden">
            <label>${english() ? 'Facility and branch' : 'المنشأة والفرع'}
              <select name="locationKey" required>
                <option value="">${english() ? 'Choose a location' : 'اختر الموقع'}</option>
                ${state.inventoryLocations.map((location) => `
                  <option value="${esc(locationKey(location))}" ${locationKey(location) === selectedKey ? 'selected' : ''}>
                    ${esc(location.facilityName || location.facilityId)}${location.branchName ? ` · ${esc(location.branchName)}` : ''}
                  </option>`).join('')}
              </select>
            </label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>${english() ? 'From date' : 'من تاريخ'}<input type="date" name="fromDate" value="${reportDate('fromDate')}" required></label>
              <label>${english() ? 'To date' : 'إلى تاريخ'}<input type="date" name="toDate" value="${reportDate('toDate')}" required></label>
            </div>
            <div class="hos-context-actions hos-print-hidden">
              <button class="hos-btn" type="submit" ${state.analyticsBusy ? 'disabled' : ''}>${state.analyticsBusy ? (english() ? 'Loading…' : 'جارٍ التحميل…') : (english() ? 'Run report' : 'عرض التقرير')}</button>
              ${can('tenant.reports.export') ? `<button class="hos-btn outline" type="button" id="hos-analytics-export" ${!an || state.analyticsBusy || state.analyticsDirty ? 'disabled' : ''}>${english() ? 'Export CSV' : 'تصدير CSV'}</button>` : ''}
              <button class="hos-btn outline" type="button" id="hos-analytics-print" ${!an || state.analyticsBusy || state.analyticsDirty ? 'disabled' : ''}>${english() ? 'Print report' : 'طباعة التقرير'}</button>
            </div>
          </form>
          ${state.analyticsBusy ? `<p role="status">${english() ? 'Preparing permission-filtered metrics…' : 'جارٍ إعداد المؤشرات المسموح بها…'}</p>` : ''}
          ${an ? `
            <div class="hos-list">
              <div class="hos-row"><strong>${english() ? 'Period' : 'الفترة'}:</strong> ${esc(an.filters.fromDate)} – ${esc(an.filters.toDate)} · ${esc(an.filters.timeZone)}</div>
              ${an.appointments ? `
                <div class="hos-row"><strong>${english() ? 'Appointments' : 'المواعيد'}:</strong> ${esc(an.appointments.total)} · ${english() ? 'scheduled' : 'مجدول'} ${esc(an.appointments.scheduled)} · ${english() ? 'cancelled' : 'ملغى'} ${esc(an.appointments.cancelled)}<small>${esc(an.definitions.appointments[english() ? 'en' : 'ar'])}</small></div>
                <div class="hos-row"><strong>${english() ? 'Waiting now' : 'بانتظار الخدمة الآن'}:</strong> ${esc(an.waiting.currentCount)} · ${english() ? 'average minutes' : 'متوسط الدقائق'} ${esc(an.waiting.averageMinutes ?? '—')}<small>${esc(an.definitions.waiting[english() ? 'en' : 'ar'])}</small></div>` : ''}
              ${an.billing ? `
                <div class="hos-row"><strong>${english() ? 'Issued invoices' : 'الفواتير الصادرة'}:</strong> ${esc(an.billing.invoiceCount)}<small>${esc(an.definitions.billing[english() ? 'en' : 'ar'])}</small></div>
                ${an.billing.currencies.map((amount) => `<div class="hos-row">${esc(amount.currencyCode)} · ${english() ? 'minor units' : 'وحدات العملة الصغرى'}<br>${english() ? 'Billed' : 'المفوتر'} ${esc(amount.billedMinor)} · ${english() ? 'paid' : 'المدفوع'} ${esc(amount.paidMinor)} · ${english() ? 'balance' : 'المتبقي'} ${esc(amount.balanceDueMinor)}</div>`).join('')}` : ''}
              ${an.inventory ? `
                <div class="hos-row"><strong>${english() ? 'Inventory snapshot' : 'لقطة المخزون'}:</strong> ${english() ? 'as of' : 'حتى'} ${esc(an.inventory.asOf)}<br>${english() ? 'Units' : 'الوحدات'} ${esc(an.inventory.totalUnits)} · ${english() ? 'low-stock batches' : 'دفعات منخفضة'} ${esc(an.inventory.lowStockBatchCount)} · ${english() ? 'expired' : 'منتهية'} ${esc(an.inventory.expiredBatchCount)} · ${english() ? 'expiring soon' : 'قريبة الانتهاء'} ${esc(an.inventory.expiringSoonBatchCount)}<small>${esc(an.definitions.inventory[english() ? 'en' : 'ar'])}</small></div>` : ''}
            </div>
            <p class="hos-muted">${english() ? 'Generated' : 'وقت الإعداد'}: ${esc(an.generatedAt)}</p>
          ` : `<p>${english() ? 'Choose a location and date range to see the metrics available to your role.' : 'اختر موقعًا وفترة لعرض المؤشرات المسموح بها لصلاحيتك.'}</p>`}
        </section>

        <section class="hos-card">
          <h3>${english() ? 'Search clinic records' : 'البحث في سجلات العيادة'}</h3>
          <p>${english() ? 'Results appear only for record types your current role can read. Search text is not stored in the audit log.' : 'تظهر النتائج لأنواع السجلات التي تسمح صلاحيتك بقراءتها فقط. لا يُحفظ نص البحث في سجل التدقيق.'}</p>
          <form id="hos-analytics-search-form" class="hos-form">
            <label>${english() ? 'Search term' : 'عبارة البحث'}
              <input type="search" name="query" minlength="2" maxlength="100" required autocomplete="off" placeholder="${english() ? 'Name, number, invoice, or item' : 'اسم أو رقم أو فاتورة أو صنف'}">
            </label>
            <button class="hos-btn outline" type="submit" ${state.analyticsSearchBusy ? 'disabled' : ''}>${state.analyticsSearchBusy ? (english() ? 'Searching…' : 'جارٍ البحث…') : (english() ? 'Search' : 'بحث')}</button>
          </form>
          ${state.analyticsSearchResults ? `<div class="hos-list" role="status">
            ${allResults.length ? allResults.map((entry) => `<div class="hos-row"><strong>${esc(entry.recordType)}</strong> · ${esc(entry.label)}<br><small>${esc(entry.reference)} · ${esc(entry.status)}</small></div>`).join('') : `<p>${english() ? 'No matching records in your permitted scope.' : 'لا توجد سجلات مطابقة ضمن نطاق صلاحيتك.'}</p>`}
          </div>` : ''}
        </section>

        ${can('tenant.patients.read') ? `<section class="hos-card hos-print-hidden">
          <h3>التكامل المعياري (HL7 FHIR R4 Bundle Export)</h3>
          <p style="font-size:13px;color:#556">تصدير ملف المريض النشط والحساسيات والقياسات الحيوية بصيغة HL7 FHIR R4 القياسية للربط مع المنصات الصحية.</p>
          <button class="hos-btn" type="button" id="hos-fhir-btn" ${state.busy ? 'disabled' : ''}>تصدير حزمة FHIR R4 للمريض النشط</button>
          ${
            state.fhirBundle
              ? `<pre dir="ltr" style="margin-top:10px;max-height:260px;overflow:auto;background:#101a14;color:#d6f5e3;padding:12px;border-radius:10px;font-size:11.5px">${esc(JSON.stringify(state.fhirBundle, null, 2))}</pre>`
              : ''
          }
        </section>` : ''}
      </div>
    `;
  }

  function renderClinicOverviewTab() {
    const actions = [
      can('tenant.settings.manage') && {
        href: '/clinic-setup/',
        title: english() ? 'Clinic details' : 'بيانات العيادة',
        description: english() ? 'Review clinic identity and settings.' : 'راجع بيانات العيادة وإعداداتها.',
      },
      can('tenant.members.manage') && {
        href: '/team-setup/',
        title: english() ? 'Team and access' : 'الفريق والصلاحيات',
        description: english() ? 'Manage clinic members and their access.' : 'أضف أعضاء الفريق وأدر صلاحياتهم.',
      },
      (can('tenant.appointments.read') || can('tenant.appointments.manage')) && {
        href: '/appointments/',
        title: english() ? 'Appointments' : 'المواعيد',
        description: english() ? 'Open the clinic schedule.' : 'افتح جدول العيادة ومواعيدها.',
      },
      can('tenant.website.manage') && {
        href: '/website-builder/',
        title: english() ? 'Clinic website' : 'موقع العيادة',
        description: english() ? 'Review the clinic website and its publishing controls.' : 'راجع موقع العيادة وإعدادات نشره.',
      },
    ].filter(Boolean);
    const modules = [
      can('tenant.patients.read') && ['ehr', english() ? 'Patient records' : 'ملف المريض'],
      (can('tenant.patients.read') || [
        'tenant.inventory.read', 'tenant.inventory.availability.read', 'tenant.inventory.catalog.read',
        'tenant.inventory.manage', 'tenant.inventory.issue', 'tenant.inventory.return',
        'tenant.inventory.adjust', 'tenant.inventory.transfer',
      ].some(can)) && ['pharmacy', english() ? 'Pharmacy and inventory' : 'الصيدلية والمخزون'],
      can('tenant.patients.read') && ['lab', english() ? 'Lab results' : 'نتائج المختبر'],
      can('tenant.patients.read') && ['hms', english() ? 'Emergency and beds' : 'الطوارئ والأسرّة'],
      (can('tenant.patients.read') || can('tenant.procurement.read') || can('tenant.suppliers.read')) &&
        ['rcm', english() ? 'Insurance and procurement' : 'التأمين والمشتريات'],
      can('tenant.reports.read') && ['analytics', english() ? 'Reports' : 'التقارير'],
      can('tenant.patients.read') && ['launch', english() ? 'Clinic link and domain' : 'رابط العيادة والنطاق'],
    ].filter(Boolean);
    return `
      <div class="hos-overview">
        <section class="hos-card hos-overview-hero">
          <span class="hos-eyebrow">${english() ? 'YOUR CLINIC WORKSPACE' : 'مساحة عمل العيادة'}</span>
          <h2>${english() ? 'What would you like to do?' : 'ما الذي تريد إنجازه؟'}</h2>
          <p>${english()
            ? 'Start with clinic setup or open an area available to your role. Access is still checked by the server.'
            : 'ابدأ بإعداد العيادة أو افتح القسم المناسب لدورك. يظل الخادم مسؤولًا عن التحقق من الصلاحيات.'}</p>
        </section>
        <section class="hos-card" aria-labelledby="hos-setup-heading">
          <div class="hos-overview-heading">
            <div><span class="hos-eyebrow">${english() ? 'SETUP AND MANAGEMENT' : 'التهيئة والإدارة'}</span><h2 id="hos-setup-heading">${english() ? 'Clinic basics' : 'خطوات العيادة الأساسية'}</h2></div>
            <span class="hos-overview-caption">${english() ? 'Only links available to your role are shown.' : 'تظهر هنا الروابط المتاحة لدورك فقط.'}</span>
          </div>
          ${actions.length
            ? `<div class="hos-overview-grid">${actions.map((action, index) => `<a class="hos-overview-link" href="${action.href}">
                <span class="hos-overview-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
                <span><strong>${action.title}</strong><small>${action.description}</small></span>
                <span class="hos-overview-arrow" aria-hidden="true">←</span>
              </a>`).join('')}</div>`
            : `<div class="hos-overview-empty" role="status">${english()
              ? 'Your role does not include clinic setup links. Contact the clinic owner if this is unexpected.'
              : 'لا تتضمن صلاحيات دورك روابط تهيئة العيادة. تواصل مع مالك العيادة إذا كان ذلك غير متوقع.'}</div>`}
        </section>
        ${modules.length ? `<section class="hos-card" aria-labelledby="hos-modules-heading">
          <div class="hos-overview-heading">
            <div><span class="hos-eyebrow">${english() ? 'WORK AREAS' : 'مساحات التشغيل'}</span><h2 id="hos-modules-heading">${english() ? 'Open a work area' : 'افتح مساحة العمل المناسبة'}</h2></div>
          </div>
          <div class="hos-module-links">${modules.map(([tab, label]) => `<button class="hos-module-link" type="button" data-tab="${tab}"><span>${label}</span><span aria-hidden="true">←</span></button>`).join('')}</div>
        </section>` : ''}
      </div>
    `;
  }

  function renderLaunchTab() {
    const ls = state.launchStatus || {};
    const kit = state.provisionedKit;
    const origin = window.location.origin;
    const clinicSubdomainUrl = ls.clinicSlug
      ? `https://${ls.clinicSlug}.thanarah.com`
      : '';
    const proposedSubdomainNote = english()
      ? 'This is a proposed address only. The hosting service and DNS provider must both route it before it works.'
      : 'هذا عنوان مقترح فقط؛ يلزم ربطه بخدمة الاستضافة ومزود DNS قبل أن يعمل.';
    const domainStatusLabel = ls.customDomainStatus === 'PENDING_DNS'
      ? 'بانتظار إثبات ملكية DNS — لم يُفعّل التوجيه بعد'
      : ls.customDomainStatus === 'VERIFIED'
        ? 'تم إثبات ملكية النطاق داخل ثنارة'
        : ls.customDomainStatus || 'غير مهيأ';
    const renderStatusDetails = ls.renderDomainStatus === 'NOT_CONFIGURED'
      ? 'إثبات الملكية اكتمل، لكن ربط Render غير مهيأ. أضف RENDER_API_KEY وRENDER_SERVICE_ID إلى إعدادات خدمة الإنتاج ثم أعد التحقق.'
      : ls.renderDomainStatus === 'PENDING_DNS'
        ? `أضيف النطاق إلى خدمة Render وينتظر توجيه DNS. استخدم هدف الخدمة ${esc(ls.renderDnsTarget || 'من إعدادات Render')}. أضف سجل التوجيه لدى مزود DNS؛ لا يعدّل النظام DNS تلقائيًا.`
        : ls.renderDomainStatus === 'VERIFIED'
          ? 'أكد Render إعداد DNS ويتولى إصدار شهادة HTTPS وتجديدها. افتح النطاق للتحقق من ظهور موقع العيادة المنشور.'
          : ls.renderDomainStatus === 'ERROR'
            ? ls.renderDomainErrorCode === 'RENDER_BILLING_REQUIRED'
              ? 'رفض Render الإضافة بسبب الفوترة أو حد النطاقات. راجع حدّ الخطة قبل المحاولة مجددًا.'
              : ls.renderDomainErrorCode === 'RENDER_RATE_LIMITED'
                ? 'وصل Render إلى حد الطلبات مؤقتًا. انتظر قليلًا ثم أعد التحقق.'
              : ls.renderDomainErrorCode === 'RENDER_AUTH_FAILED' || ls.renderDomainErrorCode === 'RENDER_ACCESS_DENIED'
                ? 'تعذر الوصول إلى Render. راجع مفتاح API وصلاحيته لخدمة النشر.'
                : 'تعذر إكمال الربط مع Render الآن. راجع إعداد الخدمة ثم أعد التحقق.'
            : '';
    return `
      <div class="hos-grid">
        <section class="hos-card">
          <h3>حساب مسؤول العيادة ومسودة الموقع</h3>
          <p style="font-size:13px;color:#556">يحفظ النظام الموقع كمسودة غير منشورة. لا يظهر للزوار حتى تراجعه العيادة وتنشره يدويًا. كلمة المرور المؤقتة تظهر مرة واحدة وتحتاج إلى تغيير عند أول دخول.</p>
          ${
            ls.clinicSiteUrl && ls.clinicSiteStatus === 'PUBLISHED'
              ? `<div class="hos-note">
                  ${clinicSubdomainUrl ? `<div><strong>${english() ? 'Clinic subdomain (proposed)' : 'النطاق الفرعي المقترح'}:</strong> <a href="${esc(clinicSubdomainUrl)}" target="_blank" rel="noopener" dir="ltr">${esc(clinicSubdomainUrl)}</a></div><div style="margin-top:4px">${esc(proposedSubdomainNote)}</div>` : ''}
                  <div style="margin-top:8px"><strong>رابط الموقع الداخلي:</strong> <a href="${esc(ls.clinicSiteUrl)}" target="_blank" rel="noopener" dir="ltr">${esc(origin + ls.clinicSiteUrl)}</a></div>
                </div>`
                : ls.clinicSiteStatus === 'DRAFT'
                ? `<div class="hos-note">${clinicSubdomainUrl ? `<div><strong>${english() ? 'Clinic subdomain (proposed)' : 'النطاق الفرعي المقترح'}:</strong> <code dir="ltr">${esc(clinicSubdomainUrl)}</code></div><div style="margin-top:4px">${esc(proposedSubdomainNote)}</div>` : ''}<div style="margin-top:6px">${english() ? 'The clinic website is still a draft. The public site becomes available only after the clinic publishes it.' : 'موقع العيادة ما زال مسودة؛ لن يظهر للزوار إلا بعد أن تراجعه العيادة وتنشره.'}</div></div>`
                : ''
          }
          ${ls.clinicAdminLoginUrl ? `<div class="hos-note" style="margin-top:8px"><strong>${english() ? 'Clinic workspace:' : 'لوحة العيادة:'}</strong> <a href="${esc(ls.clinicAdminLoginUrl)}" target="_blank" rel="noopener" dir="ltr">${esc(origin + ls.clinicAdminLoginUrl)}</a></div>` : ''}
          ${can('tenant.roles.permissions.manage') && !ls.adminEmail ? `<form class="hos-form" id="hos-launch-form" style="margin-top:12px">
            <label>اسم العيادة<input name="clinicNameAr" placeholder="مثال: عيادات النور التخصصية"></label>
            <label>رقم جوال العيادة (لتسجيل الدخول)<input name="clinicPhone" dir="ltr" required placeholder="+966532441566"></label>
            <label>بريد الأدمن (اختياري — يُولّد تلقائياً إن تُرك فارغاً)<input name="adminEmail" dir="ltr" type="email" placeholder="admin@clinic.sa"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>إنشاء حساب المسؤول وحفظ مسودة الموقع</button>
          </form>` : '<div class="hos-note">إنشاء حساب المسؤول متاح لمالك العيادة مرة واحدة فقط.</div>'}
          ${
            kit && can('tenant.roles.permissions.manage')
              ? `<div class="hos-note" style="background:#eefcf3;border-color:#86efac">
                  <strong>تم تجهيز حساب المسؤول وحفظ مسودة الموقع (احفظ كلمة المرور المؤقتة — تُعرض مرة واحدة):</strong>
                  <div style="margin-top:6px">البريد: <code dir="ltr">${esc(kit.adminCredentials.email)}</code></div>
                  <div>الجوال: <code dir="ltr">${esc(kit.adminCredentials.clinicPhone)}</code></div>
                  <div>كلمة المرور المؤقتة: <code dir="ltr" style="font-weight:700;color:#9b1c1c">${esc(kit.adminCredentials.temporaryPassword)}</code></div>
                  ${kit.clinicSlug ? `<div style="margin-top:6px">${english() ? 'Proposed clinic address:' : 'عنوان العيادة المقترح:'} <code dir="ltr">https://${esc(kit.clinicSlug)}.thanarah.com</code></div><div>${esc(proposedSubdomainNote)}</div>` : ''}
                  <div>حالة الموقع: <strong>${kit.clinicSiteStatus === 'PUBLISHED' ? 'منشور مسبقًا' : 'مسودة غير منشورة'}</strong></div>
                  <div>الحالة: <strong>يتطلب تغيير كلمة المرور عند أول تسجيل دخول</strong></div>
                </div>`
              : ''
          }
        </section>

        <section class="hos-card">
          <h3>ربط نطاق العيادة الخاص (Custom Domain)</h3>
          <p style="font-size:13px;color:#556">أثبت الملكية بسجل TXT أدناه. بعد نجاح التحقق، يضيف النظام النطاق إلى خدمة Render تلقائيًا عند تهيئة مفتاح الخدمة. يبقى توجيه DNS لدى مسجل النطاق خطوة يدوية؛ ويتولى Render شهادة HTTPS بعد قبول DNS.</p>
          ${can('tenant.patients.manage') ? `<form class="hos-form" id="hos-domain-form">
            <label>النطاق الخاص<input name="customDomain" dir="ltr" required value="${esc(ls.customDomain || '')}" placeholder="clinic.example.sa"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>حفظ النطاق وتوليد رمز إثباته</button>
          </form>` : '<div class="hos-note">تعديل النطاق وإثباته يحتاج صلاحية إدارة العيادة.</div>'}
          ${
            ls.customDomain
              ? `<div class="hos-note">
                  <div><strong>النطاق:</strong> <code dir="ltr">${esc(ls.customDomain)}</code> (${esc(domainStatusLabel)})</div>
                  ${ls.customDomainStatus === 'PENDING_DNS' && ls.txtToken ? `<div><strong>أضف سجل TXT:</strong> الاسم <code dir="ltr">${esc(ls.txtHost)}</code> · القيمة <code dir="ltr">${esc(ls.txtToken)}</code></div>` : ''}
                  ${ls.customDomainStatus === 'VERIFIED' && renderStatusDetails ? `<div>${renderStatusDetails}</div>` : ''}
                  ${ls.customDomainStatus !== 'UNCONFIGURED' && can('tenant.patients.manage') ? `<button class="hos-btn" type="button" data-action="verify-clinic-domain" ${state.busy ? 'disabled' : ''}>${ls.customDomainStatus === 'PENDING_DNS' ? 'تحقق من الملكية وربط Render' : 'أعد التحقق من Render'}</button>` : ''}
                </div>`
              : ''
          }
        </section>
      </div>
    `;
  }

  function render() {
    if (state.screen === 'loading' || state.screen === 'opening') {
      const message = state.screen === 'opening'
        ? (english() ? 'Opening the selected clinic…' : 'جارٍ فتح العيادة المختارة…')
        : (english() ? 'Checking your clinic workspaces…' : 'جارٍ التحقق من مساحات العيادة…');
      appEl.innerHTML = '<section class="hos-card hos-screen-card" role="status"><div class="hos-skeleton"></div><div class="hos-skeleton short"></div><p>' +
        esc(message) +
        '</p></section>';
      return;
    }
    if (state.screen === 'select') {
      appEl.innerHTML = `<section class="hos-card hos-screen-card">
        <span class="hos-eyebrow">${english() ? 'THANARAH · CLINIC WORKSPACE' : 'ثنارة · مساحة العيادة'}</span>
        <h1>${english() ? 'Choose a clinic' : 'اختر العيادة'}</h1>
        <p>${english() ? 'Select the clinic you want to open. Access is checked for each workspace.' : 'اختر العيادة التي تريد فتحها. تُراجع صلاحيات الوصول لكل مساحة.'}</p>
        <div class="hos-workspace-list">${state.workspaces.map((workspace, index) => `<button class="hos-workspace-option" type="button" data-workspace-index="${index}">
          <span class="hos-workspace-mark" aria-hidden="true"><img src="/assets/logo-mark.svg" alt=""></span><span class="hos-workspace-copy"><strong>${esc(workspace.displayName || (english() ? 'Clinic workspace' : 'مساحة عيادة'))}</strong><small>${esc(workspace.slug || '')}</small></span><span aria-hidden="true">←</span>
        </button>`).join('')}</div>
      </section>`;
      appEl.querySelectorAll('[data-workspace-index]').forEach((button) => {
        button.onclick = () => chooseWorkspace(state.workspaces[Number(button.dataset.workspaceIndex)]);
      });
      return;
    }
    if (state.screen === 'empty' || state.screen === 'signin' || state.screen === 'error') {
      const title = state.screen === 'empty'
        ? (english() ? 'No clinic workspace available' : 'لا توجد مساحة عيادة متاحة')
        : state.screen === 'error'
          ? (english() ? 'Could not open clinic workspaces' : 'تعذّر تحميل مساحات العيادة')
          : (english() ? 'Sign in required' : 'تسجيل الدخول مطلوب');
      const message = state.screen === 'empty'
        ? (english() ? 'No clinic workspace is linked to this account. Contact your clinic administrator if you expected one here.' : 'لا توجد مساحة عيادة مرتبطة بهذا الحساب. تواصل مع مسؤول العيادة إذا كان هذا غير متوقع.')
        : state.screen === 'error'
          ? (state.error || (english() ? 'Try again to check your access.' : 'أعد المحاولة للتحقق من الوصول.'))
          : (english() ? 'Sign in with an enabled clinic account to open Thanarah Health OS.' : 'سجّل الدخول بحساب عيادة مفعّل للوصول إلى مساحة العيادة الصحية.');
      appEl.innerHTML = `<section class="hos-card hos-screen-card"><span class="hos-eyebrow">THANARAH · HEALTH OS</span><h1>${esc(title)}</h1><p>${esc(message)}</p>${state.screen === 'signin'
        ? '<button class="hos-btn" type="button" data-open-auth>' + (english() ? 'Sign in' : 'تسجيل الدخول') + '</button>'
        : state.screen === 'error'
          ? '<button class="hos-btn" type="button" data-retry-workspaces>' + (english() ? 'Try again' : 'إعادة المحاولة') + '</button>'
          : ''}</section>`;
      const authButton = appEl.querySelector('[data-open-auth]');
      if (authButton && root.ThanarahAuth) authButton.onclick = () => root.ThanarahAuth.open({ mode: 'login' });
      const retryButton = appEl.querySelector('[data-retry-workspaces]');
      if (retryButton) retryButton.onclick = () => init();
      return;
    }
    if (state.screen !== 'workspace' || !state.workspace) return;
    const inventoryTabVisible = [
      'tenant.inventory.read', 'tenant.inventory.availability.read', 'tenant.inventory.catalog.read',
      'tenant.inventory.manage', 'tenant.inventory.issue', 'tenant.inventory.return',
      'tenant.inventory.adjust', 'tenant.inventory.transfer',
    ].some(can);
    const tabVisible = {
      overview: true,
      ehr: can('tenant.patients.read'),
      pharmacy: can('tenant.patients.read') || inventoryTabVisible,
      lab: can('tenant.patients.read'),
      hms: can('tenant.patients.read'),
      rcm: can('tenant.patients.read') || can('tenant.procurement.read') || can('tenant.suppliers.read'),
      analytics: can('tenant.reports.read'),
      launch: can('tenant.patients.read'),
    };
    if (!tabVisible[state.tab]) state.tab = 'overview';
    const needsPatientSelector = can('tenant.patients.read') &&
      ['ehr', 'pharmacy', 'lab', 'hms', 'rcm'].includes(state.tab);
    appEl.innerHTML = `
      <div class="hos-head">
        <div>
          <span class="eyebrow">${english() ? 'CLINIC WORKSPACE · HEALTH OS' : 'مساحة العيادة · Health OS'}</span>
          <h1 style="margin:4px 0 0;font-size:24px">${english() ? 'Health OS' : 'مساحة الصحة الذكية'}</h1>
          <p class="hos-workspace-context">${esc(state.workspace.displayName || state.workspace.slug || (english() ? 'Clinic workspace' : 'مساحة العيادة'))}</p>
        </div>
        <div class="hos-context-actions">
          ${state.workspaces.length > 1 ? `<button class="hos-btn outline" type="button" data-switch-workspace ${state.busy ? 'disabled' : ''}>${english() ? 'Switch clinic' : 'تغيير العيادة'}</button>` : ''}
          ${needsPatientSelector ? `<label style="font-size:13px;font-weight:600">المريض النشط:
            <select id="hos-patient-select" style="padding:8px 10px;border-radius:8px;border:1px solid #c8d2ca">
              ${state.patients
                .map(
                  (p) =>
                    `<option value="${esc(p.id)}" ${p.id === state.selectedPatientId ? 'selected' : ''}>${esc(p.firstName || '')} ${esc(p.lastName || '')} (${esc(p.patientNumber || p.phone || '')})</option>`,
                )
                .join('')}
            </select>
          </label>` : ''}
        </div>
      </div>
      ${state.message ? `<div class="hos-note" style="margin-bottom:12px">${esc(state.message)}</div>` : ''}
      ${state.error ? `<div class="hos-row" style="border-color:#f8b4b4;background:#fde8e8;color:#9b1c1c;margin-bottom:12px">${esc(state.error)}</div>` : ''}
      <div class="hos-tabs">
        <button class="hos-tab ${state.tab === 'overview' ? 'active' : ''}" type="button" data-tab="overview">${english() ? 'Overview' : 'نظرة عامة'}</button>
        ${tabVisible.ehr ? `<button class="hos-tab ${state.tab === 'ehr' ? 'active' : ''}" type="button" data-tab="ehr">${english() ? 'Patient record' : 'ملف المريض 360'}</button>` : ''}
        ${tabVisible.pharmacy ? `<button class="hos-tab ${state.tab === 'pharmacy' ? 'active' : ''}" type="button" data-tab="pharmacy">${english() ? 'Pharmacy and inventory' : 'الصيدلية والمخزون'}</button>` : ''}
        ${tabVisible.lab ? `<button class="hos-tab ${state.tab === 'lab' ? 'active' : ''}" type="button" data-tab="lab">${english() ? 'Lab results' : 'ذكاء المختبر'}</button>` : ''}
        ${tabVisible.hms ? `<button class="hos-tab ${state.tab === 'hms' ? 'active' : ''}" type="button" data-tab="hms">${english() ? 'Emergency and beds' : 'الطوارئ والأسرّة'}</button>` : ''}
        ${tabVisible.rcm ? `<button class="hos-tab ${state.tab === 'rcm' ? 'active' : ''}" type="button" data-tab="rcm">${english() ? 'Insurance and procurement' : 'التأمين والمشتريات'}</button>` : ''}
        ${can('tenant.reports.read') ? `<button class="hos-tab ${state.tab === 'analytics' ? 'active' : ''}" type="button" data-tab="analytics">${english() ? 'Reports and FHIR' : 'التقارير وFHIR'}</button>` : ''}
        ${tabVisible.launch ? `<button class="hos-tab ${state.tab === 'launch' ? 'active' : ''}" type="button" data-tab="launch">${english() ? 'Clinic link and domain' : 'رابط العيادة والنطاق المستقل'}</button>` : ''}
      </div>
      ${
        state.loadingWorkspaceData
          ? `<section class="hos-card hos-overview-empty" role="status">${english() ? 'Loading this clinic area…' : 'جارٍ تحميل بيانات مساحة العيادة…'}</section>`
          : state.tab === 'overview'
          ? renderClinicOverviewTab()
          : state.tab === 'ehr'
          ? renderEhrTab()
          : state.tab === 'pharmacy'
            ? renderPharmacyTab()
            : state.tab === 'lab'
              ? renderLabTab()
              : state.tab === 'hms'
                ? renderHmsTab()
                : state.tab === 'rcm'
                  ? renderRcmTab()
                  : state.tab === 'analytics'
                    ? renderAnalyticsTab()
                    : renderLaunchTab()
      }
    `;

    const switchWorkspaceButton = appEl.querySelector('[data-switch-workspace]');
    if (switchWorkspaceButton) {
      switchWorkspaceButton.onclick = showWorkspaceSelection;
    }
    const sel = document.getElementById('hos-patient-select');
    if (sel) {
      sel.onchange = async () => {
        state.message = '';
        state.error = '';
        await loadPatientTimeline(sel.value);
        render();
      };
    }

    appEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.disabled = state.loadingWorkspaceData;
      btn.onclick = async () => {
        if (state.loadingWorkspaceData) return;
        state.tab = btn.getAttribute('data-tab');
        state.message = '';
        state.error = '';
        if (state.tab !== 'overview' && !state.workspaceDataLoaded) {
          const requestId = workspaceRequestId;
          state.loadingWorkspaceData = true;
          render();
          try {
            await loadInitialData(requestId);
            if (requestId !== workspaceRequestId) return;
            state.workspaceDataLoaded = true;
          } catch (error) {
            if (requestId !== workspaceRequestId) return;
            state.error = error?.message || (english() ? 'Could not load clinic data.' : 'تعذر تحميل بيانات العيادة.');
          } finally {
            if (requestId === workspaceRequestId) {
              state.loadingWorkspaceData = false;
              render();
            }
          }
          return;
        }
        render();
      };
    });

    const analyticsForm = document.getElementById('hos-analytics-form');
    if (analyticsForm) {
      analyticsForm.oninput = () => {
        state.analyticsDirty = true;
        const exportButton = document.getElementById('hos-analytics-export');
        const printButton = document.getElementById('hos-analytics-print');
        if (exportButton) exportButton.disabled = true;
        if (printButton) printButton.disabled = true;
      };
    }
    const readAnalyticsFilters = () => {
      if (!analyticsForm || !analyticsForm.reportValidity()) return null;
      const formData = new FormData(analyticsForm);
      const location = state.inventoryLocations.find(
        (entry) => locationKey(entry) === String(formData.get('locationKey') || ''),
      );
      if (!location) return null;
      state.analyticsLocationKey = locationKey(location);
      return {
        facilityId: location.facilityId,
        ...(location.branchId ? { branchId: location.branchId } : {}),
        fromDate: String(formData.get('fromDate') || ''),
        toDate: String(formData.get('toDate') || ''),
      };
    };
    if (analyticsForm) {
      analyticsForm.onsubmit = async (event) => {
        event.preventDefault();
        const filters = readAnalyticsFilters();
        if (!filters) return;
        state.analyticsFilters = filters;
        state.analytics = null;
        state.analyticsDirty = false;
        state.analyticsSearchResults = null;
        state.analyticsBusy = true;
        state.error = '';
        render();
        try {
          state.analytics = await api.getHealthOsAnalytics(state.tenantId, filters);
        } catch (err) {
          state.error = err.message || (english() ? 'Could not prepare the report.' : 'تعذر إعداد التقرير.');
        } finally {
          state.analyticsBusy = false;
          if (!state.analytics) state.analyticsDirty = true;
          render();
        }
      };
    }

    const analyticsSearchForm = document.getElementById('hos-analytics-search-form');
    if (analyticsSearchForm) {
      analyticsSearchForm.onsubmit = async (event) => {
        event.preventDefault();
        const filters = readAnalyticsFilters();
        if (!filters) return;
        const query = String(new FormData(analyticsSearchForm).get('query') || '').trim();
        state.analyticsFilters = filters;
        state.analyticsSearchBusy = true;
        state.analyticsSearchResults = null;
        state.error = '';
        render();
        try {
          state.analyticsSearchResults = await api.searchHealthOsRecords(state.tenantId, {
            ...filters,
            query,
          });
        } catch (err) {
          state.error = err.message || (english() ? 'Search failed.' : 'تعذر البحث.');
        } finally {
          state.analyticsSearchBusy = false;
          render();
        }
      };
    }

    const exportAnalyticsButton = document.getElementById('hos-analytics-export');
    if (exportAnalyticsButton) {
      exportAnalyticsButton.onclick = async () => {
        if (!state.analyticsFilters || !state.analytics) return;
        state.analyticsBusy = true;
        state.error = '';
        render();
        try {
          const { fromDate, toDate } = state.analyticsFilters;
          await api.exportHealthOsAnalytics(
            state.tenantId,
            state.analyticsFilters,
            `clinic-report-${fromDate}-${toDate}.csv`,
          );
          state.message = english() ? 'The report was exported.' : 'تم تصدير التقرير.';
        } catch (err) {
          state.error = err.message || (english() ? 'Export failed.' : 'تعذر تصدير التقرير.');
        } finally {
          state.analyticsBusy = false;
          render();
        }
      };
    }

    const printAnalyticsButton = document.getElementById('hos-analytics-print');
    if (printAnalyticsButton) {
      printAnalyticsButton.onclick = async () => {
        if (!state.analyticsFilters || !state.analytics) return;
        state.analyticsBusy = true;
        state.error = '';
        try {
          await api.recordHealthOsPrint(state.tenantId, state.analyticsFilters);
          window.print();
        } catch (err) {
          state.error = err.message || (english() ? 'Print request was not recorded.' : 'تعذر تسجيل طلب الطباعة.');
        } finally {
          state.analyticsBusy = false;
          render();
        }
      };
    }

    const vitalsForm = document.getElementById('hos-vitals-form');
    if (vitalsForm) {
      vitalsForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(vitalsForm);
        const payload = { patientId: state.selectedPatientId };
        ['systolicBp', 'diastolicBp', 'heartRate', 'temperatureC', 'spo2', 'weightKg', 'heightCm'].forEach((k) => {
          const val = String(fd.get(k) || '').trim();
          if (val !== '') payload[k] = Number(val);
        });
        state.busy = true;
        render();
        try {
          await api.recordHealthOsVitals(state.tenantId, payload);
          state.message = 'تم تسجيل القياسات الحيوية وحساب المؤشرات بنجاح.';
          await loadPatientTimeline(state.selectedPatientId);
        } catch (err) {
          state.error = err.message || 'تعذر حفظ القياسات.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const allergyForm = document.getElementById('hos-allergy-form');
    if (allergyForm) {
      allergyForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(allergyForm);
        state.busy = true;
        render();
        try {
          await api.addHealthOsAllergy(state.tenantId, {
            patientId: state.selectedPatientId,
            allergen: String(fd.get('allergen') || ''),
            reaction: String(fd.get('reaction') || ''),
            severity: String(fd.get('severity') || 'MODERATE'),
            category: 'DRUG',
          });
          state.message = 'تم توثيق الحساسية في ملف المريض.';
          await loadPatientTimeline(state.selectedPatientId);
        } catch (err) {
          state.error = err.message || 'تعذر توثيق الحساسية.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const copilotBtn = document.getElementById('hos-copilot-btn');
    if (copilotBtn) {
      copilotBtn.onclick = async () => {
        state.busy = true;
        render();
        try {
          state.copilotResult = await api.generateHealthOsCopilot(state.tenantId, state.selectedPatientId);
        } catch (err) {
          state.error = err.message || 'تعذر توليد ملخص المساعد السريري.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const safetyForm = document.getElementById('hos-safety-form');
    if (safetyForm) {
      safetyForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(safetyForm);
        state.busy = true;
        render();
        try {
          state.safetyResult = await api.checkHealthOsMedicationSafety(state.tenantId, {
            patientId: state.selectedPatientId,
            proposedMedication: String(fd.get('proposedMedication') || ''),
          });
        } catch (err) {
          state.error = err.message || 'تعذر فحص سلامة الدواء.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const inventoryLocationSelect = document.getElementById('hos-inventory-location');
    if (inventoryLocationSelect) {
      inventoryLocationSelect.onchange = async () => {
        state.selectedLocationKey = inventoryLocationSelect.value;
        state.inventoryData = null;
        state.inventoryAvailability = null;
        state.error = '';
        await loadClinicOperations();
        render();
      };
    }

    const inventoryItemForm = document.getElementById('hos-inventory-item-form');
    if (inventoryItemForm) {
      inventoryItemForm.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(inventoryItemForm);
        await performOperation(async () => {
          await api.createClinicInventoryItem(state.tenantId, {
            sku: String(fd.get('sku') || ''),
            name: String(fd.get('name') || ''),
            kind: String(fd.get('kind') || ''),
            unitOfMeasure: String(fd.get('unitOfMeasure') || ''),
          });
          await loadClinicOperations();
          state.message = 'تم حفظ الصنف في كتالوج العيادة.';
        });
      };
    }

    const inventoryBatchForm = document.getElementById('hos-inventory-batch-form');
    if (inventoryBatchForm) {
      inventoryBatchForm.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(inventoryBatchForm);
        const location = selectedLocation();
        if (!location) return;
        await performOperation(async () => {
          await api.createClinicInventoryBatch(state.tenantId, {
            facilityId: location.facilityId,
            branchId: location.branchId,
            itemId: String(fd.get('itemId') || ''),
            batchNumber: String(fd.get('batchNumber') || '') || undefined,
            expiryDate: String(fd.get('expiryDate') || '') || null,
            quantityOnHand: 0,
            reorderLevel: Number(fd.get('reorderLevel')),
            unitCostSar: Number(fd.get('unitCostSar')),
          });
          await loadClinicOperations();
          state.message = 'تم فتح الدفعة برصيد صفر. سجّل أي زيادة بحركة موثقة أو باستلام أمر شراء.';
        });
      };
    }

    const inventoryMovementForm = document.getElementById('hos-inventory-movement-form');
    if (inventoryMovementForm) {
      const kindSelect = inventoryMovementForm.elements.namedItem('kind');
      const directionField = inventoryMovementForm.querySelector('.hos-adjust-direction');
      const updateDirectionVisibility = () => {
        if (directionField) directionField.hidden = kindSelect.value !== 'ADJUSTMENT';
      };
      kindSelect?.addEventListener('change', updateDirectionVisibility);
      updateDirectionVisibility();
      inventoryMovementForm.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(inventoryMovementForm);
        const batchSelect = inventoryMovementForm.elements.namedItem('batchId');
        const option = batchSelect.selectedOptions[0];
        const kind = String(fd.get('kind') || '');
        const input = {
          batchId: String(fd.get('batchId') || ''),
          quantity: Number(fd.get('quantity')),
          reason: String(fd.get('reason') || ''),
          expectedVersion: Number(option?.dataset.version),
          ...(kind === 'ADJUSTMENT' ? { adjustmentDirection: String(fd.get('adjustmentDirection') || '') } : {}),
        };
        await performOperation(async () => {
          if (kind === 'ISSUE') await api.issueClinicInventory(state.tenantId, input);
          else if (kind === 'RETURN') await api.returnClinicInventory(state.tenantId, input);
          else await api.adjustClinicInventory(state.tenantId, input);
          await loadClinicOperations();
          state.message = 'تم تسجيل حركة المخزون وتحديث الرصيد.';
        });
      };
    }

    appEl.querySelectorAll('[data-batch-update]').forEach((form) => {
      form.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(form);
        await performOperation(async () => {
          await api.updateClinicInventoryBatch(state.tenantId, form.dataset.batchUpdate, {
            reorderLevel: Number(fd.get('reorderLevel')),
            expectedVersion: Number(fd.get('expectedVersion')),
          });
          await loadClinicOperations();
          state.message = 'تم تحديث حد التنبيه للدفعة.';
        });
      };
    });

    const inventoryTransferForm = document.getElementById('hos-inventory-transfer-form');
    if (inventoryTransferForm) {
      inventoryTransferForm.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(inventoryTransferForm);
        const location = selectedLocation();
        const destination = state.inventoryLocations.find((entry) => locationKey(entry) === String(fd.get('destinationKey') || ''));
        if (!location || !destination) return;
        await performOperation(async () => {
          await api.createClinicInventoryTransfer(state.tenantId, {
            sourceFacilityId: location.facilityId,
            sourceBranchId: location.branchId,
            destinationFacilityId: destination.facilityId,
            destinationBranchId: destination.branchId,
            lines: [{
              batchId: String(fd.get('batchId') || ''),
              quantity: Number(fd.get('quantity')),
            }],
            reason: String(fd.get('reason') || ''),
          });
          await loadClinicOperations();
          state.message = 'تم إنشاء تحويل داخلي كمسودة. لم يتغير الرصيد حتى الإرسال.';
        });
      };
    }

    appEl.querySelectorAll('[data-transfer-action]').forEach((button) => {
      button.onclick = async () => performOperation(async () => {
        const action = button.dataset.transferAction;
        await api.transitionClinicInventoryTransfer(state.tenantId, button.dataset.id, {
          action,
          expectedVersion: Number(button.dataset.version),
        });
        await loadClinicOperations();
        state.message = action === 'DISPATCH'
          ? 'تم تسجيل الإرسال وخصم الرصيد من المصدر.'
          : action === 'RECEIVE'
            ? 'تم تأكيد الوصول وإضافة الرصيد للموقع المستلم.'
            : 'تم إلغاء التحويل.';
      });
    });

    const labForm = document.getElementById('hos-lab-form');
    if (labForm) {
      labForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(labForm);
        state.busy = true;
        render();
        try {
          state.labAnalysis = await api.analyzeHealthOsLab(state.tenantId, {
            results: [
              {
                testName: String(fd.get('testName') || ''),
                value: String(fd.get('value') || ''),
                unit: String(fd.get('unit') || '') || null,
                referenceRange: String(fd.get('referenceRange') || '') || null,
              },
            ],
          });
        } catch (err) {
          state.error = err.message || 'تعذر تحليل النتيجة.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const triageForm = document.getElementById('hos-triage-form');
    if (triageForm) {
      triageForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(triageForm);
        state.busy = true;
        render();
        try {
          await api.createHealthOsTriage(state.tenantId, {
            patientId: state.selectedPatientId,
            chiefComplaint: String(fd.get('chiefComplaint') || ''),
            ctasLevel: Number(fd.get('ctasLevel') || 3),
            arrivalMode: String(fd.get('arrivalMode') || 'WALK_IN'),
          });
          state.triageQueue = await api.listHealthOsTriage(state.tenantId);
          state.message = 'تم تسجيل حالة الطوارئ في قائمة الفرز.';
        } catch (err) {
          state.error = err.message || 'تعذر تسجيل حالة الطوارئ.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const bedForm = document.getElementById('hos-bed-form');
    if (bedForm) {
      bedForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(bedForm);
        state.busy = true;
        render();
        try {
          await api.upsertHealthOsBed(state.tenantId, {
            wardName: String(fd.get('wardName') || ''),
            roomNumber: String(fd.get('roomNumber') || ''),
            bedCode: String(fd.get('bedCode') || ''),
            bedType: String(fd.get('bedType') || 'GENERAL'),
          });
          state.beds = await api.listHealthOsBeds(state.tenantId);
          state.message = 'تم تسجيل السرير بنجاح.';
        } catch (err) {
          state.error = err.message || 'تعذر حفظ السرير.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    appEl.querySelectorAll('[data-bed]').forEach((btn) => {
      btn.onclick = async () => {
        const bedId = btn.getAttribute('data-bed');
        const status = btn.getAttribute('data-status');
        state.busy = true;
        render();
        try {
          await api.updateHealthOsBedStatus(state.tenantId, bedId, {
            status,
            patientId: status === 'OCCUPIED' ? state.selectedPatientId : null,
          });
          state.beds = await api.listHealthOsBeds(state.tenantId);
        } catch (err) {
          state.error = err.message || 'تعذر تحديث حالة السرير.';
        } finally {
          state.busy = false;
          render();
        }
      };
    });

    const claimForm = document.getElementById('hos-claim-form');
    if (claimForm) {
      claimForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(claimForm);
        state.busy = true;
        render();
        try {
          await api.createHealthOsClaim(state.tenantId, {
            patientId: state.selectedPatientId,
            payerName: String(fd.get('payerName') || ''),
            policyNumber: String(fd.get('policyNumber') || ''),
            serviceSummary: String(fd.get('serviceSummary') || ''),
            claimedAmountSar: Number(fd.get('claimedAmountSar') || 0),
          });
          state.claims = await api.listHealthOsClaims(state.tenantId);
          state.message = 'تم رفع مطالبة التأمين بنجاح.';
        } catch (err) {
          state.error = err.message || 'تعذر رفع المطالبة.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    appEl.querySelectorAll('[data-claim]').forEach((btn) => {
      btn.onclick = async () => {
        const claimId = btn.getAttribute('data-claim');
        const status = btn.getAttribute('data-cstatus');
        state.busy = true;
        render();
        try {
          await api.updateHealthOsClaimStatus(state.tenantId, claimId, { status });
          state.claims = await api.listHealthOsClaims(state.tenantId);
        } catch (err) {
          state.error = err.message || 'تعذر تحديث حالة المطالبة.';
        } finally {
          state.busy = false;
          render();
        }
      };
    });

    const supplierForm = document.getElementById('hos-supplier-form');
    if (supplierForm) {
      supplierForm.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(supplierForm);
        await performOperation(async () => {
          await api.createClinicSupplier(state.tenantId, { name: String(fd.get('name') || '') });
          await loadClinicOperations();
          state.message = 'تمت إضافة المورد إلى دليل العيادة.';
        });
      };
    }

    appEl.querySelectorAll('[data-supplier-disable]').forEach((button) => {
      button.onclick = async () => performOperation(async () => {
        await api.setClinicSupplierStatus(state.tenantId, button.dataset.supplierDisable, {
          active: false,
          expectedVersion: Number(button.dataset.version),
        });
        await loadClinicOperations();
        state.message = 'تم إيقاف المورد.';
      });
    });

    const poForm = document.getElementById('hos-po-form');
    if (poForm) {
      poForm.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(poForm);
        const location = selectedLocation();
        if (!location) return;
        await performOperation(async () => {
          await api.createClinicPurchaseOrder(state.tenantId, {
            facilityId: location.facilityId,
            branchId: location.branchId,
            supplierId: String(fd.get('supplierId') || ''),
            lines: [{
              itemId: String(fd.get('itemId') || ''),
              quantity: Number(fd.get('quantity')),
              unitCostSar: Number(fd.get('unitCostSar')),
            }],
          });
          await loadClinicOperations();
          state.message = 'أُنشئت مسودة طلب الشراء. لم يُرسل طلب للمورد.';
        });
      };
    }

    appEl.querySelectorAll('[data-po-action]').forEach((button) => {
      button.onclick = async () => {
        const action = button.dataset.poAction;
        let reason = '';
        if (action === 'REJECT' || action === 'CANCEL') {
          const enteredReason = window.prompt(action === 'REJECT' ? 'اكتب سبب رفض الطلب:' : 'اكتب سبب الإلغاء (اختياري):');
          if (enteredReason === null) return;
          reason = enteredReason;
          if (action === 'REJECT' && reason.trim().length < 2) return;
        }
        await performOperation(async () => {
          const input = { expectedVersion: Number(button.dataset.version) };
          if (action === 'SUBMIT') await api.submitClinicPurchaseOrder(state.tenantId, button.dataset.id, input);
          else if (action === 'APPROVE' || action === 'REJECT') {
            await api.reviewClinicPurchaseOrder(state.tenantId, button.dataset.id, { ...input, action, ...(reason ? { reason } : {}) });
          } else if (action === 'READY_TO_PURCHASE') await api.readyClinicPurchaseOrder(state.tenantId, button.dataset.id, input);
          else await api.cancelClinicPurchaseOrder(state.tenantId, button.dataset.id, { ...input, ...(reason ? { reason } : {}) });
          await loadClinicOperations();
          state.message = action === 'READY_TO_PURCHASE'
            ? 'أصبح الطلب جاهزًا للشراء اليدوي؛ لم يتم التواصل مع المورد أو الدفع.'
            : 'تم تحديث حالة طلب الشراء.';
        });
      };
    });

    appEl.querySelectorAll('[data-po-receive]').forEach((form) => {
      const lineSelect = form.elements.namedItem('lineId');
      const quantityInput = form.elements.namedItem('quantity');
      const updateRemaining = () => {
        const remaining = Number(lineSelect?.selectedOptions?.[0]?.dataset.remaining || 0);
        if (quantityInput) quantityInput.max = String(remaining);
      };
      lineSelect?.addEventListener('change', updateRemaining);
      updateRemaining();
      form.onsubmit = async (event) => {
        event.preventDefault();
        const fd = new FormData(form);
        await performOperation(async () => {
          await api.receiveClinicPurchaseOrder(state.tenantId, form.dataset.poReceive, {
            expectedVersion: Number(form.dataset.version),
            lines: [{
              lineId: String(fd.get('lineId') || ''),
              quantity: Number(fd.get('quantity')),
              batchNumber: String(fd.get('batchNumber') || '') || undefined,
              expiryDate: String(fd.get('expiryDate') || '') || null,
            }],
          });
          await loadClinicOperations();
          state.message = 'تم تسجيل الكمية المستلمة وتحديث الدفعات والحركات.';
        });
      };
    });

    const fhirBtn = document.getElementById('hos-fhir-btn');
    if (fhirBtn) {
      fhirBtn.onclick = async () => {
        state.busy = true;
        render();
        try {
          state.fhirBundle = await api.getHealthOsFhirBundle(state.tenantId, state.selectedPatientId);
        } catch (err) {
          state.error = err.message || 'تعذر تصدير حزمة FHIR.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const launchForm = document.getElementById('hos-launch-form');
    if (launchForm) {
      launchForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(launchForm);
        state.busy = true;
        render();
        try {
          state.provisionedKit = await api.provisionStandaloneClinic(state.tenantId, {
            clinicNameAr: String(fd.get('clinicNameAr') || '') || undefined,
            clinicPhone: String(fd.get('clinicPhone') || ''),
            adminEmail: String(fd.get('adminEmail') || '') || undefined,
          });
          state.launchStatus = await api.getClinicLaunchStatus(state.tenantId);
          state.message = 'تم تجهيز رابط العيادة وبيانات الأدمن العشوائية بنجاح.';
        } catch (err) {
          state.error = err.message || 'تعذر تجهيز بيانات العيادة المستقلة.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const domainForm = document.getElementById('hos-domain-form');
    if (domainForm) {
      domainForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(domainForm);
        state.busy = true;
        render();
        try {
          await api.bindClinicCustomDomain(state.tenantId, String(fd.get('customDomain') || ''));
          state.launchStatus = await api.getClinicLaunchStatus(state.tenantId);
          state.message = 'تم حفظ النطاق. أضف سجل TXT الظاهر ثم تحقق من الملكية؛ سيضيفه النظام إلى Render تلقائيًا إذا كانت الخدمة مهيأة.';
        } catch (err) {
          state.error = err.message || 'تعذر ربط النطاق.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    const verifyDomainButton = appEl.querySelector('[data-action="verify-clinic-domain"]');
    if (verifyDomainButton) {
      verifyDomainButton.onclick = async () => {
        state.busy = true;
        render();
        try {
          await api.verifyClinicCustomDomain(state.tenantId);
          state.launchStatus = await api.getClinicLaunchStatus(state.tenantId);
          state.message = 'تم إثبات ملكية النطاق. أكمل ربطه من إعدادات النشر في Replit لتوجيه الزيارات إليه.';
        } catch (err) {
          state.error = err.message || 'لم يتم العثور على سجل TXT الصحيح بعد.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }
  }

  root.addEventListener('thanarah:authenticated', init);
  root.addEventListener('thanarah:locale-changed', render);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
