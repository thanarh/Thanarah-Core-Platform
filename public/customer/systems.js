(function exposeThanarahCustomerSystems(root) {
  'use strict';

  const PERMISSION = Object.freeze({
    patients: 'tenant.patients.read',
    appointments: 'tenant.appointments.read',
    encounters: 'tenant.encounters.read',
    websites: 'tenant.websites.manage',
    subscriptions: 'tenant.subscriptions.read',
    finance: 'tenant.finance.read',
    communications: 'tenant.communications.read',
    ai: 'tenant.ai.read',
    members: 'tenant.members.read',
    staff: 'tenant.staff.read',
  });

  const MODULES = Object.freeze([
    { permission: PERMISSION.patients, title: 'المرضى', detail: 'ملفات المرضى', href: '/patients/' },
    { permission: PERMISSION.appointments, title: 'المواعيد', detail: 'جدول العيادة', href: '/appointments/' },
    {
      permission: PERMISSION.encounters,
      title: 'السجلات الطبية',
      detail: 'ملفات الزيارات والسجلات',
      href: '/encounters/',
    },
    { clinical: true, title: 'الطلبات الطبية', detail: 'الوصفات والمختبر والتصوير والتأمين', href: '/clinical-work/' },
    {
      permissionAny: [PERMISSION.members, PERMISSION.staff],
      title: 'الفريق والصلاحيات',
      detail: 'إدارة أعضاء مساحة العيادة',
      href: '/team-setup/',
    },
    { permission: PERMISSION.finance, title: 'المالية', detail: 'سجلات مالية محلية', href: '/finance/' },
    {
      permission: PERMISSION.communications,
      title: 'التواصل',
      detail: 'واجهة محلية؛ إرسال WhatsApp غير متاح',
      href: '/communications/',
    },
    {
      permission: PERMISSION.ai,
      title: 'إعدادات المساعد',
      detail: 'إدارة محلية؛ الاستدلال الذكي غير مفعّل',
      href: '/ai-admin/',
    },
  ]);

  const esc = (value) => String(value == null ? '' : value)
    .replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  const itemsOf = (value) => value && Array.isArray(value.items) ? value.items : [];
  const has = (permissions, code) => permissions.includes(code);

  function cardLink(title, detail, href, primary) {
    return `<a class="customer-systems-link${primary ? ' is-primary' : ''}" href="${esc(href)}">
      <span class="customer-systems-link-copy"><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>
      <span class="customer-systems-arrow" aria-hidden="true">←</span>
    </a>`;
  }

  function stateMarkup(message, error, retryAction) {
    return `<div class="customer-systems-state${error ? ' is-error' : ''}" ${error ? 'role="alert"' : 'role="status"'}>
      ${esc(message)}${retryAction ? ` <button type="button" data-systems-retry="${esc(retryAction)}">إعادة المحاولة</button>` : ''}
    </div>`;
  }

  function subscriptionStatus(subscription) {
    const rawStatus = subscription.effectiveStatus || subscription.status;
    const labels = {
      ACTIVE: 'نشط',
      PENDING: 'بانتظار الإجراء',
      INACTIVE: 'غير نشط',
      EXPIRED: 'منتهٍ',
      CANCELLED: 'ملغى',
      SUSPENDED: 'موقوف',
      DRAFT: 'مسودة',
    };
    return rawStatus == null || rawStatus === '' ? 'غير متاح' : (labels[rawStatus] || rawStatus);
  }

  function metadataMarkup(kind, value, error) {
    const isWebsite = kind === 'website';
    if (error) {
      return stateMarkup(
        isWebsite
          ? 'تعذّر تحميل تفاصيل موقع العيادة. لم يتم التحقق من حالة الموقع.'
          : 'تعذّر تحميل بيانات الاشتراك. لا يمكن تأكيد الخطة أو حالتها الآن.',
        true,
        kind,
      );
    }
    if (!value) {
      return stateMarkup(
        isWebsite ? 'لا تتوفر تفاصيل موقع للعرض الآن.' : 'لا توجد بيانات اشتراك متاحة لهذا الحساب.',
        false,
        '',
      );
    }

    if (isWebsite) {
      const websiteStatus = value.status === 'DRAFT'
        ? 'مسودة'
        : value.status === 'PUBLISHED'
          ? 'منشور'
          : null;
      const details = [
        ['الإصدار الحالي', value.currentVersion],
        ['الحالة', websiteStatus],
        ['الإصدار المنشور', value.publishedVersion],
        ['المسودة', value.draft == null ? null : (value.draft ? 'توجد مسودة' : 'لا توجد مسودة')],
        ['اسم الموقع', value.draft && typeof value.draft === 'object' ? value.draft.slug : null],
      ];
      return `<dl class="customer-systems-detail-list">${details.map(([label, item]) => `
        <div class="customer-systems-detail"><dt>${esc(label)}</dt><dd>${item == null || item === '' ? 'غير متاح' : esc(item)}</dd></div>
      `).join('')}</dl>`;
    }

    const subscription = value.subscription;
    if (!subscription) return stateMarkup('لا توجد بيانات اشتراك متاحة لهذا الحساب.', false, '');
    const plan = subscription.planName == null || subscription.planName === '' ? 'غير متاح' : subscription.planName;
    return `<dl class="customer-systems-detail-list">
      <div class="customer-systems-detail"><dt>الخطة</dt><dd>${esc(plan)}</dd></div>
      <div class="customer-systems-detail"><dt>الحالة</dt><dd>${esc(subscriptionStatus(subscription))}</dd></div>
    </dl>`;
  }

  async function mount(target, preloadedWorkspaces = null) {
    if (!target) return;
    const api = root.CompanyApi;
    let workspaces = [];
    let active = null;
    let requestEpoch = 0;
    let sessionError = null;
    let website = null;
    let websiteError = null;
    let subscription = null;
    let subscriptionError = null;
    let loading = false;
    let websiteExpanded = false;
    let subscriptionExpanded = false;

    const permissionsFor = (workspace) => Array.isArray(workspace && workspace.permissionCodes)
      ? workspace.permissionCodes
      : [];

    function rememberWorkspace(workspace) {
      try {
        root.sessionStorage?.setItem('thanarah.last-workspace', workspace.tenantId);
      } catch {
        // The workspace ID is only a navigation hint; authorization remains server-side.
      }
    }

    function allowedModules(permissions) {
      const clinical = root.ClinicalWorkPermissions;
      return MODULES.filter((module) => {
        if (module.clinical) return Boolean(clinical && clinical.visibleTabs(permissions).length);
        if (module.permission) return has(permissions, module.permission);
        return module.permissionAny.some((permission) => has(permissions, permission));
      });
    }

    function render() {
      if (sessionError) {
        target.innerHTML = `<section class="customer-systems" aria-labelledby="customer-systems-title">
          <div class="customer-systems-heading"><span class="customer-systems-kicker">مساحة العيادة</span><h2 id="customer-systems-title">أنظمة عيادتك</h2></div>
          ${stateMarkup('تعذّر تحميل مساحات العيادة من الحساب. أعد المحاولة.', true, 'session')}
        </section>`;
        return;
      }
      if (!workspaces.length) {
        target.innerHTML = `<section class="customer-systems" aria-labelledby="customer-systems-title">
          <div class="customer-systems-head"><div class="customer-systems-heading">
            <span class="customer-systems-kicker">مساحة العيادة</span><h2 id="customer-systems-title">أنظمة عيادتك</h2>
            <p class="customer-systems-intro">تظهر هنا الأنظمة التي يتيحها وصول حسابك إلى العيادة.</p>
          </div></div>
          ${stateMarkup('لا توجد مساحة عيادة مرتبطة بهذا الحساب حتى الآن. تبقى بيانات الحساب والطلبات متاحة أدناه.', false, '')}
        </section>`;
        return;
      }

      const permissions = permissionsFor(active);
      const name = active.displayName || active.slug || 'مساحة العيادة';
      const modules = allowedModules(permissions);
      const websiteAllowed = has(permissions, PERMISSION.websites);
      const subscriptionAllowed = has(permissions, PERMISSION.subscriptions);
      const websiteStatus = websiteError
        ? 'الحالة غير متاحة'
        : loading
          ? 'جارٍ التحديث'
          : website && website.status === 'DRAFT'
            ? 'مسودة'
            : website && website.status === 'PUBLISHED'
              ? 'منشور'
              : 'الحالة غير متاحة';
      const subscriptionSummary = subscriptionError
        ? 'البيانات غير متاحة'
        : loading
          ? 'جارٍ التحديث'
          : subscription?.subscription
            ? `${subscription.subscription.planName || 'الخطة'} · ${subscriptionStatus(subscription.subscription)}`
            : 'لا توجد بيانات اشتراك';
      const workspaceControl = workspaces.length > 1
        ? `<div class="customer-systems-select-wrap"><label for="customer-systems-workspace">اختيار مساحة العيادة</label>
          <select class="customer-systems-select" id="customer-systems-workspace">${workspaces.map((workspace, index) => `
            <option value="${index}" ${workspace.tenantId === active.tenantId ? 'selected' : ''}>${esc(workspace.displayName || workspace.slug || 'مساحة العيادة')}</option>
          `).join('')}</select></div>`
        : '';
      const moduleLinks = modules.length
        ? modules.map((module) => cardLink(module.title, module.detail, module.href, false)).join('')
        : stateMarkup('لا توجد وجهات أنظمة متاحة لهذا الحساب في مساحة العيادة المختارة.', false, '');

      target.innerHTML = `<section class="customer-systems" aria-labelledby="customer-systems-title" aria-busy="${loading}">
        <div class="customer-systems-head">
          <div class="customer-systems-heading">
            <span class="customer-systems-kicker">مساحة العيادة</span>
            <h2 id="customer-systems-title">أنظمة عيادتك</h2>
            <p class="customer-systems-intro">إدارة العيادة وموقعها من حساب ثنارة واحد.</p>
          </div>${workspaceControl}
        </div>
        <div class="customer-systems-clinic">
          <span class="customer-systems-mark" aria-hidden="true">ث</span>
          <div><small>مساحة العمل المحددة</small><strong>${esc(name)}</strong></div>
        </div>
        <div class="customer-systems-actions" aria-label="إجراءات العيادة">
          ${websiteAllowed
            ? cardLink('محرر موقع العيادة', 'إدارة إعدادات الموقع والمسودة', '/website-builder/', true)
            : ''}
          ${modules.some((module) => module.permission === PERMISSION.patients)
            ? cardLink('نظام العيادة', 'افتح وجهة المرضى المتاحة لحسابك', '/patients/', true)
            : modules.length
              ? cardLink('أنظمة العيادة', 'اختر إحدى الوجهات المتاحة أدناه', modules[0].href, true)
              : ''}
        </div>
        <section class="customer-systems-subsection" aria-labelledby="customer-modules-title">
          <div class="customer-systems-subsection-head"><h3 id="customer-modules-title">أنظمة العيادة</h3><p>الأقسام المتاحة في مساحة عيادتك</p></div>
          <div class="customer-systems-modules">${moduleLinks}</div>
          ${modules.some((module) => module.permission === PERMISSION.ai || module.permission === PERMISSION.communications)
            ? '<p class="customer-systems-footnote">المساعد والاتصالات واجهات محلية. الاستدلال بالذكاء الاصطناعي وOTP وWhatsApp غير مفعّلة.</p>'
            : ''}
        </section>
        ${websiteAllowed ? `<details class="customer-systems-foldout" data-systems-foldout="website" ${websiteExpanded ? 'open' : ''}>
          <summary><span>موقع العيادة</span><span class="customer-systems-foldout-state">${esc(websiteStatus)}</span></summary>
          <div class="customer-systems-foldout-body">
            ${loading ? `<div class="customer-systems-skeleton" role="status" aria-label="جارٍ تحميل حالة الموقع"><span style="width:82%"></span><span style="width:58%"></span></div>`
              : metadataMarkup('website', website, websiteError)}
          </div>
        </details>` : ''}
        ${subscriptionAllowed ? `<details class="customer-systems-foldout" data-systems-foldout="subscription" ${subscriptionExpanded ? 'open' : ''}>
          <summary><span>بيانات الاشتراك</span><span class="customer-systems-foldout-state">${esc(subscriptionSummary)}</span></summary>
          <div class="customer-systems-foldout-body">
            ${loading ? `<div class="customer-systems-skeleton" role="status" aria-label="جارٍ تحميل بيانات الاشتراك"><span style="width:66%"></span></div>`
              : metadataMarkup('subscription', subscription, subscriptionError)}
          </div>
        </details>` : ''}
      </section>`;

      target.querySelectorAll('[data-systems-foldout]').forEach((foldout) => {
        foldout.addEventListener('toggle', () => {
          if (foldout.dataset.systemsFoldout === 'website') websiteExpanded = foldout.open;
          if (foldout.dataset.systemsFoldout === 'subscription') subscriptionExpanded = foldout.open;
        });
      });
      target.querySelector('#customer-systems-workspace')?.addEventListener('change', (event) => {
        const selected = workspaces[Number(event.currentTarget.value)];
        if (selected) void choose(selected);
      });
      target.querySelectorAll('[data-systems-retry]').forEach((button) => {
        button.addEventListener('click', () => {
          const action = button.dataset.systemsRetry;
          if (action === 'session') void loadSession();
          else if (action === 'website') {
            websiteExpanded = true;
            void loadDetails(active);
          } else if (action === 'subscription') {
            subscriptionExpanded = true;
            void loadDetails(active);
          }
        });
      });
    }

    async function loadDetails(workspace) {
      if (!workspace || !api || typeof api.request !== 'function') return;
      const epoch = ++requestEpoch;
      const permissions = permissionsFor(workspace);
      const jobs = [];
      loading = true;
      website = null;
      websiteError = null;
      subscription = null;
      subscriptionError = null;
      render();
      const tenant = encodeURIComponent(workspace.tenantId);
      if (has(permissions, PERMISSION.websites)) {
        jobs.push(api.request(`/tenants/${tenant}/clinic-website`)
          .then((result) => { if (epoch === requestEpoch) website = result || {}; })
          .catch((error) => { if (epoch === requestEpoch) websiteError = error; }));
      }
      if (has(permissions, PERMISSION.subscriptions)) {
        jobs.push(api.request(`/tenants/${tenant}/subscription-portal`)
          .then((result) => { if (epoch === requestEpoch) subscription = result || {}; })
          .catch((error) => { if (epoch === requestEpoch) subscriptionError = error; }));
      }
      await Promise.all(jobs);
      if (epoch !== requestEpoch) return;
      loading = false;
      render();
    }

    async function choose(workspace) {
      active = workspace;
      rememberWorkspace(workspace);
      website = null;
      websiteError = null;
      subscription = null;
      subscriptionError = null;
      render();
      await loadDetails(workspace);
    }

    async function loadSession(preloaded = null) {
      if (!api || typeof api.request !== 'function') {
        sessionError = new Error('خدمة مساحة العيادة غير متاحة.');
        render();
        return;
      }
      sessionError = null;
      workspaces = [];
      active = null;
      renderLoading();
      try {
        const loaded = preloaded ? await preloaded : { response: await api.request('/session/tenants') };
        if (loaded?.error) throw loaded.error;
        const response = loaded?.response;
        workspaces = itemsOf(response).filter((workspace) =>
          workspace && typeof workspace.tenantId === 'string' && Array.isArray(workspace.permissionCodes));
        sessionError = null;
        if (!workspaces.length) {
          loading = false;
          render();
          return;
        }
        active = workspaces[0];
        rememberWorkspace(active);
        await loadDetails(active);
      } catch (error) {
        sessionError = error;
        render();
      }
    }

    function renderLoading() {
      target.innerHTML = `<section class="customer-systems" aria-labelledby="customer-systems-title" aria-busy="true">
        <span class="customer-systems-kicker">مساحة العيادة</span><h2 id="customer-systems-title">أنظمة عيادتك</h2>
        <div class="customer-systems-skeleton" role="status" aria-label="جارٍ تحميل مساحات العيادة">
          <span style="width:76%;height:22px"></span><span style="width:94%"></span><span style="width:63%"></span>
        </div>
      </section>`;
    }

    await loadSession(preloadedWorkspaces);
  }

  root.ThanarahCustomerSystems = Object.freeze({ mount });
})(window);
