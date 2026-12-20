(function startTreatmentPlans() {
  'use strict';

  const app = document.getElementById('treatment-plans-app');
  const api = window.ThanarahApi;
  const state = {
    screen: 'boot',
    workspaces: [],
    workspace: null,
    permissions: new Set(),
    plans: [],
    encounters: [],
    services: [],
    invoices: [],
    createOpen: false,
    phases: [newPhase()],
    linkDialog: null,
    linkedEncounter: null,
    loadError: '',
    formError: '',
    loading: false,
    mutation: false,
    lang: document.documentElement.lang === 'en' ? 'en' : 'ar',
  };
  const T = {
    ar: {
      title: 'خطط العلاج والمتابعة',
      subtitle: 'خطط متعددة المراحل مرتبطة بالزيارات وخدمات العيادة الموجودة.',
      back: 'العمل السريري',
      refresh: 'تحديث',
      create: 'إنشاء خطة',
      newPlan: 'خطة علاج جديدة',
      planTitle: 'عنوان الخطة',
      planNotes: 'ملاحظات الخطة',
      sourceVisit: 'الزيارة المفتوحة',
      phases: 'مراحل الخطة',
      addPhase: 'إضافة مرحلة',
      removePhase: 'حذف المرحلة',
      service: 'خدمة العيادة',
      plannedFor: 'التاريخ المخطط',
      followUpAt: 'تاريخ المتابعة',
      phaseNotes: 'ملاحظات المرحلة',
      approvalRequired: 'تتطلب اعتمادًا سريريًا',
      save: 'حفظ الخطة',
      cancel: 'إلغاء',
      close: 'إغلاق',
      noRows: 'لا توجد خطط علاج ظاهرة',
      loading: 'جارٍ تحميل الخطط…',
      patient: 'المريض',
      visit: 'الزيارة الأساسية',
      status: 'الحالة',
      requiredApproval: 'بانتظار الاعتماد',
      notRequired: 'لا يتطلب اعتمادًا',
      approve: 'اعتماد المرحلة',
      decline: 'رفض المرحلة',
      start: 'بدء المرحلة',
      complete: 'إكمال المرحلة',
      cancelPhase: 'إلغاء المرحلة',
      cancelPlan: 'إلغاء الخطة',
      linkRecords: 'ربط سجلات موجودة',
      linkedVisit: 'زيارة مرتبطة',
      serviceRecord: 'سجل الخدمة بالزيارة',
      invoices: 'فواتير موجودة للخدمة',
      linkedRecords: 'روابط السجلات',
      saveLinks: 'حفظ الروابط',
      none: 'بدون',
      selectVisit: 'اختر زيارة',
      selectServiceRecord: 'اختر سجل خدمة',
      chooseService: 'اختر خدمة',
      chooseWorkspace: 'اختر مساحة العمل',
      noWorkspace: 'لا توجد مساحة عمل متاحة.',
      noAccess: 'لا تتوفر صلاحية قراءة خطط العلاج لهذا الحساب.',
      signIn: 'انتهت الجلسة أو لم يتم تسجيل الدخول.',
      retry: 'إعادة المحاولة',
      history: 'سجل التغييرات',
      noHistory: 'لا توجد تغييرات أخرى.',
      linked: 'مربوط',
      notLinked: 'غير مربوط',
      date: 'التاريخ',
      genericError: 'تعذر إكمال الطلب.',
      emptyHint: 'ستظهر الخطط التي تقع ضمن صلاحياتك ونطاق منشأتك هنا.',
      clinicalNotice: 'الخطة توثق المراحل والمتابعة فقط، ولا تمثل تشخيصًا أو اعتمادًا سريريًا بحد ذاتها.',
      cancelReason: 'اكتب سبب الإلغاء',
      declineReason: 'اكتب سبب رفض المرحلة',
      phasesMin: 'أضف مرحلة واحدة على الأقل.',
      draftsOnly: 'إنشاء الخطة متاح من زيارة مفتوحة.',
    },
    en: {
      title: 'Treatment plans and follow-up',
      subtitle: 'Multi-stage plans linked to existing visits and clinic services.',
      back: 'Clinical work',
      refresh: 'Refresh',
      create: 'Create plan',
      newPlan: 'New treatment plan',
      planTitle: 'Plan title',
      planNotes: 'Plan notes',
      sourceVisit: 'Open encounter',
      phases: 'Plan stages',
      addPhase: 'Add stage',
      removePhase: 'Remove stage',
      service: 'Clinic service',
      plannedFor: 'Planned date',
      followUpAt: 'Follow-up date',
      phaseNotes: 'Stage notes',
      approvalRequired: 'Requires clinical approval',
      save: 'Save plan',
      cancel: 'Cancel',
      close: 'Close',
      noRows: 'No treatment plans are visible',
      loading: 'Loading plans…',
      patient: 'Patient',
      visit: 'Original visit',
      status: 'Status',
      requiredApproval: 'Awaiting approval',
      notRequired: 'Approval not required',
      approve: 'Approve stage',
      decline: 'Decline stage',
      start: 'Start stage',
      complete: 'Complete stage',
      cancelPhase: 'Cancel stage',
      cancelPlan: 'Cancel plan',
      linkRecords: 'Link existing records',
      linkedVisit: 'Linked visit',
      serviceRecord: 'Visit service record',
      invoices: 'Existing invoices for service',
      linkedRecords: 'Record links',
      saveLinks: 'Save links',
      none: 'None',
      selectVisit: 'Select a visit',
      selectServiceRecord: 'Select a service record',
      chooseService: 'Select service',
      chooseWorkspace: 'Choose workspace',
      noWorkspace: 'No workspace is available.',
      noAccess: 'You do not have permission to read treatment plans.',
      signIn: 'Your session ended or you are not signed in.',
      retry: 'Try again',
      history: 'Change history',
      noHistory: 'No other changes.',
      linked: 'Linked',
      notLinked: 'Not linked',
      date: 'Date',
      genericError: 'The request could not be completed.',
      emptyHint: 'Plans within your permissions and facility scope will appear here.',
      clinicalNotice: 'Plans record stages and follow-up only. They are not a diagnosis or clinical approval by themselves.',
      cancelReason: 'Enter a cancellation reason',
      declineReason: 'Enter a reason for declining this stage',
      phasesMin: 'Add at least one stage.',
      draftsOnly: 'Create a plan from an open encounter.',
    },
  };
  const copy = () => T[state.lang] || T.ar;
  const can = (permission) => state.permissions.has(permission);
  const plansOf = (value) => Array.isArray(value?.items) ? value.items : [];

  function newPhase() {
    return {
      serviceId: '',
      plannedFor: new Date().toISOString().slice(0, 10),
      followUpAt: '',
      approvalRequired: true,
      notes: '',
    };
  }

  if (!app || !api) return;
  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('change', onChange);
  window.addEventListener('thanarah:authenticated', (event) => {
    if (event.detail?.audience === 'staff') void bootstrap();
  });
  window.addEventListener('thanarah:language-changed', (event) => {
    state.lang = event.detail?.language === 'en' ? 'en' : 'ar';
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    render();
  });
  window.addEventListener('thanarah:locale-changed', (event) => {
    state.lang = event.detail?.locale === 'en' ? 'en' : 'ar';
    render();
  });
  void bootstrap();

  async function bootstrap() {
    state.screen = 'boot';
    render();
    try {
      if (!(await api.restoreSession())) {
        state.screen = 'signin';
        render();
        return;
      }
      state.workspaces = plansOf(await api.listWorkspaces());
      if (!state.workspaces.length) {
        state.screen = 'empty-workspaces';
      } else if (state.workspaces.length === 1) {
        await chooseWorkspace(state.workspaces[0]);
      } else {
        state.screen = 'workspace-select';
      }
    } catch (error) {
      state.screen = error?.status === 401 ? 'signin' : 'error';
      state.loadError = safeMessage(error);
    }
    render();
  }

  async function chooseWorkspace(workspace) {
    state.workspace = workspace;
    state.permissions = new Set(workspace?.permissionCodes || []);
    window.ThanarahWorkspaceNavigation?.setPermissions(
      workspace?.permissionCodes || [],
      workspace?.displayName || workspace?.slug || '',
    );
    state.screen = can('tenant.treatment-plans.read') ? 'workspace' : 'denied';
    render();
    if (state.screen !== 'workspace') return;
    await Promise.all([loadPlans(), loadReferences()]);
  }

  async function loadPlans() {
    if (!state.workspace || !can('tenant.treatment-plans.read')) return;
    state.loading = true;
    state.loadError = '';
    render();
    try {
      state.plans = plansOf(
        await api.listTreatmentPlans(state.workspace.tenantId, { limit: 100, offset: 0 }),
      );
    } catch (error) {
      if (error?.status === 401) state.screen = 'signin';
      state.plans = [];
      state.loadError = safeMessage(error);
    } finally {
      state.loading = false;
      render();
    }
  }

  async function loadReferences() {
    const tenantId = state.workspace?.tenantId;
    if (!tenantId) return;
    const requests = [];
    if (
      (can('tenant.treatment-plans.create') || can('tenant.treatment-plans.manage')) &&
      can('tenant.encounters.read')
    ) {
      requests.push(
        api.listEncounters(tenantId, { limit: 100, offset: 0 })
          .then((value) => { state.encounters = plansOf(value); })
          .catch(() => { state.encounters = []; }),
      );
    }
    if (can('tenant.treatment-plans.create') && can('tenant.services.read')) {
      requests.push(
        api.listServices(tenantId, { limit: 100, offset: 0 })
          .then((value) => { state.services = plansOf(value).filter((item) => item.status === 'ACTIVE'); })
          .catch(() => { state.services = []; }),
      );
    }
    if (can('tenant.finance.read')) {
      requests.push(
        api.listClinicInvoices(tenantId, { limit: 100, offset: 0 })
          .then((value) => { state.invoices = plansOf(value); })
          .catch(() => { state.invoices = []; }),
      );
    }
    await Promise.all(requests);
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));
  }

  function safeMessage(error) {
    return typeof error?.message === 'string' ? error.message : copy().genericError;
  }

  function render() {
    const t = copy();
    if (state.screen === 'boot') {
      app.innerHTML = `<section class="cw-loading" role="status"><div class="cw-skeleton"></div><p>${esc(t.loading)}</p></section>`;
      return;
    }
    if (state.screen === 'signin') {
      app.innerHTML = `<section class="cw-screen"><h1>${esc(t.title)}</h1><p>${esc(t.signIn)}</p><button class="cw-btn primary" data-action="retry">${esc(t.retry)}</button></section>`;
      return;
    }
    if (state.screen === 'empty-workspaces') {
      app.innerHTML = `<section class="cw-screen"><h1>${esc(t.title)}</h1><p>${esc(t.noWorkspace)}</p></section>`;
      return;
    }
    if (state.screen === 'workspace-select') {
      app.innerHTML = `<section class="cw-screen"><h1>${esc(t.chooseWorkspace)}</h1><div class="cw-workspaces">${state.workspaces.map((workspace, index) => `<button class="cw-workspace-choice" data-action="workspace" data-index="${index}">${esc(workspace.displayName || workspace.name || workspace.tenantId)}</button>`).join('')}</div></section>`;
      return;
    }
    if (state.screen === 'denied') {
      app.innerHTML = `<section class="cw-screen"><h1>${esc(t.title)}</h1><p>${esc(t.noAccess)}</p></section>`;
      return;
    }
    if (state.screen === 'error') {
      app.innerHTML = `<section class="cw-screen"><h1>${esc(t.title)}</h1><p role="alert">${esc(state.loadError || t.genericError)}</p><button class="cw-btn primary" data-action="retry">${esc(t.retry)}</button></section>`;
      return;
    }
    const plans = state.plans.length
      ? state.plans.map(renderPlan).join('')
      : state.loading ? `<div class="cw-loading">${esc(t.loading)}</div>` : `<div class="tp-empty"><strong>${esc(t.noRows)}</strong><p>${esc(t.emptyHint)}</p></div>`;
    app.innerHTML = `<div class="cw-shell">
      <header class="cw-header"><div><p class="cw-eyebrow">${esc(state.workspace?.displayName || '')}</p><h1>${esc(t.title)}</h1><p>${esc(t.subtitle)}</p></div>
        <div class="tp-actions"><a class="cw-btn" href="/clinical-work">${esc(t.back)}</a><button class="cw-btn" data-action="refresh" ${state.loading ? 'disabled' : ''}>${esc(t.refresh)}</button>${can('tenant.treatment-plans.create') ? `<button class="cw-btn primary" data-action="create">${esc(t.create)}</button>` : ''}</div>
      </header>
      <div class="tp-warning">${esc(t.clinicalNotice)}</div>
      ${state.loadError ? `<div class="cw-error" role="alert">${esc(state.loadError)} <button class="cw-btn" data-action="refresh">${esc(t.retry)}</button></div>` : ''}
      ${plans}
      ${state.createOpen ? renderCreateDialog() : ''}
      ${state.linkDialog ? renderLinkDialog() : ''}
    </div>`;
  }

  function renderPlan(plan) {
    const t = copy();
    const phases = Array.isArray(plan.phases) ? plan.phases : [];
    return `<article class="tp-plan">
      <div class="tp-plan-head"><div><h3>${esc(plan.title)}</h3><p class="tp-meta">${esc(t.patient)}: <bdi dir="ltr">${esc(plan.patientNumber || plan.patientId)}</bdi> · ${esc(t.visit)}: <bdi dir="ltr">${esc(shortId(plan.encounterId))}</bdi></p><p class="tp-meta">${esc(t.status)}: ${esc(statusText(plan.status))} · ${esc(t.date)}: ${esc(dateText(plan.createdAt))}</p>${plan.notes ? `<p>${esc(plan.notes)}</p>` : ''}</div>
      ${can('tenant.treatment-plans.manage') && !['COMPLETED','CANCELLED'].includes(plan.status) ? `<button class="cw-btn danger" data-action="cancel-plan" data-plan="${esc(plan.id)}" data-version="${esc(plan.version)}">${esc(t.cancelPlan)}</button>` : ''}</div>
      <div class="tp-phases">${phases.map((phase) => renderPhase(plan, phase)).join('')}</div>
      <details class="tp-history"><summary>${esc(t.history)} (${Array.isArray(plan.history) ? plan.history.length : 0})</summary>
        ${(plan.history || []).slice().reverse().map((event) => `<div class="tp-history-head"><span>${esc(historyLabel(event.action))} · ${esc((event.changedFields || []).join(', '))}</span><small>${esc(dateText(event.occurredAt))}</small></div>`).join('') || `<span class="tp-muted">${esc(t.noHistory)}</span>`}
      </details>
    </article>`;
  }

  function renderPhase(plan, phase) {
    const t = copy();
    const actions = [];
    const terminal = ['COMPLETED', 'DECLINED', 'CANCELLED'].includes(phase.status);
    if (phase.approvalRequired && phase.approvalStatus === 'PENDING' && can('tenant.treatment-plans.approve')) {
      actions.push(button(t.approve, 'transition', plan, phase, 'APPROVE', 'primary'));
      actions.push(button(t.decline, 'transition', plan, phase, 'DECLINE', ''));
    }
    if (
      can('tenant.treatment-plans.manage') &&
      (phase.status === 'APPROVED' || (phase.status === 'PLANNED' && !phase.approvalRequired))
    ) actions.push(button(t.start, 'transition', plan, phase, 'START', 'primary'));
    if (can('tenant.treatment-plans.manage') && phase.status === 'IN_PROGRESS') {
      actions.push(button(t.complete, 'transition', plan, phase, 'COMPLETE', 'primary'));
    }
    if (can('tenant.treatment-plans.manage') && !terminal && !['COMPLETED', 'CANCELLED'].includes(plan.status)) {
      actions.push(button(t.cancelPhase, 'transition', plan, phase, 'CANCEL', ''));
    }
    if (
      can('tenant.treatment-plans.manage') &&
      can('tenant.encounters.read') &&
      can('tenant.encounters.diagnoses.read') &&
      can('tenant.encounters.services.read') &&
      !terminal &&
      !['COMPLETED', 'CANCELLED'].includes(plan.status)
    ) {
      actions.push(`<button class="cw-btn" data-action="link" data-plan="${esc(plan.id)}" data-phase="${esc(phase.id)}">${esc(t.linkRecords)}</button>`);
    }
    const linkCount = (phase.encounterId ? 1 : 0) +
      (phase.encounterServiceId ? 1 : 0) +
      (Number(phase.invoiceCount) || (Array.isArray(phase.invoiceIds) ? phase.invoiceIds.length : 0));
    return `<section class="tp-phase">
      <div class="tp-phase-head"><div><h4>${esc(phase.serviceName)}</h4><p class="tp-meta">${esc(statusText(phase.status))} · ${esc(phase.approvalRequired ? statusText(phase.approvalStatus) : t.notRequired)}</p></div><div class="tp-actions">${actions.join('')}</div></div>
      <p class="tp-meta">${esc(t.plannedFor)}: ${esc(phase.plannedFor || '—')} · ${esc(t.followUpAt)}: ${esc(phase.followUpAt || '—')}</p>
      ${phase.notes ? `<p>${esc(phase.notes)}</p>` : ''}
      <p class="tp-meta">${esc(t.linkedRecords)}: ${linkCount ? `${linkCount} · ${esc(t.linked)}` : esc(t.notLinked)}</p>
      ${phase.approvalReason ? `<p class="tp-meta">${esc(phase.approvalReason)}</p>` : ''}
      ${phase.cancellationReason ? `<p class="tp-meta">${esc(phase.cancellationReason)}</p>` : ''}
    </section>`;
  }

  function button(label, action, plan, phase, transition, style) {
    return `<button class="cw-btn ${style}" data-action="${action}" data-plan="${esc(plan.id)}" data-phase="${esc(phase.id)}" data-version="${esc(plan.version)}" data-transition="${transition}">${esc(label)}</button>`;
  }

  function renderCreateDialog() {
    const t = copy();
    const services = state.services.map((service) =>
      `<option value="${esc(service.id)}">${esc(service.name)}${service.code ? ` · ${esc(service.code)}` : ''}</option>`,
    ).join('');
    const encounters = state.encounters.filter((encounter) => encounter.status === 'DRAFT').map((encounter) =>
      `<option value="${esc(encounter.id)}">${esc(encounter.patientNumber || shortId(encounter.patientId))} · ${esc(shortId(encounter.id))}</option>`,
    ).join('');
    return `<div class="cw-dialog-backdrop" data-action="backdrop"><section class="cw-dialog" role="dialog" aria-modal="true" aria-labelledby="tp-create-title">
      <header class="cw-dialog-head"><h2 id="tp-create-title">${esc(t.newPlan)}</h2><button class="cw-btn" data-action="close-create" aria-label="${esc(t.close)}">×</button></header>
      ${state.formError ? `<div class="cw-error" role="alert">${esc(state.formError)}</div>` : ''}
      <form data-form="create-plan"><div class="cw-form-grid">
        <div class="cw-field full"><label for="tp-title">${esc(t.planTitle)}</label><input id="tp-title" name="title" maxlength="120" required></div>
        <div class="cw-field full"><label for="tp-encounter">${esc(t.sourceVisit)}</label><select id="tp-encounter" name="encounterId" required><option value="">${esc(t.selectVisit)}</option>${encounters}</select></div>
        <div class="cw-field full"><label for="tp-notes">${esc(t.planNotes)}</label><textarea id="tp-notes" name="notes" maxlength="2000"></textarea></div>
        <div class="cw-field full"><strong>${esc(t.phases)}</strong><div class="tp-form-phases">${state.phases.map((phase, index) => renderPhaseForm(phase, index, services)).join('')}</div>
          <button type="button" class="cw-btn" data-action="add-phase" ${state.phases.length >= 30 ? 'disabled' : ''}>${esc(t.addPhase)}</button>
        </div>
      </div><div class="cw-dialog-foot"><button class="cw-btn primary" type="submit" ${state.mutation ? 'disabled' : ''}>${esc(t.save)}</button><button class="cw-btn" type="button" data-action="close-create">${esc(t.cancel)}</button></div></form>
    </section></div>`;
  }

  function renderPhaseForm(phase, index, serviceOptions) {
    const t = copy();
    return `<div class="tp-form-phase" data-phase-index="${index}">
      <div class="cw-field"><label for="tp-service-${index}">${esc(t.service)}</label><select id="tp-service-${index}" name="serviceId-${index}" required><option value="">${esc(t.chooseService)}</option>${serviceOptions}</select></div>
      <div class="cw-field"><label for="tp-planned-${index}">${esc(t.plannedFor)}</label><input id="tp-planned-${index}" type="date" name="plannedFor-${index}" value="${esc(phase.plannedFor)}" required></div>
      <div class="cw-field"><label for="tp-follow-${index}">${esc(t.followUpAt)}</label><input id="tp-follow-${index}" type="date" name="followUpAt-${index}" value="${esc(phase.followUpAt)}"></div>
      <label class="tp-inline-check"><input type="checkbox" name="approvalRequired-${index}" ${phase.approvalRequired ? 'checked' : ''}>${esc(t.approvalRequired)}</label>
      <div class="cw-field full"><label for="tp-phase-notes-${index}">${esc(t.phaseNotes)}</label><textarea id="tp-phase-notes-${index}" name="phaseNotes-${index}" maxlength="1000">${esc(phase.notes)}</textarea></div>
      ${state.phases.length > 1 ? `<button class="cw-btn" type="button" data-action="remove-phase" data-index="${index}">${esc(t.removePhase)}</button>` : ''}
    </div>`;
  }

  function renderLinkDialog() {
    const t = copy();
    const phase = state.linkDialog.phase;
    const encounterOptions = state.encounters.map((item) =>
      `<option value="${esc(item.id)}" ${item.id === state.linkDialog.encounterId ? 'selected' : ''}>${esc(item.patientNumber || shortId(item.patientId))} · ${esc(shortId(item.id))}</option>`,
    ).join('');
    const serviceRecords = Array.isArray(state.linkedEncounter?.serviceRecords)
      ? state.linkedEncounter.serviceRecords.filter((item) => item.serviceId === phase.serviceId)
      : [];
    const invoices = state.invoices.filter((invoice) =>
      invoice.patientId === state.linkDialog.patientId &&
      invoice.encounterId === state.linkDialog.encounterId &&
      Array.isArray(invoice.lines) &&
      invoice.lines.some((line) => line.serviceId === phase.serviceId),
    );
    const invoiceOptions = invoices.map((invoice) =>
      `<option value="${esc(invoice.id)}" ${(phase.invoiceIds || []).includes(invoice.id) ? 'selected' : ''}>${esc(invoice.invoiceNumber || invoice.manualInvoiceNumber || shortId(invoice.id))} · ${esc(invoice.status)}</option>`,
    ).join('');
    return `<div class="cw-dialog-backdrop" data-action="link-backdrop"><section class="cw-dialog" role="dialog" aria-modal="true" aria-labelledby="tp-link-title">
      <header class="cw-dialog-head"><h2 id="tp-link-title">${esc(t.linkRecords)} · ${esc(phase.serviceName)}</h2><button class="cw-btn" data-action="close-link" aria-label="${esc(t.close)}">×</button></header>
      ${state.formError ? `<div class="cw-error" role="alert">${esc(state.formError)}</div>` : ''}
      <form data-form="link-records"><div class="tp-link-fields">
        <div class="cw-field"><label for="tp-link-encounter">${esc(t.linkedVisit)}</label><select id="tp-link-encounter" name="encounterId"><option value="">${esc(t.selectVisit)}</option>${encounterOptions}</select></div>
        <div class="cw-field"><label for="tp-link-service">${esc(t.serviceRecord)}</label><select id="tp-link-service" name="encounterServiceId"><option value="">${esc(t.none)}</option>${serviceRecords.map((item) => `<option value="${esc(item.id)}" ${item.id === phase.encounterServiceId ? 'selected' : ''}>${esc(item.serviceName)} · ${esc(statusText(item.status))}</option>`).join('')}</select><small class="tp-muted">${esc(t.selectServiceRecord)}</small></div>
        ${can('tenant.finance.read') ? `<div class="cw-field"><label for="tp-link-invoices">${esc(t.invoices)}</label><select id="tp-link-invoices" name="invoiceIds" multiple>${invoiceOptions}</select></div>` : ''}
      </div><div class="cw-dialog-foot"><button class="cw-btn primary" type="submit" ${state.mutation ? 'disabled' : ''}>${esc(t.saveLinks)}</button><button class="cw-btn" type="button" data-action="close-link">${esc(t.cancel)}</button></div></form>
    </section></div>`;
  }

  function statusText(status) {
    const ar = {
      DRAFT: 'مسودة', ACTIVE: 'قيد المتابعة', COMPLETED: 'مكتملة', CANCELLED: 'ملغاة',
      PLANNED: 'مخططة', APPROVED: 'معتمدة', IN_PROGRESS: 'قيد التنفيذ', DECLINED: 'مرفوضة',
      PENDING: 'بانتظار الاعتماد', NOT_REQUIRED: 'غير مطلوبة',
    };
    const en = {
      DRAFT: 'Draft', ACTIVE: 'Active', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
      PLANNED: 'Planned', APPROVED: 'Approved', IN_PROGRESS: 'In progress', DECLINED: 'Declined',
      PENDING: 'Pending approval', NOT_REQUIRED: 'Not required',
    };
    return (state.lang === 'en' ? en : ar)[status] || status || '—';
  }

  function historyLabel(action) {
    const labels = {
      CREATED: state.lang === 'en' ? 'Created' : 'إنشاء الخطة',
      PHASE_UPDATED: state.lang === 'en' ? 'Stage updated' : 'تحديث المرحلة',
      PHASE_APPROVED: state.lang === 'en' ? 'Stage approved' : 'اعتماد المرحلة',
      PHASE_DECLINED: state.lang === 'en' ? 'Stage declined' : 'رفض المرحلة',
      PHASE_STARTED: state.lang === 'en' ? 'Stage started' : 'بدء المرحلة',
      PHASE_COMPLETED: state.lang === 'en' ? 'Stage completed' : 'إكمال المرحلة',
      PHASE_CANCELLED: state.lang === 'en' ? 'Stage cancelled' : 'إلغاء المرحلة',
      CANCELLED: state.lang === 'en' ? 'Plan cancelled' : 'إلغاء الخطة',
    };
    return labels[action] || action;
  }

  function dateText(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? String(value)
      : new Intl.DateTimeFormat(state.lang === 'en' ? 'en-GB' : 'ar-SA', {
          dateStyle: 'medium',
          timeStyle: typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) ? undefined : 'short',
        }).format(date);
  }

  function shortId(value) {
    return typeof value === 'string' && value.length > 8 ? value.slice(0, 8) : value || '—';
  }

  async function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'workspace') {
      await chooseWorkspace(state.workspaces[Number(button.dataset.index)]);
      return;
    }
    if (action === 'retry') {
      await bootstrap();
      return;
    }
    if (action === 'refresh') {
      await loadPlans();
      await loadReferences();
      return;
    }
    if (action === 'create') {
      state.formError = '';
      state.phases = [newPhase()];
      state.createOpen = true;
      render();
      return;
    }
    if (action === 'close-create') {
      if (!state.mutation) state.createOpen = false;
      render();
      return;
    }
    if (action === 'add-phase') {
      if (state.phases.length < 30) state.phases.push(newPhase());
      render();
      return;
    }
    if (action === 'remove-phase') {
      state.phases.splice(Number(button.dataset.index), 1);
      if (!state.phases.length) state.phases.push(newPhase());
      render();
      return;
    }
    if (action === 'link') {
      const plan = state.plans.find((item) => item.id === button.dataset.plan);
      const phase = plan?.phases?.find((item) => item.id === button.dataset.phase);
      if (!plan || !phase) return;
      state.formError = '';
      state.linkDialog = {
        plan,
        phase,
        encounterId: phase.encounterId || '',
        patientId: plan.patientId,
      };
      await loadLinkedEncounter(state.linkDialog.encounterId);
      render();
      return;
    }
    if (action === 'close-link') {
      state.linkDialog = null;
      state.linkedEncounter = null;
      state.formError = '';
      render();
      return;
    }
    if (action === 'link-backdrop' && event.target === button) {
      state.linkDialog = null;
      state.linkedEncounter = null;
      render();
      return;
    }
    if (action === 'cancel-plan') {
      const reason = window.prompt(copy().cancelReason);
      if (!reason || reason.trim().length < 2) return;
      await mutate(() => api.cancelTreatmentPlan(state.workspace.tenantId, button.dataset.plan, {
        expectedVersion: Number(button.dataset.version),
        reason: reason.trim(),
      }));
      return;
    }
    if (action === 'transition') {
      const transition = button.dataset.transition;
      const reason = ['DECLINE', 'CANCEL'].includes(transition)
        ? window.prompt(transition === 'DECLINE' ? copy().declineReason : copy().cancelReason)
        : '';
      if (['DECLINE', 'CANCEL'].includes(transition) && (!reason || reason.trim().length < 2)) return;
      await mutate(() => api.transitionTreatmentPlanPhase(
        state.workspace.tenantId,
        button.dataset.plan,
        button.dataset.phase,
        {
          expectedVersion: Number(button.dataset.version),
          action: transition,
          ...(reason ? { reason: reason.trim() } : {}),
        },
      ));
    }
  }

  async function onChange(event) {
    if (event.target?.id === 'tp-link-encounter') {
      state.linkDialog.encounterId = event.target.value;
      state.linkedEncounter = null;
      await loadLinkedEncounter(event.target.value);
      render();
    }
  }

  async function loadLinkedEncounter(encounterId) {
    if (!encounterId || !state.workspace) {
      state.linkedEncounter = null;
      return;
    }
    try {
      state.linkedEncounter = await api.getEncounter(state.workspace.tenantId, encounterId);
    } catch {
      state.linkedEncounter = null;
    }
  }

  async function onSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form || state.mutation) return;
    event.preventDefault();
    const data = new FormData(form);
    if (form.dataset.form === 'create-plan') {
      const phases = state.phases.map((_, index) => ({
        serviceId: String(data.get(`serviceId-${index}`) || ''),
        plannedFor: String(data.get(`plannedFor-${index}`) || ''),
        followUpAt: String(data.get(`followUpAt-${index}`) || '') || null,
        approvalRequired: data.get(`approvalRequired-${index}`) === 'on',
        ...(String(data.get(`phaseNotes-${index}`) || '').trim()
          ? { notes: String(data.get(`phaseNotes-${index}`)).trim() }
          : {}),
      }));
      if (!phases.length) {
        state.formError = copy().phasesMin;
        render();
        return;
      }
      const input = {
        title: String(data.get('title') || '').trim(),
        encounterId: String(data.get('encounterId') || ''),
        phases,
        ...(String(data.get('notes') || '').trim()
          ? { notes: String(data.get('notes')).trim() }
          : {}),
      };
      await mutate(() => api.createTreatmentPlan(state.workspace.tenantId, input), true);
      return;
    }
    if (form.dataset.form === 'link-records') {
      const invoiceSelect = form.querySelector('select[name="invoiceIds"]');
      const input = {
        expectedVersion: state.linkDialog.plan.version,
        encounterId: String(data.get('encounterId') || '') || null,
        encounterServiceId: String(data.get('encounterServiceId') || '') || null,
      };
      if (invoiceSelect) {
        input.invoiceIds = [...invoiceSelect.selectedOptions].map((option) => option.value);
      }
      await mutate(
        () => api.updateTreatmentPlanPhase(
          state.workspace.tenantId,
          state.linkDialog.plan.id,
          state.linkDialog.phase.id,
          input,
        ),
        true,
      );
    }
  }

  async function mutate(request, closeDialog = false) {
    state.mutation = true;
    state.formError = '';
    render();
    try {
      await request();
      state.mutation = false;
      if (closeDialog) {
        state.createOpen = false;
        state.linkDialog = null;
        state.linkedEncounter = null;
      }
      await loadPlans();
    } catch (error) {
      state.formError = safeMessage(error);
      state.mutation = false;
      render();
    }
  }
})();
