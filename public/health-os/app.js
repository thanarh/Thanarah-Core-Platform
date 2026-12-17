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
    tab: 'ehr',
    timelineData: null,
    copilotResult: null,
    safetyResult: null,
    labAnalysis: null,
    pharmacyItems: [],
    triageQueue: [],
    beds: [],
    claims: [],
    purchaseOrders: [],
    analytics: null,
    fhirBundle: null,
    launchStatus: null,
    provisionedKit: null,
    busy: false,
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

  function clearWorkspaceData() {
    state.workspace = null;
    state.tenantId = '';
    state.patients = [];
    state.selectedPatientId = '';
    state.timelineData = null;
    state.copilotResult = null;
    state.safetyResult = null;
    state.labAnalysis = null;
    state.pharmacyItems = [];
    state.triageQueue = [];
    state.beds = [];
    state.claims = [];
    state.purchaseOrders = [];
    state.analytics = null;
    state.fhirBundle = null;
    state.launchStatus = null;
    state.provisionedKit = null;
    state.tab = 'ehr';
    state.busy = false;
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
    await loadInitialData(requestId);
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

  async function loadInitialData(requestId) {
    const tenantId = state.tenantId;
    const [pRes, phRes, trRes, bedRes, clRes, poRes, anRes, lnRes] = await Promise.allSettled([
      api.listPatients(tenantId, { limit: 30 }),
      api.listHealthOsPharmacy(tenantId),
      api.listHealthOsTriage(tenantId),
      api.listHealthOsBeds(tenantId),
      api.listHealthOsClaims(tenantId),
      api.listHealthOsPurchaseOrders(tenantId),
      api.getHealthOsAnalytics(tenantId),
      api.getClinicLaunchStatus(tenantId),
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
    state.pharmacyItems = phRes.status === 'fulfilled' && Array.isArray(phRes.value) ? phRes.value : [];
    state.triageQueue = trRes.status === 'fulfilled' && Array.isArray(trRes.value) ? trRes.value : [];
    state.beds = bedRes.status === 'fulfilled' && Array.isArray(bedRes.value) ? bedRes.value : [];
    state.claims = clRes.status === 'fulfilled' && Array.isArray(clRes.value) ? clRes.value : [];
    state.purchaseOrders = poRes.status === 'fulfilled' && Array.isArray(poRes.value) ? poRes.value : [];
    state.analytics = anRes.status === 'fulfilled' ? anRes.value : null;
    state.launchStatus = lnRes.status === 'fulfilled' ? lnRes.value : null;
    if (!state.selectedPatientId && state.patients[0]) {
      state.selectedPatientId = state.patients[0].id;
    }
    if (state.selectedPatientId) {
      await loadPatientTimeline(state.selectedPatientId, requestId);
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
          <form class="hos-form" id="hos-vitals-form">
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
          </form>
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
          <form class="hos-form" id="hos-allergy-form" style="margin-top:12px">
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
          </form>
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

        <section class="hos-card">
          <h3>مخزون الصيدلية والدفعات والصلاحية</h3>
          <form class="hos-form" id="hos-pharmacy-form">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>رمز الصنف (SKU)<input name="sku" required placeholder="MED-001"></label>
              <label>رقم الدفعة (Batch)<input name="batchNumber" required placeholder="B-2026-01"></label>
            </div>
            <label>اسم الدواء<input name="medicationName" required placeholder="Paracetamol 500mg"></label>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
              <label>الكمية<input name="quantityOnHand" type="number" required value="50"></label>
              <label>حد الطلب<input name="reorderLevel" type="number" value="15"></label>
              <label>تاريخ الصلاحية<input name="expiryDate" type="date" required value="2027-06-30"></label>
            </div>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>حفظ الصنف في المخزون</button>
          </form>
          <div class="hos-list">
            ${
              state.pharmacyItems.length
                ? state.pharmacyItems
                    .map(
                      (it) =>
                        `<div class="hos-row">
                          <strong>${esc(it.medicationName)}</strong> (${esc(it.sku)} · دفعة ${esc(it.batchNumber)})
                          <div>الرصيد: <b>${esc(it.quantityOnHand)}</b> · الصلاحية: ${esc(it.expiryDate)}
                            ${(it.alerts || []).map((al) => `<span class="hos-badge ${esc(al)}">${esc(al)}</span>`).join(' ')}
                          </div>
                          <div style="margin-top:6px;display:flex;gap:6px">
                            <button class="hos-btn outline" type="button" data-adjust="${esc(it.id)}" data-delta="-1">صرف -1</button>
                            <button class="hos-btn outline" type="button" data-adjust="${esc(it.id)}" data-delta="10">توريد +10</button>
                          </div>
                        </div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد أصناف مسجلة في الصيدلية بعد.</p>'
            }
          </div>
        </section>
      </div>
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
          <form class="hos-form" id="hos-triage-form">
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
          </form>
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
          <form class="hos-form" id="hos-bed-form">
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
          </form>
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
                            <button class="hos-btn outline" type="button" data-bed="${esc(b.id)}" data-status="OCCUPIED">تنويم</button>
                            <button class="hos-btn outline" type="button" data-bed="${esc(b.id)}" data-status="AVAILABLE">إتاحة</button>
                            <button class="hos-btn outline" type="button" data-bed="${esc(b.id)}" data-status="CLEANING">تعقيم</button>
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
        <section class="hos-card">
          <h3>مطالبات التأمين الطبي (RCM Claims)</h3>
          <form class="hos-form" id="hos-claim-form">
            <label>شركة التأمين<input name="payerName" required placeholder="مثال: بوبا العربية أو التعاونية"></label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>رقم الوثيقة<input name="policyNumber" required placeholder="POL-99881"></label>
              <label>المبلغ (ريال)<input name="claimedAmountSar" type="number" required value="450"></label>
            </div>
            <label>وصف الخدمة / كود ICD-10<input name="serviceSummary" required placeholder="كشف تخصصي + تحاليل شاملة"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>رفع المطالبة</button>
          </form>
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
                          <div style="margin-top:6px;display:flex;gap:6px">
                            <button class="hos-btn outline" type="button" data-claim="${esc(c.id)}" data-cstatus="APPROVED">اعتماد</button>
                            <button class="hos-btn outline" type="button" data-claim="${esc(c.id)}" data-cstatus="DENIED">رفض</button>
                          </div>
                        </div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد مطالبات تأمين مسجلة بعد.</p>'
            }
          </div>
        </section>

        <section class="hos-card">
          <h3>أوامر الشراء والموردين (Procurement)</h3>
          <form class="hos-form" id="hos-po-form">
            <label>اسم المورد<input name="supplierName" required placeholder="مثال: شركة التوريدات الطبية المتحدة"></label>
            <label>الأصناف المطلوبة<input name="itemSummary" required placeholder="مستلزمات مختبر + أدوية طوارئ"></label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label>الكمية<input name="quantity" type="number" required value="100"></label>
              <label>التكلفة الإجمالية (ريال)<input name="totalCostSar" type="number" required value="3200"></label>
            </div>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>إنشاء أمر شراء</button>
          </form>
          <div class="hos-list">
            ${
              state.purchaseOrders.length
                ? state.purchaseOrders
                    .map(
                      (po) =>
                        `<div class="hos-row"><strong>${esc(po.supplierName)}</strong> · ${esc(po.itemSummary)} (${esc(po.quantity)} قطعة · ${esc(po.totalCostSar)} ر.س)</div>`,
                    )
                    .join('')
                : '<p style="font-size:13px;color:#556">لا توجد أوامر شراء مسجلة بعد.</p>'
            }
          </div>
        </section>
      </div>
    `;
  }

  function renderAnalyticsTab() {
    const an = state.analytics || {};
    return `
      <div class="hos-grid">
        <section class="hos-card">
          <h3>مؤشرات الأداء السريري والتشغيلي (Population Health &amp; KPIs)</h3>
          <div class="hos-list">
            <div class="hos-row"><strong>إجمالي المرضى المسجلين:</strong> ${esc(an.patientsCount ?? 0)}</div>
            <div class="hos-row"><strong>حالات انتظار الطوارئ النشطة:</strong> ${esc(an.activeTriageCount ?? 0)}</div>
            <div class="hos-row"><strong>إشغال الأسرّة:</strong> ${esc(an.bedsOccupied ?? 0)} / ${esc(an.bedsTotal ?? 0)} (${esc(an.bedOccupancyRatePct ?? 0)}%)</div>
            <div class="hos-row"><strong>تنبيهات مخزون الصيدلية:</strong> ${esc(an.pharmacyAlertCount ?? 0)} من أصل ${esc(an.pharmacyItemsCount ?? 0)} صنف</div>
            <div class="hos-row"><strong>نسبة قبول مطالبات التأمين:</strong> ${esc(an.claimsApprovalRatePct ?? 0)}% (${esc(an.claimsApprovedCount ?? 0)} / ${esc(an.claimsTotal ?? 0)})</div>
            <div class="hos-row"><strong>مكالمات الاستقبال الصوتي المسجلة:</strong> ${esc(an.voiceCallsCount ?? 0)}</div>
          </div>
        </section>

        <section class="hos-card">
          <h3>التكامل المعياري (HL7 FHIR R4 Bundle Export)</h3>
          <p style="font-size:13px;color:#556">تصدير ملف المريض النشط والحساسيات والقياسات الحيوية بصيغة HL7 FHIR R4 القياسية للربط مع المنصات الصحية.</p>
          <button class="hos-btn" type="button" id="hos-fhir-btn" ${state.busy ? 'disabled' : ''}>تصدير حزمة FHIR R4 للمريض النشط</button>
          ${
            state.fhirBundle
              ? `<pre dir="ltr" style="margin-top:10px;max-height:260px;overflow:auto;background:#101a14;color:#d6f5e3;padding:12px;border-radius:10px;font-size:11.5px">${esc(JSON.stringify(state.fhirBundle, null, 2))}</pre>`
              : ''
          }
        </section>
      </div>
    `;
  }

  function renderLaunchTab() {
    const ls = state.launchStatus || {};
    const kit = state.provisionedKit;
    const origin = window.location.origin;
    const domainStatusLabel = ls.customDomainStatus === 'PENDING_DNS'
      ? 'بانتظار إثبات ملكية DNS — لم يُفعّل التوجيه بعد'
      : ls.customDomainStatus === 'VERIFIED'
        ? 'تم إثبات الملكية — أضف النطاق إلى إعدادات النشر لتوجيهه'
        : ls.customDomainStatus || 'غير مهيأ';
    return `
      <div class="hos-grid">
        <section class="hos-card">
          <h3>رابط العيادة المستقل وبيانات الأدمن العشوائية</h3>
          <p style="font-size:13px;color:#556">جهّز موقع العيادة ورابط دخول الأدمن، مع بيانات مؤقتة وتغيير إجباري لكلمة المرور عند أول دخول (بالجوال أو البريد الإلكتروني). تظهر كلمة المرور هنا مرة واحدة؛ سلّمها للمسؤول بأمان.</p>
          ${
            ls.clinicSiteUrl
              ? `<div class="hos-note">
                  <div><strong>رابط موقع العيادة:</strong> <a href="${esc(ls.clinicSiteUrl)}" target="_blank" dir="ltr">${esc(origin + ls.clinicSiteUrl)}</a></div>
                  <div style="margin-top:4px"><strong>رابط دخول الأدمن من الموقع:</strong> <a href="${esc(ls.clinicAdminLoginUrl)}" target="_blank" dir="ltr">${esc(origin + ls.clinicAdminLoginUrl)}</a></div>
                </div>`
              : ''
          }
          <form class="hos-form" id="hos-launch-form" style="margin-top:12px">
            <label>اسم العيادة<input name="clinicNameAr" placeholder="مثال: عيادات النور التخصصية"></label>
            <label>رقم جوال العيادة (لتسجيل الدخول)<input name="clinicPhone" dir="ltr" required placeholder="+966532441566"></label>
            <label>بريد الأدمن (اختياري — يُولّد تلقائياً إن تُرك فارغاً)<input name="adminEmail" dir="ltr" type="email" placeholder="admin@clinic.sa"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>توليد رابط العيادة وبيانات الأدمن الآن</button>
          </form>
          ${
            kit
              ? `<div class="hos-note" style="background:#eefcf3;border-color:#86efac">
                  <strong>تم تجهيز العيادة المستقلة بنجاح (احفظ كلمة المرور المؤقتة — تُعرض مرة واحدة):</strong>
                  <div style="margin-top:6px">البريد: <code dir="ltr">${esc(kit.adminCredentials.email)}</code></div>
                  <div>الجوال: <code dir="ltr">${esc(kit.adminCredentials.clinicPhone)}</code></div>
                  <div>كلمة المرور المؤقتة: <code dir="ltr" style="font-weight:700;color:#9b1c1c">${esc(kit.adminCredentials.temporaryPassword)}</code></div>
                  <div>الحالة: <strong>يتطلب تغيير كلمة المرور عند أول تسجيل دخول</strong></div>
                </div>`
              : ''
          }
        </section>

        <section class="hos-card">
          <h3>ربط نطاق العيادة الخاص (Custom Domain)</h3>
          <p style="font-size:13px;color:#556">هناك خطوتان منفصلتان: أضف النطاق في إعدادات النشر لدى Replit واستخدم سجلات A وreplit-verify التي يعرضها Replit، ثم أثبت ملكية النطاق داخل ثنارة بسجل TXT أدناه. لا تستخدم CNAME أو هدف DNS ثابتًا من هذه الصفحة. Replit يدير شهادة TLS بعد ربط النطاق بالنشر.</p>
          <form class="hos-form" id="hos-domain-form">
            <label>النطاق الخاص<input name="customDomain" dir="ltr" required value="${esc(ls.customDomain || '')}" placeholder="clinic.example.sa"></label>
            <button class="hos-btn" type="submit" ${state.busy ? 'disabled' : ''}>حفظ النطاق وتوليد رمز إثباته</button>
          </form>
          ${
            ls.customDomain
              ? `<div class="hos-note">
                  <div><strong>النطاق:</strong> <code dir="ltr">${esc(ls.customDomain)}</code> (${esc(domainStatusLabel)})</div>
                  ${ls.customDomainStatus === 'PENDING_DNS' && ls.txtToken ? `<div><strong>أضف سجل TXT:</strong> الاسم <code dir="ltr">${esc(ls.txtHost)}</code> · القيمة <code dir="ltr">${esc(ls.txtToken)}</code></div><button class="hos-btn" type="button" data-action="verify-clinic-domain" ${state.busy ? 'disabled' : ''}>تحقق من سجل TXT</button>` : ''}
                  ${ls.customDomainStatus === 'VERIFIED' ? '<div>إثبات الملكية اكتمل. تأكد أيضًا من إضافة هذا النطاق إلى إعدادات النشر في Replit؛ التحقق هنا لا يضيفه إلى النشر تلقائيًا.</div>' : ''}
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
    appEl.innerHTML = `
      <div class="hos-head">
        <div>
          <span class="eyebrow">${english() ? 'CLINIC WORKSPACE · HEALTH OS' : 'مساحة العيادة · Health OS'}</span>
          <h1 style="margin:4px 0 0;font-size:24px">${english() ? 'Health OS' : 'مساحة الصحة الذكية'}</h1>
          <p class="hos-workspace-context">${esc(state.workspace.displayName || state.workspace.slug || (english() ? 'Clinic workspace' : 'مساحة العيادة'))}</p>
        </div>
        <div class="hos-context-actions">
          ${state.workspaces.length > 1 ? `<button class="hos-btn outline" type="button" data-switch-workspace ${state.busy ? 'disabled' : ''}>${english() ? 'Switch clinic' : 'تغيير العيادة'}</button>` : ''}
          <label style="font-size:13px;font-weight:600">المريض النشط:
            <select id="hos-patient-select" style="padding:8px 10px;border-radius:8px;border:1px solid #c8d2ca">
              ${state.patients
                .map(
                  (p) =>
                    `<option value="${esc(p.id)}" ${p.id === state.selectedPatientId ? 'selected' : ''}>${esc(p.firstName || '')} ${esc(p.lastName || '')} (${esc(p.patientNumber || p.phone || '')})</option>`,
                )
                .join('')}
            </select>
          </label>
        </div>
      </div>
      ${state.message ? `<div class="hos-note" style="margin-bottom:12px">${esc(state.message)}</div>` : ''}
      ${state.error ? `<div class="hos-row" style="border-color:#f8b4b4;background:#fde8e8;color:#9b1c1c;margin-bottom:12px">${esc(state.error)}</div>` : ''}
      <div class="hos-tabs">
        <button class="hos-tab ${state.tab === 'ehr' ? 'active' : ''}" type="button" data-tab="ehr">ملف المريض 360</button>
        <button class="hos-tab ${state.tab === 'pharmacy' ? 'active' : ''}" type="button" data-tab="pharmacy">سلامة الدواء والصيدلية</button>
        <button class="hos-tab ${state.tab === 'lab' ? 'active' : ''}" type="button" data-tab="lab">ذكاء المختبر</button>
        <button class="hos-tab ${state.tab === 'hms' ? 'active' : ''}" type="button" data-tab="hms">الطوارئ والأسرّة (HMS)</button>
        <button class="hos-tab ${state.tab === 'rcm' ? 'active' : ''}" type="button" data-tab="rcm">التأمين والمشتريات (RCM)</button>
        <button class="hos-tab ${state.tab === 'analytics' ? 'active' : ''}" type="button" data-tab="analytics">التحليلات وFHIR</button>
        <button class="hos-tab ${state.tab === 'launch' ? 'active' : ''}" type="button" data-tab="launch">رابط العيادة والنطاق المستقل</button>
      </div>
      ${
        state.tab === 'ehr'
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
      btn.onclick = () => {
        state.tab = btn.getAttribute('data-tab');
        state.message = '';
        state.error = '';
        render();
      };
    });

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

    const phForm = document.getElementById('hos-pharmacy-form');
    if (phForm) {
      phForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(phForm);
        state.busy = true;
        render();
        try {
          await api.upsertHealthOsPharmacy(state.tenantId, {
            sku: String(fd.get('sku') || ''),
            medicationName: String(fd.get('medicationName') || ''),
            batchNumber: String(fd.get('batchNumber') || ''),
            quantityOnHand: Number(fd.get('quantityOnHand') || 0),
            reorderLevel: Number(fd.get('reorderLevel') || 15),
            expiryDate: String(fd.get('expiryDate') || ''),
          });
          state.pharmacyItems = await api.listHealthOsPharmacy(state.tenantId);
          state.message = 'تم حفظ الصنف الدوائي وتحديث تنبيهات المخزون.';
        } catch (err) {
          state.error = err.message || 'تعذر حفظ الصنف الدوائي.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

    appEl.querySelectorAll('[data-adjust]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-adjust');
        const delta = Number(btn.getAttribute('data-delta'));
        state.busy = true;
        render();
        try {
          await api.adjustHealthOsPharmacy(state.tenantId, id, {
            delta,
            reason: delta < 0 ? 'صرف وصفة طبية' : 'توريد مخزون جديد',
          });
          state.pharmacyItems = await api.listHealthOsPharmacy(state.tenantId);
        } catch (err) {
          state.error = err.message || 'تعذر تحديث الرصيد.';
        } finally {
          state.busy = false;
          render();
        }
      };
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

    const poForm = document.getElementById('hos-po-form');
    if (poForm) {
      poForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(poForm);
        state.busy = true;
        render();
        try {
          await api.createHealthOsPurchaseOrder(state.tenantId, {
            supplierName: String(fd.get('supplierName') || ''),
            itemSummary: String(fd.get('itemSummary') || ''),
            quantity: Number(fd.get('quantity') || 1),
            totalCostSar: Number(fd.get('totalCostSar') || 0),
          });
          state.purchaseOrders = await api.listHealthOsPurchaseOrders(state.tenantId);
          state.message = 'تم إنشاء أمر الشراء.';
        } catch (err) {
          state.error = err.message || 'تعذر إنشاء أمر الشراء.';
        } finally {
          state.busy = false;
          render();
        }
      };
    }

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
          state.message = 'تم حفظ النطاق. أضفه إلى إعدادات النشر في Replit، ثم أضف سجل TXT الظاهر واضغط تحقق.';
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
