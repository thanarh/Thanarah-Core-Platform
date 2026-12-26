(function () {
  'use strict';
  const api = window.ThanarahApi;
  const root = document.getElementById('studio-app');
  const permission = 'tenant.websites.manage';
  const state = {
    locale: (() => { try { return localStorage.getItem('thanarah.ui-language') || 'ar'; } catch (_) { return 'ar'; } })(),
    screen: 'loading', workspaces: [], workspace: null, projects: [], project: null,
    products: [], orders: [], records: [], section: 'products', loading: false,
    error: '', epoch: 0, busy: false, authenticated: false
  };
  const text = {
    ar: {
      studio:'مساحة ثنارة', subtitle:'مساحة عملك', projects:'مشاريعك', projectsLead:'واجهة صغيرة لأعمالك، داخل مساحة العيادة الموثوقة نفسها.',
      newProject:'مشروع جديد', kinds:'نوع البداية', STORE:'متجر', SAAS_SYSTEM:'طلبات اشتراك', BOOKING_APP:'طلبات حجز', CRM_SYSTEM:'إدارة العملاء',
      STORE_desc:'كتالوج منتجات وطلبات شراء غير مدفوعة.', SAAS_SYSTEM_desc:'طلبات باقات تُتابع يدويًا؛ لا توجد فوترة متكررة.',
      BOOKING_APP_desc:'استقبال طلبات موعد فقط؛ لا يُعد الطلب موعدًا مؤكدًا.', CRM_SYSTEM_desc:'سجلات تواصل وعملاء محفوظة داخل مساحة العمل.',
      unpublished:'غير منشور', published:'منشور', publish:'نشر المشروع', unpublish:'إلغاء النشر', manage:'إدارة', workspace:'مساحة العمل',
      switchWorkspace:'تغيير المساحة', logout:'تسجيل الخروج', products:'المنتجات', orders:'الطلبات', records:'السجلات',
      settings:'الإعدادات', viewPublic:'فتح الصفحة العامة', emptyProjects:'ابدأ بمشروعك الأول', emptyProjectsBody:'لا توجد مشاريع بعد. أنشئ بداية تناسب طريقة عملك.',
      noProducts:'لا توجد عناصر في الكتالوج', noProductsBody:'أضف أول منتج أو باقة بنفسك. لن نضيف بيانات تجريبية.',
      noOrders:'لا توجد طلبات بعد', noRecords:'لا توجد سجلات بعد', addProduct:'إضافة عنصر', addRecord:'إضافة سجل',
      name:'الاسم', tagline:'وصف قصير', slug:'الرابط المختصر', color:'اللون الأساسي', kind:'نوع المشروع',
      productName:'اسم العنصر', description:'الوصف', price:'السعر (ريال سعودي)', productKind:'نوع العنصر', stock:'المخزون المتاح',
      PHYSICAL:'منتج مادي', DIGITAL:'منتج رقمي', SERVICE:'خدمة', SUBSCRIPTION_PLAN:'باقة اشتراك', available:'المتاح',
      customer:'العميل', phone:'رقم الهاتف', notes:'ملاحظات', status:'الحالة', date:'التاريخ', reference:'المرجع',
      total:'الإجمالي', actions:'الإجراءات', NEW:'جديد', CONFIRMED:'مؤكد', FULFILLED:'مكتمل', CANCELLED:'ملغي',
      CONTACTED:'تم التواصل', ACTIVE:'نشط', CLOSED:'مغلق', confirm:'تأكيد', fulfill:'إكمال', cancel:'إلغاء',
      edit:'تعديل', delete:'حذف', save:'حفظ', create:'إنشاء', close:'إغلاق', retry:'إعادة المحاولة',
      signIn:'تسجيل الدخول', email:'البريد الإلكتروني', password:'كلمة المرور', loginHint:'استخدم حساب ثنارة الحالي للوصول إلى مساحة عملك.',
      noWorkspace:'لا توجد مساحة عمل متاحة', noWorkspaceHint:'سجّل الدخول بحساب مرتبط بمساحة عيادة للمتابعة.',
      noPermission:'لا تملك صلاحية إدارة Studio', permissionHint:'تحتاج مساحة العمل إلى صلاحية tenant.websites.manage.',
      chooseWorkspace:'اختر مساحة العمل', chooseHint:'اختر الحساب الذي ستُحفظ فيه المشاريع والسجلات.', noProjectsError:'تعذّر تحميل المشاريع.',
      error:'حدث خطأ', loading:'جارٍ التحميل…', saving:'جارٍ الحفظ…', retryLoad:'تعذّر تحميل البيانات. حاول مرة أخرى.',
      priceHelp:'السعر المُدخل كما هو، دون احتساب ضريبة مضافة هنا.', stockHelp:'عدد الوحدات المتاحة للطلب.',
      ordersNote:'الطلبات غير مدفوعة. لا تتم معالجة أي دفعة أو تحصيل عبر هذه الصفحة.',
      requestsNote:'السجلات محفوظة كطلبات أو بيانات تشغيلية، وليست حجوزات مؤكدة أو فوترة متكررة.',
      requestForm:'معلومات السجل', scheduledAt:'وقت مقترح (اختياري)', plan:'الباقة المطلوبة',
      required:'يرجى تعبئة الحقول المطلوبة.', deleteConfirm:'هل تريد حذف هذا السجل؟', deleteProductConfirm:'حذف هذا العنصر؟',
      bulkAdd:'إضافة عدة أصناف', bulkLines:'صنف في كل سطر: الاسم - السعر', bulkStock:'المتاح من كل صنف', bulkBad:'راجع هذه الأسطر (الاسم - السعر):', bulkResult:'أُضيف: {added}، موجود من قبل: {skipped}',
      image:'صورة المنتج (اختياري)', badImage:'تعذّر قراءة الصورة. اختر JPG أو PNG.',
      productSaved:'تم حفظ العنصر.', productDeleted:'تم حذف العنصر.', recordSaved:'تم حفظ السجل.', recordDeleted:'تم حذف السجل.', projectSaved:'تم حفظ المشروع.', statusSaved:'تم تحديث الحالة.',
      currency:'ر.س', publicUnavailable:'هذه الصفحة غير متاحة أو لم تُنشر بعد.', publicLinkHint:'تظهر المشاريع المنشورة فقط.',
      editProject:'إعدادات المشروع', projectSlugHelp:'أحرف لاتينية وأرقام وشرطات فقط.', noPlans:'أنشئ باقة اشتراك أولًا.',
      inventory:'متوفر', nothing:'لا يوجد وصف', openMenu:'القائمة', goBack:'العودة للمشاريع', publishedInfo:'الصفحة العامة تعرض المنتجات المنشورة فقط.',
      orderStatusHelp:'يمكن تأكيد الطلب الجديد أو إلغاؤه؛ والطلب المؤكد يمكن إكماله أو إلغاؤه.',
      templateTitle:'بداية صادقة، وأدوات عملية', signinFail:'تعذّر تسجيل الدخول. تحقق من بياناتك وحاول مجددًا.',
      emptyRecordsBody:'أضف أول سجل يدويًا. ستبقى بياناتك ضمن مساحة العمل المختارة.',
      rename:'اسم المشروع', newKind:'اختر نوع المشروع', deleteRecord:'حذف السجل',
      preview:'معاينة المتجر', previewTitle:'معاينة شكل المتجر', previewReadOnly:'معاينة للقراءة فقط — لا يمكن إرسال طلبات أو تعديل البيانات من هنا.',
      publicUrl:'رابط الصفحة العامة', previewEmpty:'لا توجد منتجات لعرضها بعد.', previewProducts:'الكتالوج', previewAvailability:'المتاح'
    },
    en: {
      studio:'Thanarah Studio', subtitle:'Your workspace', projects:'Your projects', projectsLead:'A small business presence, inside the clinic workspace you already trust.',
      newProject:'New project', kinds:'A practical starting point', STORE:'Store', SAAS_SYSTEM:'Subscription requests', BOOKING_APP:'Booking requests', CRM_SYSTEM:'Customer records',
      STORE_desc:'A catalog and unpaid order requests.', SAAS_SYSTEM_desc:'Manually tracked plan requests; no recurring billing.',
      BOOKING_APP_desc:'Collect appointment requests only; a request is not a confirmed booking.', CRM_SYSTEM_desc:'Persisted contact and customer records for your team.',
      unpublished:'Unpublished', published:'Published', publish:'Publish project', unpublish:'Unpublish', manage:'Manage', workspace:'Workspace',
      switchWorkspace:'Change workspace', logout:'Sign out', products:'Products', orders:'Orders', records:'Records',
      settings:'Settings', viewPublic:'Open public page', emptyProjects:'Start with one project', emptyProjectsBody:'No projects yet. Create a useful starting point for your business.',
      noProducts:'Your catalog is empty', noProductsBody:'Add your first product or plan. Nothing is pre-filled.', addProduct:'Add item', addRecord:'Add record',
      name:'Name', tagline:'Short description', slug:'Public slug', color:'Primary color', kind:'Project type',
      productName:'Item name', description:'Description', price:'Price (SAR)', productKind:'Item type', stock:'Available stock',
      PHYSICAL:'Physical', DIGITAL:'Digital', SERVICE:'Service', SUBSCRIPTION_PLAN:'Subscription plan', available:'available',
      customer:'Customer', phone:'Phone', notes:'Notes', status:'Status', date:'Date', reference:'Reference',
      total:'Total', actions:'Actions', NEW:'New', CONFIRMED:'Confirmed', FULFILLED:'Fulfilled', CANCELLED:'Cancelled',
      CONTACTED:'Contacted', ACTIVE:'Active', CLOSED:'Closed', confirm:'Confirm', fulfill:'Fulfil', cancel:'Cancel',
      edit:'Edit', delete:'Delete', save:'Save', create:'Create', close:'Close', retry:'Try again',
      signIn:'Sign in', email:'Email', password:'Password', loginHint:'Use your existing Thanarah account to access your workspace.',
      noWorkspace:'No workspace available', noWorkspaceHint:'Sign in with an account linked to a clinic workspace.',
      noPermission:'Studio management access is required', permissionHint:'This workspace needs tenant.websites.manage.',
      chooseWorkspace:'Choose a workspace', chooseHint:'Choose where projects and records will be saved.', noProjectsError:'Could not load projects.',
      error:'Something went wrong', loading:'Loading…', saving:'Saving…', retryLoad:'Could not load this data. Please try again.',
      priceHelp:'The entered price is shown as-is; tax is not calculated here.', stockHelp:'Units currently available to request.',
      ordersNote:'Orders are unpaid. This page does not process or collect payments.',
      requestsNote:'Records are operational requests, not confirmed bookings or recurring billing.',
      requestForm:'Record details', scheduledAt:'Suggested time (optional)', plan:'Requested plan',
      required:'Please complete the required fields.', deleteConfirm:'Delete this record?', deleteProductConfirm:'Delete this item?',
      bulkAdd:'Add several items', bulkLines:'One item per line: name - price', bulkStock:'Available per item', bulkBad:'Check these lines (name - price):', bulkResult:'Added: {added}, already there: {skipped}',
      image:'Product photo (optional)', badImage:'Could not read this image. Choose a JPG or PNG.',
      productSaved:'Item saved.', productDeleted:'Item deleted.', recordSaved:'Record saved.', recordDeleted:'Record deleted.', projectSaved:'Project saved.', statusSaved:'Status updated.',
      currency:'SAR', publicUnavailable:'This page is unavailable or has not been published.', publicLinkHint:'Only published projects are visible here.',
      editProject:'Project settings', projectSlugHelp:'Use lowercase letters, numbers, and hyphens.', noPlans:'Create a subscription plan first.',
      inventory:'In stock', nothing:'No description', openMenu:'Menu', goBack:'Back to projects', publishedInfo:'The public page shows published products only.',
      orderStatusHelp:'A new order can be confirmed or cancelled; confirmed orders can be fulfilled or cancelled.',
      templateTitle:'A clear beginning. Useful tools.', signinFail:'Sign-in failed. Check your details and try again.',
      emptyRecordsBody:'Add your first record. It will be saved in the selected workspace.',
      rename:'Project name', newKind:'Choose a project type', deleteRecord:'Delete record',
      preview:'Store preview', previewTitle:'Store appearance preview', previewReadOnly:'Read-only preview — orders cannot be submitted and data cannot be changed here.',
      publicUrl:'Public page URL', previewEmpty:'There are no products to display yet.', previewProducts:'Catalog', previewAvailability:'Available'
    }
  };
  const t = key => (text[state.locale] || text.ar)[key] || key;
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const arr = result => Array.isArray(result) ? result : (result && Array.isArray(result.items) ? result.items : []);
  const workspaceName = ws => ws && (ws.name || ws.displayName || ws.tenantName || ws.tenantId) || '';
  const tenantId = () => state.workspace && (state.workspace.tenantId || state.workspace.id);
  const projectId = () => state.project && state.project.id;
  const kindLabel = kind => t(kind || '');
  const dateLabel = value => value ? new Intl.DateTimeFormat(state.locale === 'ar' ? 'ar-SA' : 'en', {dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '—';
  const apiHas = name => api && typeof api[name] === 'function';
  function saveLocale(locale) {
    state.locale = locale === 'en' ? 'en' : 'ar';
    document.documentElement.lang = state.locale;
    document.documentElement.dir = state.locale === 'ar' ? 'rtl' : 'ltr';
    try { localStorage.setItem('thanarah.ui-language', state.locale); } catch (_) {}
    window.dispatchEvent(new CustomEvent('thanarah:locale-changed', {detail:{locale:state.locale}}));
    render();
  }
  function langButton() { return `<button class="st-btn st-lang" type="button" data-action="language" aria-label="Switch language">${state.locale === 'ar' ? 'English' : 'العربية'}</button>`; }
  function toast(message, error) {
    const region = root.querySelector('.st-toast-region');
    if (!region) return;
    const item = document.createElement('div'); item.className = `st-toast${error ? ' is-error' : ''}`; item.setAttribute('role', error ? 'alert' : 'status'); item.textContent = message;
    region.append(item); window.setTimeout(() => item.remove(), 4000);
  }
  function base(content, options) {
    const opt = options || {};
    root.innerHTML = `<header class="st-top"><a class="st-brand" href="/"><img src="/assets/logo-mark.svg" alt=""><span><b>${esc(t('studio'))}</b><small>THANARAH · WORKSPACE</small></span></a>
      <div class="st-top-actions">${state.workspace ? `<span class="st-workspace-chip">${esc(workspaceName(state.workspace))}</span><button class="st-btn st-btn-quiet st-btn-sm" data-action="workspaces" type="button">${esc(t('switchWorkspace'))}</button>` : ''}${langButton()}${state.authenticated ? `<button class="st-btn st-btn-quiet st-btn-sm" data-action="logout" type="button">${esc(t('logout'))}</button>` : ''}</div></header>
      <div class="st-main">${content}</div><div class="st-toast-region" aria-live="polite" aria-atomic="true"></div>`;
    if (opt.dialog) root.insertAdjacentHTML('beforeend', opt.dialog);
  }
  function statePage(title, description, action, extra) {
    base(`<section class="st-state"><div class="st-state-card"><img src="/assets/logo-mark.svg" alt=""><span class="st-eyebrow">THANARAH STUDIO</span><h1>${esc(title)}</h1><p>${esc(description)}</p>${extra || ''}${action ? `<button class="st-btn st-btn-primary" type="button" data-action="${esc(action)}">${esc(t(action === 'retry' ? 'retry' : action))}</button>` : ''}</div></section>`);
  }
  function loginPage(error) {
    const html = `<form class="st-login-form" id="login-form"><label class="st-field"><span>${esc(t('email'))}</span><input class="st-input" name="email" type="email" autocomplete="username" required></label>
      <label class="st-field"><span>${esc(t('password'))}</span><input class="st-input" name="password" type="password" autocomplete="current-password" required></label>
      ${error ? `<p class="st-form-error" role="alert">${esc(error)}</p>` : ''}<button class="st-btn st-btn-primary" type="submit" ${state.busy ? 'disabled' : ''}>${esc(state.busy ? t('loading') : t('signIn'))}</button></form>`;
    statePage(t('signIn'), t('loginHint'), null, html);
  }
  function workspacesPage() {
    const can = state.workspaces.filter(ws => (ws.permissionCodes || []).includes(permission));
    const rows = can.map((ws, i) => `<button class="st-workspace-option" type="button" data-workspace="${i}"><span><strong>${esc(workspaceName(ws))}</strong><small>${esc(ws.slug || ws.tenantId || '')}</small></span><span aria-hidden="true">←</span></button>`).join('');
    base(`<section class="st-state"><div class="st-state-card"><img src="/assets/logo-mark.svg" alt=""><span class="st-eyebrow">THANARAH · STUDIO</span><h1>${esc(t('chooseWorkspace'))}</h1><p>${esc(t('chooseHint'))}</p>${can.length ? `<div class="st-workspaces">${rows}</div>` : `<h2>${esc(t('noWorkspace'))}</h2><p>${esc(t('noWorkspaceHint'))}</p><p class="st-footnote">${esc(t('permissionHint'))}</p>${state.authenticated?`<button class="st-btn st-btn-quiet" type="button" data-action="logout">${esc(t('logout'))}</button>`:''}`}</div></section>`);
  }
  function projectList() {
    const cards = state.projects.map(p => `<button class="st-project" type="button" data-project="${esc(p.id)}" style="--project-color:${/^#[0-9a-f]{6}$/i.test(p.primaryColor || '') ? esc(p.primaryColor) : '#20563c'}">
      <div class="st-project-top"><span class="st-kind">${esc(kindLabel(p.kind))}</span><span class="st-status ${p.published ? '' : 'st-status-unpublished'}">${esc(p.published ? t('published') : t('unpublished'))}</span></div>
      <h3>${esc(p.name)}</h3><p>${esc(p.tagline || t('templateTitle'))}</p><div class="st-project-meta"><span dir="ltr">/store/?slug=${esc(p.slug)}</span><span>${esc(t('manage'))} ←</span></div></button>`).join('');
    const content = `<div class="st-wrap"><div class="st-hero"><div><span class="st-eyebrow">THANARAH · SMALL BUSINESS STUDIO</span><h1>${esc(t('projects'))}</h1><p class="st-lead">${esc(t('projectsLead'))}</p></div><button class="st-btn st-btn-primary" type="button" data-action="new-project">＋ ${esc(t('newProject'))}</button></div>
      ${state.error ? `<div class="st-banner" role="alert">${esc(state.error)} <button class="st-btn st-btn-sm" data-action="retry" type="button">${esc(t('retry'))}</button></div>` : ''}
      ${state.projects.length ? `<div class="st-project-grid">${cards}</div>` : `<div class="st-empty"><div class="st-empty-inner"><div class="st-empty-mark">TS</div><h3>${esc(t('emptyProjects'))}</h3><p>${esc(t('emptyProjectsBody'))}</p><button class="st-btn st-btn-primary" data-action="new-project" type="button">${esc(t('newProject'))}</button></div></div>`}</div>`;
    base(content, {dialog: projectDialog()});
  }
  function projectDialog(project) {
    const p = project || {};
    return `<dialog class="st-dialog" id="project-dialog"><div class="st-dialog-inner"><div class="st-dialog-head"><div><h2>${esc(p.id ? t('editProject') : t('newProject'))}</h2><p>${esc(t('templateTitle'))}</p></div><button class="st-icon-btn" type="button" data-action="close-dialog" aria-label="${esc(t('close'))}">×</button></div>
      <form id="project-form" data-id="${esc(p.id || '')}"><div class="st-form-grid">
        <label class="st-field st-span-2"><span>${esc(t('name'))}</span><input class="st-input" name="name" value="${esc(p.name || '')}" required maxlength="80"></label>
        ${!p.id ? `<label class="st-field st-span-2"><span>${esc(t('kind'))}</span><select class="st-select" name="kind" required><option value="">${esc(t('newKind'))}</option>${['STORE','SAAS_SYSTEM','BOOKING_APP','CRM_SYSTEM'].map(k=>`<option value="${k}">${esc(t(k))}</option>`).join('')}</select></label>` : ''}
        <label class="st-field st-span-2"><span>${esc(t('tagline'))}</span><input class="st-input" name="tagline" value="${esc(p.tagline || '')}" maxlength="180"></label>
        ${!p.id ? `<label class="st-field"><span>${esc(t('slug'))}</span><input class="st-input" name="slug" dir="ltr" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required><small class="st-help">${esc(t('projectSlugHelp'))}</small></label>` : ''}
        <label class="st-field"><span>${esc(t('color'))}</span><input class="st-input" name="primaryColor" type="color" value="${esc(p.primaryColor || '#20563c')}" style="padding:5px"></label>
      </div><p class="st-form-error" data-form-error hidden></p><div class="st-form-actions"><button class="st-btn" type="button" data-action="close-dialog">${esc(t('close'))}</button><button class="st-btn st-btn-primary" type="submit">${esc(p.id ? t('save') : t('create'))}</button></div></form></div></dialog>`;
  }
  function sidebar() {
    const items = [...(state.project.kind === 'STORE' ? [['preview','01']] : []), ['products',state.project.kind === 'STORE'?'02':'01'], ...(state.project.kind === 'STORE' ? [['orders','03']] : []), ...(['BOOKING_APP','CRM_SYSTEM','SAAS_SYSTEM'].includes(state.project.kind) ? [['records','02']] : []), ['settings',state.project.kind === 'STORE'?'04':'03']];
    return `<aside class="st-side"><div class="st-side-card"><p class="st-side-title">${esc(t('manage'))}</p><nav class="st-nav">${items.map(([key,n])=>`<button type="button" data-section="${key}" aria-current="${state.section===key?'page':'false'}"><span class="st-nav-index">${n}</span>${esc(t(key))}</button>`).join('')}</nav></div><div class="st-side-card st-rail-note">${esc(state.project.kind === 'STORE' ? t('ordersNote') : t('requestsNote'))}</div></aside>`;
  }
  function productForm(product) {
    const p = product || {};
    return `<dialog class="st-dialog" id="item-dialog"><div class="st-dialog-inner"><div class="st-dialog-head"><div><h2>${esc(p.id ? t('edit') : t('addProduct'))}</h2><p>${esc(t('priceHelp'))}</p></div><button class="st-icon-btn" type="button" data-action="close-dialog">×</button></div>
    <form id="product-form" data-id="${esc(p.id || '')}"><label class="st-field"><span>${esc(t('productName'))}</span><input class="st-input" name="name" value="${esc(p.name || '')}" required maxlength="100"></label>
    <label class="st-field"><span>${esc(t('description'))}</span><textarea class="st-textarea" name="description" maxlength="1000">${esc(p.description || '')}</textarea></label>
    <div class="st-form-grid"><label class="st-field"><span>${esc(t('price'))}</span><input class="st-input" name="priceSar" type="number" min="0" step="0.01" value="${esc(p.priceSar ?? '')}" required></label>
    <label class="st-field"><span>${esc(t('productKind'))}</span><select class="st-select" name="kind">${['PHYSICAL','DIGITAL','SERVICE','SUBSCRIPTION_PLAN'].map(k=>`<option value="${k}" ${p.kind===k?'selected':''}>${esc(t(k))}</option>`).join('')}</select></label>
    <label class="st-field"><span>${esc(t('stock'))}</span><input class="st-input" name="stock" type="number" min="0" step="1" value="${esc(p.stock ?? 0)}"><small class="st-help">${esc(t('stockHelp'))}</small></label></div>
    <label class="st-field"><span>${esc(t('image'))}</span><input class="st-input" name="image" type="file" accept="image/jpeg,image/png,image/webp"></label>
    <p class="st-form-error" data-form-error hidden></p><div class="st-form-actions"><button class="st-btn" type="button" data-action="close-dialog">${esc(t('close'))}</button><button class="st-btn st-btn-primary" type="submit">${esc(t('save'))}</button></div></form></div></dialog>`;
  }
  // Photos are shrunk in the browser so a phone picture uploads as a small JPEG.
  async function smallImage(file) {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error(t('badImage')); });
    const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
  }
  function bulkForm() {
    return `<dialog class="st-dialog" id="bulk-dialog"><div class="st-dialog-inner"><div class="st-dialog-head"><div><h2>${esc(t('bulkAdd'))}</h2><p>${esc(t('priceHelp'))}</p></div><button class="st-icon-btn" type="button" data-action="close-dialog">×</button></div>
    <form id="bulk-form"><label class="st-field"><span>${esc(t('bulkLines'))}</span><textarea class="st-textarea" name="lines" rows="10" required></textarea></label>
    <div class="st-form-grid"><label class="st-field"><span>${esc(t('productKind'))}</span><select class="st-select" name="kind">${['SERVICE','PHYSICAL','DIGITAL'].map(k=>`<option value="${k}">${esc(t(k))}</option>`).join('')}</select></label>
    <label class="st-field"><span>${esc(t('bulkStock'))}</span><input class="st-input" name="stock" type="number" min="0" max="100000" step="1" value="100" required></label></div>
    <p class="st-form-error" data-form-error hidden></p><div class="st-form-actions"><button class="st-btn" type="button" data-action="close-dialog">${esc(t('close'))}</button><button class="st-btn st-btn-primary" type="submit">${esc(t('save'))}</button></div></form></div></dialog>`;
  }
  function parseBulkLines(value) {
    const latin = String(value).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const items = [], bad = [];
    latin.split('\n').map(line => line.trim()).filter(Boolean).forEach(line => {
      const match = line.match(/^(.+?)\s*(?:\t|—|–|\||\s-\s)\s*(\d+(?:\.\d{1,2})?)\s*(?:ريال|ر\.س|SAR)?$/i);
      const name = match ? match[1].trim() : '';
      if (name.length >= 2 && name.length <= 140 && Number(match[2]) <= 1000000) items.push({ name, priceSar: Number(match[2]) });
      else bad.push(line);
    });
    return { items, bad };
  }
  function recordForm(record) {
    const r = record || {}, booking = state.project.kind === 'BOOKING_APP', saas = state.project.kind === 'SAAS_SYSTEM';
    const plans = state.products.filter(p=>p.kind==='SUBSCRIPTION_PLAN');
    return `<dialog class="st-dialog" id="item-dialog"><div class="st-dialog-inner"><div class="st-dialog-head"><div><h2>${esc(r.id ? t('edit') : t('addRecord'))}</h2><p>${esc(t('requestsNote'))}</p></div><button class="st-icon-btn" type="button" data-action="close-dialog">×</button></div>
    <form id="record-form" data-id="${esc(r.id || '')}"><div class="st-form-grid">
      <label class="st-field"><span>${esc(t('name'))}</span><input class="st-input" name="name" value="${esc(r.name || '')}" required maxlength="120"></label>
      <label class="st-field"><span>${esc(t('phone'))}</span><input class="st-input" name="phone" type="tel" value="${esc(r.phone || '')}" required maxlength="40" dir="ltr"></label>
      <label class="st-field st-span-2"><span>${esc(t('notes'))}</span><textarea class="st-textarea" name="notes" maxlength="1500">${esc(r.notes || '')}</textarea></label>
      ${booking ? `<label class="st-field"><span>${esc(t('scheduledAt'))}</span><input class="st-input" name="scheduledAt" type="datetime-local" value="${r.scheduledAt ? esc(new Date(r.scheduledAt).toISOString().slice(0,16)) : ''}" required></label>` : ''}
      ${saas ? `<label class="st-field st-span-2"><span>${esc(t('plan'))}</span><select class="st-select" name="planId" required><option value="">${esc(t('newKind'))}</option>${plans.map(p=>`<option value="${esc(p.id)}" ${r.planId===p.id?'selected':''}>${esc(p.name)} — ${esc(money(p.priceSar))}</option>`).join('')}</select>${plans.length ? '' : `<small class="st-help">${esc(t('noPlans'))}</small>`}</label>` : ''}
      ${r.id ? `<label class="st-field"><span>${esc(t('status'))}</span><select class="st-select" name="status">${['NEW','CONTACTED','ACTIVE','CLOSED'].map(s=>`<option value="${s}" ${r.status===s?'selected':''}>${esc(t(s))}</option>`).join('')}</select></label>` : ''}
    </div><p class="st-form-error" data-form-error hidden></p><div class="st-form-actions"><button class="st-btn" type="button" data-action="close-dialog">${esc(t('close'))}</button><button class="st-btn st-btn-primary" type="submit">${esc(t('save'))}</button></div></form></div></dialog>`;
  }
  function money(value) { return `${new Intl.NumberFormat(state.locale === 'ar' ? 'ar-SA' : 'en', {maximumFractionDigits:2}).format(Number(value || 0))} ${t('currency')}`; }
  function renderProducts() {
    const rows = state.products.map(p=>`<article class="st-row">${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="" width="64" height="64" style="object-fit:cover;border-radius:10px">` : ''}<div class="st-row-main"><h3>${esc(p.name)} <span class="st-kind">${esc(t(p.kind))}</span></h3><p>${esc(p.description || t('nothing'))}</p></div><span class="st-price">${esc(money(p.priceSar))}</span><span class="st-muted">${esc(t('available'))}: ${esc(p.stock ?? '—')}</span><div class="st-row-actions"><button class="st-btn st-btn-sm" type="button" data-edit-product="${esc(p.id)}">${esc(t('edit'))}</button><button class="st-btn st-btn-danger st-btn-sm" type="button" data-delete-product="${esc(p.id)}">${esc(t('delete'))}</button></div></article>`).join('');
    return `<div class="st-content-head"><h2>${esc(t('products'))}</h2><div class="st-row-actions"><button class="st-btn st-btn-primary st-btn-sm" type="button" data-action="add-item">＋ ${esc(t('addProduct'))}</button>${state.project.kind === 'STORE' ? `<button class="st-btn st-btn-sm" type="button" data-action="bulk-add">${esc(t('bulkAdd'))}</button>` : ''}</div></div>
      ${state.products.length ? `<div class="st-list">${rows}</div>` : `<div class="st-empty"><div class="st-empty-inner"><div class="st-empty-mark">01</div><h3>${esc(t('noProducts'))}</h3><p>${esc(t('noProductsBody'))}</p><button class="st-btn st-btn-primary" data-action="add-item" type="button">${esc(t('addProduct'))}</button></div></div>`}
      <p class="st-footnote">${esc(t('priceHelp'))}</p>`;
  }
  function allowedOrderActions(order) {
    if (order.status === 'NEW') return [['CONFIRMED','confirm'],['CANCELLED','cancel']];
    if (order.status === 'CONFIRMED') return [['FULFILLED','fulfill'],['CANCELLED','cancel']];
    return [];
  }
  function renderOrders() {
    const rows = state.orders.map(o=>`<tr><td><strong>${esc(o.reference || '—')}</strong><br><span class="st-muted">${esc(dateLabel(o.createdAt))}</span></td><td>${esc(o.customerName || '—')}<br><bdi dir="ltr">${esc(o.customerPhone || '')}</bdi></td><td>${(o.items || []).map(i=>`${esc(i.name || i.productName || '')} × ${esc(i.quantity)}`).join('<br>') || '—'}${o.notes ? `<p class="st-muted">${esc(o.notes)}</p>` : ''}</td><td>${esc(money(o.totalSar))}</td><td><span class="st-status ${o.status==='NEW'?'st-status-new':''}">${esc(t(o.status))}</span></td><td>${allowedOrderActions(o).map(([s,label])=>`<button class="st-btn st-btn-sm ${s==='CANCELLED'?'st-btn-danger':''}" data-order-status="${s}" data-order-id="${esc(o.id)}" type="button">${esc(t(label))}</button>`).join('') || '—'}</td></tr>`).join('');
    return `<div class="st-content-head"><h2>${esc(t('orders'))}</h2><button class="st-btn st-btn-sm" type="button" data-action="reload">${esc(t('retry'))}</button></div><div class="st-banner">${esc(t('ordersNote'))}</div>
      ${state.orders.length ? `<div class="st-table-wrap" style="margin-top:14px"><table><thead><tr>${['reference','customer','products','total','status','actions'].map(k=>`<th>${esc(t(k))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="st-empty" style="margin-top:14px"><div class="st-empty-inner"><h3>${esc(t('noOrders'))}</h3><p>${esc(t('ordersNote'))}</p></div></div>`}`;
  }
  function renderRecords() {
    const rows = state.records.map(r=>`<article class="st-record"><div class="st-record-head"><div><h3>${esc(r.name)}</h3><span class="st-status ${r.status==='NEW'?'st-status-new':''}">${esc(t(r.status))}</span></div><div class="st-row-actions"><button class="st-btn st-btn-sm" data-edit-record="${esc(r.id)}" type="button">${esc(t('edit'))}</button><button class="st-btn st-btn-danger st-btn-sm" data-delete-record="${esc(r.id)}" type="button">${esc(t('delete'))}</button></div></div><p><bdi dir="ltr">${esc(r.phone)}</bdi></p>${r.notes ? `<p>${esc(r.notes)}</p>` : ''}<div class="st-record-foot"><span class="st-muted">${r.scheduledAt ? `${esc(t('date'))}: ${esc(dateLabel(r.scheduledAt))}` : r.planId ? `${esc(t('plan'))}: ${esc(state.products.find(p=>p.id===r.planId)?.name || '—')}` : ''}</span><span class="st-muted">${esc(dateLabel(r.createdAt))}</span></div></article>`).join('');
    return `<div class="st-content-head"><h2>${esc(t('records'))}</h2><button class="st-btn st-btn-primary st-btn-sm" type="button" data-action="add-item">＋ ${esc(t('addRecord'))}</button></div>
    <div class="st-banner">${esc(t('requestsNote'))}</div>${state.records.length ? `<div class="st-record-grid" style="margin-top:14px">${rows}</div>` : `<div class="st-empty" style="margin-top:14px"><div class="st-empty-inner"><h3>${esc(t('noRecords'))}</h3><p>${esc(t('emptyRecordsBody'))}</p><button class="st-btn st-btn-primary" data-action="add-item" type="button">${esc(t('addRecord'))}</button></div></div>`}`;
  }
  function renderSettings() {
    const p = state.project;
    return `<div class="st-content-head"><h2>${esc(t('settings'))}</h2><button class="st-btn st-btn-primary st-btn-sm" data-action="edit-project" type="button">${esc(t('editProject'))}</button></div>
      <div class="st-card st-panel"><div class="st-form-grid"><div><span class="st-muted">${esc(t('name'))}</span><h3>${esc(p.name)}</h3></div><div><span class="st-muted">${esc(t('kind'))}</span><h3>${esc(t(p.kind))}</h3></div><div><span class="st-muted">${esc(t('slug'))}</span><h3 dir="ltr">${esc(p.slug)}</h3></div><div><span class="st-muted">${esc(t('status'))}</span><h3>${esc(p.published ? t('published') : t('unpublished'))}</h3></div></div><p>${esc(p.tagline || '')}</p><p class="st-footnote">${esc(t('publishedInfo'))}</p></div>`;
  }
  function renderStorePreview() {
    const p = state.project;
    const accent = /^#[0-9a-f]{6}$/i.test(p.primaryColor || '') ? p.primaryColor : '#20563c';
    const products = state.products;
    const cards = products.map(item => `<article class="st-preview-product"><span class="st-kind">${esc(t(item.kind))}</span><h3>${esc(item.name)}</h3><p>${esc(item.description || t('nothing'))}</p><div class="st-preview-product-foot"><strong>${esc(money(item.priceSar))}</strong><span>${esc(t('previewAvailability'))}: ${esc(item.stock ?? '—')}</span></div></article>`).join('');
    return `<section class="st-preview-shell">
      <div class="st-content-head"><div><h2>${esc(t('previewTitle'))}</h2><p class="st-muted">${esc(t('previewReadOnly'))}</p></div></div>
      <div class="st-preview-frame" style="--preview-accent:${esc(accent)}">
        <div class="st-preview-browser"><span></span><span></span><span></span><bdi dir="ltr">${esc(p.publicUrl || `/store/?slug=${encodeURIComponent(p.slug || '')}`)}</bdi></div>
        <div class="st-preview-page">
          <header class="st-preview-brand"><img src="/assets/logo-mark.svg" alt=""><span>${esc(p.name)}</span></header>
          <section class="st-preview-hero"><span>${esc(t('STORE'))}</span><h3>${esc(p.name)}</h3><p>${esc(p.tagline || '')}</p></section>
          <div class="st-preview-catalog-head"><h3>${esc(t('previewProducts'))}</h3><span>${esc(String(products.length))}</span></div>
          ${products.length ? `<div class="st-preview-grid">${cards}</div>` : `<div class="st-preview-empty">${esc(t('previewEmpty'))}</div>`}
          <div class="st-preview-footnote">${esc(t('previewReadOnly'))}</div>
        </div>
      </div>
    </section>`;
  }
  function projectView() {
    const p = state.project;
    const publicUrl = p.publicUrl || `/store/?slug=${encodeURIComponent(p.slug || '')}`;
    const store = p.kind === 'STORE';
    const content = `<div class="st-wrap"><button class="st-btn st-btn-quiet st-btn-sm" type="button" data-action="back">${esc(t('goBack'))}</button>
      <div class="st-project-head" style="margin-top:14px"><div><span class="st-eyebrow">${esc(t(p.kind))}</span><h2>${esc(p.name)}</h2><p>${esc(p.tagline || '')}</p>${store ? `<div class="st-publication-row"><span class="st-status ${p.published ? '' : 'st-status-unpublished'}">${esc(p.published ? t('published') : t('unpublished'))}</span><div class="st-public-url"><span>${esc(t('publicUrl'))}</span><bdi dir="ltr">${esc(publicUrl)}</bdi></div></div>` : ''}</div><div class="st-project-actions">${p.published ? `<a class="st-btn${store ? ' st-btn-public-link' : ''}" href="${esc(publicUrl)}" target="_blank" rel="noopener">${esc(t('viewPublic'))} ↗</a>` : ''}<button class="st-btn st-btn-primary" type="button" data-action="toggle-publish" ${state.busy?'disabled':''}>${esc(state.busy ? t('saving') : t(p.published ? 'unpublish' : 'publish'))}</button></div></div>
      <div class="st-layout" style="margin-top:20px">${sidebar()}<section class="st-content">${state.error ? `<div class="st-banner" role="alert">${esc(state.error)} <button class="st-btn st-btn-sm" data-action="reload" type="button">${esc(t('retry'))}</button></div>` : ''}${state.loading ? `<div class="st-card st-panel"><div class="st-skeleton" style="width:34%;margin-inline-start:0"></div><div class="st-skeleton" style="width:88%"></div><div class="st-skeleton" style="width:70%"></div></div>` : state.section==='preview' && store ? renderStorePreview() : state.section==='products' ? renderProducts() : state.section==='orders' ? renderOrders() : state.section==='records' ? renderRecords() : renderSettings()}</section></div></div>`;
    const dialog = state.section === 'products' && ['STORE','SAAS_SYSTEM'].includes(p.kind) ? productForm() : state.section === 'records' ? recordForm() : '';
    base(content, {dialog: dialog + (state.section === 'settings' ? projectDialog(state.project) : '')});
  }
  function render() {
    if (state.screen === 'loading') { base(`<section class="st-state"><div class="st-state-card"><img src="/assets/logo-mark.svg" alt=""><div class="st-skeleton" style="width:55%"></div><div class="st-skeleton" style="width:82%"></div><p>${esc(t('loading'))}</p></div></section>`); return; }
    if (state.screen === 'login') { loginPage(state.error); return; }
    if (state.screen === 'workspaces') { workspacesPage(); return; }
    if (state.screen === 'permission') { statePage(t('noPermission'), t('permissionHint'), null); return; }
    if (state.screen === 'error') { statePage(t('error'), state.error || t('retryLoad'), 'retry'); return; }
    if (state.screen === 'projects') { projectList(); return; }
    if (state.screen === 'project') { projectView(); return; }
    statePage(t('error'), t('retryLoad'), 'retry');
  }
  async function loadProjects(epoch) {
    state.screen = 'loading'; state.error = ''; render();
    try {
      const response = await api.listStudioProjects(tenantId());
      if (epoch !== state.epoch) return;
      state.projects = arr(response); state.screen = 'projects';
    } catch (error) {
      if (epoch !== state.epoch) return;
      state.screen = 'error'; state.error = error && error.message || t('noProjectsError');
    }
    render();
  }
  async function loadProjectData(epoch) {
    state.loading = true; state.error = ''; render();
    try {
      const requests = [api.listStudioProducts(tenantId(), projectId())];
      if (state.project.kind === 'STORE') requests.push(api.listStudioOrders(tenantId(), projectId()));
      if (['BOOKING_APP','CRM_SYSTEM','SAAS_SYSTEM'].includes(state.project.kind)) requests.push(api.listStudioRecords(tenantId(), projectId()));
      const results = await Promise.all(requests);
      if (epoch !== state.epoch) return;
      state.products = arr(results[0]);
      let ix = 1;
      state.orders = state.project.kind === 'STORE' ? arr(results[ix++]) : [];
      state.records = ['BOOKING_APP','CRM_SYSTEM','SAAS_SYSTEM'].includes(state.project.kind) ? arr(results[ix]) : [];
    } catch (error) {
      if (epoch !== state.epoch) return;
      state.error = error && error.message || t('retryLoad');
    }
    state.loading = false; render();
  }
  async function chooseWorkspace(index) {
    const ws = state.workspaces.filter(x=>(x.permissionCodes || []).includes(permission))[index];
    if (!ws) return;
    state.epoch++; state.workspace = ws; state.project = null; state.projects = []; state.error = '';
    window.ThanarahWorkspaceNavigation?.setPermissions(
      ws.permissionCodes,
      ws.displayName || ws.slug || '',
    );
    await loadProjects(state.epoch);
  }
  async function boot() {
    render();
    if (!api || !apiHas('restoreSession') || !apiHas('listWorkspaces')) { state.screen='error'; state.error=t('retryLoad'); render(); return; }
    try {
      if (!(await api.restoreSession())) { state.authenticated=false; state.screen='login'; render(); return; }
      state.authenticated=true;
      const result = await api.listWorkspaces();
      state.workspaces = arr(result);
      const eligible = state.workspaces.filter(ws=>(ws.permissionCodes || []).includes(permission));
      if (!eligible.length) { state.screen = state.workspaces.length ? 'permission' : 'workspaces'; render(); return; }
      if (eligible.length === 1) await chooseWorkspace(0);
      else { state.screen='workspaces'; render(); }
    } catch (error) { state.screen='login'; state.error=error && error.message || t('retryLoad'); render(); }
  }
  function openDialog(id) { const dialog = root.querySelector(`#${id}`); if (dialog) dialog.showModal(); }
  function closeDialog() { root.querySelectorAll('dialog[open]').forEach(d=>d.close()); }
  function showFormError(form, message) { const node=form.querySelector('[data-form-error]'); if(node){node.textContent=message;node.hidden=false;} }
  function setBusy(form, on) { if (!form) return; form.querySelectorAll('button').forEach(b=>b.disabled=on); }
  async function mutate(form, task, success, reload) {
    const epoch = state.epoch;
    setBusy(form, true);
    try {
      await task();
      if (epoch !== state.epoch) return;
      closeDialog(); toast(t(success)); if(reload) await reload();
    }
    catch(error) { if (epoch === state.epoch) showFormError(form, error && error.message || t('retryLoad')); }
    finally { if (form.isConnected) setBusy(form, false); }
  }
  root.addEventListener('click', async event => {
    const btn = event.target.closest('button, a'); if (!btn) return;
    if (btn.dataset.action === 'language') { saveLocale(state.locale === 'ar' ? 'en' : 'ar'); return; }
    if (btn.dataset.action === 'retry') { if(state.workspace) await loadProjects(state.epoch); else await boot(); return; }
    if (btn.dataset.action === 'workspaces') {
      state.epoch++; state.project=null; state.screen='workspaces';
      window.ThanarahWorkspaceNavigation?.setPermissions([], '');
      render(); return;
    }
    if (btn.dataset.action === 'logout') {
      state.epoch++; state.workspace=null; state.project=null; state.projects=[]; state.products=[]; state.orders=[]; state.records=[]; state.authenticated=false;
      window.ThanarahWorkspaceNavigation?.setPermissions([], '');
      try { await api.logout(); } catch (_) {} state.screen='login'; render(); return;
    }
    if (btn.dataset.workspace != null) { await chooseWorkspace(Number(btn.dataset.workspace)); return; }
    if (btn.dataset.action === 'new-project') { render(); openDialog('project-dialog'); return; }
    if (btn.dataset.action === 'close-dialog') { closeDialog(); return; }
    if (btn.dataset.project) {
      state.project=state.projects.find(p=>String(p.id)===btn.dataset.project); if(!state.project) return;
      state.section='products'; state.screen='project'; state.epoch++; render(); await loadProjectData(state.epoch); return;
    }
    if (btn.dataset.action === 'back') { state.project=null; state.screen='projects'; render(); return; }
    if (btn.dataset.section) { state.section=btn.dataset.section; render(); return; }
    if (btn.dataset.action === 'add-item') { render(); openDialog('item-dialog'); return; }
    if (btn.dataset.action === 'bulk-add') { render(); root.insertAdjacentHTML('beforeend', bulkForm()); openDialog('bulk-dialog'); return; }
    if (btn.dataset.action === 'edit-project') { render(); openDialog('project-dialog'); return; }
    if (btn.dataset.action === 'toggle-publish') {
      const epoch=state.epoch; state.busy=true; state.error=''; render();
      try { state.project=await api.updateStudioProject(tenantId(),projectId(),{published:!state.project.published}); }
      catch(error){state.error=error.message||t('retryLoad');}
      if(epoch===state.epoch){state.busy=false;render();} return;
    }
    if (btn.dataset.action === 'reload') { await loadProjectData(state.epoch); return; }
    if (btn.dataset.editProduct) { const p=state.products.find(x=>String(x.id)===btn.dataset.editProduct); render(); openDialog('item-dialog'); const f=root.querySelector('#product-form'); if(f&&p){ f.closest('dialog').querySelector('h2').textContent=t('edit'); f.elements.name.value=p.name||'';f.elements.description.value=p.description||'';f.elements.priceSar.value=p.priceSar??'';f.elements.kind.value=p.kind;f.elements.stock.value=p.stock??0;f.dataset.id=p.id; } return; }
    if (btn.dataset.deleteProduct) {
      if (!window.confirm(t('deleteProductConfirm'))) return;
      const epoch=state.epoch;
      try { await api.deleteStudioProduct(tenantId(),projectId(),btn.dataset.deleteProduct); if(epoch===state.epoch){toast(t('productDeleted'));await loadProjectData(epoch);} } catch(e){if(epoch===state.epoch)toast(e.message||t('retryLoad'),true);} return;
    }
    if (btn.dataset.editRecord) { const r=state.records.find(x=>String(x.id)===btn.dataset.editRecord); render(); openDialog('item-dialog'); const f=root.querySelector('#record-form'); if(f&&r){['name','phone','notes','status','planId'].forEach(k=>{if(f.elements[k])f.elements[k].value=r[k]||'';});if(f.elements.scheduledAt&&r.scheduledAt)f.elements.scheduledAt.value=new Date(r.scheduledAt).toISOString().slice(0,16);f.dataset.id=r.id;} return; }
    if (btn.dataset.deleteRecord) {
      if (!window.confirm(t('deleteConfirm'))) return;
      const epoch=state.epoch;
      try { await api.deleteStudioRecord(tenantId(),projectId(),btn.dataset.deleteRecord); if(epoch===state.epoch){toast(t('recordDeleted'));await loadProjectData(epoch);} } catch(e){if(epoch===state.epoch)toast(e.message||t('retryLoad'),true);} return;
    }
    if (btn.dataset.orderStatus) {
      btn.disabled=true; const epoch=state.epoch;
      try { await api.updateStudioOrderStatus(tenantId(),projectId(),btn.dataset.orderId,{status:btn.dataset.orderStatus}); if(epoch===state.epoch){toast(t('statusSaved'));await loadProjectData(epoch);} }
      catch(e){if(epoch===state.epoch){btn.disabled=false;toast(e.message||t('retryLoad'),true);}} return;
    }
  });
  root.addEventListener('submit', async event => {
    const form=event.target; if(!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    if(form.id==='login-form') {
      const data=new FormData(form); state.busy=true; loginPage('');
      try { await api.login(String(data.get('email')||''),String(data.get('password')||'')); state.busy=false; await boot(); }
      catch(_) { state.busy=false; state.error=t('signinFail'); loginPage(state.error); } return;
    }
    if(form.id==='project-form') {
      const data=new FormData(form), id=form.dataset.id;
      const payload={name:String(data.get('name')||'').trim(),tagline:String(data.get('tagline')||'').trim(),primaryColor:String(data.get('primaryColor')||'#20563c')};
      if(!id){payload.kind=String(data.get('kind')||'');payload.slug=String(data.get('slug')||'').trim().toLowerCase();}
      await mutate(form,async()=>{const saved=id?await api.updateStudioProject(tenantId(),id,payload):await api.createStudioProject(tenantId(),payload);if(id)state.project=saved;},'projectSaved',async()=>id?render():loadProjects(state.epoch)); return;
    }
    if(form.id==='product-form') {
      const d=new FormData(form), id=form.dataset.id;
      const payload={name:String(d.get('name')||'').trim(),description:String(d.get('description')||'').trim(),priceSar:Number(d.get('priceSar')),kind:String(d.get('kind')),stock:Number(d.get('stock')||0)};
      if(!Number.isFinite(payload.priceSar)||payload.priceSar<0||!Number.isInteger(payload.stock)||payload.stock<0){showFormError(form,t('required'));return;}
      const file=d.get('image'), tenant=tenantId(), project=projectId();
      await mutate(form,async()=>{
        const image=file && file.size ? await smallImage(file) : null;
        const saved=id?await api.updateStudioProduct(tenant,project,id,payload):await api.createStudioProduct(tenant,project,payload);
        // A retry after a failed photo upload must update this item, not create a second one.
        form.dataset.id=saved.id;
        if(image) await api.setStudioProductImage(tenant,project,saved.id,image);
      },'productSaved',()=>loadProjectData(state.epoch)); return;
    }
    if(form.id==='bulk-form') {
      const d=new FormData(form), {items,bad}=parseBulkLines(d.get('lines')||''), stock=Number(d.get('stock'));
      if(bad.length || !items.length){showFormError(form,`${t('bulkBad')} ${bad.slice(0,5).join(' / ')}`);return;}
      if(!Number.isInteger(stock)||stock<0){showFormError(form,t('required'));return;}
      const epoch=state.epoch, tenant=tenantId(), project=projectId(), names=new Set(state.products.map(p=>p.name.trim()));
      let added=0, skipped=0;
      setBusy(form,true);
      try {
        for (const item of items) {
          if (epoch!==state.epoch) return;
          if (names.has(item.name)) { skipped++; continue; }
          await api.createStudioProduct(tenant,project,{name:item.name,description:'',priceSar:item.priceSar,kind:String(d.get('kind')),stock});
          names.add(item.name); added++;
        }
        closeDialog(); toast(t('bulkResult').replace('{added}',added).replace('{skipped}',skipped));
        await loadProjectData(epoch);
      } catch(error) {
        // Saved items are skipped by name on retry, so the same list can be submitted again.
        if (added) state.products = arr(await api.listStudioProducts(tenant,project).catch(()=>state.products));
        showFormError(form,`${t('bulkResult').replace('{added}',added).replace('{skipped}',skipped)} — ${error && error.message || t('retryLoad')}`);
      } finally { if(form.isConnected) setBusy(form,false); }
      return;
    }
    if(form.id==='record-form') {
      const d=new FormData(form), id=form.dataset.id;
      const payload={name:String(d.get('name')||'').trim(),phone:String(d.get('phone')||'').trim(),notes:String(d.get('notes')||'').trim()};
      if(state.project.kind==='BOOKING_APP') { const time=String(d.get('scheduledAt')||''); if(!time){showFormError(form,t('required'));return;} payload.scheduledAt=new Date(time).toISOString(); }
      if(state.project.kind==='SAAS_SYSTEM') payload.planId=String(d.get('planId')||'');
      if(id && d.get('status')) payload.status=String(d.get('status'));
      if(!id) payload.status='NEW';
      await mutate(form,()=>id?api.updateStudioRecord(tenantId(),projectId(),id,payload):api.createStudioRecord(tenantId(),projectId(),payload),'recordSaved',()=>loadProjectData(state.epoch)); return;
    }
  });
  window.addEventListener('thanarah:locale-changed', event => {
    const locale = event.detail && (event.detail.locale || event.detail.language);
    if (locale && ['ar','en'].includes(locale) && locale !== state.locale) saveLocale(locale);
  });
  window.addEventListener('storage', event => { if(event.key==='thanarah.ui-language' && event.newValue && event.newValue!==state.locale) saveLocale(event.newValue); });
  boot();
})();
