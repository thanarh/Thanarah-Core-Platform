(function () {
  'use strict';

  const app = document.getElementById('app');
  const company = window.CompanyApi;
  const journey = window.JourneyApi;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
  const labels = {
    PLANNING: 'التجهيز', ACTIVE: 'نشط', PAUSED: 'متوقف', ARCHIVED: 'مؤرشف',
    REQUESTED: 'طلب جديد', TRIAGED: 'تم الاستلام', IN_PROGRESS: 'قيد العمل',
    IN_REVIEW: 'بانتظار المراجعة', CHANGES_REQUESTED: 'مطلوب تعديل',
    APPROVED: 'معتمد', REJECTED: 'مرفوض', CANCELLED: 'ملغي',
    ISOLATED_SITE: 'موقع مستقل', SOFTWARE_PROJECT: 'مشروع برمجي',
    TEXT_CHANGE: 'تعديل نصي', FEATURE: 'ميزة', BUG: 'إصلاح مشكلة',
    NOT_CONNECTED: 'GitHub غير مربوط', PENDING_VERIFICATION: 'بانتظار التحقق', VERIFIED: 'تم التحقق',
    PROJECT_CREATED: 'تم تسجيل المشروع', CHANGE_REQUESTED: 'أُرسل طلب تعديل',
    PROJECT_TEAM_UPDATED: 'تم تحديث فريق المشروع',
    PROJECT_REPOSITORY_LINKED: 'تم ربط مستودع GitHub',
    CHANGE_TRIAGED: 'استُلم الطلب', CHANGE_STARTED: 'بدأ العمل',
    CHANGE_REVIEWED: 'تمت مراجعة الطلب', CHANGE_APPROVED: 'اعتماد التغيير',
    CHANGE_REJECTED: 'رُفض الطلب', DEPLOYMENT_BLOCKED: 'توقفت محاولة النشر',
    CHANGE_GITHUB_SYNCED: 'تم تحديث بيانات GitHub',
    ROLLBACK_BLOCKED: 'توقفت محاولة الاسترجاع', BLOCKED: 'متوقف قبل النشر',
    PASSED: 'اجتازت', FAILED: 'فشلت', PENDING: 'قيد الانتظار',
  };
  const reasonLabels = {
    PRODUCTION_REQUIRES_SEPARATE_APPROVAL: 'نشر الإنتاج غير مفعّل ضمن هذه المرحلة.',
    APPROVAL_OR_TESTS_MISSING: 'يلزم اعتماد مستقل واختبارات ناجحة على نفس نسخة التغيير.',
    APPROVER_MUST_DIFFER_FROM_PUBLISHER: 'يجب أن يكون منفذ النشر مختلفًا عن معتمد التغيير.',
    GITHUB_NOT_CONNECTED: 'لا يوجد مستودع GitHub متحقق منه لهذا المشروع.',
    DEPLOYMENT_PROVIDER_NOT_CONFIGURED: 'موفر النشر غير مهيأ؛ لم يحدث أي نشر.',
    DEPLOYMENT_NOT_SUCCESSFUL: 'لا يوجد نشر ناجح يمكن استرجاعه.',
    ROLLBACK_PROVIDER_NOT_CONFIGURED: 'موفر الاسترجاع غير مهيأ؛ لم يحدث أي استرجاع.',
  };
  const statusClass = (status) => ['REJECTED', 'CANCELLED', 'PAUSED'].includes(status)
    ? 'bad' : ['REQUESTED', 'IN_REVIEW', 'CHANGES_REQUESTED', 'NOT_CONNECTED', 'BLOCKED'].includes(status) ? 'warn' : '';

  function header(subtitle, actions = '') {
    return `<header class="topbar"><div class="brand"><img src="/assets/logo-mark.svg" alt=""><div><h1>مشاريع العملاء</h1><p>${esc(subtitle)}</p></div></div><div class="top-actions">${actions}</div></header>`;
  }

  function loginPage(message = '') {
    app.innerHTML = `<section class="panel login"><h1>دخول مساحة المشاريع</h1><p class="muted">استخدم حساب ثنارة الخاص بك. تظهر لك المشاريع وفق صلاحيات الحساب فقط.</p><form id="login-form" class="form-grid"><div class="field span2"><label for="login-email">البريد الإلكتروني</label><input id="login-email" name="email" type="email" autocomplete="username" required></div><div class="field span2"><label for="login-password">كلمة المرور</label><input id="login-password" name="password" type="password" autocomplete="current-password" required></div><div class="field span2"><button class="btn primary" type="submit">دخول</button></div></form><p id="login-error" class="error">${esc(message)}</p><p class="small"><a href="/customer/">العودة إلى حساب العيادة</a></p></section>`;
    app.querySelector('#login-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const button = event.currentTarget.querySelector('button');
      button.disabled = true;
      try {
        await journey.login(String(form.get('email')), String(form.get('password')));
        await routeAuthenticated();
      } catch (error) {
        app.querySelector('#login-error').textContent = error.message || 'تعذّر تسجيل الدخول.';
      } finally {
        button.disabled = false;
      }
    });
  }

  async function routeAuthenticated() {
    try {
      const session = await company.session();
      if (
        session.isRoot ||
        ['dashboard.cto', 'requests.manage', 'requests.approve'].some((permission) =>
          session.permissions?.includes(permission),
        )
      ) {
        await staffPage(session);
        return;
      }
    } catch {}
    try {
      await journey.me();
      await customerPage();
    } catch {
      loginPage('هذا الحساب لا يملك صلاحية الوصول لمساحة المشاريع.');
    }
  }

  function changeCard(
    change,
    staffSession = null,
    project = null,
    deploymentProviderConfigured = false,
  ) {
    const actions = [];
    const checksMatch = Boolean(
      change.pullRequest?.headSha &&
      change.checks?.status === 'PASSED' &&
      change.checks.headSha === change.pullRequest.headSha &&
      change.checks.workflowRunCount > 0,
    );
    if (staffSession?.permissions?.includes('requests.manage')) {
      if (change.status === 'REQUESTED') actions.push(['TRIAGED', 'استلام الطلب']);
      if (['TRIAGED', 'CHANGES_REQUESTED'].includes(change.status)) actions.push(['IN_PROGRESS', 'بدء العمل']);
      if (change.status === 'IN_PROGRESS') actions.push(['IN_REVIEW', 'إرسال للمراجعة']);
    }
    const mayReview = staffSession?.isRoot || staffSession?.permissions?.includes('requests.approve');
    const assignedReviewer = (project?.team || []).some(
      (member) => member.userId === staffSession?.userId &&
        member.role === 'REVIEWER' && member.active !== false,
    );
    if (mayReview && assignedReviewer && change.status === 'IN_REVIEW') {
      if (checksMatch) actions.push(['APPROVED', 'اعتماد التغيير']);
      actions.push(['CHANGES_REQUESTED', 'طلب تعديل']);
      actions.push(['REJECTED', 'رفض الطلب']);
    }
    if (
      deploymentProviderConfigured &&
      staffSession?.permissions?.includes('requests.manage') &&
      change.status === 'APPROVED'
    ) {
      actions.push(['DEPLOY_STAGING', 'محاولة نشر للاختبار']);
    }
    const approvalMessage = mayReview && !assignedReviewer
      ? 'المراجع المعيّن للمشروع فقط يمكنه اتخاذ قرار المراجعة.'
      : !change.pullRequest?.headSha || !change.checks
      ? 'لا يمكن اعتماد التغيير قبل ربط GitHub ونجاح الاختبارات على نفس النسخة.'
      : change.checks.status !== 'PASSED'
        ? 'لا يمكن اعتماد التغيير قبل اجتياز الاختبارات.'
        : 'نتيجة الاختبار لا تطابق النسخة الحالية من طلب التغيير.';
    const mayManage = staffSession?.isRoot || staffSession?.permissions?.includes('requests.manage');
    const repositoryReady =
      ['PENDING_VERIFICATION', 'VERIFIED'].includes(project?.repository?.status) &&
      Boolean(project?.repository?.id);
    const canSyncGitHub =
      mayManage &&
      repositoryReady &&
      ['IN_PROGRESS', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'].includes(change.status);
    const pullRequestMarkup = change.pullRequest
      ? `<p class="small"><a href="${esc(change.pullRequest.url)}" target="_blank" rel="noopener noreferrer">فتح طلب التغيير</a> · ${esc(change.pullRequest.headSha)}${change.sourceBranch ? ` · الفرع ${esc(change.sourceBranch)}` : ''}</p>`
      : '';
    const checksMarkup = change.checks
      ? `<p class="small">GitHub Actions: ${esc(labels[change.checks.status] || change.checks.status)} · ${esc(change.checks.headSha)} · ${Number(change.checks.workflowRunCount) || 0} تشغيل</p>${change.checks.detailsUrl ? `<p class="small"><a href="${esc(change.checks.detailsUrl)}" target="_blank" rel="noopener noreferrer">فتح نتائج Actions</a></p>` : ''}`
      : '';
    const syncMarkup = canSyncGitHub
      ? `<form class="github-sync-form" data-sync-github data-change="${esc(change.id)}" data-project="${esc(change.projectId)}" data-version="${change.version}"><label for="github-pr-${esc(change.id)}">رقم PR في GitHub</label><div class="actions"><input id="github-pr-${esc(change.id)}" name="pullRequestNumber" type="number" min="1" max="1000000" value="${change.pullRequest?.number || ''}" required><button class="btn" type="submit">قراءة PR وActions</button></div><p class="small muted">يقرأ الخادم المستودع المرتبط؛ لا يرفع ملفات ولا يقبل نتيجة فحص من المتصفح.</p></form>`
      : '';
    return `<article class="change-item"><div class="meta-row"><span class="pill ${statusClass(change.status)}">${esc(labels[change.status] || change.status)}</span><span class="pill">${esc(labels[change.changeType] || change.changeType)}</span></div><h4>${esc(change.title)}</h4><p>${esc(change.description)}</p>${pullRequestMarkup}${checksMarkup}${syncMarkup}${change.reviewNote ? `<p class="small muted">ملاحظة المراجعة: ${esc(change.reviewNote)}</p>` : ''}${change.status === 'IN_REVIEW' && (!checksMatch || (mayReview && !assignedReviewer)) ? `<p class="small error">${esc(approvalMessage)}</p>` : ''}${actions.length ? `<div class="actions">${actions.map(([status, title]) => status === 'DEPLOY_STAGING' ? `<button class="btn" data-deploy-change="${esc(change.id)}" data-project="${esc(change.projectId)}">${esc(title)}</button>` : `<button class="btn" data-transition="${esc(status)}" data-change="${esc(change.id)}" data-project="${esc(change.projectId)}" data-version="${change.version}">${esc(title)}</button>`).join('')}</div>` : ''}</article>`;
  }

  function timelineMarkup(timeline) {
    const eventItems = timeline.events
      .filter((event) => !['DEPLOYMENT_BLOCKED', 'ROLLBACK_BLOCKED'].includes(event.eventType))
      .map((event) => ({
        createdAt: new Date(event.createdAt).getTime(),
        markup: `<article class="change-item"><strong>${esc(labels[event.eventType] || event.eventType)}</strong><p class="small muted">${esc(event.toStatus ? labels[event.toStatus] || event.toStatus : '')} · ${esc(new Date(event.createdAt).toLocaleString('ar-SA'))}</p>${event.note ? `<p class="small">${esc(event.note)}</p>` : ''}</article>`,
      }));
    const deploymentItems = timeline.deployments.map((deployment) => ({
      createdAt: new Date(deployment.createdAt).getTime(),
      markup: deploymentCard(deployment),
    }));
    const items = [...eventItems, ...deploymentItems].sort((left, right) => right.createdAt - left.createdAt);
    const content = items.map((item) => item.markup).join('');
    return `<section class="panel" style="margin-top:14px"><div class="section-head"><h3>السجل الزمني للمشروع</h3></div><div class="change-list">${content || '<div class="empty">لا يوجد سجل بعد.</div>'}</div></section>`;
  }

  function deploymentCard(deployment, canRollback = false) {
    return `<article class="change-item"><div class="meta-row"><span class="pill ${statusClass(deployment.status)}">${esc(labels[deployment.status] || deployment.status)}</span><span class="pill">${esc(deployment.environment)}</span></div><p>${esc(reasonLabels[deployment.reason] || deployment.reason)}</p><p class="small muted">${esc(new Date(deployment.createdAt).toLocaleString('ar-SA'))}${deployment.sourceSha ? ` · ${esc(deployment.sourceSha)}` : ''}</p>${canRollback && deployment.status === 'SUCCEEDED' ? `<button class="btn" data-rollback-project="${esc(deployment.projectId)}" data-rollback-deployment="${esc(deployment.id)}">طلب استرجاع</button>` : ''}</article>`;
  }

  const teamRoleLabels = {
    PROJECT_OWNER: 'مالك المشروع',
    CONTRIBUTOR: 'فريق التنفيذ',
    REVIEWER: 'مراجع',
  };

  function teamSelectOptions(staff, selectedIds) {
    const selected = new Set(selectedIds);
    return staff.map((member) =>
      `<option value="${esc(member.userId)}" ${selected.has(member.userId) ? 'selected' : ''}>${esc(member.name)} · ${esc(member.jobTitle)}</option>`,
    ).join('');
  }

  function teamEditorMarkup(project, staff) {
    const team = project.team || [];
    const selectedByRole = (role) => team
      .filter((member) => member.role === role && member.active !== false)
      .map((member) => member.userId);
    const inactiveMembers = team.filter((member) => member.active === false);
    return `<details class="team-editor"><summary>إدارة فريق المشروع</summary><p class="small muted">الإسناد تنظيمي فقط ولا يغيّر صلاحيات حسابات الموظفين. ${inactiveMembers.length ? 'يوجد عضو غير نشط؛ سيُزال من الفريق عند حفظ التعديلات.' : ''}</p><form class="form-grid" data-team-project="${esc(project.id)}" data-project-version="${project.version}"><div class="field"><label>مالك المشروع</label><select name="ownerId"><option value="">بدون مالك</option>${teamSelectOptions(staff, selectedByRole('PROJECT_OWNER'))}</select></div><div class="field"><label>فريق التنفيذ</label><select name="contributorIds" multiple size="4">${teamSelectOptions(staff, selectedByRole('CONTRIBUTOR'))}</select></div><div class="field span2"><label>المراجعون</label><select name="reviewerIds" multiple size="4">${teamSelectOptions(staff, selectedByRole('REVIEWER'))}</select><small>يمكن اختيار أكثر من موظف باستخدام Ctrl أو Command.</small></div><div class="field span2"><button class="btn" type="submit">حفظ الفريق</button><p class="small" data-team-message></p></div></form></details>`;
  }

  function projectCreationMarkup(customerResult, templates) {
    return `<section class="panel"><div class="section-head"><h2>تسجيل مشروع لعميل</h2></div><form id="project-form" class="form-grid"><div class="field"><label for="customer-id">حساب العميل</label><select id="customer-id" name="customerId" required><option value="">اختر الحساب</option>${customerResult.customers.map((customer) => `<option value="${esc(customer.id)}">${esc(customer.label)}</option>`).join('')}</select></div><div class="field"><label for="tenant-id">المنشأة المرتبطة (اختياري)</label><select id="tenant-id" name="tenantId"><option value="">بدون منشأة مرتبطة</option></select><small>تظهر المنشآت المرتبطة بطلب نشط أو مكتمل فقط.</small></div><div class="field"><label for="project-mode">نوع المشروع</label><select id="project-mode" name="mode"><option value="ISOLATED_SITE">موقع عيادة مستقل</option><option value="SOFTWARE_PROJECT">مشروع برمجي</option></select></div><div class="field"><label for="project-template">قالب المشروع (اختياري)</label><select id="project-template" name="templateId"><option value="">بدون قالب</option>${templates.map((template) => `<option value="${esc(template.id)}" data-template-version="${esc(template.version)}" data-template-mode="${esc(template.mode)}">${esc(template.name)} · ${esc(template.version)}</option>`).join('')}</select><small id="template-summary">اختيار القالب لا ينشئ مستودعًا ولا يربطه بـ GitHub.</small></div><div class="field"><label for="project-name">اسم المشروع</label><input id="project-name" name="name" minlength="2" maxlength="120" required></div><div class="field"><label for="project-summary">وصف مختصر</label><input id="project-summary" name="summary" maxlength="1000"></div><div class="field span2"><button class="btn primary" type="submit" ${customerResult.customers.length ? '' : 'disabled'}>إنشاء سجل المشروع</button><p id="project-message" class="small"></p></div></form></section>`;
  }

  function internalProjectCard(project, templates, staff, canManage) {
    const template = templates.find(
      (item) => item.id === project.template?.id && item.version === project.template?.version,
    );
    const team = project.team || [];
    const teamMarkup = team.length
      ? `<p class="small muted">${team.map((member) => `${esc(member.name)} · ${esc(teamRoleLabels[member.role] || member.role)}${member.active ? '' : ' · غير نشط'}`).join('، ')}</p>`
      : '<p class="small muted">لم يُسند فريق لهذا المشروع بعد.</p>';
    const repositoryMarkup = project.repository.fullName
      ? `<p class="small">مستودع GitHub: <a href="${esc(project.repository.url)}" target="_blank" rel="noopener noreferrer">${esc(project.repository.fullName)}</a> · ${esc(labels[project.repository.status] || project.repository.status)}</p>`
      : '';
    const templateMarkup = project.template
      ? `<p class="small">قالب المصدر: ${esc(template?.name || project.template.id)} · ${esc(project.template.version)}</p>${template?.sourceStatus === 'DOWNLOADABLE_SOURCE' ? `<button class="btn" data-template-download="${esc(template.id)}" data-template-version="${esc(template.version)}">تنزيل ملفات القالب</button>` : ''}`
      : '<p class="small muted">لم يُحدد قالب للمشروع.</p>';
    return `<article class="card"><div class="meta-row"><span class="pill">${esc(labels[project.mode] || project.mode)}</span><span class="pill">${esc(labels[project.status] || project.status)}</span><span class="pill ${statusClass(project.repository.status)}">${esc(labels[project.repository.status] || project.repository.status)}</span><span class="pill">${project.tenantId ? 'منشأة مرتبطة' : 'بدون منشأة مرتبطة'}</span><span class="pill">${esc(project.environments.join('، '))}</span></div><h3>${esc(project.name)}</h3><p class="muted">${esc(project.customerName)} · ${project.pendingChanges} طلبات مفتوحة</p><p>${esc(project.summary || 'لا يوجد وصف إضافي.')}</p>${repositoryMarkup}${templateMarkup}${teamMarkup}${canManage ? teamEditorMarkup(project, staff) : ''}<button class="btn" data-history-project="${esc(project.id)}">سجل المشروع</button></article>`;
  }

  function githubRepositoryMarkup(repository) {
    return `<article class="change-item"><div class="meta-row"><span class="pill">خاص</span><span class="pill">للحساب صلاحية دفع</span></div><a href="${esc(repository.url)}" target="_blank" rel="noopener noreferrer">${esc(repository.fullName)}</a><p class="small muted">الفرع الافتراضي: ${esc(repository.defaultBranch || 'غير محدد')}</p><button class="btn" data-link-github-repo data-repository-id="${esc(repository.id)}" data-repository-full-name="${esc(repository.fullName)}">ربط بالمشروع المختار</button></article>`;
  }

  async function customerPage() {
    const result = await journey.projects();
    app.innerHTML = `${header('حساب العيادة ومتابعة طلبات التعديل', '<a class="btn" href="/customer/">حساب العيادة</a><button class="btn" data-logout>خروج</button>')}<div class="notice"><strong>حالة الربط</strong>طلبات التعديل تُحفظ داخل ثنارة. لن يبدأ أي تعديل على GitHub قبل ربط مستودع خاص والتحقق منه.</div><div class="section-head"><h2>مشاريع عيادتك</h2><button class="btn" data-refresh>تحديث</button></div><div class="grid">${result.projects.length ? result.projects.map((project) => `<article class="card"><div class="meta-row"><span class="pill">${esc(labels[project.mode] || project.mode)}</span><span class="pill ${statusClass(project.status)}">${esc(labels[project.status] || project.status)}</span><span class="pill ${statusClass(project.repository.status)}">${esc(labels[project.repository.status] || project.repository.status)}</span><span class="pill">${project.tenantId ? 'منشأة مرتبطة' : 'مشروع الحساب'}</span><span class="pill">${esc(project.environments.join('، '))}</span></div><h3>${esc(project.name)}</h3><p class="muted">${esc(project.summary || 'لا يوجد وصف إضافي.')}</p><button class="btn primary" data-open-project="${esc(project.id)}">عرض المشروع وطلب تعديل</button></article>`).join('') : '<div class="empty">لا توجد مشاريع مرتبطة بحسابك حاليًا.</div>'}</div><section id="project-detail"></section>`;
    app.querySelector('[data-logout]').addEventListener('click', async () => { await company.logout(); loginPage(); });
    app.querySelector('[data-refresh]').addEventListener('click', customerPage);
    app.querySelectorAll('[data-open-project]').forEach((button) => {
      button.addEventListener('click', () => showCustomerProject(button.dataset.openProject));
    });
  }

  async function showCustomerProject(projectId) {
    const detail = app.querySelector('#project-detail');
    detail.innerHTML = '<section class="panel loading-panel"><span class="spinner"></span><p>جارٍ تحميل الطلبات…</p></section>';
    try {
      const [data, timeline] = await Promise.all([
        journey.projectChanges(projectId),
        journey.projectTimeline(projectId),
      ]);
      detail.innerHTML = `<section class="panel" style="margin-top:18px"><div class="section-head"><h2>${esc(data.project.name)} · طلبات التعديل</h2></div><p class="muted">اكتب وصفًا نصيًا للتغيير المطلوب فقط. لا تضع بيانات مرضى أو كلمات مرور أو مفاتيح وصول.</p><form class="form-grid" id="change-form" data-project="${esc(projectId)}"><div class="field"><label for="change-type">نوع الطلب</label><select id="change-type" name="changeType"><option value="TEXT_CHANGE">تعديل نصي</option><option value="FEATURE">ميزة</option><option value="BUG">إصلاح مشكلة</option></select></div><div class="field"><label for="change-title">عنوان الطلب</label><input id="change-title" name="title" maxlength="160" required></div><div class="field span2"><label for="change-description">وصف التغيير</label><textarea id="change-description" name="description" minlength="10" maxlength="2000" required></textarea></div><div class="field span2"><button class="btn primary" type="submit">إرسال الطلب</button><p id="change-message" class="small"></p></div></form><div class="change-list">${data.changes.length ? data.changes.map((change) => changeCard(change)).join('') : '<div class="empty">لم تُرسل طلبات تعديل لهذا المشروع بعد.</div>'}</div></section>${timelineMarkup(timeline)}`;
      detail.querySelector('#change-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        const button = form.querySelector('button');
        const message = form.querySelector('#change-message');
        button.disabled = true;
        message.textContent = '';
        try {
          await journey.requestProjectChange(projectId, {
            operationId: company.newOperationId(),
            title: String(values.get('title')),
            description: String(values.get('description')),
            changeType: String(values.get('changeType')),
          });
          await showCustomerProject(projectId);
        } catch (error) {
          message.className = 'small error';
          message.textContent = error.message || 'تعذّر إرسال الطلب.';
        } finally {
          button.disabled = false;
        }
      });
    } catch (error) {
      detail.innerHTML = `<div class="empty error">${esc(error.message || 'تعذّر فتح المشروع.')}</div>`;
    }
  }

  async function staffPage(session) {
    const canCreate = session.isRoot || session.permissions?.includes('requests.manage');
    const [board, customerResult] = await Promise.all([
      company.projects(),
      canCreate
        ? company.projectCustomers()
        : Promise.resolve({ customers: [] }),
    ]);
    const [templateResult, staffResult] = canCreate
      ? await Promise.all([company.projectTemplates(), company.projectTeamOptions()])
      : [{ templates: [] }, { staff: [] }];
    const templates = templateResult.templates || [];
    const staff = staffResult.staff || [];
    const projectsById = new Map(board.projects.map((project) => [project.id, project]));
    const deploymentProviderConfigured = board.deploymentProviderStatus === 'CONFIGURED';
    const canRollback =
      deploymentProviderConfigured &&
      (session.isRoot ||
        (session.permissions?.includes('requests.manage') &&
          session.permissions?.includes('requests.approve')));
    const linkableProjects = board.projects.filter(
      (project) => ['NOT_CONNECTED', 'PENDING_VERIFICATION'].includes(project.repository.status),
    );
    const githubProjectOptions = linkableProjects
      .map((project) => `<option value="${esc(project.id)}">${esc(project.name)}</option>`)
      .join('');
    const githubPanel = canCreate
      ? `<section class="panel" style="margin-bottom:18px"><div class="section-head"><h2>مستودعات GitHub</h2></div><p class="small muted">يستخدم الخادم التوكن لطلب قراءة فقط، ويعرض المستودعات الخاصة التي يملك حساب GitHub صلاحية الدفع إليها. اختيار المستودع يربطه بهذا المشروع داخل ثنارة فقط؛ لا يرفع ملفات ولا يغيّر GitHub.</p><div class="field"><label for="github-target-project">المشروع الذي تريد ربطه</label><select id="github-target-project" data-github-target-project ${linkableProjects.length ? '' : 'disabled'}><option value="">اختر مشروعًا</option>${githubProjectOptions}</select></div><button class="btn" data-load-github-repositories>تحميل المستودعات</button><p class="small" data-github-message></p><div class="change-list" data-github-repositories></div><button class="btn" data-next-github-page hidden>عرض المزيد</button></section>`
      : '';
    const pendingRepositoryCount = board.projects.filter(
      (project) => project.repository.status === 'PENDING_VERIFICATION',
    ).length;
    const verifiedRepositoryCount = board.projects.filter(
      (project) => project.repository.status === 'VERIFIED',
    ).length;
    const repositoryHeadline = pendingRepositoryCount
      ? `تم تسجيل ${pendingRepositoryCount} مستودع بانتظار التحقق من إعداد CI والمصدر.`
      : verifiedRepositoryCount
        ? `تم التحقق من صلاحية ${verifiedRepositoryCount} مستودع GitHub.`
        : 'لا يوجد مستودع مرتبط بأي مشروع حتى الآن.';
    const repositoryNotice = `<div class="notice"><strong>${repositoryHeadline}</strong>طلبات التعديل تبقى داخل ثنارة. لا يعمل CI الخارجي أو النشر من هذه اللوحة حتى إعداد مستودع وبيئة نشر معتمدين.</div>`;
    const deploymentNotice = deploymentProviderConfigured
      ? ''
      : '<div class="notice" data-deployment-provider-state="not-configured"><strong>النشر والاسترجاع غير متاحين.</strong> لم يُضبط موفّر تجريبي؛ لا يمكن تنفيذ أي نشر أو استرجاع من هذه اللوحة.</div>';
    app.innerHTML = `${header('لوحة تقنية داخلية · صلاحيات النشر منفصلة عن إدارة الطلبات', '<a class="btn" href="/company/">عمليات الشركة</a><button class="btn" data-refresh>تحديث</button><button class="btn" data-logout>خروج</button>')}${repositoryNotice}${deploymentNotice}${githubPanel}${canCreate ? projectCreationMarkup(customerResult, templates) : ''}<div class="section-head"><h2>المشاريع</h2></div><div class="grid">${board.projects.length ? board.projects.map((project) => internalProjectCard(project, templates, staff, canCreate)).join('') : '<div class="empty">لا توجد مشاريع مسجلة بعد. إنشاء المشروع يدوي ولا يحدث تلقائيًا لكل عميل.</div>'}</div><div id="project-history"></div><div class="section-head"><h2>طلبات التعديل المفتوحة</h2></div><section class="panel"><div class="change-list">${board.changes.length ? board.changes.map((change) => changeCard(change, session, projectsById.get(change.projectId), deploymentProviderConfigured)).join('') : '<div class="empty">لا توجد طلبات مفتوحة.</div>'}</div></section><div class="section-head"><h2>محاولات النشر والاسترجاع</h2></div><section class="panel"><div class="change-list">${board.deployments.length ? board.deployments.map((deployment) => deploymentCard(deployment, canRollback)).join('') : '<div class="empty">لا توجد محاولات نشر؛ لم يُنفّذ نشر أو استرجاع من هذه اللوحة.</div>'}</div></section>`;
    app.querySelector('[data-refresh]').addEventListener('click', () => staffPage(session));
    app.querySelector('[data-logout]').addEventListener('click', async () => { await company.logout(); loginPage(); });
    const githubLoadButton = app.querySelector('[data-load-github-repositories]');
    const githubNextButton = app.querySelector('[data-next-github-page]');
    const githubMessage = app.querySelector('[data-github-message]');
    const githubList = app.querySelector('[data-github-repositories]');
    const githubTargetProject = app.querySelector('[data-github-target-project]');
    const loadGithubRepositories = async (page, append) => {
      const button = append ? githubNextButton : githubLoadButton;
      button.disabled = true;
      githubMessage.className = 'small';
      githubMessage.textContent = 'جارٍ تحميل قائمة المستودعات…';
      try {
        const result = await company.githubRepositories(page);
        const entries = result.repositories.map(githubRepositoryMarkup).join('');
        if (append) githubList.insertAdjacentHTML('beforeend', entries);
        else githubList.innerHTML = entries;
        githubMessage.textContent = result.repositories.length
          ? `تم عرض ${result.repositories.length} مستودعًا يملك الحساب صلاحية الدفع إليها.`
          : result.hasMore
            ? 'لا توجد مستودعات قابلة للكتابة في هذه الصفحة؛ يمكنك عرض الصفحة التالية.'
            : 'لم يظهر مستودع قابل للربط. تأكد أن المستودع محدد في Repository access، وأن Metadata بصلاحية Read، وأن حساب الرمز يملك صلاحية كتابة عليه. لقراءة PR وActions، فعّل Pull requests وActions بصلاحية Read. لا تحدّث أسرار Replit إلا إذا أنشأت رمزًا جديدًا؛ لا ترسل الرمز في الدردشة.';
        githubNextButton.hidden = !result.hasMore || result.page >= 20;
        githubNextButton.dataset.page = String(result.page + 1);
      } catch (error) {
        githubMessage.className = 'small error';
        githubMessage.textContent = error.message || 'تعذّر تحميل المستودعات.';
      } finally {
        button.disabled = false;
      }
    };
    githubLoadButton?.addEventListener('click', () => loadGithubRepositories(1, false));
    githubNextButton?.addEventListener('click', () =>
      loadGithubRepositories(Number(githubNextButton.dataset.page), true));
    githubList?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-link-github-repo]');
      if (!button) return;
      const project = board.projects.find((item) => item.id === githubTargetProject.value);
      if (!project) {
        githubMessage.className = 'small error';
        githubMessage.textContent = 'اختر مشروعًا قبل ربط المستودع.';
        return;
      }
      button.disabled = true;
      githubMessage.className = 'small';
      githubMessage.textContent = 'جارٍ التحقق من المستودع وحفظ الربط…';
      try {
        await company.linkProjectRepository(project.id, {
          operationId: company.newOperationId(),
          projectVersion: project.version,
          repositoryId: Number(button.dataset.repositoryId),
          fullName: button.dataset.repositoryFullName,
        });
        await staffPage(session);
      } catch (error) {
        githubMessage.className = 'small error';
        githubMessage.textContent = error.message || 'تعذّر ربط المستودع.';
        button.disabled = false;
      }
    });
    app.querySelector('#customer-id')?.addEventListener('change', (event) => {
      const tenantSelect = app.querySelector('#tenant-id');
      const selected = customerResult.customers.find((customer) => customer.id === event.target.value);
      tenantSelect.innerHTML = `<option value="">بدون منشأة مرتبطة</option>${(selected?.tenants || []).map((tenant) => `<option value="${esc(tenant.id)}">${esc(tenant.label)}</option>`).join('')}`;
    });
    app.querySelector('#project-mode')?.addEventListener('change', (event) => {
      const templateSelect = app.querySelector('#project-template');
      templateSelect.value = '';
      for (const option of templateSelect.options) {
        option.disabled = Boolean(option.dataset.templateMode && option.dataset.templateMode !== event.target.value);
      }
      updateTemplateSummary();
    });
    const templateSummary = app.querySelector('#template-summary');
    const updateTemplateSummary = () => {
      const template = templates.find(
        (item) => item.id === app.querySelector('#project-template')?.value,
      );
      templateSummary.textContent = template
        ? `${template.summary} النطاق: ${template.scope.join('، ')}.`
        : 'اختر قالبًا لتنزيل ملفاته بعد إنشاء سجل المشروع. التنزيل لا ينشئ مستودعًا ولا يربط GitHub.';
    };
    app.querySelector('#project-template')?.addEventListener('change', updateTemplateSummary);
    updateTemplateSummary();
    const initialMode = app.querySelector('#project-mode')?.value;
    const initialTemplateSelect = app.querySelector('#project-template');
    if (initialMode && initialTemplateSelect) {
      for (const option of initialTemplateSelect.options) {
        option.disabled = Boolean(option.dataset.templateMode && option.dataset.templateMode !== initialMode);
      }
    }
    app.querySelector('#project-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = new FormData(form);
      const button = form.querySelector('button');
      const message = form.querySelector('#project-message');
      button.disabled = true;
      try {
        await company.createProject({
          operationId: company.newOperationId(),
          customerId: String(values.get('customerId')),
          tenantId: String(values.get('tenantId') || '') || null,
          name: String(values.get('name')),
          summary: String(values.get('summary') || ''),
          mode: String(values.get('mode')),
          template: values.get('templateId')
            ? {
                id: String(values.get('templateId')),
                version: String(form.querySelector('#project-template').selectedOptions[0]?.dataset.templateVersion || ''),
              }
            : null,
        });
        await staffPage(session);
      } catch (error) {
        message.className = 'small error';
        message.textContent = error.message || 'تعذّر إنشاء المشروع.';
      } finally {
        button.disabled = false;
      }
    });
    app.querySelectorAll('[data-team-project]').forEach((form) => {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const values = new FormData(form);
        const message = form.querySelector('[data-team-message]');
        const button = form.querySelector('button[type="submit"]');
        const members = [];
        const ownerId = String(values.get('ownerId') || '');
        if (ownerId) members.push({ userId: ownerId, role: 'PROJECT_OWNER' });
        values.getAll('contributorIds').forEach((userId) => {
          members.push({ userId: String(userId), role: 'CONTRIBUTOR' });
        });
        values.getAll('reviewerIds').forEach((userId) => {
          members.push({ userId: String(userId), role: 'REVIEWER' });
        });
        button.disabled = true;
        try {
          await company.updateProjectTeam(form.dataset.teamProject, {
            operationId: company.newOperationId(),
            projectVersion: Number(form.dataset.projectVersion),
            teamMembers: members,
          });
          await staffPage(session);
        } catch (error) {
          message.className = 'small error';
          message.textContent = error.message || 'تعذّر حفظ فريق المشروع.';
          button.disabled = false;
        }
      });
    });
    app.querySelectorAll('[data-template-download]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await company.downloadProjectTemplate(
            button.dataset.templateDownload,
            button.dataset.templateVersion,
          );
        } catch (error) {
          window.alert(error.message || 'تعذّر تنزيل القالب.');
        } finally {
          button.disabled = false;
        }
      });
    });
    app.querySelectorAll('[data-sync-github]').forEach((form) => {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = form.querySelector('[name="pullRequestNumber"]');
        const button = form.querySelector('button');
        const pullRequestNumber = Number(input.value);
        if (!Number.isSafeInteger(pullRequestNumber) || pullRequestNumber < 1) {
          window.alert('أدخل رقم PR صحيحًا.');
          return;
        }
        button.disabled = true;
        try {
          await company.syncProjectChangeGitHub(form.dataset.project, form.dataset.change, {
            operationId: company.newOperationId(),
            version: Number(form.dataset.version),
            pullRequestNumber,
          });
          await staffPage(session);
        } catch (error) {
          window.alert(error.message || 'تعذّرت قراءة طلب المراجعة ونتائج Actions.');
          button.disabled = false;
        }
      });
    });
    app.querySelectorAll('[data-transition]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await company.transitionProjectChange(button.dataset.project, button.dataset.change, {
            operationId: company.newOperationId(),
            version: Number(button.dataset.version),
            status: button.dataset.transition,
            note: '',
          });
          await staffPage(session);
        } catch (error) {
          let message = error.message || 'تعذّر تحديث الطلب.';
          try {
            await staffPage(session);
          } catch (refreshError) {
            message += ` تعذّر تحديث العرض: ${refreshError.message || 'خطأ غير معروف.'}`;
          }
          window.alert(message);
          button.disabled = false;
        }
      });
    });
    app.querySelectorAll('[data-deploy-change]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await company.attemptProjectDeployment(button.dataset.project, {
            operationId: company.newOperationId(),
            changeRequestId: button.dataset.deployChange,
            environment: 'STAGING',
          });
          await staffPage(session);
        } catch (error) {
          window.alert(error.message || 'تعذّر تسجيل محاولة النشر.');
          button.disabled = false;
        }
      });
    });
    app.querySelectorAll('[data-history-project]').forEach((button) => {
      button.addEventListener('click', async () => {
        const history = app.querySelector('#project-history');
        history.innerHTML = '<section class="panel loading-panel"><span class="spinner"></span><p>جارٍ تحميل سجل المشروع…</p></section>';
        try {
          history.innerHTML = timelineMarkup(await company.projectTimeline(button.dataset.historyProject));
        } catch (error) {
          history.innerHTML = `<div class="empty error">${esc(error.message || 'تعذّر تحميل السجل.')}</div>`;
        }
      });
    });
    app.querySelectorAll('[data-rollback-deployment]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await company.attemptProjectRollback(
            button.dataset.rollbackProject,
            button.dataset.rollbackDeployment,
            { operationId: company.newOperationId() },
          );
          await staffPage(session);
        } catch (error) {
          window.alert(error.message || 'تعذّر تسجيل محاولة الاسترجاع.');
          button.disabled = false;
        }
      });
    });
  }

  async function start() {
    try {
      if (!(await journey.restoreSession())) {
        loginPage();
        return;
      }
      await routeAuthenticated();
    } catch {
      loginPage('تعذّر استعادة الجلسة. سجّل الدخول من جديد.');
    }
  }

  void start();
})();
