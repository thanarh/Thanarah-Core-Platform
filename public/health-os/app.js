(function (root) {
  'use strict';

  const appEl = document.getElementById('health-os-app');
  if (!appEl || !root.ThanarahApi) return;

  const api = root.ThanarahApi;
  const state = {
    tenantId: '',
    patients: [],
    selectedPatientId: '',
    tab: 'ehr',
    timelineData: null,
    copilotResult: null,
    safetyResult: null,
    labAnalysis: null,
    pharmacyItems: [],
    busy: false,
    message: '',
    error: '',
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  async function init() {
    try {
      const ws = await api.listWorkspaces();
      const workspaces = Array.isArray(ws?.items) ? ws.items : Array.isArray(ws) ? ws : [];
      if (!workspaces.length) {
        appEl.innerHTML =
          '<section class="hos-card"><h2>تسجيل الدخول مطلوب</h2><p>سجّل الدخول بحساب عيادة مفعّل للوصول إلى مساحة Thanarah Health OS.</p><button class="hos-btn" type="button" data-open-auth>تسجيل الدخول</button></section>';
        const btn = appEl.querySelector('[data-open-auth]');
        if (btn && root.ThanarahAuth) btn.onclick = () => root.ThanarahAuth.open({ mode: 'login' });
        return;
      }
      state.tenantId = workspaces[0].tenantId;
      await loadInitialData();
      render();
    } catch (err) {
      appEl.innerHTML = `<section class="hos-card"><h2>مساحة Thanarah Health OS</h2><p>${esc(err.status === 401 ? 'سجّل الدخول بحساب عيادة مفعّل للوصول إلى السجل الموحد وسلامة الدواء وذكاء المختبر والصيدلية.' : (err.message || 'سجّل الدخول للمتابعة.'))}</p><button class="hos-btn" type="button" data-open-auth>تسجيل الدخول</button></section>`;
      const btn = appEl.querySelector('[data-open-auth]');
      if (btn && root.ThanarahAuth) btn.onclick = () => root.ThanarahAuth.open({ mode: 'login' });
    }
  }

  async function loadInitialData() {
    const [pRes, phRes] = await Promise.allSettled([
      api.listPatients(state.tenantId, { limit: 30 }),
      api.listHealthOsPharmacy(state.tenantId),
    ]);
    state.patients =
      pRes.status === 'fulfilled'
        ? Array.isArray(pRes.value?.items)
          ? pRes.value.items
          : Array.isArray(pRes.value)
            ? pRes.value
            : []
        : [];
    state.pharmacyItems = phRes.status === 'fulfilled' && Array.isArray(phRes.value) ? phRes.value : [];
    if (!state.selectedPatientId && state.patients[0]) {
      state.selectedPatientId = state.patients[0].id;
    }
    if (state.selectedPatientId) {
      await loadPatientTimeline(state.selectedPatientId);
    }
  }

  async function loadPatientTimeline(patientId) {
    state.selectedPatientId = patientId;
    state.copilotResult = null;
    state.safetyResult = null;
    try {
      state.timelineData = await api.getHealthOsPatientTimeline(state.tenantId, patientId);
    } catch (err) {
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

  function render() {
    appEl.innerHTML = `
      <div class="hos-head">
        <div>
          <span class="eyebrow">Thanarah Health OS · السجل الموحد وسلامة الدواء والمختبر</span>
          <h1 style="margin:4px 0 0;font-size:24px">مساحة الصحة الذكية (Health OS)</h1>
        </div>
        <div>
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
        <button class="hos-tab ${state.tab === 'ehr' ? 'active' : ''}" type="button" data-tab="ehr">ملف المريض 360 والخط الزمني</button>
        <button class="hos-tab ${state.tab === 'pharmacy' ? 'active' : ''}" type="button" data-tab="pharmacy">سلامة الدواء والصيدلية</button>
        <button class="hos-tab ${state.tab === 'lab' ? 'active' : ''}" type="button" data-tab="lab">ذكاء نتائج المختبر</button>
      </div>
      ${state.tab === 'ehr' ? renderEhrTab() : state.tab === 'pharmacy' ? renderPharmacyTab() : renderLabTab()}
    `;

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
  }

  root.addEventListener('thanarah:authenticated', init);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
