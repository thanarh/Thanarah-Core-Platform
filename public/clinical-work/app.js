(function startClinicalWork() {
  'use strict';

  const app = document.getElementById('clinical-app');
  const toastNode = document.getElementById('clinical-toast');
  const api = window.ThanarahApi;
  const access = window.ClinicalWorkPermissions;
  const state = {
    screen: 'boot', workspaces: [], workspace: null, permissions: new Set(),
    tab: 'prescriptions', rows: [], eligible: [], encounters: [], loading: false,
    loadError: '', mutation: false, dialog: null, dialogError: '', details: {}, lang: document.documentElement.lang === 'en' ? 'en' : 'ar',
  };
  let dialogReturnFocus = null;
  let focusDialogOnNextRender = false;
  const T = {
    ar: {
      kicker:'مساحة عمليات العيادة',title:'العمل السريري',subtitle:'متابعة الوصفات والطلبات الطبية وقرارات التغطية من مكان واحد.',
      prescriptions:'الوصفات',labs:'المختبر',imaging:'التصوير',insurance:'التأمين', refresh:'تحديث', create:'طلب جديد',
      visits:'الزيارات الطبية',appointments:'المواعيد',treatmentPlans:'خطط العلاج والمتابعة',
      patient:'المريض',encounter:'رقم الزيارة',status:'الحالة',created:'تاريخ الإنشاء',details:'التفاصيل',actions:'الإجراءات',
      noRows:'لا توجد سجلات هنا بعد',emptyDesc:'ستظهر الطلبات المسموح لك بالاطلاع عليها في هذه القائمة.',loading:'جارٍ تحميل السجلات…',
      error:'تعذّر تحميل القائمة.', retry:'إعادة المحاولة',denied:'لا تتوفر لديك صلاحية الوصول إلى العمل السريري ضمن مساحة العمل هذه.',
      deniedTitle:'الوصول غير متاح',choose:'اختر مساحة العمل',noWorkspace:'لا توجد مساحة عمل متاحة لهذا الحساب.',
      workspaceLoading:'جارٍ تحميل مساحات العمل…',signin:'انتهت الجلسة أو لم يتم تسجيل الدخول.',retrySession:'إعادة التحقق',
      draft:'مسودة',signed:'موقّعة',dispensed:'مصروفة',ordered:'قيد التنفيذ',resulted:'ظهرت النتيجة',reported:'اكتمل التقرير',
      submitted:'مرسلة للمراجعة',approved:'معتمدة',deniedStatus:'مرفوضة',cancelled:'ملغاة',routine:'اعتيادي',urgent:'عاجل',
      medication:'الدواء',strength:'التركيز',dose:'الجرعة',route:'طريقة الاستخدام',frequency:'التكرار',duration:'المدة (أيام)',quantity:'الكمية',refills:'مرات إعادة الصرف',instructions:'تعليمات الصرف',
      tests:'الفحوصات',specimen:'العينة',priority:'الأولوية',modality:'نوع التصوير',bodyRegion:'منطقة الجسم',indication:'سبب الطلب',
      payer:'جهة التأمين',service:'وصف الخدمة',notes:'ملاحظات الطلب',save:'حفظ الطلب',cancel:'إلغاء',sign:'توقيع الوصفة',dispense:'تسجيل الصرف',
      recordResult:'إدخال النتائج',recordReport:'إدخال التقرير',viewContent:'عرض المحتوى',findings:'النتائج الوصفية',impression:'الخلاصة',
      testFormat:'فحص واحد في كل سطر، ويمكن إضافة العينة بعد |',resultFormat:'اسم الفحص | القيمة | الوحدة | المجال المرجعي؛ سطر لكل نتيجة',
      resultName:'الاختبار | القيمة | الوحدة | المجال المرجعي',submittedNote:'تُدخل النتائج والتقارير يدويًا من الفريق المخوّل.',
      submit:'إرسال للمراجعة',review:'مراجعة الطلب',decision:'القرار',reason:'السبب',approve:'اعتماد',reject:'رفض',cancelRequest:'إلغاء الطلب',
      encounterSelect:'اختر الزيارة',loadingRefs:'جارٍ تحميل الزيارات المؤهلة…',eligibleEmpty:'لا توجد زيارات مؤهلة متاحة.',
      noRead:'يمكن إعداد الطلبات، لكن صلاحية عرض القائمة غير متاحة.',prescription:'وصفة طبية',lab:'طلب مختبر',image:'طلب تصوير',ins:'طلب موافقة تأمينية',
      emptyTitle:'مساحة جاهزة للعمل',workHint:'أنشئ طلبًا جديدًا من الإجراء المناسب، أو حدّث القائمة لمزامنة آخر التغييرات.',
      createdOk:'تم الحفظ وتحديث القائمة.',updatedOk:'تم تنفيذ الإجراء وتحديث القائمة.',genericError:'تعذّر إتمام الطلب. لم يتم حفظ بياناته محليًا.',
      close:'إغلاق',open:'تفاصيل',noContent:'لم يُسجل محتوى بعد.',statusLabels:'الحالة'
    },
    en: {
      kicker:'Clinic operations workspace',title:'Clinical work',subtitle:'Follow prescriptions, clinical orders and coverage decisions in one place.',
      prescriptions:'Prescriptions',labs:'Laboratory',imaging:'Imaging',insurance:'Insurance',refresh:'Refresh',create:'New request',
      visits:'Visits',appointments:'Appointments',treatmentPlans:'Treatment plans',
      patient:'Patient',encounter:'Encounter',status:'Status',created:'Created',details:'Details',actions:'Actions',
      noRows:'Nothing here yet',emptyDesc:'Records you are permitted to view will appear in this list.',loading:'Loading records…',
      error:'Could not load this list.',retry:'Try again',denied:'You do not have access to clinical work in this workspace.',
      deniedTitle:'Access unavailable',choose:'Choose workspace',noWorkspace:'No workspace is available for this account.',
      workspaceLoading:'Loading workspaces…',signin:'Your session ended or you are not signed in.',retrySession:'Check session',
      draft:'Draft',signed:'Signed',dispensed:'Dispensed',ordered:'In progress',resulted:'Result recorded',reported:'Report recorded',
      submitted:'Submitted',approved:'Approved',deniedStatus:'Denied',cancelled:'Cancelled',routine:'Routine',urgent:'Urgent',
      medication:'Medication',strength:'Strength',dose:'Dose',route:'Route',frequency:'Frequency',duration:'Duration (days)',quantity:'Quantity',refills:'Refills',instructions:'Instructions',
      tests:'Tests',specimen:'Specimen',priority:'Priority',modality:'Modality',bodyRegion:'Body region',indication:'Indication',
      payer:'Payer',service:'Service description',notes:'Request notes',save:'Save request',cancel:'Cancel',sign:'Sign prescription',dispense:'Mark dispensed',
      recordResult:'Record results',recordReport:'Record report',viewContent:'View content',findings:'Findings',impression:'Impression',
      testFormat:'One test per line; add specimen after |',resultFormat:'Test | value | unit | reference range; one result per line',
      resultName:'Test | value | unit | reference range',submittedNote:'Results and reports are entered manually by authorized staff.',
      submit:'Submit for review',review:'Review request',decision:'Decision',reason:'Reason',approve:'Approve',reject:'Deny',cancelRequest:'Cancel request',
      encounterSelect:'Select encounter',loadingRefs:'Loading eligible encounters…',eligibleEmpty:'No eligible encounters available.',
      noRead:'You can prepare requests, but list access is not available.',prescription:'Prescription',lab:'Lab order',image:'Imaging order',ins:'Insurance request',
      emptyTitle:'Ready for work',workHint:'Create a request with the relevant action, or refresh to sync recent changes.',
      createdOk:'Saved and list refreshed.',updatedOk:'Action completed and list refreshed.',genericError:'Could not complete the request. No clinical text was stored locally.',
      close:'Close',open:'Details',noContent:'No content has been recorded yet.',statusLabels:'Status'
    }
  };
  const copy = () => T[state.lang] || T.ar;
  const tabInfo = {
    prescriptions:{label:'prescriptions',read:'tenant.prescriptions.read',list:'listPrescriptions',kind:'PRESCRIPTION'},
    labs:{label:'labs',read:'tenant.labs.orders.read',list:'listLabOrders',kind:'LAB'},
    imaging:{label:'imaging',read:'tenant.imaging.orders.read',list:'listImagingOrders',kind:'IMAGING'},
    insurance:{label:'insurance',read:'tenant.insurance.read',list:'listInsuranceRequests',kind:'INSURANCE'}
  };

  if (!app || !api || !access) return;
  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onDialogKeydown);
  window.addEventListener('thanarah:authenticated', event => { if (event.detail?.audience === 'staff') void bootstrap(); });
  window.addEventListener('thanarah:language-changed', event => {
    state.lang = event.detail?.language === 'en' ? 'en' : 'ar';
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    render();
  });
  window.addEventListener('thanarah:locale-changed', event => {
    state.lang = event.detail?.locale === 'en' ? 'en' : 'ar';
    render();
  });
  void bootstrap();

  async function bootstrap() {
    state.screen = 'boot'; render();
    try {
      const authenticated = await api.restoreSession();
      if (!authenticated) { state.screen = 'signin'; render(); return; }
      await loadWorkspaces();
    } catch (error) {
      state.screen = error?.status === 401 ? 'signin' : 'screen-error';
      state.screenError = safeError(error); render();
    }
  }
  async function loadWorkspaces() {
    state.screen = 'workspace-loading'; render();
    try {
      state.workspaces = itemsOf(await api.listWorkspaces());
      if (!state.workspaces.length) { state.screen = 'no-workspaces'; render(); }
      else if (state.workspaces.length === 1) await chooseWorkspace(state.workspaces[0]);
      else { state.screen = 'workspace-select'; render(); }
    } catch (error) {
      state.screen = error?.status === 401 ? 'signin' : 'screen-error';
      state.screenError = safeError(error); render();
    }
  }
  async function chooseWorkspace(workspace) {
    if (!workspace || typeof workspace.tenantId !== 'string' || !Array.isArray(workspace.permissionCodes)) {
      state.screen = 'no-workspaces'; render(); return;
    }
    state.workspace = workspace;
    state.permissions = new Set(workspace.permissionCodes);
    window.ThanarahWorkspaceNavigation?.setPermissions(
      workspace.permissionCodes,
      workspace.displayName || workspace.slug || '',
    );
    const first = access.visibleTabs(state.permissions).find(key => tabInfo[key]);
    state.screen = 'workspace'; state.tab = first || 'prescriptions'; render();
    if (!first) return;
    await loadList();
    if ((has('tenant.prescriptions.create') || has('tenant.labs.orders.create') || has('tenant.imaging.orders.create')) && has('tenant.encounters.read')) {
      void loadEncounters();
    }
  }
  function has(code) { return state.permissions.has(code); }
  async function loadList() {
    const tab = tabInfo[state.tab];
    if (!tab) return;
    if (!has(tab.read)) { state.rows = []; state.loadError = ''; state.loading = false; render(); return; }
    state.loading = true; state.loadError = ''; render();
    try {
      const response = await api[tab.list](state.workspace.tenantId, {limit:50,offset:0});
      state.rows = itemsOf(response);
      state.total = Number(response?.total ?? state.rows.length);
    } catch (error) {
      if (error?.status === 401) { state.screen = 'signin'; }
      state.rows = []; state.loadError = safeError(error);
    }
    state.loading = false; render();
  }
  async function loadEncounters() {
    try { state.encounters = itemsOf(await api.listEncounters(state.workspace.tenantId,{status:'DRAFT',limit:100,offset:0})); }
    catch { state.encounters = []; }
    if (['prescription','lab','imaging'].includes(state.dialog?.type)) render();
  }
  async function loadEligible() {
    try { state.eligible = itemsOf(await api.listEligibleInsuranceEncounters(state.workspace.tenantId,{limit:25,offset:0})); }
    catch (error) { state.dialogError = safeError(error); state.eligible = []; }
    if (state.dialog?.type === 'insurance') render();
  }
  function itemsOf(value) {
    if (Array.isArray(value)) return value;
    if (Array.isArray(value?.items)) return value.items;
    if (Array.isArray(value?.data)) return value.data;
    return [];
  }
  function safeError(error) { return typeof error?.message === 'string' ? error.message : copy().genericError; }
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }
  function render() {
    const t = copy();
    const activeDialog = app.querySelector('.cw-dialog');
    const activeDialogFocus = activeDialog?.contains(document.activeElement)
      ? describeFocusTarget(document.activeElement)
      : null;
    if (state.screen === 'boot') { app.innerHTML = `<section class="cw-loading" role="status" aria-live="polite"><div class="cw-skeleton" aria-hidden="true"></div><div class="cw-skeleton short" aria-hidden="true"></div><p>${esc(t.workspaceLoading)}</p></section>`; return; }
    if (state.screen === 'signin') {
      app.innerHTML = `<section class="cw-screen"><p class="cw-eyebrow">${esc(t.kicker)}</p><h1>${esc(t.title)}</h1><p>${esc(t.signin)}</p><div class="cw-actions"><button class="cw-btn primary" data-action="retry-session">${esc(t.retrySession)}</button></div></section>`; return;
    }
    if (state.screen === 'workspace-loading') { app.innerHTML = `<section class="cw-loading" role="status" aria-live="polite"><div class="cw-skeleton" aria-hidden="true"></div><p>${esc(t.workspaceLoading)}</p></section>`; return; }
    if (state.screen === 'workspace-select') {
      app.innerHTML = `<section class="cw-screen"><p class="cw-eyebrow">${esc(t.kicker)}</p><h1>${esc(t.choose)}</h1><div class="cw-workspaces">${state.workspaces.map((w,i)=>`<button class="cw-workspace-choice" data-action="choose-workspace" data-index="${i}">${esc(w.displayName || w.name || w.tenantName || w.tenantId)}</button>`).join('')}</div></section>`; return;
    }
    if (state.screen === 'no-workspaces') { app.innerHTML = `<section class="cw-screen"><p class="cw-eyebrow">${esc(t.kicker)}</p><h1>${esc(t.noWorkspace)}</h1></section>`; return; }
    if (state.screen === 'screen-error') { app.innerHTML = `<section class="cw-screen"><p class="cw-eyebrow">${esc(t.kicker)}</p><h1>${esc(t.error)}</h1><p>${esc(state.screenError || t.genericError)}</p><button class="cw-btn primary" data-action="retry-session">${esc(t.retry)}</button></section>`; return; }
    const workspaceName = state.workspace?.displayName || state.workspace?.name || state.workspace?.tenantName || '';
    const tabs = access.visibleTabs(state.permissions).filter(key => tabInfo[key]);
    if (!tabs.length) {
      app.innerHTML = `<div class="cw-shell"><section class="cw-screen"><p class="cw-eyebrow">${esc(t.kicker)}</p><h1>${esc(t.deniedTitle)}</h1><p>${esc(t.denied)}</p></section></div>`; return;
    }
    if (!tabs.includes(state.tab)) state.tab = tabs[0];
    const readAllowed = has(tabInfo[state.tab].read);
    const allowCreate = createAllowed(state.tab);
    const listContent = !readAllowed
      ? `<div class="cw-empty"><div class="cw-empty-mark">i</div><h3>${esc(t.noRead)}</h3></div>`
      : state.loading
        ? `<div class="cw-list" role="status" aria-label="${esc(t.loading)}">${[1,2,3].map(()=>'<div class="cw-skeleton" aria-hidden="true"></div>').join('')}</div>`
        : state.loadError
          ? `<div class="cw-error" role="alert">${esc(state.loadError)} <button class="cw-btn quiet" data-action="retry-list">${esc(t.retry)}</button></div>`
          : state.rows.length ? `<div class="cw-list">${state.rows.map(row => renderRow(row)).join('')}</div>`
            : `<div class="cw-empty"><div class="cw-empty-mark">+</div><h3>${esc(t.noRows)}</h3><p>${esc(state.rows.length ? t.emptyDesc : t.workHint)}</p>${allowCreate?`<button class="cw-btn primary" data-action="new-request">${esc(t.create)}</button>`:''}</div>`;
    app.innerHTML = `<div class="cw-shell">
      <header class="cw-heading"><div><p class="cw-eyebrow">${esc(t.kicker)}</p><h1>${esc(t.title)}</h1><p class="cw-subtitle">${esc(t.subtitle)}</p></div><div class="cw-heading-actions">${has('tenant.encounters.read')||has('tenant.encounters.create')?`<a class="cw-btn" href="/encounters/">${esc(t.visits)}</a>`:''}${has('tenant.appointments.read')?`<a class="cw-btn" href="/appointments/">${esc(t.appointments)}</a>`:''}<div class="cw-space">${esc(workspaceName)}</div></div></header>
       <nav class="cw-tabs" aria-label="${esc(t.title)}">${tabs.map(key=>`<button class="cw-tab" data-action="tab" data-tab="${key}" aria-current="${state.tab===key?'page':'false'}">${esc(t[tabInfo[key].label])}</button>`).join('')}${has('tenant.treatment-plans.read')?`<a class="cw-tab" href="/clinical-work/treatment-plans.html">${esc(t.treatmentPlans)}</a>`:''}</nav>
      <section class="cw-card"><div class="cw-toolbar"><div><h2>${esc(t[tabInfo[state.tab].label])}</h2><p>${readAllowed ? `${esc(String(state.total ?? state.rows.length))} · ${esc(t.statusLabels)}` : esc(t.noRead)}</p></div><div class="cw-row-actions"><button class="cw-btn" data-action="refresh" ${state.loading?'disabled':''}>${esc(t.refresh)}</button>${allowCreate?`<button class="cw-btn primary" data-action="new-request">${esc(t.create)}</button>`:''}</div></div>
      ${state.loadError && !readAllowed ? `<div class="cw-error" role="alert">${esc(state.loadError)}</div>`:''}${listContent}</section>
      ${state.dialog ? renderDialog() : ''}
    </div>`;
    if (state.dialog) {
      if (focusDialogOnNextRender) {
        focusDialogOnNextRender = false;
        focusInitialDialogElement();
      } else if (activeDialogFocus) {
        const target = resolveFocusTarget(activeDialogFocus, app.querySelector('.cw-dialog'));
        if (target) target.focus();
        else focusInitialDialogElement();
      } else focusInitialDialogElement();
    }
  }
  function createAllowed(tab) {
    return access.canCreate(state.permissions, tab);
  }
  function renderRow(row) {
    const t=copy(), d=row.details || {}, status=statusText(row.status);
    const description = row.kind === 'PRESCRIPTION'
      ? [d.medicationName,d.strength,d.dose].filter(Boolean).join(' · ')
      : row.kind === 'LAB' ? (Array.isArray(d.tests)?d.tests.map(x=>x.name).join('، '):'')
      : row.kind === 'IMAGING' ? [d.modality,d.bodyRegion].filter(Boolean).join(' · ')
      : [d.payerName,d.serviceDescription].filter(Boolean).join(' · ');
    const actions = actionButtons(row);
     return `<article class="cw-item"><div><div class="cw-row"><strong>${esc(description || t.details)}</strong><span class="cw-badge" data-status="${esc(row.status)}">${esc(status)}</span></div><small>${esc(t.patient)}: ${esc(row.patientNumber || shortId(row.patientId))} · ${esc(t.encounter)}: ${esc(shortId(row.encounterId))}</small><small>${esc(t.created)}: ${esc(dateText(row.createdAt))}${row.id?` · ${esc(shortId(row.id))}`:''}</small></div><div class="cw-row-actions">${actions}</div></article>`;
  }
  function actionButtons(row) {
    const id = esc(row.id);
    const buttons = {
      sign: { label: copy().sign, style: 'primary' },
      dispense: { label: copy().dispense, style: 'primary' },
      'cancel-prescription': { label: copy().cancel, style: 'danger' },
      'record-lab': { label: copy().recordResult, style: 'primary' },
      'show-lab': { label: copy().viewContent, style: '' },
      'record-imaging': { label: copy().recordReport, style: 'primary' },
      'show-imaging': { label: copy().viewContent, style: '' },
      'submit-insurance': { label: copy().submit, style: 'primary' },
      'review-insurance': { label: copy().review, style: 'primary' },
      'cancel-insurance': { label: copy().cancelRequest, style: 'danger' },
    };
    return access
      .rowActions(row.kind, row.status, state.permissions)
      .map((action) => {
        const button = buttons[action];
        return `<button class="cw-btn ${button.style}" data-action="${action}" data-id="${id}">${esc(button.label)}</button>`;
      })
      .join('');
  }
  function statusText(status) {
    const map={DRAFT:'draft',SIGNED:'signed',DISPENSED:'dispensed',ORDERED:'ordered',RESULTED:'resulted',REPORTED:'reported',SUBMITTED:'submitted',APPROVED:'approved',DENIED:'deniedStatus',CANCELLED:'cancelled'};
    return copy()[map[status]] || status || '—';
  }
  function dateText(date) {
    if (!date) return '—';
    const parsed=new Date(date);
    return Number.isNaN(parsed.getTime())?String(date):new Intl.DateTimeFormat(state.lang==='ar'?'ar-SA':'en-GB',{dateStyle:'medium',timeStyle:'short'}).format(parsed);
  }
  function shortId(value) {
    return typeof value === 'string' && value.length > 8 ? value.slice(0, 8) : (value || '—');
  }
  function encounterOptions(insurance) {
    const entries=insurance?state.eligible:state.encounters;
    return `<option value="">${esc(copy().encounterSelect)}</option>${entries.map(e=>`<option value="${esc(e.id || e.encounterId)}">${esc(e.patientNumber || shortId(e.patientId))} · ${esc(shortId(e.id || e.encounterId))}</option>`).join('')}`;
  }
  function field(name,label,type='text',required=true,options='') {
    if (type==='textarea') return `<div class="cw-field full"><label for="f-${name}">${esc(label)}</label><textarea id="f-${name}" name="${name}" ${required?'required':''}></textarea></div>`;
    if (type==='select') return `<div class="cw-field"><label for="f-${name}">${esc(label)}</label><select id="f-${name}" name="${name}" ${required?'required':''}>${options}</select></div>`;
    return `<div class="cw-field"><label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" type="${type}" ${required?'required':''} ${type==='number'?'min="0" step="any"':''}></div>`;
  }
  function renderDialog() {
    const t=copy(), d=state.dialog, encOpts=encounterOptions(d.type==='insurance');
    let fields='';
    if (d.type==='prescription') fields=`${field('encounterId',t.encounter,'select',true,encOpts)}${field('medicationName',t.medication)}${field('strength',t.strength,'text',false)}${field('dose',t.dose)}${field('route',t.route)}${field('frequency',t.frequency)}${field('durationDays',t.duration,'number')}${field('quantity',t.quantity,'number')}${field('refills',t.refills,'number')}${field('instructions',t.instructions,'textarea',false)}`;
    if (d.type==='lab') fields=`${field('encounterId',t.encounter,'select',true,encOpts)}<div class="cw-field"><label for="f-priority">${esc(t.priority)}</label><select id="f-priority" name="priority"><option value="ROUTINE">${esc(t.routine)}</option><option value="URGENT">${esc(t.urgent)}</option></select></div><div class="cw-field full"><label for="f-tests">${esc(t.tests)}</label><textarea id="f-tests" name="tests" placeholder="${esc(t.testFormat)}" required></textarea></div>`;
    if (d.type==='imaging') fields=`${field('encounterId',t.encounter,'select',true,encOpts)}<div class="cw-field"><label for="f-modality">${esc(t.modality)}</label><select id="f-modality" name="modality"><option>XRAY</option><option>CT</option><option>MRI</option><option>ULTRASOUND</option><option>MAMMOGRAPHY</option><option>FLUOROSCOPY</option><option>OTHER</option></select></div>${field('bodyRegion',t.bodyRegion)}<div class="cw-field"><label for="f-priority">${esc(t.priority)}</label><select id="f-priority" name="priority"><option value="ROUTINE">${esc(t.routine)}</option><option value="URGENT">${esc(t.urgent)}</option></select></div>${field('indication',t.indication,'textarea',false)}`;
    if (d.type==='insurance') fields=`${field('encounterId',t.encounter,'select',true,encOpts)}${field('payerName',t.payer)}${field('serviceDescription',t.service,'textarea')}${field('requestNotes',t.notes,'textarea',false)}`;
    if (d.type==='record-lab') fields=`<div class="cw-note full">${esc(t.submittedNote)}<br>${esc(t.resultFormat)}</div>${field('results',t.resultName,'textarea')}`;
    if (d.type==='record-imaging') fields=`<div class="cw-note full">${esc(t.submittedNote)}</div>${field('findings',t.findings,'textarea')}${field('impression',t.impression,'textarea')}`;
    if (d.type==='review') fields=`<div class="cw-field"><label for="f-decision">${esc(t.decision)}</label><select id="f-decision" name="decision"><option value="APPROVED">${esc(t.approve)}</option><option value="DENIED">${esc(t.reject)}</option></select></div>${field('reason',t.reason,'textarea')}`;
    const isContent=['show-lab','show-imaging'].includes(d.type);
    const content=isContent?renderContent(d.content,d.type):'';
    return `<div class="cw-dialog-backdrop" data-action="backdrop"><section class="cw-dialog" role="dialog" aria-modal="true" aria-labelledby="cw-dialog-title" tabindex="-1"><header class="cw-dialog-head"><div><p class="cw-eyebrow">${esc(t.kicker)}</p><h2 id="cw-dialog-title">${esc(d.title || dialogTitle(d.type))}</h2></div><button type="button" class="cw-btn quiet" data-action="close-dialog" aria-label="${esc(t.close)}" ${state.mutation?'disabled':''}>×</button></header>${state.dialogError?`<div class="cw-error" role="alert">${esc(state.dialogError)}</div>`:''}${isContent?content:`<form data-form="dialog" data-type="${esc(d.type)}"><div class="cw-form-grid">${fields}</div><div class="cw-dialog-foot"><button type="submit" class="cw-btn primary" ${state.mutation?'disabled':''}>${esc(dialogSubmit(d.type))}</button><button type="button" class="cw-btn" data-action="close-dialog" ${state.mutation?'disabled':''}>${esc(t.cancel)}</button></div></form>`}${isContent?`<div class="cw-dialog-foot"><button type="button" class="cw-btn" data-action="close-dialog" ${state.mutation?'disabled':''}>${esc(t.close)}</button></div>`:''}</section></div>`;
  }
  function describeFocusTarget(target) {
    if (!target) return null;
    const action = target.dataset?.action;
    const matchingActions = action
      ? Array.from(app.querySelectorAll('[data-action]')).filter((element) =>
          element.dataset.action === action &&
          (element.dataset.id || '') === (target.dataset.id || '') &&
          (element.dataset.tab || '') === (target.dataset.tab || ''))
      : [];
    return {
      elementId: target.id || '',
      action: action || '',
      id: target.dataset?.id || '',
      tab: target.dataset?.tab || '',
      actionIndex: matchingActions.indexOf(target),
      submit: target.matches?.('button[type="submit"]') || false,
    };
  }
  function resolveFocusTarget(snapshot, root) {
    if (!snapshot || !root) return null;
    if (snapshot.elementId) {
      const element = document.getElementById(snapshot.elementId);
      if (element && root.contains(element)) return element;
    }
    if (snapshot.submit) return root.querySelector('button[type="submit"]');
    if (!snapshot.action) return null;
    const matchingActions = Array.from(root.querySelectorAll('[data-action]')).filter((element) =>
      element.dataset.action === snapshot.action &&
      (element.dataset.id || '') === snapshot.id &&
      (element.dataset.tab || '') === snapshot.tab);
    return matchingActions[snapshot.actionIndex] || matchingActions[0] || null;
  }
  function focusInitialDialogElement() {
    const dialog = app.querySelector('.cw-dialog');
    const target =
      dialog?.querySelector('form select:not([disabled])') ||
      dialog?.querySelector('form input:not([disabled])') ||
      dialog?.querySelector('form textarea:not([disabled])') ||
      dialog?.querySelector('[data-action="close-dialog"]');
    (target || dialog)?.focus();
  }
  function openDialog(dialog, trigger) {
    if (!state.dialog) dialogReturnFocus = describeFocusTarget(trigger);
    state.dialog = dialog;
    state.dialogError = '';
    focusDialogOnNextRender = true;
    render();
  }
  function restoreDialogFocus(snapshot) {
    const target = resolveFocusTarget(snapshot, app);
    (target || app.querySelector('.cw-tab[aria-current="page"]'))?.focus();
  }
  function closeDialog() {
    if (!state.dialog || state.mutation) return;
    const returnFocus = dialogReturnFocus;
    state.dialog = null;
    state.dialogError = '';
    dialogReturnFocus = null;
    focusDialogOnNextRender = false;
    render();
    restoreDialogFocus(returnFocus);
  }
  function onDialogKeydown(event) {
    const dialog = app.querySelector('.cw-dialog');
    if (!state.dialog || !dialog) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(dialog.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => !element.hidden);
    if (!focusable.length) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }
  function dialogTitle(type) {
    const t=copy(); return ({prescription:t.prescription,lab:t.lab,imaging:t.image,insurance:t.ins, 'record-lab':t.recordResult,'record-imaging':t.recordReport,review:t.review,'show-lab':t.recordResult,'show-imaging':t.recordReport})[type] || t.details;
  }
  function dialogSubmit(type) { const t=copy(); return ({prescription:t.save,lab:t.save,imaging:t.save,insurance:t.save,'record-lab':t.recordResult,'record-imaging':t.recordReport,review:t.review})[type] || t.save; }
  function renderContent(content,type) {
    const t=copy();
    if (!content) return `<div class="cw-empty"><div class="cw-empty-mark">—</div><p>${esc(t.noContent)}</p></div>`;
    if (type==='show-lab') {
      const list=content.results || content.labResult?.results || [];
      return list.length?`<div class="cw-results">${list.map(r=>`<div class="cw-note"><strong>${esc(r.testName)}</strong><br>${esc(r.value)} ${esc(r.unit||'')}<br><small>${esc(r.referenceRange||'')}</small></div>`).join('')}</div>`:`<div class="cw-empty"><p>${esc(t.noContent)}</p></div>`;
    }
    const report=content.imagingReport || content;
    return report.findings||report.impression?`<div class="cw-results"><div class="cw-note"><strong>${esc(t.findings)}</strong><p>${esc(report.findings||'')}</p></div><div class="cw-note"><strong>${esc(t.impression)}</strong><p>${esc(report.impression||'')}</p></div></div>`:`<div class="cw-empty"><p>${esc(t.noContent)}</p></div>`;
  }

  async function onClick(event) {
    const button=event.target.closest('[data-action]');
    if (!button) return;
    const action=button.dataset.action;
    if (action==='choose-workspace') { await chooseWorkspace(state.workspaces[Number(button.dataset.index)]); return; }
    if (action==='retry-session') { await bootstrap(); return; }
    if (action==='tab') { state.tab=button.dataset.tab; state.dialog=null; dialogReturnFocus=null; focusDialogOnNextRender=false; await loadList(); app.querySelector('.cw-tab[aria-current="page"]')?.focus(); return; }
    if (action==='refresh'||action==='retry-list') { await loadList(); return; }
    if (action==='new-request') {
      const type={prescriptions:'prescription',labs:'lab',imaging:'imaging',insurance:'insurance'}[state.tab];
      openDialog({type}, button);
      if(type==='insurance'&&has('tenant.insurance.manage')) void loadEligible();
      return;
    }
    if (action==='close-dialog') { closeDialog(); return; }
    if (action==='backdrop'&&event.target===button) { closeDialog(); return; }
    const id=button.dataset.id;
    if (action==='sign'||action==='dispense') {
      await mutate(async()=>action==='sign'?api.signPrescription(state.workspace.tenantId,id):api.dispensePrescription(state.workspace.tenantId,id)); return;
    }
    if (action==='cancel-prescription'||action==='cancel-insurance') {
      const reason=window.prompt(copy().reason); if(!reason||reason.trim().length<2)return;
      await mutate(async()=>action==='cancel-prescription'?api.cancelPrescription(state.workspace.tenantId,id,reason.trim()):api.cancelInsuranceRequest(state.workspace.tenantId,id,reason.trim())); return;
    }
    if (action==='submit-insurance') { await mutate(()=>api.submitInsuranceRequest(state.workspace.tenantId,id)); return; }
    if (action==='record-lab'||action==='record-imaging'||action==='review-insurance') {
      openDialog({type:action==='record-lab'?'record-lab':action==='record-imaging'?'record-imaging':'review',id}, button); return;
    }
    if (action==='show-lab'||action==='show-imaging') {
      openDialog({type:action, id, content:null}, button);
      try {
        const result=action==='show-lab'?await api.getLabResult(state.workspace.tenantId,id):await api.getImagingReport(state.workspace.tenantId,id);
        state.dialog={type:action,id,content:result}; render();
      } catch(error) { state.dialogError=safeError(error); render(); }
    }
  }
  async function onSubmit(event) {
    const form=event.target.closest('form[data-form="dialog"]');
    if(!form)return;
    event.preventDefault();
    if(state.mutation)return;
    const data=Object.fromEntries(new FormData(form).entries());
    const type=form.dataset.type;
    try {
      if(type==='prescription') {
        const input={encounterId:data.encounterId,medicationName:data.medicationName.trim(),dose:data.dose.trim(),route:data.route.trim(),frequency:data.frequency.trim(),durationDays:Number(data.durationDays),quantity:Number(data.quantity),refills:Number(data.refills)};
        if(data.strength.trim())input.strength=data.strength.trim(); if(data.instructions.trim())input.instructions=data.instructions.trim();
        await mutate(()=>api.createPrescription(state.workspace.tenantId,input),true);
      } else if(type==='lab') {
        const tests=data.tests.split(/\r?\n/u).map(line=>line.trim()).filter(Boolean).map(line=>{const [name,...rest]=line.split('|');const specimen=rest.join('|').trim();return specimen?{name:name.trim(),specimen}:{name:name.trim()};});
        await mutate(()=>api.createLabOrder(state.workspace.tenantId,{encounterId:data.encounterId,tests,priority:data.priority}),true);
      } else if(type==='imaging') {
        const input={encounterId:data.encounterId,modality:data.modality,bodyRegion:data.bodyRegion.trim(),priority:data.priority};
        if(data.indication.trim())input.indication=data.indication.trim();
        await mutate(()=>api.createImagingOrder(state.workspace.tenantId,input),true);
      } else if(type==='insurance') {
        const input={encounterId:data.encounterId,payerName:data.payerName.trim(),serviceDescription:data.serviceDescription.trim()};
        if(data.requestNotes.trim())input.requestNotes=data.requestNotes.trim();
        await mutate(()=>api.createInsuranceRequest(state.workspace.tenantId,input),true);
      } else if(type==='record-lab') {
        const results=data.results.split(/\r?\n/u).map(line=>line.trim()).filter(Boolean).map(line=>{const parts=line.split('|').map(v=>v.trim());const result={testName:parts[0],value:parts[1]||''};if(parts[2])result.unit=parts[2];if(parts[3])result.referenceRange=parts[3];return result;});
        await mutate(()=>api.recordLabResult(state.workspace.tenantId,state.dialog.id,{results}),true);
      } else if(type==='record-imaging') {
        await mutate(()=>api.recordImagingReport(state.workspace.tenantId,state.dialog.id,{findings:data.findings.trim(),impression:data.impression.trim()}),true);
      } else if(type==='review') {
        await mutate(()=>api.reviewInsuranceRequest(state.workspace.tenantId,state.dialog.id,{decision:data.decision,reason:data.reason.trim()}),true);
      }
    } catch(error) { state.dialogError=safeError(error); state.mutation=false; render(); }
  }
  async function mutate(request, closeOnSuccess=false) {
    state.mutation=true; render();
    try {
      await request();
      state.mutation=false;
      const returnFocus = closeOnSuccess ? dialogReturnFocus : null;
      if (closeOnSuccess) {
        state.dialog=null;
        state.dialogError='';
        dialogReturnFocus=null;
        focusDialogOnNextRender=false;
      }
      await loadList();
      if (closeOnSuccess) restoreDialogFocus(returnFocus);
      showToast(copy().updatedOk);
    } catch(error) {
      state.mutation=false;
      if(state.dialog)state.dialogError=safeError(error);
      else showToast(safeError(error));
      render();
    }
  }
  let toastTimer;
  function showToast(message) {
    toastNode.textContent=message; toastNode.classList.add('visible');
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>toastNode.classList.remove('visible'),3200);
  }
})();
