(function () {
  'use strict';
  const S = () => window.ClinicSystem;
  const CLINICS = { DERMA: 'عيادة الجلدية', DENTAL: 'عيادة الأسنان', GENERAL: 'عيادة عامة' };
  const STATES = { WAITING: 'الانتظار', DONE: 'تمت', ARCHIVED: 'الأرشيف' };
  const PAYMENTS = ['كاش', 'شبكة', 'تحويل بنكي', 'آجل'];
  const view = { setup: null, patient: null, profile: null, visit: null, doctors: [] };
  const esc = (v) => S().esc(v);
  const call = (path, options) => S().call(path, options);
  const post = (path, body) => call(path, { method: 'POST', body });
  const patch = (path, body) => call(path, { method: 'PATCH', body });
  const items = (result) => (Array.isArray(result) ? result : (result && result.items) || []);
  const fullName = (p) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ');
  const money = (minor) => (Number(minor || 0) / 100).toFixed(2);
  const riyals = (value) => Math.round(Number(value || 0) * 100);
  const total = (lines) => (lines || []).reduce((sum, l) => sum + Math.round(Number(l.quantity) * riyals(l.price)), 0);
  // Calendar age: the birthday itself counts as the new year.
  const age = (dob) => {
    if (!dob) return '';
    const birth = String(dob).slice(0, 10), now = S().today();
    return String(Number(now.slice(0, 4)) - Number(birth.slice(0, 4)) - (now.slice(5) < birth.slice(5) ? 1 : 0));
  };
  const hijri = (day) => (day ? new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day)) : '');
  const button = (label, name, value = '', cls = '') => `<button type="button" class="${cls}" data-r="${name}" data-v="${esc(value)}">${esc(label)}</button>`;
  const select = (name, label, choices, value = '', required = false) => `<label>${esc(label)}${required ? ' *' : ''}<select name="${name}" ${required ? 'required' : ''}><option value="">— اختر —</option>${choices.map((c) => { const [v, l] = Array.isArray(c) ? c : [c, c]; return `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select></label>`;
  const input = (name, label, value = '', type = 'text', extra = '') => `<label>${esc(label)}${extra.includes('required') ? ' *' : ''}<input type="${type}" name="${name}" value="${esc(value)}" ${extra}></label>`;
  const panel = () => S().$('#cs-panel');
  const show = (html) => { panel().innerHTML = html; panel().scrollIntoView({ block: 'start' }); };

  async function loadSetup() { view.setup = await call('/clinic-reception/setup'); }
  async function loadDoctors() {
    try {
      view.doctors = items(await S().api.listDoctors(S().tenant(), { limit: 100 }))
        .map((d) => d.displayName || (d.staff && d.staff.displayName)).filter(Boolean);
    } catch (_) { view.doctors = []; }
  }
  const visits = async (query = '') => items(await call('/clinic-reception/visit' + query));

  /* ---------- reception ---------- */
  async function reception() {
    await Promise.all([loadSetup(), loadDoctors()]);
    const all = await visits();
    const waiting = all.filter((v) => v.data.state === 'WAITING').length;
    const unpaid = all.filter((v) => !v.data.invoiceId && total(v.data.lines) > 0 && v.data.state !== 'ARCHIVED').length;
    const p = view.patient, profile = (view.profile && view.profile.data) || {}, visit = view.visit;
    const field = (label, value) => `<label>${label}<input readonly value="${esc(value || '')}"></label>`;
    S().main('الإستقبال', `
      <div class="cs-card cs-buttons">${button('🔍 بحث', 'search')}${button('＋ مريض جديد', 'newPatient', '', 'cs-primary')}${button(`إنتظار الدفع (${unpaid})`, 'unpaid')}${button(`🕘 الانتظار (${waiting})`, 'waiting')}
        <a class="cs-btn" href="/finance/">الفواتير</a>${button('فواتير آجل', 'deferred')}${button('موافقات العميل', 'consents')}</div>
      <div id="cs-panel"></div>
      <div class="cs-card"><div class="cs-form">${field('رقم الملف', p && p.patientNumber)}${field('الإسم', p && fullName(p))}${field('الجنسية', p && (profile.nationality || ''))}
        ${field('العمر', p && age(p.dateOfBirth))}${field('رقم التواصل', p && p.phone)}${field('الجنس', p && ({ MALE: 'ذكر', FEMALE: 'أنثى' }[p.gender] || p.gender))}${field('الشركة', profile.company)}${field('ملاحظات', profile.notes)}</div>
        ${p ? `<p class="cs-buttons">${button('✎ تعديل', 'editPatient')}${button('إرسال رسالة ترحيب', 'welcome')}${button('Print QR', 'qr')}${button('＋ زيارة جديدة', 'newVisit', '', 'cs-primary')}</p>` : ''}</div>
      <div class="cs-card"><div class="cs-form">${field('رقم الزيارة', visit && visit.number)}${field('التاريخ', visit && visit.data.date)}${field('الطبيب', visit && visit.data.doctor)}</div>
        <p class="cs-buttons">${button('سجل الزيارات', 'history')}${button('الأطباء', 'doctors')}${visit ? button('تغيير الطبيب', 'changeDoctor') + button('فتح الزيارة', 'openVisit', visit.id) : ''}</p></div>
      <div class="cs-card cs-buttons">${button('قائمة الأسعار', 'prices')}${button('انتظار الأطباء', 'waiting')}${button('المواعيد المحجوزة', 'booked')}</div>`);
  }

  function visitTable(list) {
    return S().table(['الزيارة', 'التاريخ', 'رقم الملف', 'المريض', 'العيادة', 'الطبيب', 'المبلغ', 'الحالة', ''], list.map((v) => {
      const d = v.data;
      return `<tr><td>${esc(v.number)}</td><td>${esc(d.date)}</td><td>${esc(d.fileNumber)}</td><td>${esc(d.patientName)}</td><td>${esc(CLINICS[d.clinic])}</td><td>${esc(d.doctor)}</td><td>${money(total(d.lines))}</td><td>${STATES[d.state]}${d.invoiceId ? ' · مفوترة' : ''}</td><td><div class="cs-actions">${button('فتح', 'openVisit', v.id)}${d.state === 'WAITING' ? button('نقل إلى تمت', 'done', v.id, 'cs-primary') : ''}${d.state === 'DONE' ? button('أرشفة', 'archive', v.id) : ''}</div></td></tr>`;
    }));
  }

  async function queue(item, clinic, state = 'WAITING') {
    await Promise.all([loadSetup(), loadDoctors()]);
    const all = (await visits()).filter((v) => v.data.clinic === clinic);
    const count = (s) => all.filter((v) => v.data.state === s).length;
    view.queue = { item, clinic, state };
    S().main(item.label, `<div class="cs-card cs-buttons">${Object.entries(STATES).map(([s, label]) => button(`${label} (${count(s)})`, 'tab', s, s === state ? 'cs-primary' : '')).join('')}
      <a class="cs-btn" href="/appointments/">المواعيد</a><a class="cs-btn" href="/clinical-work/">المختبر والأشعة</a></div><div id="cs-panel"></div>${visitTable(all.filter((v) => v.data.state === state))}`);
  }

  function patientForm() {
    const p = view.patient, d = (p && view.profile && view.profile.data) || {};
    const dob = p && p.dateOfBirth ? String(p.dateOfBirth).slice(0, 10) : '';
    show(`<form class="cs-card" data-reception="patient" data-edit="${p ? '1' : ''}"><h2>${p ? 'تعديل بيانات المريض' : 'مريض جديد'}</h2><div class="cs-form">
      ${select('paymentType', 'نوع التعامل', ['كاش', 'تأمين', 'العقود'], d.paymentType || 'كاش')}
      ${input('patientNumber', 'رقم الملف', p ? p.patientNumber : '', 'text', 'placeholder="يُولَّد تلقائيًا"')}
      ${select('docType', 'نوع الوثيقة', ['هوية سعودية', 'إقامة', 'جواز سفر', 'هوية خليجية'], d.docType || 'هوية سعودية', true)}
      ${input('nationalId', 'رقم الهوية', p && p.nationalId, 'text', 'required inputmode="numeric"')}
      ${input('nationality', 'الجنسية', d.nationality || 'سعودى', 'text', 'required')}
      ${input('name', 'الإسم (الأول والأخير على الأقل)', p ? fullName(p) : '', 'text', 'required')}
      ${input('phone', 'رقم التواصل', p && p.phone, 'tel', 'required')}
      ${select('gender', 'الجنس', [['MALE', 'ذكر'], ['FEMALE', 'أنثى']], p && p.gender, true)}
      <label>تاريخ الميلاد *<input type="date" name="dateOfBirth" value="${esc(dob)}" max="${S().today()}" required><small data-hijri>${esc(hijri(dob))}</small></label>
      <label>العمر<input readonly data-age value="${esc(age(dob))}"></label>
      ${select('salesRep', 'مندوب المبيعات', view.setup.salesReps.map((r) => [r.id, r.label]), d.salesRep)}
      ${select('referral', 'كيف تعرف علينا', ['صديق', 'إنستقرام', 'سناب شات', 'تيك توك', 'قوقل', 'إعلان', 'أخرى'], d.referral)}
      ${select('maritalStatus', 'الحالة الاجتماعية', ['أعزب', 'متزوج', 'مطلق', 'أرمل'], d.maritalStatus)}
      ${input('profession', 'المهنة', d.profession)}${input('religion', 'الديانة', d.religion)}${input('company', 'العميل / الشركة', d.company)}
      ${input('insuranceClass', 'الكلاس', d.insuranceClass)}${input('copayPercent', 'نسبة التحمل %', d.copayPercent, 'number', 'min="0" max="100" step="0.01"')}
      ${input('patientShare', 'تحمل المريض', d.patientShare, 'number', 'min="0" step="0.01"')}${input('maxCoverage', 'أقصى حد تغطية فى الزيارة', d.maxCoverage, 'number', 'min="0" step="0.01"')}
      ${input('insuranceCard', 'رقم بطاقة التأمين', d.insuranceCard)}${input('contractNumber', 'رقم العقد', d.contractNumber)}${input('expiry', 'تاريخ الصلاحية', d.expiry, 'date')}${input('notes', 'ملاحظات', d.notes)}
      </div><p><button class="cs-primary">حفظ</button> ${button('إلغاء', 'closePanel')}</p></form>`);
  }

  async function savePatient(values, editing) {
    const parts = values.name.trim().split(/\s+/);
    if (parts.length < 2) throw new Error('اكتب الاسم الأول والأخير.');
    const body = {
      firstName: parts[0], middleName: parts.slice(1, -1).join(' ') || null, lastName: parts[parts.length - 1],
      phone: values.phone.trim(), gender: values.gender, dateOfBirth: values.dateOfBirth, nationalId: values.nationalId.trim(),
    };
    let patient;
    if (editing) patient = await patch('/patients/' + view.patient.id, { ...body, patientNumber: values.patientNumber.trim() || view.patient.patientNumber });
    else {
      const patientNumber = values.patientNumber.trim() || (await post('/clinic-reception/file-numbers')).fileNumber;
      patient = await post('/patients', { ...body, patientNumber });
    }
    view.patient = patient.patient || patient;
    if (!editing) { view.profile = null; view.visit = null; }
    const data = { patientId: view.patient.id };
    ['paymentType', 'docType', 'nationality', 'salesRep', 'referral', 'maritalStatus', 'profession', 'religion', 'company', 'insuranceClass', 'insuranceCard', 'contractNumber', 'expiry', 'notes']
      .forEach((key) => { if (values[key]) data[key] = values[key].trim(); });
    ['copayPercent', 'patientShare', 'maxCoverage'].forEach((key) => { if (values[key] !== '') data[key] = Number(values[key]); });
    if (view.profile) await patch('/clinic-reception/patientProfile/' + view.profile.id, { version: view.profile.version, data });
    else await post('/clinic-reception/patientProfile', { data });
    await selectPatient(view.patient.id);
  }

  async function selectPatient(id) {
    const [patient, profiles, history] = await Promise.all([
      call('/patients/' + id), call('/clinic-reception/patientProfile?patientId=' + id), visits('?patientId=' + id),
    ]);
    view.patient = patient.patient || patient;
    view.profile = items(profiles)[0] || null;
    view.visit = history[0] || null;
  }

  function visitForm(record) {
    const d = record ? record.data : { date: S().today(), clinic: view.queue && view.queue.clinic, doctor: '', lines: [], paymentMethod: '' };
    const locked = Boolean(d.invoiceId);
    const patientName = record ? d.patientName : fullName(view.patient);
    const line = (l = {}) => `<div class="cs-line" data-line><label>الخدمة<input name="description" list="cs-prices" value="${esc(l.description || '')}" required></label><label>الكمية<input type="number" name="quantity" min="1" step="1" value="${esc(l.quantity || 1)}" required></label><label>السعر<input type="number" name="price" min="0" step="0.01" value="${esc(l.price ?? '')}" required></label>${locked ? '' : button('حذف السطر', 'removeLine', '', 'cs-danger')}</div>`;
    view.editingVisit = record || null;
    view.newLine = line;
    show(`<form class="cs-card" data-reception="visit"><h2>${record ? 'زيارة ' + esc(record.number) : 'زيارة جديدة'} — ${esc(patientName)}</h2><fieldset ${locked ? 'disabled' : ''}>
      <div class="cs-form">${input('date', 'التاريخ', d.date, 'date', 'required')}${select('clinic', 'العيادة', Object.entries(CLINICS), d.clinic, true)}
      <label>الطبيب *<input name="doctor" list="cs-doctors" value="${esc(d.doctor)}" required></label>${select('paymentMethod', 'طريقة الدفع', PAYMENTS, d.paymentMethod)}${input('notes', 'ملاحظات', d.notes)}</div>
      <h3>الخدمات</h3><div data-visit-lines>${(d.lines || []).map(line).join('')}</div>${button('+ خدمة', 'addLine')}
      <p><button class="cs-primary">حفظ الزيارة</button></p></fieldset>
      <p class="cs-buttons">${d.invoiceId ? button('الفاتورة / طباعة', 'invoice', record.id, 'cs-primary') : record ? button('إصدار فاتورة', 'invoiceStart', record.id, 'cs-primary') : ''}${button('إغلاق', 'closePanel')}</p>
      <datalist id="cs-doctors">${view.doctors.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <datalist id="cs-prices">${view.setup.priceList.map((p) => `<option value="${esc(p.data.name)}">${esc(p.data.price)}</option>`).join('')}</datalist></form><div id="cs-invoice"></div>`);
  }

  function visitData(form) {
    const values = Object.fromEntries(new FormData(form));
    const record = view.editingVisit;
    const base = record ? { ...record.data } : { patientId: view.patient.id, patientName: fullName(view.patient), fileNumber: view.patient.patientNumber, state: 'WAITING' };
    const lines = [...form.querySelectorAll('[data-line]')].map((row) => ({
      description: row.querySelector('[name=description]').value.trim(),
      quantity: Number(row.querySelector('[name=quantity]').value), price: Number(row.querySelector('[name=price]').value),
    }));
    const data = { ...base, date: values.date, clinic: values.clinic, doctor: values.doctor.trim() };
    ['paymentMethod', 'notes'].forEach((key) => { if (values[key]) data[key] = values[key]; else delete data[key]; });
    if (lines.length) data.lines = lines; else delete data.lines;
    return data;
  }

  const getVisit = (id) => call('/clinic-reception/visit/' + id);
  async function updateVisit(id, change) {
    const record = await getVisit(id);
    await patch('/clinic-reception/visit/' + id, { version: record.version, data: { ...record.data, ...change } });
  }

  /* ---------- invoicing through the finance module ---------- */
  async function invoiceStart(id) {
    const record = await getVisit(id);
    if (!(record.data.lines || []).length) throw new Error('أضف خدمة واحدة على الأقل واحفظ الزيارة.');
    if (!record.data.paymentMethod) throw new Error('اختر طريقة الدفع واحفظ الزيارة.');
    const settings = await call('/finance/settings');
    if (!settings.version || !settings.numberingPolicy || !settings.lineRounding || !(settings.taxPolicies || []).length) {
      S().$('#cs-invoice').innerHTML = '<div class="cs-card">قبل أول فاتورة أكمل <a href="/finance/">إعدادات الفواتير في المالية</a>: الضريبة، التقريب، وترقيم الفواتير.</div>';
      return;
    }
    S().$('#cs-invoice').innerHTML = `<form class="cs-card" data-reception="invoice" data-id="${esc(id)}"><h2>إصدار فاتورة ${money(total(record.data.lines))} قبل الضريبة — ${esc(record.data.paymentMethod)}</h2><div class="cs-form">
      ${select('taxPolicyId', 'الضريبة', settings.taxPolicies.map((t) => [t.id, t.name]), settings.taxPolicies.length === 1 ? settings.taxPolicies[0].id : '', true)}
      ${settings.numberingPolicy.mode === 'MANUAL' ? input('manualInvoiceNumber', 'رقم الفاتورة', '', 'text', 'required') : ''}</div>
      <p>الفاتورة الصادرة لا يمكن تعديلها.</p><button class="cs-primary">إصدار</button></form>`;
  }

  async function issue(id, values) {
    const record = await getVisit(id);
    const data = record.data;
    const created = await S().api.createClinicInvoice(S().tenant(), {
      patientId: data.patientId, recipientName: data.patientName, invoiceDate: data.date, taxPolicyId: values.taxPolicyId,
      ...(values.manualInvoiceNumber ? { manualInvoiceNumber: values.manualInvoiceNumber } : {}),
      lines: data.lines.map((l) => ({ id: crypto.randomUUID(), description: l.description, quantityMilli: Math.round(l.quantity * 1000), unitPriceMinor: riyals(l.price) })),
    });
    // Link first: if a later step fails, the same invoice is resumed instead of duplicated.
    await updateVisit(id, { invoiceId: created.id });
    await finishInvoice(created.id, data.paymentMethod);
    location.hash = `invoice/${created.id}/${id}`;
  }

  async function finishInvoice(invoiceId, paymentMethod) {
    let invoice = await call('/finance/invoices/' + invoiceId);
    if (invoice.status === 'DRAFT') invoice = await S().api.reviewClinicInvoice(S().tenant(), invoiceId, invoice.version);
    if (invoice.status === 'REVIEWED') invoice = await S().api.issueClinicInvoice(S().tenant(), invoiceId, invoice.version);
    if (paymentMethod && paymentMethod !== 'آجل' && invoice.balanceDueMinor > 0) {
      await post(`/finance/invoices/${invoiceId}/manual-payments`, {
        expectedVersion: invoice.version, kind: 'SETTLEMENT', amountMinor: invoice.balanceDueMinor, receivedOn: S().today(), source: paymentMethod,
      });
    }
  }

  async function printInvoice(invoiceId, visitId) {
    await loadSetup();
    const visit = visitId ? await getVisit(visitId) : null;
    if (visit) await finishInvoice(invoiceId, visit.data.paymentMethod);
    const invoice = await call('/finance/invoices/' + invoiceId);
    const patient = invoice.patientId ? await call('/patients/' + invoice.patientId).then((r) => r.patient || r) : null;
    const profile = patient ? items(await call('/clinic-reception/patientProfile?patientId=' + patient.id))[0] : null;
    const qr = (await call('/clinic-erp/invoice-qr/' + invoiceId)).image;
    const s = (view.setup.printSettings && view.setup.printSettings.data) || { name: S().workspaceName(S().state.workspace) };
    const d = (visit && visit.data) || {};
    const totals = invoice.totals || {};
    const taxed = totals.taxMinor > 0;
    const info = [['رقم الفاتورة', invoice.invoiceNumber || invoice.manualInvoiceNumber], ['التاريخ', invoice.invoiceDate], ['إسم المريض', invoice.recipientName],
      ['رقم الملف', patient && patient.patientNumber], ['الجنسية', profile && profile.data.nationality], ['رقم الهوية', patient && patient.nationalId],
      ['تاريخ الميلاد', patient && String(patient.dateOfBirth || '').slice(0, 10)], ['العمر', patient && age(patient.dateOfBirth)],
      ['القسم', CLINICS[d.clinic]], ['الطبيب', d.doctor], ['رقم الزيارة', visit && visit.number]].filter(([, v]) => v);
    const sum = (label, value) => `<tr><td colspan="2">${label}</td><td>${value}</td></tr>`;
    S().main('الفاتورة', `<div class="cs-receipt">${s.header ? `<p class="cs-center">${esc(s.header)}</p>` : ''}${/^\/assets\//.test(s.logoUrl || '') ? `<img src="${esc(s.logoUrl)}" alt="">` : ''}
      <h2>${esc(s.name)}</h2>${s.taxNumber ? `<p class="cs-center">الرقم الضريبى ${esc(s.taxNumber)}</p>` : ''}<p class="cs-center"><strong>${taxed ? 'فاتورة ضريبية مبسطة' : 'فاتورة مبسطة'}</strong></p>
      <dl>${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <table><thead><tr><th>الصنف</th><th>الكمية</th><th>الإجمالى</th></tr></thead><tbody>${invoice.lines.map((l, i) => `<tr><td>${esc(l.description)}</td><td>${l.quantityMilli / 1000}</td><td>${money((totals.lineTotalsMinor || [])[i])}</td></tr>`).join('')}
      ${sum('الإجمالى', money(totals.subtotalMinor))}${sum('الضريبة', money(totals.taxMinor))}${sum('الصافى بعد الضريبة', money(totals.totalMinor))}
      ${(invoice.manualPayments || []).map((p) => sum(esc(p.source), money(p.amountMinor))).join('')}${invoice.balanceDueMinor > 0 ? sum('المتبقي (آجل)', money(invoice.balanceDueMinor)) : ''}</tbody></table>
      ${qr ? `<img class="cs-qr" src="${esc(qr)}" alt="QR">` : ''}<p>المشغل: ${esc(S().workspaceName(S().state.workspace))}<br>وقت الطباعة: ${esc(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' }))}</p>${s.footer ? `<p class="cs-center">${esc(s.footer)}</p>` : ''}</div>`,
    button('🖨 طباعة', 'print', '', 'cs-primary'));
  }

  /* ---------- booking search ---------- */
  async function booking(item) {
    const doctors = items(await S().api.listDoctors(S().tenant(), { limit: 100 }).catch(() => []));
    const today = S().today();
    view.doctorNames = new Map(doctors.map((d) => [d.id, d.displayName || (d.staff && d.staff.displayName) || '']));
    S().main(item.label, `<form class="cs-card" data-reception="booking"><div class="cs-form">
      ${select('doctorId', 'الأطباء', doctors.map((d) => [d.id, d.displayName || (d.staff && d.staff.displayName) || d.id]))}
      ${input('month', 'الشهر', '', 'month')}${input('from', 'من تاريخ', today, 'date', 'required')}${input('to', 'إلى تاريخ', today, 'date', 'required')}
      ${select('status', 'الحالة', [['SCHEDULED', 'محجوز'], ['CANCELLED', 'ملغي']])}</div>
      <p class="cs-buttons"><button class="cs-primary">🔍 بحث</button><a class="cs-btn" href="/appointments/">حجز جديد</a></p></form><div id="cs-panel"></div>`);
  }

  async function searchBookings(values) {
    let { from, to } = values;
    if (values.month) { from = values.month + '-01'; to = new Date(Date.UTC(Number(values.month.slice(0, 4)), Number(values.month.slice(5)), 0)).toISOString().slice(0, 10); }
    const result = items(await S().api.listAppointments(S().tenant(), {
      from: `${from}T00:00:00+03:00`, to: `${to}T23:59:59+03:00`, limit: 100,
      ...(values.doctorId ? { doctorId: values.doctorId } : {}), ...(values.status ? { status: values.status } : {}),
    }));
    const time = (v) => (v ? new Date(v).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' }) : '');
    // Appointments carry ids only, so resolve the names for display.
    const names = new Map(await Promise.all([...new Set(result.map((a) => a.patientId))].map(async (id) => {
      const patient = await call('/patients/' + id).then((r) => r.patient || r).catch(() => null);
      return [id, patient ? `${fullName(patient)} · ${patient.patientNumber}` : '—'];
    })));
    const doctor = (id) => (view.doctorNames && view.doctorNames.get(id)) || '—';
    panel().innerHTML = S().table(['الوقت', 'المريض', 'الطبيب', 'الحالة'], result.map((a) => `<tr><td>${esc(time(a.startsAt))}</td><td>${esc(names.get(a.patientId))}</td><td>${esc(doctor(a.doctorId))}</td><td>${a.status === 'CANCELLED' ? 'ملغي' : 'محجوز'}</td></tr>`));
  }

  async function bulkPrices() {
    const box = S().$('#cs-editor');
    box.innerHTML = '<form class="cs-card" data-reception="prices"><label>خدمة في كل سطر: الاسم - السعر<textarea name="lines" rows="10" required></textarea></label><p><button class="cs-primary">حفظ الكل</button></p></form>';
  }

  async function savePrices(values) {
    const latin = values.lines.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const rows = latin.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => [l, l.match(/^(.+?)\s*(?:\t|—|–|\||\s-\s)\s*(\d+(?:\.\d{1,2})?)\s*(?:ريال)?$/)]);
    const bad = rows.filter(([, m]) => !m).map(([l]) => l);
    if (bad.length) throw new Error('راجع هذه الأسطر: ' + bad.slice(0, 5).join(' / '));
    const known = new Set(items(await call('/clinic-erp/records/priceItem')).map((r) => r.data.name));
    for (const [, m] of rows) {
      if (known.has(m[1])) continue;
      await post('/clinic-erp/records/priceItem', { data: { name: m[1], price: Number(m[2]) } });
      known.add(m[1]);
    }
  }

  const actions = {
    search: () => show(`<form class="cs-card" data-reception="search"><div class="cs-form">${input('search', 'رقم الملف أو الاسم أو الجوال', '', 'search', 'required')}</div><p><button class="cs-primary">بحث</button></p><div data-results></div></form>`),
    pick: async (id) => { await selectPatient(id); await reception(); },
    newPatient: () => { view.patient = null; view.profile = null; view.visit = null; patientForm(); },
    editPatient: () => patientForm(),
    closePanel: () => { panel().innerHTML = ''; },
    newVisit: () => visitForm(null),
    openVisit: async (id) => visitForm(await getVisit(id)),
    addLine: () => S().$('[data-visit-lines]').insertAdjacentHTML('beforeend', view.newLine()),
    removeLine: (_, el) => el.closest('[data-line]').remove(),
    done: async (id) => { await updateVisit(id, { state: 'DONE' }); await S().render(); },
    archive: async (id) => { await updateVisit(id, { state: 'ARCHIVED' }); await S().render(); },
    tab: (state) => queue(view.queue.item, view.queue.clinic, state),
    unpaid: async () => show(visitTable((await visits()).filter((v) => !v.data.invoiceId && total(v.data.lines) > 0 && v.data.state !== 'ARCHIVED'))),
    waiting: async () => show(visitTable(await visits('?state=WAITING'))),
    history: async () => show(visitTable(await visits(view.patient ? '?patientId=' + view.patient.id : ''))),
    deferred: async () => {
      const list = items(await S().api.clinicRequest(S().tenant(), '/finance/invoices?status=ISSUED&limit=100')).filter((i) => i.balanceDueMinor > 0);
      show(S().table(['الفاتورة', 'التاريخ', 'العميل', 'المتبقي', ''], list.map((i) => `<tr><td>${esc(i.invoiceNumber || i.manualInvoiceNumber)}</td><td>${esc(i.invoiceDate)}</td><td>${esc(i.recipientName)}</td><td>${money(i.balanceDueMinor)}</td><td>${button('عرض', 'showInvoice', i.id)}</td></tr>`)));
    },
    showInvoice: (id) => { location.hash = 'invoice/' + id; },
    invoiceStart: (id) => invoiceStart(id),
    invoice: (id) => { location.hash = `invoice/${view.editingVisit.data.invoiceId}/${id}`; },
    consents: () => { location.hash = '6/4'; },
    welcome: () => {
      const digits = String(view.patient.phone || '').replace(/\D/g, '').replace(/^0/, '966');
      const text = `أهلًا ${view.patient.firstName}، سعداء بزيارتك لـ${S().workspaceName(S().state.workspace)}. رقم ملفك ${view.patient.patientNumber}.`;
      window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    },
    qr: async () => {
      const { image } = await call('/clinic-reception/qr?text=' + encodeURIComponent(view.patient.patientNumber));
      show(`<div class="cs-card cs-center"><img src="${esc(image)}" alt="QR"><p>${esc(fullName(view.patient))} — ${esc(view.patient.patientNumber)}</p>${button('طباعة', 'print')}</div>`);
    },
    print: () => window.print(),
    doctors: () => show(`<div class="cs-card">${view.doctors.length ? view.doctors.map((n) => `<p>${esc(n)}</p>`).join('') : '<p>لا يوجد أطباء مسجلون بعد.</p>'}<a class="cs-btn" href="/doctor-setup/">إدارة الأطباء</a></div>`),
    changeDoctor: async () => visitForm(await getVisit(view.visit.id)),
    prices: () => show(`<div>${S().table(['الخدمة', 'السعر'], view.setup.priceList.map((p) => `<tr><td>${esc(p.data.name)}</td><td>${esc(p.data.price)}</td></tr>`))}<p><a class="cs-btn" href="#6/7">تعديل قائمة الأسعار</a></p></div>`),
    booked: () => { location.hash = '6/5'; },
  };

  function fail(error) { S().message(error.message || 'تعذّر تنفيذ العملية.', true); }
  const root = document.getElementById('cs-app');
  let working = false;
  root.addEventListener('click', async (event) => {
    const el = event.target.closest('[data-r]');
    if (!el || working) return;
    S().message('');
    try { await actions[el.dataset.r](el.dataset.v, el); } catch (error) { fail(error); }
  });
  root.addEventListener('input', (event) => {
    if (event.target.name === 'dateOfBirth') {
      S().$('[data-hijri]').textContent = hijri(event.target.value);
      S().$('[data-age]').value = age(event.target.value);
    }
    // Picking a listed service fills in its price.
    if (event.target.name === 'description') {
      const match = view.setup.priceList.find((p) => p.data.name === event.target.value);
      if (match) event.target.closest('[data-line]').querySelector('[name=price]').value = match.data.price;
    }
  });
  root.addEventListener('submit', async (event) => {
    const form = event.target;
    const name = form.dataset.reception;
    if (!name) return;
    event.preventDefault();
    if (working) return;
    working = true;
    S().message('');
    const values = Object.fromEntries(new FormData(form));
    try {
      if (name === 'search') {
        const found = items(await S().api.listPatients(S().tenant(), { search: values.search, limit: 20 }));
        form.querySelector('[data-results]').innerHTML = S().table(['رقم الملف', 'الإسم', 'الجوال', ''], found.map((p) => `<tr><td>${esc(p.patientNumber)}</td><td>${esc(fullName(p))}</td><td>${esc(p.phone)}</td><td>${button('اختيار', 'pick', p.id, 'cs-primary')}</td></tr>`));
      } else if (name === 'patient') {
        await savePatient(values, form.dataset.edit === '1');
        await reception(); S().message('تم حفظ المريض.');
      } else if (name === 'visit') {
        const data = visitData(form), record = view.editingVisit;
        const saved = record
          ? await patch('/clinic-reception/visit/' + record.id, { version: record.version, data })
          : await post('/clinic-reception/visit', { data });
        const stored = await getVisit(saved.id);
        if (!record) view.visit = stored;
        visitForm(stored); S().message('تم حفظ الزيارة.');
      } else if (name === 'invoice') await issue(form.dataset.id, values);
      else if (name === 'booking') await searchBookings(values);
      else if (name === 'prices') { await savePrices(values); await S().render(); S().message('تم حفظ القائمة.'); }
    } catch (error) { fail(error); } finally { working = false; }
  });

  window.ClinicReception = {
    printInvoice,
    bulkPrices,
    pages: {
      reception, booking, bookingFlex: booking,
      dentalQueue: (item) => queue(item, 'DENTAL'),
      dermaQueue: (item) => queue(item, 'DERMA'),
    },
  };
})();
