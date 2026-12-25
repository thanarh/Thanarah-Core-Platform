(() => {
  const token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const form = document.querySelector('form');
  const status = document.querySelector('[role=status]');
  const button = document.querySelector('button');
  if (!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token)) return;
  form.hidden = false;
  status.textContent = '';
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      const response = await fetch('/api/v1/membership-email/confirm', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          password: form.querySelector('#password').value,
          currentPassword: form.querySelector('#current').value,
        }),
      });
      const result = await response.json();
      if (response.ok && result.verified === true) {
        form.reset();
        form.hidden = true;
        status.textContent =
          'تم تأكيد البريد وتغيير كلمة المرور. اطلب من مسؤول المنصة إعادة إضافة العضوية.';
      } else status.textContent = result.error?.message || result.message || 'تعذر تأكيد البريد.';
    } catch {
      status.textContent = 'تعذر الاتصال. أعد المحاولة.';
    } finally {
      button.disabled = false;
    }
  });
})();
