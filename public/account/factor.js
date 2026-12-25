function ask(label, setup) {
  if (!document.querySelector('link[href="/account/security.css"]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/account/security.css';
    document.head.append(css);
  }
  return new Promise((resolve, reject) => {
    const dialog = document.createElement('dialog');
    dialog.dir = 'rtl';
    dialog.className = 'security-card';
    dialog.innerHTML = `<form><h2>تأكيد الهوية</h2>${setup ? '<p>أضف حساب ثنارة إلى تطبيق المصادقة بمفتاح الإعداد الزمني التالي:</p><pre></pre><p>احفظ رموز الاسترداد في مكان آمن قبل المتابعة. تظهر مرة واحدة فقط.</p><pre></pre>' : ''}<label><span></span><input required dir="ltr" autocomplete="one-time-code" maxlength="128" autofocus></label><button>متابعة</button><button type="button">إلغاء</button></form>`;
    dialog.querySelector('span').textContent = label;
    if (setup) {
      const [key, codes] = dialog.querySelectorAll('pre');
      key.textContent = setup.secret;
      codes.textContent = setup.codes.join('\n');
    }
    dialog.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      resolve(dialog.querySelector('input').value.trim());
      dialog.close();
    };
    dialog.querySelector('[type=button]').onclick = () => dialog.close();
    dialog.onclose = () => {
      dialog.remove();
      reject(new Error('أُلغي التحقق.'));
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
export async function completeLogin(error, email, password, post) {
  const code = await ask(
    error.code === 'AUTH_MFA_REQUIRED'
      ? 'رمز تطبيق المصادقة أو أحد رموز الاسترداد لاستبدال الجهاز'
      : error.message,
  );
  if (error.code === 'AUTH_MFA_REQUIRED' && /^\d{6}$/.test(code))
    return post('/auth/login', { email, password, factorCode: code });
  const setup = await post('/auth/factor-setup', { email, password, grant: code });
  for (let i = 0; i < 3; i++) {
    const factorCode = await ask(
      i ? 'الرمز غير صالح. أدخل رمزًا جديدًا.' : 'رمز تطبيق المصادقة المكوّن من 6 أرقام',
      setup,
    );
    try {
      return await post('/auth/login', { email, password, factorCode, setupId: setup.setupId });
    } catch (e) {
      if (e.code !== 'AUTH_MFA_INVALID' || i === 2) throw e;
    }
  }
}
export const freshCode = () => ask('أدخل رمزًا حديثًا من تطبيق المصادقة لتأكيد الإجراء.');
