(() => {
  const token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const form = document.querySelector('form'),
    status = document.querySelector('[role=status]');
  if (token) {
    document.querySelector('h1').textContent = 'تأكيد البريد وتعيين كلمة المرور';
    form.innerHTML = `<p>اختر كلمة مرور جديدة من 12 إلى 128 محرفًا تشمل حرفًا كبيرًا وصغيرًا ورقمًا ورمزًا خاصًا.</p><label>كلمة المرور الجديدة<input type="password" dir="ltr" autocomplete="new-password" name="password" minlength="12" maxlength="128" required></label><label>تأكيد كلمة المرور<input type="password" dir="ltr" autocomplete="new-password" name="confirm" required></label><button>تأكيد وحفظ</button>`;
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const { email, password, confirm } = Object.fromEntries(new FormData(form));
    if (token && password !== confirm) {
      status.textContent = 'كلمتا المرور غير متطابقتين.';
      return;
    }
    const button = form.querySelector('button');
    button.disabled = true;
    status.textContent = 'جارٍ التحقق…';
    try {
      const response = await fetch(
        '/api/v1/customer-public/' + (token ? 'complete-link' : 'forgot-password'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(token ? { token, password } : { email }),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        status.textContent = body.error?.message || 'تعذّر إتمام العملية.';
        return;
      }
      form.reset();
      form.hidden = true;
      status.textContent = token
        ? 'تم تأكيد البريد وحفظ كلمة المرور. سجّل الدخول مجددًا.'
        : 'إذا كان البريد مسجلاً فسيصلك رابط صالح لمدة 15 دقيقة. افحص مجلد البريد غير المرغوب فيه.';
    } catch {
      status.textContent = 'تعذّر الاتصال. حاول مجددًا.';
    } finally {
      button.disabled = false;
    }
  };
})();
