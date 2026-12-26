(function () {
  'use strict';
  const root = document.getElementById('login');
  const params = new URLSearchParams(location.search);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { slug: params.get('clinic') || '', brand: null, staffOnly: params.get('as') === 'staff', identifier: '', creating: false, codeSentTo: '', temporary: null, name: '', message: '', me: null };

  async function customer(path, body) {
    const response = await fetch(`/api/v1/public/clinic-customer/${encodeURIComponent(state.slug)}/${path}`, {
      method: body ? 'POST' : 'GET', credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error?.message || data?.message || 'تعذّر إكمال العملية.');
    return data;
  }
  const field = (name, label, type, extra = '') => `<label>${label}<input name="${name}" type="${type}" ${extra} required></label>`;
  const password = (auto, required = true) => `<label>كلمة السر<input name="password" type="password" dir="ltr" autocomplete="${auto}" maxlength="128" ${auto === 'new-password' ? 'minlength="8"' : ''} ${required ? 'required' : ''}></label>`;
  const changeForm = () => `<form data-form="change"><p>غيّر كلمة السر المؤقتة قبل المتابعة: 12 خانة على الأقل، فيها حرف كبير وصغير ورقم ورمز.</p>${field('next', 'كلمة السر الجديدة', 'password', 'dir="ltr" autocomplete="new-password" minlength="12" maxlength="128"')}<button class="lg-primary">حفظ ودخول</button></form>`;
  const identifier = () => field('identifier', 'رقم الجوال أو البريد الإلكتروني', 'text', `dir="ltr" autocomplete="username" maxlength="191" value="${esc(state.identifier)}"`);

  // One form for everyone: what was typed and what the server accepts decide the destination.
  function signInForm() {
    if (state.temporary) return changeForm();
    if (state.codeSentTo) {
      return `<form data-form="verify"><p>أرسلنا رمزًا على واتساب إلى <bdi dir="ltr">${esc(state.codeSentTo)}</bdi></p>
        ${field('code', 'رمز التحقق', 'text', 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" dir="ltr"')}
        <button class="lg-primary">تأكيد ودخول</button><button type="button" class="lg-link" data-back>رجوع</button></form>`;
    }
    if (state.creating) {
      return `<form data-form="register">${field('name', 'الاسم', 'text', 'autocomplete="name" minlength="2" maxlength="100"')}
        ${field('email', 'البريد الإلكتروني', 'email', 'dir="ltr" autocomplete="email"')}${password('new-password')}
        <button class="lg-primary">إنشاء الحساب</button><button type="button" class="lg-link" data-create>لدي حساب</button></form>`;
    }
    return `<form data-form="signin">${identifier()}${password('current-password', !state.slug)}
      <button class="lg-primary">دخول</button>
      ${state.slug ? '<button type="button" class="lg-link" data-code>دخول برمز واتساب (بإرسال الرمز أوافق على استلامه)</button><button type="button" class="lg-link" data-create>حساب جديد</button>' : ''}
      <a class="lg-link" href="/account/">نسيت كلمة السر؟ (للعيادة والموظفين)</a></form>`;
  }

  function account() {
    const { customer: me, orders, requests } = state.me;
    const date = (v) => new Date(v).toLocaleDateString('en-GB', { timeZone: 'Asia/Riyadh' });
    const rows = (list, extra) => list.map((r) => `<div class="lg-row"><bdi dir="ltr">${esc(r.reference)}</bdi><span>${extra(r)}</span><span>${date(r.createdAt)}</span></div>`).join('') || '<p>لا يوجد بعد.</p>';
    return `<h1>أهلًا ${esc(me.name)}</h1>${me.phone
      ? `<h2>طلبات الخدمات</h2>${rows(orders, (o) => `${esc(o.totalSar)} ر.س`)}<h2>رسائل ومواعيد</h2>${rows(requests, (r) => r.status === 'CLOSED' ? 'مغلق' : r.status === 'CONTACTED' ? 'تم التواصل' : 'جديد')}`
      : '<p>لعرض طلباتك ادخل برقم جوالك.</p>'}
      <a class="lg-primary" style="text-align:center;text-decoration:none" href="/clinic-sites/?slug=${encodeURIComponent(state.slug)}&page=services">تصفّح الخدمات</a>
      <button type="button" class="lg-link" data-logout>تسجيل الخروج</button>`;
  }
  function draw() {
    const logo = state.brand?.logoUrl && /^\/assets\//.test(state.brand.logoUrl) ? `<img class="lg-logo" src="${esc(state.brand.logoUrl)}" alt="${esc(state.brand.name)}">` : '';
    const home = state.slug ? `/clinic-sites/?slug=${encodeURIComponent(state.slug)}` : '/';
    root.innerHTML = `<div class="lg-card">${logo}${state.me?.customer ? account() : `<h1>تسجيل الدخول</h1>${signInForm()}`}
      <p class="lg-message" role="alert">${esc(state.message)}</p><a class="lg-link" href="${home}">العودة للموقع</a></div>`;
  }

  // The account's role decides where staff land.
  async function openWorkspace() {
    const api = window.ThanarahApi;
    const access = await api.getCurrentPlatformPermissions().catch(() => null);
    if (access?.permissionCodes?.length) return location.assign('/platform-setup/');
    const workspaces = await api.listWorkspaces().catch(() => null);
    const items = Array.isArray(workspaces) ? workspaces : workspaces?.items || [];
    location.assign(items.length ? '/appointments/' : '/company/');
  }
  async function showAccount() {
    state.me = await customer('me');
    draw();
  }

  async function signIn(identifier, secret) {
    state.identifier = identifier;
    if (!secret) throw new Error('اكتب كلمة السر، أو اختر الدخول برمز واتساب.');
    const api = window.ThanarahApi;
    try {
      await api.login(identifier, secret);
    } catch (error) {
      // Not a staff account with these details: it may be one of this clinic's customers.
      if (error.status !== 401 || /MFA|VERIFY/.test(error.code || '') || !state.slug || state.staffOnly || !identifier.includes('@')) throw error;
      await customer('login', { email: identifier, password: secret });
      return showAccount();
    }
    if (api.lastLoginMeta?.mustChangePassword) {
      state.temporary = { identifier, password: secret };
      return draw();
    }
    return openWorkspace();
  }

  root.addEventListener('click', async (event) => {
    const el = event.target.closest('button');
    if (!el) return;
    if ('code' in el.dataset) {
      const phone = root.querySelector('[name="identifier"]').value.trim();
      state.identifier = phone;
      if (!/^[+\d٠-٩ ()-]{9,20}$/.test(phone)) { state.message = 'اكتب رقم الجوال أولًا.'; return draw(); }
      el.disabled = true;
      try { await customer('otp', { phone, consentAccepted: true }); state.codeSentTo = phone; state.message = ''; }
      catch (error) { state.message = error.message; }
      draw();
    }
    else if ('create' in el.dataset) { state.creating = !state.creating; state.message = ''; draw(); }
    else if ('back' in el.dataset) { state.codeSentTo = ''; state.message = ''; draw(); }
    else if ('logout' in el.dataset) { await customer('logout', {}).catch(() => {}); state.me = null; state.codeSentTo = ''; state.creating = false; state.message = ''; draw(); }
  });
  root.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const values = Object.fromEntries(new FormData(form));
    const button = form.querySelector('.lg-primary');
    const message = root.querySelector('.lg-message');
    button.disabled = true;
    message.textContent = '';
    state.message = '';
    try {
      const api = window.ThanarahApi;
      if (form.dataset.form === 'verify') {
        await customer('otp/verify', { phone: state.codeSentTo, code: values.code });
        await showAccount();
      } else if (form.dataset.form === 'register') {
        await customer('register', { name: values.name, email: values.email, password: values.password });
        await showAccount();
      } else if (form.dataset.form === 'change') {
        await api.changePassword(state.temporary.password, values.next);
        await api.login(state.temporary.identifier, values.next);
        state.temporary = null;
        await openWorkspace();
      } else {
        await signIn(values.identifier.trim(), values.password);
      }
    } catch (error) {
      message.textContent = error.message || 'تعذّر تسجيل الدخول.';
      button.disabled = false;
    }
  });

  async function start() {
    draw();
    if (!state.slug) {
      const response = await fetch('/api/v1/public/clinic-sites/by-host').catch(() => null);
      if (response?.ok) state.slug = (await response.json()).slug || '';
    }
    if (state.slug) {
      const response = await fetch(`/api/v1/public/clinic-sites/${encodeURIComponent(state.slug)}`).catch(() => null);
      if (response?.ok) {
        const site = await response.json();
        state.brand = (site.publishedVersion || site.published || site).draft?.brand || null;
      }
      const me = await customer('me').catch(() => null);
      if (me?.customer && !state.staffOnly) state.me = me;
    }
    draw();
  }
  void start();
})();
