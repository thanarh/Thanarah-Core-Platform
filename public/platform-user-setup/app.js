(function startPlatformUserSetup() {
  'use strict';

  const form = document.getElementById('setup-form');
  const status = document.getElementById('setup-status');
  const error = document.getElementById('setup-error');
  const token = window.location.hash.slice(1);

  if (!token || token.length < 32 || token.length > 128) {
    status.textContent = 'رابط التفعيل غير صالح أو انتهت صلاحيته. اطلب من مسؤول المنصة إنشاء رابط جديد.';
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
      await window.ThanarahApi.acceptPlatformAdminInvitation(token, password);
      window.history.replaceState(null, '', window.location.pathname);
      form.hidden = true;
      status.hidden = false;
      status.textContent = 'تم تفعيل الحساب. يمكنك الآن تسجيل الدخول إلى إدارة المنصة.';
      status.classList.add('success');
    } catch (reason) {
      error.textContent = reason?.message || 'تعذر تفعيل الحساب. اطلب رابطًا جديدًا من مسؤول المنصة.';
      error.hidden = false;
      submit.disabled = false;
      submit.textContent = 'حفظ كلمة المرور وتفعيل الحساب';
    }
  });
})();
