(function () {
  'use strict';
  const root = document.getElementById('login');
  const params = new URLSearchParams(location.search);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { slug: params.get('clinic') || '', brand: null, who: params.get('as') === 'staff' ? 'staff' : 'customer', method: 'phone', creating: false, codeSentTo: '', temporary: null, name: '', message: '', me: null };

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
  const tabs = (key, choices) => `<div class="lg-tabs" role="group">${choices.map(([v, l]) => `<button type="button" data-set="${key}" data-value="${v}" aria-pressed="${state[key] === v}">${l}</button>`).join('')}</div>`;
  const password = (auto) => field('password', 'كلمة السر', 'password', `dir="ltr" autocomplete="${auto}" maxlength="128" ${auto === 'new-password' ? 'minlength="8"' : ''}`);

  function customerForm() {
    if (!state.slug) return '<p>لتسجيل دخول العملاء افتح زر «تسجيل الدخول» من موقع العيادة.</p><a class="lg-link" href="/customer/">دخول عملاء ثنارة (أصحاب العيادات)</a>';
    if (state.method === 'phone') {
      return state.codeSentTo
        ? `<form data-form="verify"><p>أرسلنا رمزًا على واتساب إلى <bdi dir="ltr">${esc(state.codeSentTo)}</bdi></p>
            ${field('code', 'رمز التحقق', 'text', 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" dir="ltr"')}
            <button class="lg-primary">تأكيد ودخول</button><button type="button" class="lg-link" data-back>تغيير الرقم</button></form>`
        : `<form data-form="otp"><label>الاسم<input name="name" maxlength="100" autocomplete="name" value="${esc(state.name)}"></label>
            ${field('phone', 'رقم الجوال', 'tel', 'dir="ltr" inputmode="tel" autocomplete="tel" placeholder="05xxxxxxxx"')}
            <label class="lg-check"><input type="checkbox" required> أوافق على استلام رمز الدخول عبر واتساب</label>
            <button class="lg-primary">إرسال الرمز على واتساب</button></form>`;
    }
    return `<form data-form="${state.creating ? 'register' : 'login'}">${state.creating ? field('name', 'الاسم', 'text', 'autocomplete="name" minlength="2" maxlength="100"') : ''}
      ${field('email', 'البريد الإلكتروني', 'email', 'dir="ltr" autocomplete="email"')}${password(state.creating ? 'new-password' : 'current-password')}
      <button class="lg-primary">${state.creating ? 'إنشاء الحساب' : 'دخول'}</button>
      <button type="button" class="lg-link" data-create>${state.creating ? 'لدي حساب' : 'حساب جديد'}</button></form>`;
  }
  const changeForm = () => `<form data-form="change"><p>غيّر كلمة السر المؤقتة قبل المتابعة: 12 خانة على الأقل، فيها حرف كبير وصغير ورقم ورمز.</p>${field('next', 'كلمة السر الجديدة', 'password', 'dir="ltr" autocomplete="new-password" minlength="12" maxlength="128"')}<button class="lg-primary">حفظ ودخول</button></form>`;
  const staffForm = () => state.temporary ? changeForm() : `<form data-form="staff">${field('identifier', 'البريد الإلكتروني أو رقم الجوال', 'text', 'dir="ltr" autocomplete="username"')}${password('current-password')}
    <button class="lg-primary">دخول</button><a class="lg-link" href="/account/">نسيت كلمة السر؟</a></form>`;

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
    root.innerHTML = `<div class="lg-card">${logo}${state.me?.customer ? account() : `<h1>تسجيل الدخول</h1>
      ${tabs('who', [['customer', 'عميل'], ['staff', 'العيادة والموظفين']])}
      ${state.who === 'customer' && state.slug ? tabs('method', [['phone', 'رقم الجوال'], ['email', 'البريد وكلمة السر']]) : ''}
      ${state.who === 'customer' ? customerForm() : staffForm()}`}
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

  root.addEventListener('click', async (event) => {
    const el = event.target.closest('button');
    if (!el) return;
    if (el.dataset.set) { state[el.dataset.set] = el.dataset.value; state.message = ''; state.codeSentTo = ''; draw(); }
    else if ('create' in el.dataset) { state.creating = !state.creating; state.message = ''; draw(); }
    else if ('back' in el.dataset) { state.codeSentTo = ''; state.message = ''; draw(); }
    else if ('logout' in el.dataset) { await customer('logout', {}).catch(() => {}); state.me = null; state.codeSentTo = ''; draw(); }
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
      if (form.dataset.form === 'otp') {
        await customer('otp', { phone: values.phone, consentAccepted: true });
        state.codeSentTo = values.phone;
        state.name = values.name;
        draw();
      } else if (form.dataset.form === 'verify') {
        await customer('otp/verify', { phone: state.codeSentTo, code: values.code, ...(state.name ? { name: state.name } : {}) });
        await showAccount();
      } else if (form.dataset.form === 'register') {
        await customer('register', { name: values.name, email: values.email, password: values.password });
        await showAccount();
      } else if (form.dataset.form === 'login') {
        await customer('login', { email: values.email, password: values.password });
        await showAccount();
      } else {
        const api = window.ThanarahApi;
        if (form.dataset.form === 'change') {
          await api.changePassword(state.temporary.password, values.next);
          await api.login(state.temporary.identifier, values.next);
          state.temporary = null;
          await openWorkspace();
        } else {
          const identifier = values.identifier.trim();
          await api.login(identifier, values.password);
          if (api.lastLoginMeta?.mustChangePassword) {
            state.temporary = { identifier, password: values.password };
            draw();
          } else await openWorkspace();
        }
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
      if (me?.customer && state.who === 'customer') state.me = me;
    }
    draw();
  }
  void start();
})();
