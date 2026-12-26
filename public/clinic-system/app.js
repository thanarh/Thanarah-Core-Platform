(function () {
  'use strict';
  const api = window.ThanarahApi;
  const root = document.getElementById('cs-app');
  const page = (label, spec) => Object.assign({ label }, spec);
  const doc = (label, type) => page(label, { doc: type });
  const link = (label, href) => page(label, { href });
  const report = (label, ...keys) => page(label, { reports: keys });
  const action = (label, name) => page(label, { action: name });
  const MENU = [
    ['الحسابات العامة', [report('سجل القيود', 'journals'), doc('إنشاء قيد محاسبي', 'journal'), action('ترحيل القيود', 'postDrafts'), report('تقارير الحسابات العامة', 'trialBalance', 'ledger'), report('تقارير التشغيل', 'operating'), doc('الأرصدة الافتتاحية', 'opening'), action('إقفال السنة', 'yearClose')]],
    ['الأصول الثابتة', [doc('مجموعات الأصول', 'assetGroup'), doc('سجل الأصول', 'asset'), action('الإهلاكات', 'depreciation'), action('إنهاء الأصل', 'disposal'), report('تقارير الأصول الثابتة', 'assets')]],
    ['الإعدادات', [doc('بيانات الموردين', 'erpSupplier'), doc('شجرة الحسابات', 'account'), doc('مراكز التكلفة', 'costCenter'), doc('مصاريف أخرى', 'expenseType'), doc('مزودي الخدمة', 'provider'), doc('طرق الدفع', 'paymentMethod'), doc('مندوبي المبيعات', 'salesRep')]],
    ['إدارة النقدية', [doc('سندات الصرف', 'paymentVoucher'), doc('سندات القبض', 'receiptVoucher'), doc('تحويل النقدية', 'cashTransfer'), action('سندات النقدية', 'cashDocuments')]],
    ['المشتريات', [doc('طلب شراء', 'purchaseRequest'), doc('فاتورة شراء عامة', 'purchaseInvoice'), doc('مرتجع شراء عام', 'purchaseReturn'), doc('كارت صنف عام', 'item'), doc('مجموعات الأصناف', 'itemGroup'), report('التقارير', 'purchases')]],
    ['إدارة النظام', [action('كلمة السر', 'password'), link('إدارة الأطباء', '/doctor-setup/'), link('إدارة المشغلين', '/team-setup/'), link('المنتجات وصورها', '/studio/'), link('سحب البيانات من نظام قديم', '/data-pull/'), link('طلبات الحجز من الموقع', '/website-builder/')]],
    ['الجلدية والأسنان', [action('الإستقبال', 'reception'), doc('عروض الأسعار', 'quote'), action('عيادات الأسنان', 'dentalQueue'), action('عيادات الجلدية', 'dermaQueue'), doc('إدارة الصور والإقرارات', 'consent'), action('حجز المواعيد', 'booking'), action('حجز مواعيد - مرن', 'bookingFlex'), doc('قائمة الأسعار', 'priceItem'), doc('إعدادات طباعة الفاتورة', 'printSettings')]],
    ['حسابات الطبى', [report('التقارير', 'medical'), report('تقارير أمين الصندوق', 'cashier'), link('الخدمات', '/catalog-setup/'), link('إدارة الفواتير', '/finance/'), doc('سجل مرتجع الفواتير', 'invoiceReturn'), doc('خصم الخدمات', 'serviceDiscount'), doc('إدارة العقود', 'contract'), doc('الأرصدة الإفتتاحية', 'opening'), doc('سندات صرف', 'paymentVoucher'), doc('سندات قبض', 'receiptVoucher'), action('ترحيل الإيرادات', 'revenue')]]
  ];
  const REPORTS = { journals: 'سجل القيود', trialBalance: 'ميزان المراجعة', ledger: 'كشف حساب', operating: 'تقرير التشغيل', assets: 'تقرير الأصول', purchases: 'تقرير المشتريات', medical: 'فواتير العيادة', cashier: 'حركة أمين الصندوق' };
  const STATUS = { ACTIVE: 'فعال', DRAFT: 'غير مرحّل', POSTED: 'مرحّل', APPROVED: 'معتمد', REVERSED: 'معكوس', DISPOSED: 'منتهي' };
  const POSTABLE = ['journal', 'opening', 'paymentVoucher', 'receiptVoucher', 'cashTransfer', 'purchaseInvoice', 'purchaseReturn', 'invoiceReturn'];
  const state = { workspaces: [], workspace: null, definitions: [], options: {}, open: false, group: null, token: 0, editing: null };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const can = (code) => (state.workspace.permissionCodes || []).includes(code);
  const tenant = () => state.workspace.tenantId || state.workspace.id;
  const call = (path, options) => api.clinicRequest(tenant(), path, options);
  const erp = (path, method, body) => call('/clinic-erp' + path, method ? { method, body } : undefined);
  const workspaceName = (ws) => ws.name || ws.displayName || ws.tenantName || 'العيادة';
  const route = () => location.hash.slice(1).split('/').filter(Boolean).map(Number);
  const current = () => { const [g, i] = route(); return MENU[g] && MENU[g][1][i]; };
  const $ = (selector) => root.querySelector(selector);

  function drawer() {
    if (!state.open) return '';
    return `<div class="cs-shade" data-close></div><nav class="cs-drawer" aria-label="القائمة"><h2>${esc(workspaceName(state.workspace))}</h2><p>نظام الإدارة</p><button data-home class="cs-group">⌂ الرئيسية</button>${MENU.map(([title, items], g) => `<button class="cs-group" data-group="${g}" aria-expanded="${state.group === g}">▦ ${esc(title)}</button>${state.group === g ? items.map((item, i) => `<button class="cs-item" data-page="${g}/${i}">‹ ${esc(item.label)}</button>`).join('') : ''}`).join('')}</nav>`;
  }
  function paintDrawer() { $('#cs-drawer').innerHTML = drawer(); }
  function shell(content) {
    root.innerHTML = `<header class="cs-top"><button data-menu aria-label="القائمة">☰</button><button data-home>⌂ الرئيسية</button><span class="cs-spacer"></span><span class="cs-user">${esc(workspaceName(state.workspace))}</span>${state.workspaces.length > 1 ? '<button data-switch>تغيير العيادة</button>' : ''}<button data-logout>خروج</button></header><div id="cs-drawer">${drawer()}</div><main id="cs-main">${content}</main>`;
  }
  function message(text, isError) {
    const box = $('#cs-message');
    if (box) box.innerHTML = text ? `<div class="cs-msg ${isError ? 'cs-error' : ''}" role="${isError ? 'alert' : 'status'}">${esc(text)}</div>` : '';
    if (text && box) box.scrollIntoView({ block: 'nearest' });
  }
  const main = (title, body, buttons = '') => { $('#cs-main').innerHTML = `<div class="cs-head"><h1>${esc(title)}</h1>${buttons}</div><div id="cs-message"></div>${body}`; };
  const table = (columns, rows) => rows.length ? `<div class="cs-card cs-scroll"><table><thead><tr>${columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<div class="cs-card cs-empty">لا توجد بيانات بعد.</div>';

  async function optionsFor(type, fresh) {
    if (fresh || !state.options[type]) state.options[type] = (await erp('/options/' + type)).items;
    return state.options[type];
  }
  async function definitionFor(type) {
    if (type === 'consent') return (await call('/clinic-reception/consent')).definition;
    if (!state.definitions.length) state.definitions = (await erp('/definitions')).items;
    return state.definitions.find((d) => d.type === type);
  }
  const recordsPath = (type, id) => type === 'consent' ? '/clinic-reception/consent' + (id ? '/' + id : '') : '/clinic-erp/records/' + type + (id ? '/' + id : '');

  function fieldHtml(field, value) {
    const req = field.required ? 'required' : '';
    const attrs = `data-key="${field.key}" data-type="${field.type}" ${req}`;
    const wide = ['textarea', 'image'].includes(field.type) ? 'cs-wide' : '';
    let input;
    if (field.type === 'select' || field.type === 'ref') {
      const choices = field.type === 'select' ? field.options : (state.options[field.ref] || []).map((o) => [o.id, o.label]);
      input = `<select ${attrs}><option value="">— اختر —</option>${choices.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else if (field.type === 'textarea') input = `<textarea ${attrs} rows="2">${esc(value)}</textarea>`;
    else if (field.type === 'image') input = `<input type="file" accept="image/*" data-image="${field.key}"><input type="hidden" ${attrs} value="${esc(value)}">${value ? `<img class="cs-image" src="${esc(value)}" alt="${esc(field.label)}">` : ''}`;
    else {
      const type = field.type === 'date' ? 'date' : field.type === 'money' || field.type === 'number' ? 'number' : 'text';
      input = `<input type="${type}" ${type === 'number' ? 'min="0" step="0.01"' : ''} ${attrs} value="${esc(value)}">`;
    }
    return `<label class="${wide}">${esc(field.label)}${field.required ? ' *' : ''}${input}</label>`;
  }
  const lineHtml = (field, row) => `<div class="cs-line">${field.columns.map((c) => fieldHtml(c, row[c.key] ?? (c.type === 'number' ? 1 : ''))).join('')}<button type="button" class="cs-danger" data-remove-line>حذف السطر</button></div>`;
  function formHtml(def, record) {
    const data = record ? record.data : {};
    return `<form class="cs-card" data-record><div class="cs-form">${def.fields.map((f) => f.type === 'lines'
      ? `<div class="cs-wide" data-lines="${f.key}"><strong>${esc(f.label)}</strong><div data-rows>${(data[f.key] || [{}, ...(def.type === 'journal' || def.type === 'opening' ? [{}] : [])]).map((r) => lineHtml(f, r)).join('')}</div><button type="button" data-add-line="${f.key}">+ سطر</button></div>`
      : fieldHtml(f, data[f.key] ?? (f.type === 'date' && f.required && !record ? today() : ''))).join('')}</div><p><button class="cs-primary" type="submit">حفظ</button> <button type="button" data-cancel>إلغاء</button></p></form>`;
  }
  function readFields(container, fields) {
    const data = {};
    fields.forEach((f) => {
      if (f.type === 'lines') {
        data[f.key] = [...container.querySelector(`[data-lines="${f.key}"] [data-rows]`).children].map((row) => readFields(row, f.columns));
        return;
      }
      const input = container.querySelector(`[data-key="${f.key}"]`);
      const value = input ? input.value.trim() : '';
      if (value !== '') data[f.key] = f.type === 'money' || f.type === 'number' ? Number(value) : value;
    });
    return data;
  }

  async function showRecords(type, title) {
    const token = state.token;
    const def = await definitionFor(type);
    const result = await call(recordsPath(type));
    const refs = [];
    def.fields.forEach((f) => { if (f.type === 'ref') refs.push(f.ref); (f.columns || []).forEach((c) => c.type === 'ref' && refs.push(c.ref)); });
    await Promise.all([...new Set(refs)].map((r) => optionsFor(r, true)));
    if (token !== state.token) return;
    const shown = def.fields.filter((f) => !['lines', 'image', 'textarea'].includes(f.type)).slice(0, 4);
    const text = (f, v) => f.type === 'select' ? (f.options.find(([code]) => code === v) || [])[1] : f.type === 'ref' ? (state.options[f.ref].find((o) => o.id === v) || {}).label : v;
    const writable = type === 'consent' ? can('tenant.patients.manage') : can('tenant.finance.manage');
    const reviewer = can('tenant.finance.review');
    const isDoc = def.kind === 'document';
    const rows = result.items.map((r) => {
      const buttons = [];
      if (writable && (!isDoc || r.status === 'DRAFT') && r.status !== 'DISPOSED') buttons.push(`<button data-edit="${r.id}">تعديل</button><button class="cs-danger" data-delete="${r.id}">حذف</button>`);
      else buttons.push(`<button data-edit="${r.id}">عرض</button>`);
      if (isDoc && reviewer && r.status === 'DRAFT') buttons.push(`<button class="cs-primary" data-post="${r.id}">${def.posts ? 'ترحيل' : 'اعتماد'}</button>`);
      if (isDoc && reviewer && (r.status === 'POSTED' || r.status === 'APPROVED')) buttons.push(`<button class="cs-danger" data-reverse="${r.id}">${def.posts ? 'عكس' : 'إلغاء'}</button>`);
      return `<tr><td>${esc(r.number)}</td>${shown.map((f) => `<td>${esc(text(f, r.data[f.key]) ?? '—')}</td>`).join('')}<td>${esc(STATUS[r.status])}</td><td><div class="cs-actions">${buttons.join('')}</div></td></tr>`;
    });
    state.editing = { type, def, title, items: result.items };
    const add = (writable ? '<button class="cs-primary" data-new>+ إضافة</button>' : '')
      + (writable && type === 'priceItem' ? '<button data-bulk-prices>لصق قائمة كاملة</button>' : '');
    const seed = type === 'account' && writable ? '<button data-seed>إضافة الدليل الافتراضي</button>' : '';
    main(title, `<div id="cs-editor"></div>${table(['الرقم', ...shown.map((f) => f.label), 'الحالة', ''], rows)}`, add + seed);
  }
  async function openEditor(id) {
    const { type, def } = state.editing;
    const record = id ? await call(recordsPath(type, id)) : null;
    state.editing.record = record;
    $('#cs-editor').innerHTML = formHtml(def, record);
    const locked = record && (def.kind === 'document' ? record.status !== 'DRAFT' : record.status === 'DISPOSED');
    if (locked || !(type === 'consent' ? can('tenant.patients.manage') : can('tenant.finance.manage'))) {
      $('#cs-editor').querySelectorAll('input,select,textarea,[type=submit],[data-add-line],[data-remove-line]').forEach((el) => { el.disabled = true; });
    }
    $('#cs-editor').scrollIntoView({ block: 'start' });
  }

  function showReport(item) {
    const clinicOnly = ['medical', 'cashier'];
    main(item.label, `<form class="cs-card cs-filter" data-report><div class="cs-form">
      <label>التقرير<select name="key">${item.reports.map((k) => `<option value="${k}">${REPORTS[k]}</option>`).join('')}</select></label>
      ${item.reports.includes('ledger') ? '<label>الحساب (لكشف الحساب)<select name="account"></select></label>' : ''}
      <label>من<input type="date" name="from" value="${today().slice(0, 4)}-01-01" required></label><label>إلى<input type="date" name="to" value="${today()}" required></label></div>
      <p><button class="cs-primary" type="submit">عرض</button> <button type="button" data-print>طباعة</button></p></form><div id="cs-result"></div>`);
    if (item.reports.includes('ledger')) optionsFor('account', true).then((list) => { const select = $('[name=account]'); if (select) select.innerHTML = list.map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join(''); });
    state.reportBase = (key) => clinicOnly.includes(key) ? '/clinic-reports/' : '/reports/';
  }

  async function showAction(item) {
    const reviewer = can('tenant.finance.review');
    const name = item.action;
    if (window.ClinicReception && window.ClinicReception.pages[name]) { await window.ClinicReception.pages[name](item); return; }
    if (name === 'password') {
      main(item.label, '<form class="cs-card" data-password><div class="cs-form"><label>كلمة السر الحالية<input type="password" name="current" required autocomplete="current-password"></label><label>الجديدة (12 حرفًا على الأقل)<input type="password" name="next" minlength="12" required autocomplete="new-password"></label></div><p><button class="cs-primary">تغيير</button></p></form>');
      return;
    }
    if (name === 'postDrafts' || name === 'cashDocuments') {
      const token = state.token;
      const types = name === 'cashDocuments' ? ['paymentVoucher', 'receiptVoucher', 'cashTransfer'] : POSTABLE;
      await definitionFor('journal');
      const lists = await Promise.all(types.map((type) => erp('/records/' + type)));
      if (token !== state.token) return;
      const all = lists.flatMap((l) => l.items).filter((r) => name === 'cashDocuments' || r.status === 'DRAFT');
      const rows = all.map((r) => `<tr><td>${esc(r.number)}</td><td>${esc(state.definitions.find((d) => d.type === r.type).title)}</td><td>${esc(r.data.date)}</td><td>${esc(r.data.amount ?? '')}</td><td>${esc(r.data.party || r.data.memo || '')}</td><td>${esc(STATUS[r.status])}</td><td>${r.status === 'DRAFT' && reviewer ? `<button data-post-one="${r.type}/${r.id}">ترحيل</button>` : ''}</td></tr>`);
      main(item.label, table(['الرقم', 'النوع', 'التاريخ', 'المبلغ', 'البيان', 'الحالة', ''], rows));
      return;
    }
    if (!reviewer) { main(item.label, '<div class="cs-card cs-empty">هذه العملية تحتاج صلاحية اعتماد الحسابات.</div>'); return; }
    let fields = '';
    let note = '';
    if (name === 'yearClose') { fields = `<label>السنة<input type="number" name="year" value="${Number(today().slice(0, 4)) - 1}" required></label>`; note = 'الإقفال ينقل الإيرادات والمصروفات إلى الأرباح المبقاة ويمنع الترحيل في السنة المقفلة. لا يمكن التراجع عنه.'; }
    if (name === 'depreciation') { fields = `<label>الشهر<input type="month" name="month" value="${today().slice(0, 7)}" required></label>`; note = 'قسط ثابت لكل أصل قائم، ولا يتكرر لنفس الشهر.'; }
    if (name === 'revenue') { fields = `<label>من<input type="date" name="from" value="${today().slice(0, 8)}01" required></label><label>إلى<input type="date" name="to" value="${today()}" required></label>`; note = 'يرحّل الفواتير الصادرة وتحصيلاتها إلى الحسابات مرة واحدة فقط.'; }
    if (name === 'disposal') {
      const [assets, accounts] = await Promise.all([erp('/records/asset'), optionsFor('account', true)]);
      fields = `<label>الأصل<select name="assetId" required>${assets.items.filter((a) => a.status === 'ACTIVE').map((a) => `<option value="${a.id}">${esc(a.data.name)}</option>`).join('')}</select></label><label>تاريخ الإنهاء<input type="date" name="date" value="${today()}" required></label><label>مبلغ البيع<input type="number" name="proceeds" min="0" step="0.01" value="0" required></label><label>يُحصّل في<select name="cashAccount" required>${accounts.map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join('')}</select></label>`;
    }
    main(item.label, `<form class="cs-card" data-action-form="${name}"><p>${note}</p><div class="cs-form">${fields}</div><p><button class="cs-primary">تنفيذ</button></p></form>`);
  }

  function home() {
    $('#cs-main').innerHTML = `<div class="cs-welcome"><h1>${esc(workspaceName(state.workspace))}</h1><p><strong>مرحباً بك</strong><br>اختر القسم للوصول إلى الخدمات</p></div><div class="cs-tiles">${MENU.map(([title], g) => `<button class="cs-tile" data-open-group="${g}"><span>${esc(title)}</span><span>‹</span></button>`).join('')}</div>`;
  }
  async function render() {
    state.token += 1; state.open = false; state.editing = null; paintDrawer();
    const invoice = location.hash.match(/^#invoice\/([0-9a-f-]+)(?:\/([0-9a-f-]+))?$/i);
    if (invoice) return window.ClinicReception.printInvoice(invoice[1], invoice[2]).catch((error) => message(error.message, true));
    const item = current();
    if (!item) return home();
    try {
      if (item.href) { location.assign(item.href); return; }
      main(item.label, '<p class="cs-empty">جارٍ التحميل…</p>');
      if (item.doc) await showRecords(item.doc, item.label);
      else if (item.reports) showReport(item);
      else await showAction(item);
    } catch (error) { main(item.label, ''); message(error.message || 'تعذّر تحميل الصفحة.', true); }
  }
  async function busy(element, task, success) {
    const buttons = [...root.querySelectorAll('button')].filter((b) => !b.disabled);
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const result = await task();
      buttons.forEach((b) => { b.disabled = false; });
      if (success) await success(result);
    } catch (error) {
      buttons.forEach((b) => { b.disabled = false; });
      message(error.message || 'تعذّر تنفيذ العملية.', true);
    }
  }
  const reload = (text) => async () => { await render(); message(text); };

  root.addEventListener('click', (event) => {
    const el = event.target.closest('button,[data-close]');
    if (!el || el.disabled) return;
    const d = el.dataset;
    if ('menu' in d) { state.open = !state.open; paintDrawer(); }
    else if ('close' in d) { state.open = false; paintDrawer(); }
    else if ('group' in d) { state.group = state.group === Number(d.group) ? null : Number(d.group); paintDrawer(); }
    else if ('openGroup' in d) { state.group = Number(d.openGroup); state.open = true; paintDrawer(); }
    else if ('page' in d) { if (location.hash === '#' + d.page) render(); else location.hash = d.page; }
    else if ('home' in d) { if (location.hash) location.hash = ''; else render(); }
    else if ('switch' in d) choose();
    else if ('workspace' in d) enter(state.workspaces[Number(d.workspace)]);
    else if ('logout' in d) api.logout().catch(() => {}).then(() => { location.hash = ''; login(); });
    else if ('print' in d) window.print();
    else if ('new' in d) busy(el, () => openEditor(null));
    else if (d.edit) busy(el, () => openEditor(d.edit));
    else if ('cancel' in d) $('#cs-editor').innerHTML = '';
    else if (d.addLine) el.previousElementSibling.insertAdjacentHTML('beforeend', lineHtml(state.editing.def.fields.find((f) => f.key === d.addLine), {}));
    else if ('removeLine' in d) { if (el.closest('[data-rows]').children.length > 1) el.closest('.cs-line').remove(); }
    else if (d.delete && window.confirm('حذف هذا السجل؟')) busy(el, () => call(recordsPath(state.editing.type, d.delete), { method: 'DELETE' }), reload('تم الحذف.'));
    else if (d.post && window.confirm('بعد الترحيل أو الاعتماد لا يمكن التعديل. متابعة؟')) busy(el, () => erp(`/records/${state.editing.type}/${d.post}/post`, 'POST'), reload('تم.'));
    else if (d.postOne && window.confirm('ترحيل هذا المستند؟')) busy(el, () => erp(`/records/${d.postOne}/post`, 'POST'), reload('تم الترحيل.'));
    else if (d.reverse && window.confirm('سيُسجل قيد عكسي. متابعة؟')) busy(el, () => erp(`/records/${state.editing.type}/${d.reverse}/reverse`, 'POST'), reload('تم.'));
    else if ('bulkPrices' in d) window.ClinicReception.bulkPrices();
    else if ('seed' in d) busy(el, () => erp('/default-accounts', 'POST'), reload('أضيف الدليل الافتراضي.'));
  });
  root.addEventListener('change', (event) => {
    const key = event.target.dataset.image;
    const file = key && event.target.files[0];
    if (!file) return;
    const label = event.target.closest('label');
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      label.querySelector(`[data-key="${key}"]`).value = canvas.toDataURL('image/jpeg', 0.75);
      URL.revokeObjectURL(image.src);
    };
    image.onerror = () => message('تعذّر قراءة الصورة.', true);
    image.src = URL.createObjectURL(file);
  });
  root.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.reception) return;
    const values = Object.fromEntries(new FormData(form));
    if ('login' in form.dataset) {
      api.login(values.email, values.password).then(boot).catch((error) => login(error.message || 'تعذّر تسجيل الدخول.'));
    } else if ('record' in form.dataset) {
      const { type, def, record } = state.editing;
      const data = readFields(form, def.fields);
      busy(form, () => call(recordsPath(type, record && record.id), { method: record ? 'PATCH' : 'POST', body: record ? { version: record.version, data } : { data } }), reload('تم الحفظ.'));
    } else if ('report' in form.dataset) {
      const query = new URLSearchParams({ from: values.from, to: values.to });
      if (values.key === 'ledger' && values.account) query.set('account', values.account);
      message('');
      busy(form, () => erp(state.reportBase(values.key) + values.key + '?' + query), (result) => {
        $('#cs-result').innerHTML = table(result.columns, result.rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`));
      });
    } else if ('password' in form.dataset) {
      busy(form, () => api.changePassword(values.current, values.next), () => { form.reset(); message('تم تغيير كلمة السر.'); });
    } else if (form.dataset.actionForm) {
      const name = form.dataset.actionForm;
      if (name === 'yearClose' && !window.confirm('إقفال السنة لا يمكن التراجع عنه. متابعة؟')) return;
      const paths = { yearClose: '/year-close', depreciation: '/depreciation', revenue: '/revenue-posting', disposal: '/asset-disposals' };
      if (values.year) values.year = Number(values.year);
      if (values.proceeds !== undefined) values.proceeds = Number(values.proceeds);
      busy(form, () => erp(paths[name], 'POST', values), (result) => message(result.posted === undefined ? 'تمت العملية.' : `تم ترحيل ${result.posted} قيد.`));
    }
  });
  window.addEventListener('hashchange', () => { if (state.workspace) render(); });

  function login(error) {
    state.workspace = null;
    root.innerHTML = `<main><form class="cs-card" data-login><h1>تسجيل الدخول</h1>${error ? `<div class="cs-msg cs-error">${esc(error)}</div>` : ''}<div class="cs-form"><label>البريد الإلكتروني<input type="email" name="email" required dir="ltr"></label><label>كلمة السر<input type="password" name="password" required></label></div><p><button class="cs-primary">دخول</button></p></form></main>`;
  }
  function choose() {
    state.workspace = null;
    root.innerHTML = `<main><div class="cs-card"><h1>اختر العيادة</h1>${state.workspaces.map((w, i) => `<p><button data-workspace="${i}">${esc(workspaceName(w))}</button></p>`).join('') || '<p>لا توجد عيادة مرتبطة بصلاحية مالية أو ملفات مرضى. </p>'}</div></main>`;
  }
  function enter(workspace) {
    state.workspace = workspace; state.definitions = []; state.options = {};
    shell(''); render();
  }
  async function boot() {
    try {
      if (!(await api.restoreSession())) return login();
      const result = await api.listWorkspaces();
      state.workspaces = (result.items || result || []).filter((w) => (w.permissionCodes || []).some((c) => c === 'tenant.finance.read' || c === 'tenant.patients.read'));
      if (state.workspaces.length === 1) enter(state.workspaces[0]); else choose();
    } catch (error) { login(error.message); }
  }
  window.ClinicSystem = { root, state, $, esc, today, can, call, erp, main, table, message, busy, reload, render, definitionFor, fieldHtml, lineHtml, readFields, workspaceName, tenant, api };
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState === 'complete') boot();
})();
