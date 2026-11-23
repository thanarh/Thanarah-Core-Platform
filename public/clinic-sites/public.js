(function () {
  'use strict';
  const host = document.getElementById('public-site');
  const params = new URLSearchParams(location.search);
  const slug = params.get('slug');
  const pageSlug = params.get('page');
  host.addEventListener('submit', async event => {
    const form = event.target.closest('form[data-booking-form]');
    if (!form || !host.contains(form)) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector('.site-booking-status');
    const selectedValue = name => form.elements.namedItem(name)?.value || null;
    submit.disabled = true;
    status.textContent = 'جارٍ إرسال طلبك…';
    try {
      const response = await fetch(
        '/api/v1/public/clinic-sites/' + encodeURIComponent(form.dataset.siteSlug || slug) + '/booking-requests',
        {
          method: 'POST',
          credentials: 'omit',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: form.elements.namedItem('fullName').value,
            phone: form.elements.namedItem('phone').value,
            doctorId: selectedValue('doctorId'),
            serviceId: selectedValue('serviceId'),
            consentAccepted: form.elements.namedItem('consentAccepted').checked
          })
        }
      );
      if (!response.ok) {
        status.textContent = response.status === 429
          ? 'أرسلت طلبات كثيرة خلال وقت قصير. انتظر قليلًا ثم أعد المحاولة.'
          : 'تعذّر إرسال الطلب الآن. تحقق من البيانات وحاول مرة أخرى.';
        submit.disabled = false;
        return;
      }
      const result = await response.json();
      const confirmation = document.createElement('div');
      confirmation.className = 'site-booking-confirmation';
      confirmation.setAttribute('role', 'status');
      const heading = document.createElement('strong');
      heading.textContent = 'وصل طلبك للعيادة';
      const copy = document.createElement('p');
      copy.textContent = 'هذا طلب تواصل وليس موعدًا مؤكدًا. ستتواصل العيادة معك لتأكيد الموعد.';
      const reference = document.createElement('small');
      reference.textContent = 'رقم الطلب: ' + String(result.reference || '');
      confirmation.append(heading, copy, reference);
      form.replaceWith(confirmation);
    } catch (_) {
      status.textContent = 'تعذّر الاتصال بالخدمة. حاول مرة أخرى بعد قليل.';
      submit.disabled = false;
    }
  });
  function show(title, message, retry) {
    const card = document.createElement('section');
    card.className = 'state-card';
    const mark = document.createElement('div');
    mark.className = 'state-mark';
    mark.textContent = 'TH';
    const heading = document.createElement('h1');
    heading.textContent = title;
    const copy = document.createElement('p');
    copy.textContent = message;
    card.append(mark, heading, copy);
    if (retry) {
      const button = document.createElement('button');
      button.className = 'btn btn-primary';
      button.type = 'button';
      button.textContent = 'إعادة المحاولة';
      button.addEventListener('click', load);
      const actions = document.createElement('div');
      actions.className = 'state-actions';
      actions.append(button);
      card.append(actions);
    }
    host.className = 'state-screen';
    host.replaceChildren(card);
  }
  async function load() {
    if (!slug) {
      show('الرابط غير مكتمل', 'لم يُحدّد معرّف موقع العيادة في الرابط.');
      return;
    }
    host.className = '';
    host.innerHTML = '<section class="state-card"><div class="skeleton" style="width:55%;margin:0 auto 14px"></div><div class="skeleton" style="width:80%;margin:auto"></div><p style="margin-top:18px">جارٍ تحميل موقع العيادة…</p></section>';
    try {
      const response = await fetch('/api/v1/public/clinic-sites/' + encodeURIComponent(slug), {
        method: 'GET', credentials: 'omit', headers: { Accept: 'application/json' }
      });
      if (!response.ok) {
        show(response.status === 404 ? 'الموقع غير متاح' : 'تعذّر تحميل الموقع',
          response.status === 404 ? 'لم يُعثر على موقع منشور بهذا الرابط.' : 'حدث خطأ أثناء تحميل الموقع. حاول مرة أخرى.',
          response.status !== 404);
        return;
      }
      const payload = await response.json();
      if (!payload || typeof payload !== 'object' || Object.prototype.hasOwnProperty.call(payload, 'draft')) {
        show('الموقع غير متاح', 'تعذّر التحقق من النسخة المنشورة لهذا الرابط.');
        return;
      }
      const published = payload.publishedVersion || payload.published || payload.site || payload;
      const draft = published && published.draft ? published.draft : published;
      if (!draft || !Array.isArray(draft.pages) || !window.ThanarahClinicRenderer) {
        show('الموقع غير متاح', 'لا توجد نسخة منشورة قابلة للعرض لهذا الرابط.');
        return;
      }
      document.title = (draft.brand && draft.brand.name ? draft.brand.name : 'موقع العيادة') + ' · موقع العيادة';
      host.className = '';
      host.replaceChildren();
      window.ThanarahClinicRenderer.render(host, draft, payload.catalog || {}, { slug, pageSlug });
    } catch (_) {
      show('تعذّر الاتصال', 'تحقق من اتصالك ثم حاول تحميل الموقع مرة أخرى.', true);
    }
  }
  void load();
})();
