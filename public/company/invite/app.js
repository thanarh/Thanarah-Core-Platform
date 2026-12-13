(function startEmployeeInviteSetup() {
  'use strict';

  const form = document.getElementById('setup-form');
  const status = document.getElementById('setup-status');
  const error = document.getElementById('setup-error');
  let token = window.location.hash.slice(1);

  // The invite is a bearer secret. Remove it from browser history immediately.
  window.history.replaceState(null, '', window.location.pathname);
  if (!token || token.length < 32 || token.length > 128) {
    token = '';
    status.textContent = 'رابط الدعوة غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا من مسؤول الشركة.';
    return;
  }

  form.hidden = false;
  status.hidden = true;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    const data = new FormData(form);
    const password = String(data.get('password') || '');
    const confirmPassword = String(data.get('confirmPassword') || '');
    if (password !== confirmPassword) {
      error.textContent = 'كلمتا المرور غير متطابقتين.';
      error.hidden = false;
      return;
    }

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = 'جارٍ تفعيل الحساب…';
    try {
      const response = await fetch('/api/v1/internal/employee-invitations/accept', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = payload?.message;
        throw new Error(typeof message === 'string' && message.length < 220
          ? message
          : 'تعذّر تفعيل الحساب. اطلب رابطًا جديدًا من مسؤول الشركة.');
      }
      token = '';
      form.reset();
      form.hidden = true;
      status.hidden = false;
      const account = typeof payload?.email === 'string' ? ` (${payload.email})` : '';
      status.textContent = `تم تفعيل الحساب وربطه بملف الموظف${account}. يمكنك الآن تسجيل الدخول إلى مساحة العمل.`;
      status.classList.add('success');
    } catch (reason) {
      error.textContent = reason?.message || 'تعذّر تفعيل الحساب. اطلب رابطًا جديدًا من مسؤول الشركة.';
      error.hidden = false;
      submit.disabled = false;
      submit.textContent = 'حفظ كلمة المرور';
    }
  });
})();
