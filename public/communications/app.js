(function startCommunicationsWorkspace() {
  'use strict';

  const api = window.ThanarahApi;
  window.addEventListener('thanarah:authenticated', event => {
    if (event.detail.audience === 'staff') void bootstrap();
  });
  const root = document.getElementById('app');
  const permissions = {
    read: 'tenant.communications.read',
    manage: 'tenant.communications.manage',
    consent: 'tenant.communications.consent.manage',
    simulate: 'tenant.communications.simulate',
  };
  const state = {
    screen: 'boot',
    workspaces: [],
    workspace: null,
    providers: [],
    policy: null,
    events: [],
    consent: null,
    simulation: null,
    waStatus: null,
    waConversations: [],
    waTestResult: null,
    waTestPhone: '',
    waTestMessage: '',
    voiceCallerPhone: '',
    voiceCalls: [],
    error: '',
    success: '',
    loading: false,
    saving: false,
  };

  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/gu, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);
  const allowed = (permission) =>
    (state.workspace?.permissionCodes || []).includes(permissions[permission]);
  const listItems = (result) =>
    Array.isArray(result) ? result : Array.isArray(result?.items) ? result.items : [];
  const message = (error) => {
    if (error?.status === 401) return 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.';
    if (error?.status === 403) return 'لا تملك الصلاحية المطلوبة في هذه المساحة.';
    if (error?.status === 503) return 'التخزين أو موفر الخدمة غير متاح. لم يتم أي إرسال.';
    return error?.message || 'تعذّر إكمال الطلب. حاول مرة أخرى.';
  };

  document.addEventListener('submit', onSubmit);
  document.addEventListener('click', onClick);
  void bootstrap();

  async function bootstrap() {
    if (!api) return renderFatal('تعذّر تحميل خدمة مساحة العمل.');
    try {
      if (!(await api.restoreSession())) return renderSignIn();
      const result = await api.listWorkspaces();
      state.workspaces = listItems(result);
      if (state.workspaces.length === 1) return chooseWorkspace(state.workspaces[0]);
      if (!state.workspaces.length) {
        state.screen = 'none';
        return render();
      }
      state.screen = 'select';
      render();
    } catch (error) {
      if (error?.status === 401) return renderSignIn();
      renderFatal(message(error));
    }
  }

  function clearWorkspaceData() {
    state.providers = [];
    state.policy = null;
    state.events = [];
    state.consent = null;
    state.simulation = null;
    state.error = '';
    state.success = '';
  }

  async function chooseWorkspace(workspace) {
    clearWorkspaceData();
    state.workspace = workspace;
    window.ThanarahWorkspaceNavigation?.setPermissions(
      workspace.permissionCodes,
      workspace.displayName || workspace.slug || '',
    );
    state.screen = 'workspace';
    render();
    await loadWorkspace();
  }

  async function loadWorkspace() {
    if (!state.workspace || !allowed('read')) return render();
    state.loading = true;
    state.error = '';
    render();
    const tenantId = state.workspace.tenantId;
    const results = await Promise.allSettled([
      api.listCommunicationProviders(tenantId),
      api.getCommunicationPolicy(tenantId),
      api.listCommunicationEvents(tenantId, { limit: 50 }),
      api.getVoiceReceptionistConfig(tenantId),
      api.getTenantWhatsAppStatus(tenantId),
      api.listTenantWhatsAppConversations(tenantId),
      api.listTenantVoiceCalls(tenantId),
    ]);
    if (state.workspace?.tenantId !== tenantId) return;
    const unauthorized = results.find(
      (result) => result.status === 'rejected' && result.reason?.status === 401,
    );
    if (unauthorized) {
      state.loading = false;
      state.workspace = null;
      return renderSignIn();
    }
    state.providers = results[0].status === 'fulfilled' ? listItems(results[0].value) : [];
    state.policy = results[1].status === 'fulfilled' ? results[1].value : null;
    state.events = results[2].status === 'fulfilled' ? listItems(results[2].value) : [];
    state.voiceConfig = results[3].status === 'fulfilled' ? results[3].value : null;
    state.waStatus = results[4].status === 'fulfilled' ? results[4].value : null;
    state.waConversations = results[5].status === 'fulfilled' ? listItems(results[5].value) : [];
    state.voiceCalls = results[6].status === 'fulfilled' ? listItems(results[6].value) : [];
    const failed = results.slice(0, 4).find((result) => result.status === 'rejected');
    state.error = failed?.reason ? message(failed.reason) : '';
    state.loading = false;
    render();
  }

  function renderSignIn() {
    state.screen = 'signin';
    root.innerHTML = `<section class="screen"><div class="auth-card"><a class="brand" href="/appointments/"><img src="/assets/logo-transparent.png" alt=""><span><strong>ثنارة</strong><small>THANARAH</small></span></a><p class="eyebrow">مساحة عمل محمية</p><h1>تسجيل الدخول</h1><p class="intro">راجع تفضيلات التواصل وسجل الحالة ضمن صلاحيات منشأتك.</p><form class="form" data-form="login"><label>البريد الإلكتروني<input type="email" name="email" autocomplete="username" required></label><label>كلمة المرور<input type="password" name="password" autocomplete="current-password" required></label><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>دخول إلى مساحة العمل</button></form><p class="note">لا تحفظ الصفحة بيانات الدخول في التخزين المحلي.</p></div></section>`;
  }

  function renderFatal(text) {
    state.screen = 'fatal';
    state.error = text;
    render();
  }

  function render() {
    if (state.screen === 'signin') return renderSignIn();
    if (state.screen === 'fatal') {
      root.innerHTML = `<section class="screen"><div class="auth-card"><p class="eyebrow">قنوات التواصل</p><h1>تعذّر فتح مساحة العمل</h1><p class="alert error" role="alert">${esc(state.error)}</p><button class="button secondary" type="button" data-action="retry">إعادة المحاولة</button></div></section>`;
      return;
    }
    if (state.screen === 'none') {
      root.innerHTML = `<section class="screen"><div class="auth-card"><p class="eyebrow">قنوات التواصل</p><h1>لا توجد مساحة عمل متاحة</h1><p class="intro">لا توجد عضوية مرتبطة بحسابك.</p><button class="button secondary" type="button" data-action="logout">خروج</button></div></section>`;
      return;
    }
    if (state.screen === 'select') {
      root.innerHTML = `<section class="screen"><div class="auth-card"><a class="brand" href="/appointments/"><img src="/assets/logo-transparent.png" alt=""><span><strong>ثنارة</strong><small>THANARAH</small></span></a><p class="eyebrow">نطاق البيانات</p><h1>اختر مساحة العمل</h1><p class="intro">تُعرض بيانات مساحة واحدة في كل مرة.</p><div class="workspace-list">${state.workspaces.map((workspace, index) => `<button class="workspace-option" type="button" data-action="choose" data-index="${index}"><strong>${esc(workspace.displayName || 'مساحة عمل')}</strong><small dir="ltr">${esc(workspace.tenantId)}</small></button>`).join('')}</div><button class="button quiet" type="button" data-action="logout">تسجيل الخروج</button></div></section>`;
      return;
    }
    if (!state.workspace) return renderSignIn();
    if (!allowed('read')) {
      root.innerHTML = `<section class="screen"><div class="auth-card"><a class="brand" href="/appointments/"><img src="/assets/logo-transparent.png" alt=""><span><strong>ثنارة</strong><small>THANARAH</small></span></a><p class="eyebrow">الوصول محدود</p><h1>الصلاحية غير متاحة</h1><p class="intro">تتطلب الصفحة صلاحية tenant.communications.read. لم تُحمّل بيانات التواصل.</p><button class="button quiet" type="button" data-action="switch">اختيار مساحة أخرى</button></div></section>`;
      return;
    }
    root.innerHTML = `<div class="layout"><header class="topbar"><a class="brand" href="/appointments/"><img src="/assets/logo-transparent.png" alt=""><span><strong>ثنارة</strong><small>THANARAH</small></span></a><div class="top-actions"><span class="workspace-label">${esc(state.workspace.displayName || state.workspace.slug || 'مساحة العمل')}</span><button class="button quiet small" type="button" data-action="switch">تبديل المساحة</button><button class="button quiet small" type="button" data-action="logout">خروج</button></div></header><main class="content"><div class="page-heading"><div><p class="eyebrow">إدارة مساحة العمل · واتساب العيادة الذكي والمكالمات</p><h1>قنوات التواصل والأتمتة الذكية</h1><p class="intro">ربط رقم واتساب مستقل لهذه العيادة عبر Baileys مع حفظ الجلسة والتعرّف التلقائي على المرضى والرد الذكي وحجز المواعيد.</p></div><button class="button secondary" type="button" data-action="refresh" ${state.loading ? 'disabled' : ''}>${state.loading ? 'جارٍ التحديث…' : 'تحديث'}</button></div>${state.error ? `<p class="alert error" role="alert">${esc(state.error)}</p>` : ''}${state.success ? `<p class="alert success" role="status">${esc(state.success)}</p>` : ''}<div class="grid">${tenantWhatsAppPanel()}${tenantWhatsAppTesterPanel()}${tenantWhatsAppConversationsPanel()}${voiceReceptionistPanel()}${voiceSimulatorPanel()}<section class="panel"><div class="panel-heading"><div><p class="eyebrow">حالة الاتصال</p><h2>موفرو الخدمة</h2></div></div><div class="provider-list">${state.providers.length ? state.providers.map(providerRow).join('') : '<p class="muted">لا توجد موفّرات حية مهيّأة.</p>'}</div></section>${policyPanel()}${consentPanel()}${simulationPanel()}</div><section class="panel events"><div class="panel-heading"><div><p class="eyebrow">سجل محدود</p><h2>حالات التسليم والمحاكاة</h2><p class="muted">يعرض السجل رموز الحالة والوقت فقط، ولا يعرض الرسالة أو بيانات الاتصال.</p></div></div>${state.events.length ? `<div class="table-wrap"><table><thead><tr><th>القناة</th><th>النوع</th><th>الحالة</th><th>القالب</th><th>المحاولات</th><th>الوقت</th></tr></thead><tbody>${state.events.map(eventRow).join('')}</tbody></table></div>` : '<p class="empty">لا توجد أحداث ضمن فترة الاحتفاظ الحالية.</p>'}</section></main></div>`;
  }

  function tenantWhatsAppPanel() {
    const wa = state.waStatus || {};
    const stateLabels = {
      DISABLED: 'معطّل',
      DISCONNECTED: 'غير متصل',
      CONNECTING: 'جارٍ الاتصال…',
      QR_READY: 'جاهز لمسح QR',
      CONNECTED: 'متصل برقم العيادة',
    };
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">واتساب مستقل لهذه العيادة (Baileys + MongoDB)</p><h2>ربط واتساب العيادة والرد الذكي</h2></div><span class="status ${wa.state === 'CONNECTED' ? '' : 'disabled'}">${esc(stateLabels[wa.state] || 'معطّل')}</span></div><p class="muted">كل عيادة تربط رقم واتسابها الخاص بها وتُحفظ جلستها بالكامل في MongoDB. عند مراسلة أي عميل يتعرّف الذكاء الاصطناعي (${esc(wa.aiEnabled ? `OpenAI · ${wa.aiModel}` : 'محلي')}) على ملف المريض تلقائيًا ويرد ويحجز المواعيد.</p>${wa.connectedPhone ? `<p class="alert success">الرقم المرتبط بهذه العيادة: <bdi dir="ltr">${esc(wa.connectedPhone)}</bdi></p>` : ''}${wa.lastError ? `<p class="alert error">${esc(wa.lastError)}</p>` : ''}${wa.qrDataUrl ? `<div style="margin:12px 0;text-align:center;padding:12px;border:1px solid #d7ded8;border-radius:12px;background:#fff"><p style="margin:0 0 8px;font-weight:700">افتح واتساب على جوال العيادة ← الأجهزة المرتبطة ← ربط جهاز وامسح الرمز:</p><img src="${esc(wa.qrDataUrl)}" alt="QR واتساب العيادة" style="width:220px;height:220px;border-radius:8px"></div>` : ''}${allowed('manage') ? `<form class="form compact" data-form="wa-config"><label><input type="checkbox" name="enabled" ${wa.enabled ? 'checked' : ''}> تفعيل واتساب هذه العيادة وحفظ الجلسة</label><label><input type="checkbox" name="autoReplyEnabled" ${wa.autoReplyEnabled !== false ? 'checked' : ''}> تفعيل الرد التلقائي بالذكاء الاصطناعي</label><label><input type="checkbox" name="bookingAutoCreate" ${wa.bookingAutoCreate !== false ? 'checked' : ''}> إنشاء المواعيد تلقائيًا عند تأكيد العميل</label><label>اسم العيادة في ردود واتساب<input name="clinicDisplayName" value="${esc(wa.clinicDisplayName || state.workspace?.displayName || '')}" placeholder="مثال: عيادة ثنارة التجريبية"></label><label>تخصص ووصف العيادة<input name="clinicSpecialty" value="${esc(wa.clinicSpecialty || '')}" placeholder="مثال: عيادة متخصصة لطب وتجميل الأسنان"></label><label>رسالة ترحيب اختيارية<input name="welcomeGreeting" value="${esc(wa.welcomeGreeting || '')}" placeholder="مثال: حياك الله في عيادة ثنارة للأسنان"></label><div class="form-actions"><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>حفظ وتفعيل الربط</button><button class="button secondary" type="button" data-action="wa-reconnect" ${state.saving ? 'disabled' : ''}>تحديث QR / إعادة الاتصال</button><button class="button quiet" type="button" data-action="wa-logout" ${state.saving ? 'disabled' : ''}>فصل ومسح الجلسة</button></div></form>` : `<p class="read-only">الحالة: ${esc(stateLabels[wa.state] || 'معطّل')}</p>`}</section>`;
  }

  function tenantWhatsAppTesterPanel() {
    const res = state.waTestResult;
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">اختبار فوري للرد الذكي والحجز التلقائي</p><h2>تجربة محادثة عميل برقم جواله</h2></div></div><p class="muted">أدخل رقم جوال مريض مسجّل في العيادة (مثل 0532441566) ورسالته لترى كيف يتعرّف النظام على اسمه وهويته ويرد عليه بالذكاء الاصطناعي ويحجز له موعدًا حقيقيًا.</p>${allowed('simulate') ? `<form class="form compact" data-form="wa-test"><label>رقم جوال العميل<input name="phone" dir="ltr" required placeholder="0532441566" value="${esc(state.waTestPhone || '0532441566')}"></label><label>رسالة العميل<input name="message" required placeholder="السلام عليكم، من أنتم؟ أبي أحجز موعد" value="${esc(state.waTestMessage || '')}"></label><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>إرسال واختبار الذكاء الاصطناعي</button></form>` : ''}${res ? `<div class="simulation-result" style="margin-top:12px"><strong>${res.matchedPatient ? `تم التعرف على المريض: ${esc(res.matchedPatient.fullName)}` : 'عميل جديد (غير مسجل بعد)'}</strong><span>المحرك: ${esc(res.model)} ${res.bookingCreated ? `· تم إنشاء ${res.bookingCreated.kind === 'APPOINTMENT' ? 'موعد رسمي' : 'طلب حجز'}` : ''}</span><div style="margin-top:8px;padding:10px;border-radius:8px;background:#e7f0ea;white-space:pre-wrap">${esc(res.reply)}</div></div>` : ''}</section>`;
  }

  function tenantWhatsAppConversationsPanel() {
    const list = state.waConversations || [];
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">سجل المحادثات الحية لهذه العيادة</p><h2>محادثات العملاء عبر واتساب</h2></div></div>${list.length ? `<div style="display:grid;gap:10px;max-height:360px;overflow:auto">${list.map((conv) => `<div style="padding:10px;border:1px solid #d7ded8;border-radius:10px;background:#fafbf9"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(conv.patientName || 'عميل جديد')}</strong><span dir="ltr" class="muted">${esc(conv.phoneDisplay)}</span></div><div style="margin-top:6px;display:grid;gap:4px">${conv.messages.slice(-4).map((m) => `<div style="font-size:13px;padding:6px 8px;border-radius:8px;background:${m.role === 'user' ? '#f1f3f1' : '#e6f0e9'}"><strong>${m.role === 'user' ? 'العميل:' : m.role === 'staff' ? 'الموظف:' : 'المساعد الذكي:'}</strong> ${esc(m.text)}</div>`).join('')}</div></div>`).join('')}</div>` : '<p class="muted">لا توجد محادثات واتساب مسجّلة لهذه العيادة بعد.</p>'}</section>`;
  }

  function providerRow(provider) {
    const label = provider.channel === 'WHATSAPP' ? 'WhatsApp' : 'الصوت';
    return `<div class="provider-row"><div><strong>${label}</strong><small>${provider.configured ? 'مهيأ' : 'غير مهيأ'}</small></div><span class="status disabled">${provider.liveEnabled ? 'مفعّل' : 'معطّل'}</span></div>`;
  }

  function voiceReceptionistPanel() {
    const vc = state.voiceConfig || {};
    const bh = vc.businessHours || { timezone: 'Asia/Riyadh', openDays: ['SUN','MON','TUE','WED','THU'], startTime: '09:00', endTime: '21:00', afterHoursMessage: '' };
    const actions = Array.isArray(vc.allowedActions) ? vc.allowedActions : ['CLINIC_INFO','HOURS_LOCATION','SERVICES_PRICING','BOOKING_INTAKE','HUMAN_HANDOFF'];
    const webhookOrigin = window.location.origin;
    const calls = state.voiceCalls || [];
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">ثنارة كولينج · رقم مستقل لكل عيادة + ربط جاهز للمكالمات الحية</p><h2>موظف الاستقبال الصوتي</h2></div></div><p class="muted">كل عيادة تربط رقمها المستقل هنا. عند ورود مكالمة على رقم عيادتك عبر Twilio أو Unifonic أو SIP يوجّه الخادم المكالمة تلقائيًا لهذه العيادة فقط ويتعرّف على المريض من رقمه.</p><div style="margin:10px 0;padding:10px;border:1px solid #d5e5dc;border-radius:10px;background:#f4faf6;font-size:12.5px"><div><strong>رابط Webhook لـ Twilio (TwiML):</strong> <code dir="ltr">${esc(webhookOrigin)}/api/v1/public/voice/twilio/incoming</code></div><div style="margin-top:4px"><strong>رابط Webhook لـ Unifonic / SIP (JSON):</strong> <code dir="ltr">${esc(webhookOrigin)}/api/v1/public/voice/webhook/incoming</code></div></div>${allowed('manage') ? `<form class="form compact" data-form="voice-config"><label><input type="checkbox" name="enabled" ${vc.enabled ? 'checked' : ''}> تفعيل الاستقبال الصوتي لهذا الرقم</label><label>رقم هاتف هذه العيادة (المستقل)<input name="displayPhoneNumber" dir="ltr" value="${esc(vc.displayPhoneNumber || '+966 11 000 0000')}"></label><label>اللهجة ونبرة الصوت<select name="voiceStyle"><option value="SAUDI_CALM" ${vc.voiceStyle === 'SAUDI_CALM' ? 'selected' : ''}>سعودية هادئة (افتراضي)</option><option value="FORMAL_ARABIC" ${vc.voiceStyle === 'FORMAL_ARABIC' ? 'selected' : ''}>عربية فصحى</option><option value="ENGLISH_PROFESSIONAL" ${vc.voiceStyle === 'ENGLISH_PROFESSIONAL' ? 'selected' : ''}>الإنجليزية</option></select></label><label>رسالة الترحيب العربية<textarea name="greetingAr" rows="2" required>${esc(vc.greetingAr || '')}</textarea></label><label>عنوان العيادة<input name="clinicAddress" value="${esc(vc.clinicAddress || '')}"></label><label>ملخص الخدمات<textarea name="servicesSummary" rows="2">${esc(vc.servicesSummary || '')}</textarea></label><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><label>بداية الدوام<input type="time" name="startTime" value="${esc(bh.startTime || '09:00')}" required></label><label>نهاية الدوام<input type="time" name="endTime" value="${esc(bh.endTime || '21:00')}" required></label></div><label>رسالة خارج الدوام<textarea name="afterHoursMessage" rows="2" required>${esc(bh.afterHoursMessage || '')}</textarea></label><label>رقم التحويل لموظف الاستقبال<input name="handoffTargetPhone" dir="ltr" value="${esc(vc.handoffTargetPhone || '')}"></label><label>رسالة التحويل البشري<input name="handoffMessage" value="${esc(vc.handoffMessage || '')}" required></label><input type="hidden" name="allowedActions" value="${esc(actions.join(','))}"><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>حفظ إعدادات الاستقبال الصوتي</button></form>` : `<p class="read-only">الحالة: ${vc.enabled ? 'مهيأ' : 'معطّل'} · الرقم: <bdi dir="ltr">${esc(vc.displayPhoneNumber || '—')}</bdi></p>`}${calls.length ? `<div style="margin-top:12px"><strong>آخر المكالمات الواردة (${calls.length})</strong><div style="display:grid;gap:6px;margin-top:6px">${calls.slice(0, 5).map((c) => `<div style="padding:8px;border:1px solid #d7ded8;border-radius:8px;font-size:12.5px"><strong>${esc(c.matchedCallerName || 'متصل جديد')}</strong> · <span dir="ltr">${esc(c.fromPhone)}</span> · ${esc(formatDate(c.createdAt))}</div>`).join('')}</div></div>` : ''}</section>`;
  }

  function voiceSimulatorPanel() {
    const sim = state.voiceSim;
    const intentLabels = {
      BOOKING_INTAKE: 'طلب حجز موعد',
      HOURS_LOCATION: 'أوقات الدوام والعنوان',
      SERVICES_PRICING: 'الخدمات والأسعار',
      CLINIC_INFO: 'معلومات عامة عن العيادة',
      HUMAN_HANDOFF: 'تحويل إلى موظف بشري',
      OUT_OF_SCOPE: 'خارج النطاق (تحويل آمن)',
    };
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">اختبار فوري · التعرّف على المتصل بالذكاء الاصطناعي</p><h2>محاكي مكالمة ثنارة كولينج</h2></div></div><p class="muted">جرّب كيف يتعرّف موظف الاستقبال الصوتي على المتصل من رقم جواله ويرد عليه باللهجة السعودية عبر الذكاء الاصطناعي.</p>${allowed('simulate') ? `<form class="form compact" data-form="voice-simulate"><label>رقم جوال المتصل (للتعرّف التلقائي على اسمه)<input name="callerPhone" dir="ltr" placeholder="0532441566" value="${esc(state.voiceCallerPhone || '')}"></label><label>جملة المتصل التجريبية<input name="callerUtterance" required placeholder="مثال: السلام عليكم، أبي أحجز موعد أسنان بكرة الساعة 5" value="${esc(state.voiceUtterance || '')}"></label><label><input type="checkbox" name="simulateAfterHours"> محاكاة اتصال خارج أوقات الدوام</label><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>بدء محاكاة المكالمة</button></form>` : '<p class="read-only">لا تملك صلاحية تشغيل المحاكي.</p>'}${sim ? `<div class="simulation-result" style="margin-top:12px"><strong>النية المكتشفة: ${esc(intentLabels[sim.detectedIntent] || sim.detectedIntent)}${sim.matchedCallerName ? ` · المتصل: ${esc(sim.matchedCallerName)}` : ''}</strong><span>${sim.handoffTriggered ? `تحويل للموظف (${sim.handoffTarget || 'الاستقبال'})` : 'رد ذكي من إعدادات العيادة'}</span><div style="margin-top:8px;display:grid;gap:6px">${sim.transcript.map((turn) => `<div style="padding:8px 10px;border-radius:8px;background:${turn.speaker === 'CALLER' ? '#f3f5f2' : '#e7f0ea'}"><strong>${turn.speaker === 'CALLER' ? 'المتصل:' : 'ثنارة كولينج:'}</strong> ${esc(turn.text)}</div>`).join('')}</div></div>` : ''}</section>`;
  }

  function policyPanel() {
    const policy = state.policy || {};
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">سياسة المنشأة</p><h2>الاحتفاظ وإعادة المحاولة</h2></div></div><p class="muted">يلزم تحديد سياسة الاحتفاظ التي تعتمدها المنشأة قبل حفظ أحداث المحاكاة أو قبول أحداث موفر. لا يؤدي ضبط هذه القيم إلى تفعيل الإرسال. إعداد عدد المحاولات يوثّق السياسة فقط؛ إعادة المحاولة الآلية غير مفعّلة.</p>${allowed('manage') ? `<form class="form compact" data-form="policy"><label>مدة الاحتفاظ بالأحداث بالأيام<input type="number" name="retentionDays" min="1" step="1" value="${policy.retentionDays ?? ''}" placeholder="مطلوب للتسجيل"></label><label>الحد الأقصى للمحاولات<input type="number" name="maxRetryAttempts" min="0" step="1" value="${Number(policy.maxRetryAttempts ?? 0)}"></label><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>حفظ السياسة</button></form>` : `<p class="read-only">الاحتفاظ: ${esc(policy.retentionDays ?? 'غير محدد')} يوم · إعادة المحاولة: ${esc(policy.maxRetryAttempts ?? 0)}</p>`}</section>`;
  }

  function consentPanel() {
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">تفضيلات التواصل</p><h2>الموافقة والإيقاف</h2></div></div><p class="muted">أدخل معرّف المريض الداخلي فقط؛ لا تدخل اسمه أو رقم هاتفه. الإيقاف محفوظ لكل قناة على حدة.</p>${allowed('consent') ? `<form class="form compact" data-form="consent"><label>معرّف المريض<input name="subjectRef" maxlength="36" dir="ltr" placeholder="UUID" required></label><label>القناة<select name="channel"><option value="WHATSAPP">WhatsApp</option><option value="VOICE">الصوت</option></select></label><label>الحالة<select name="status"><option value="OPTED_OUT">موقوف</option><option value="OPTED_IN">موافق</option></select></label><label>مصدر الموافقة<select name="source"><option value="PATIENT_DIRECT">من المريض مباشرة</option><option value="STAFF_RECORDED">سجّلها الموظف</option></select></label><label>مرجع إثبات غير شخصي<input name="evidenceRef" maxlength="128" dir="ltr" placeholder="مطلوب للموافقة"></label><label>اللغة<select name="language"><option value="">غير محددة</option><option value="ar">العربية</option><option value="en">English</option></select></label><div class="form-actions"><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>حفظ التفضيل</button><button class="button secondary" type="button" data-action="load-consent">عرض التفضيل</button></div></form>` : '<p class="read-only">لا تملك صلاحية تعديل الموافقات.</p>'}${state.consent ? `<div class="consent-result"><strong>${state.consent.status === 'OPTED_IN' ? 'موافقة مسجلة' : 'الإيقاف مسجل'}</strong><span>${state.consent.channel === 'WHATSAPP' ? 'WhatsApp' : 'الصوت'} · اللغة ${esc(state.consent.language || 'غير محددة')} · آخر تحديث ${esc(formatDate(state.consent.updatedAt))}</span></div>` : ''}</section>`;
  }

  function simulationPanel() {
    return `<section class="panel"><div class="panel-heading"><div><p class="eyebrow">بيانات اصطناعية فقط</p><h2>اختبار محاكاة</h2></div></div><p class="muted">لا يُرسل هذا الاختبار رسالة ولا يُجري مكالمة. يجب أن يبدأ مرجع المستلم بـ <code>synthetic:</code>.</p>${allowed('simulate') ? `<form class="form compact" data-form="simulate"><label>مرجع اصطناعي<input name="subjectRef" value="synthetic:demo" maxlength="73" dir="ltr" required></label><label>القناة<select name="channel"><option value="WHATSAPP">WhatsApp</option><option value="VOICE">الصوت</option></select></label><label>سيناريو محكوم<select name="template"><option value="APPOINTMENT_REMINDER">تذكير موعد</option><option value="HUMAN_HANDOFF_NOTICE">إشعار تصعيد لموظف</option></select></label><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>تشغيل المحاكاة</button></form>` : '<p class="read-only">لا تملك صلاحية تشغيل المحاكاة.</p>'}${state.simulation ? `<div class="simulation-result"><strong>${esc(statusLabel(state.simulation.status))}</strong><span>${state.simulation.liveSent ? 'تم الإرسال' : 'لم يحدث إرسال حي.'}${state.simulation.recorded ? ' حُفظت حالة اصطناعية وفق مدة الاحتفاظ.' : ' لم يُحفظ حدث لعدم اكتمال سياسة الاحتفاظ.'}</span></div>` : ''}</section>`;
  }

  function eventRow(event) {
    const channel = event.channel === 'WHATSAPP' ? 'WhatsApp' : 'الصوت';
    const type = {
      SIMULATION: 'محاكاة',
      DELIVERY_STATUS: 'تسليم',
      CALL_STATUS: 'مكالمة',
      HANDOFF_STATUS: 'تسليم بشري',
      AUTOMATION_BLOCKED: 'إيقاف آلي',
      CONSENT_CHANGED: 'تفضيل',
    }[event.type] || event.type;
    return `<tr><td>${channel}</td><td>${type}</td><td>${esc(statusLabel(event.status))}</td><td>${esc(event.template || '—')}</td><td>${Number(event.attemptCount) || 0}</td><td>${esc(formatDate(event.occurredAt))}</td></tr>`;
  }

  function statusLabel(status) {
    return ({
      SIMULATED: 'محاكاة فقط',
      BLOCKED_CONSENT: 'محجوب: لا توجد موافقة',
      BLOCKED_RETENTION_POLICY: 'محجوب: سياسة الاحتفاظ',
      SENT: 'أُرسل',
      DELIVERED: 'تم التسليم',
      READ: 'تمت القراءة',
      FAILED: 'فشل',
      RETRY_PENDING: 'إعادة محاولة مجدولة',
      RINGING: 'يرن',
      ANSWERED: 'تم الرد',
      COMPLETED: 'مكتمل',
      NO_ANSWER: 'لا يوجد رد',
      HANDOFF_REQUESTED: 'طلب تسليم',
      HANDOFF_ACCEPTED: 'قُبل التسليم',
      HANDOFF_COMPLETED: 'اكتمل التسليم',
      HANDOFF_CANCELLED: 'أُلغي التسليم',
      OPTED_IN: 'موافقة',
      OPTED_OUT: 'إيقاف',
    })[status] || status || 'غير محدد';
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(window.ThanarahLocale?.dateLocale('ar') || 'ar', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  async function onSubmit(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const kind = form.dataset.form;
    const data = new FormData(form);
    event.preventDefault();
    state.error = '';
    state.success = '';
    state.saving = true;
    render();
    try {
      if (kind === 'login') {
        await api.login(String(data.get('email') || ''), String(data.get('password') || ''));
        state.saving = false;
        return bootstrap();
      }
      const tenantId = state.workspace?.tenantId;
      if (!tenantId) return;
      if (kind === 'policy') {
        const rawRetention = String(data.get('retentionDays') || '').trim();
        await api.saveCommunicationPolicy(tenantId, {
          retentionDays: rawRetention ? Number(rawRetention) : null,
          maxRetryAttempts: Number(data.get('maxRetryAttempts')),
        });
        state.success = 'حُفظت السياسة. لا يزال الإرسال الحي معطّلًا.';
      } else if (kind === 'consent') {
        const consent = await api.saveCommunicationConsent(tenantId, {
          subjectRef: String(data.get('subjectRef') || '').trim(),
          channel: String(data.get('channel') || ''),
          status: String(data.get('status') || ''),
          source: String(data.get('source') || ''),
          evidenceRef: String(data.get('evidenceRef') || '').trim() || null,
          language: String(data.get('language') || '') || null,
        });
        state.consent = consent;
        state.success = 'حُفظ تفضيل القناة للمستأجر الحالي.';
      } else if (kind === 'voice-config') {
        const current = state.voiceConfig || {};
        const openDays = current.businessHours?.openDays || ['SUN', 'MON', 'TUE', 'WED', 'THU'];
        const rawActions = String(data.get('allowedActions') || '').split(',').filter(Boolean);
        state.voiceConfig = await api.saveVoiceReceptionistConfig(tenantId, {
          enabled: Boolean(data.get('enabled')),
          displayPhoneNumber: String(data.get('displayPhoneNumber') || '').trim(),
          language: 'ar-SA',
          voiceStyle: String(data.get('voiceStyle') || 'SAUDI_CALM'),
          greetingAr: String(data.get('greetingAr') || '').trim(),
          greetingEn: current.greetingEn || '',
          clinicAddress: String(data.get('clinicAddress') || '').trim(),
          servicesSummary: String(data.get('servicesSummary') || '').trim(),
          businessHours: {
            timezone: current.businessHours?.timezone || 'Asia/Riyadh',
            openDays,
            startTime: String(data.get('startTime') || '09:00'),
            endTime: String(data.get('endTime') || '21:00'),
            afterHoursMessage: String(data.get('afterHoursMessage') || '').trim(),
          },
          allowedActions: rawActions.length ? rawActions : ['CLINIC_INFO', 'HOURS_LOCATION', 'SERVICES_PRICING', 'BOOKING_INTAKE', 'HUMAN_HANDOFF'],
          handoffTargetPhone: String(data.get('handoffTargetPhone') || '').trim(),
          handoffMessage: String(data.get('handoffMessage') || '').trim(),
        });
        state.success = 'حُفظت إعدادات موظف الاستقبال الصوتي (ثنارة كولينج).';
      } else if (kind === 'wa-config') {
        state.waStatus = await api.saveTenantWhatsAppConfig(tenantId, {
          enabled: Boolean(data.get('enabled')),
          autoReplyEnabled: Boolean(data.get('autoReplyEnabled')),
          bookingAutoCreate: Boolean(data.get('bookingAutoCreate')),
          clinicDisplayName: String(data.get('clinicDisplayName') || '').trim(),
          clinicSpecialty: String(data.get('clinicSpecialty') || '').trim(),
          welcomeGreeting: String(data.get('welcomeGreeting') || '').trim(),
        });
        state.success = state.waStatus.enabled
          ? 'تم حفظ إعدادات واتساب العيادة وبدء الاتصال. اضغط تحديث بعد ثوانٍ لظهور رمز QR.'
          : 'تم حفظ إعدادات واتساب العيادة.';
      } else if (kind === 'wa-test') {
        const phone = String(data.get('phone') || '').trim();
        const messageText = String(data.get('message') || '').trim();
        state.waTestPhone = phone;
        state.waTestMessage = '';
        state.waTestResult = await api.testIncomingTenantWhatsApp(tenantId, {
          phone,
          message: messageText,
        });
        state.success = 'تم تنفيذ الرد الذكي وحفظ المحادثة في سجل العيادة.';
      } else if (kind === 'voice-simulate') {
        const callerUtterance = String(data.get('callerUtterance') || '').trim();
        const callerPhone = String(data.get('callerPhone') || '').trim();
        state.voiceUtterance = callerUtterance;
        state.voiceCallerPhone = callerPhone;
        state.voiceSim = await api.simulateVoiceCall(tenantId, {
          callerUtterance,
          callerPhone,
          simulateAfterHours: Boolean(data.get('simulateAfterHours')),
        });
        state.success = 'اكتملت محاكاة المكالمة الصوتية بنجاح.';
      } else if (kind === 'simulate') {
        const result = await api.simulateCommunication(tenantId, {
          subjectRef: String(data.get('subjectRef') || '').trim(),
          channel: String(data.get('channel') || ''),
          template: String(data.get('template') || ''),
        });
        state.simulation = result;
        state.success = result.status === 'SIMULATED'
          ? 'نجحت المحاكاة فقط. لم يُرسل أي شيء.'
          : statusLabel(result.status);
      }
      await loadWorkspace();
    } catch (error) {
      if (error?.status === 401) {
        state.workspace = null;
        state.saving = false;
        return renderSignIn();
      }
      state.error = message(error);
    } finally {
      state.saving = false;
      render();
    }
  }

  async function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'refresh') return loadWorkspace();
    if (button.dataset.action === 'retry') return bootstrap();
    if (button.dataset.action === 'logout') {
      await api.logout();
      state.workspace = null;
      clearWorkspaceData();
      return renderSignIn();
    }
    if (button.dataset.action === 'switch') {
      clearWorkspaceData();
      state.workspace = null;
      state.screen = 'select';
      return render();
    }
    if (button.dataset.action === 'choose') {
      const workspace = state.workspaces[Number(button.dataset.index)];
      if (workspace) await chooseWorkspace(workspace);
      return;
    }
    if (button.dataset.action === 'wa-reconnect' && state.workspace) {
      state.saving = true;
      state.error = '';
      render();
      try {
        state.waStatus = await api.reconnectTenantWhatsApp(state.workspace.tenantId);
        state.success = 'جارٍ تجهيز رمز QR جديد لواتساب العيادة. اضغط تحديث بعد ثانيتين إن لم يظهر فورًا.';
      } catch (error) {
        state.error = message(error);
      } finally {
        state.saving = false;
        render();
      }
      return;
    }
    if (button.dataset.action === 'wa-logout' && state.workspace) {
      state.saving = true;
      state.error = '';
      render();
      try {
        state.waStatus = await api.logoutTenantWhatsApp(state.workspace.tenantId);
        state.success = 'تم فصل واتساب العيادة ومسح جلستها المحفوظة بنجاح.';
      } catch (error) {
        state.error = message(error);
      } finally {
        state.saving = false;
        render();
      }
      return;
    }
    if (button.dataset.action === 'load-consent') {
      const form = root.querySelector('[data-form="consent"]');
      if (!form) return;
      const data = new FormData(form);
      const subjectRef = String(data.get('subjectRef') || '').trim();
      const channel = String(data.get('channel') || '');
      if (!subjectRef || !channel || !state.workspace || !allowed('read')) return;
      state.error = '';
      try {
        state.consent = await api.getCommunicationConsent(
          state.workspace.tenantId,
          subjectRef,
          channel,
        );
        if (!state.consent) state.success = 'لا يوجد تفضيل مسجل لهذه القناة.';
      } catch (error) {
        state.error = message(error);
      }
      render();
    }
  }
})();
