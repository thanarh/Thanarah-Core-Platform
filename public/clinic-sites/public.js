(function () {
  'use strict';
  const host = document.getElementById('public-site');
  const params = new URLSearchParams(location.search);
  const slug = params.get('slug');
  const pageSlug = params.get('page');
  host.addEventListener('change', event => {
    const form = event.target.closest('form[data-booking-form]');
    if (!form || !host.contains(form)) return;
    if (event.target.matches('[name="doctorId"], [name="serviceId"], [name="branchId"], [name="requestedDate"]')) {
      clearAvailableSlots(form);
    }
  });
  host.addEventListener('click', async event => {
    const button = event.target.closest('button[data-load-availability]');
    if (!button || !host.contains(button)) return;
    const form = button.closest('form[data-booking-form]');
    if (form) await loadAvailableSlots(form, button);
  });
  host.addEventListener('submit', async event => {
    const form = event.target.closest('form[data-booking-form]');
    if (!form || !host.contains(form)) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector('.site-booking-status:not([data-availability-status])');
    const selectedValue = name => form.elements.namedItem(name)?.value || null;
    const slotSelect = form.elements.namedItem('requestedSlot');
    const selectedSlot = slotSelect && slotSelect.selectedOptions
      ? slotSelect.selectedOptions[0] : null;
    const requestedDate = form.elements.namedItem('requestedDate')?.value || '';
    if (requestedDate && (!selectedSlot || !selectedSlot.value)) {
      status.textContent = 'اختر وقتًا متاحًا أو امسح اليوم لإرسال طلب تواصل فقط.';
      return;
    }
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
            branchId: selectedValue('branchId') || form.dataset.fixedBranchId || null,
            sectionId: form.dataset.sectionId || null,
            ...(selectedSlot && selectedSlot.value ? {
              requestedDate,
              requestedStartsAt: selectedSlot.value,
              requestedEndsAt: selectedSlot.dataset.endsAt
            } : {}),
            consentAccepted: form.elements.namedItem('consentAccepted').checked
          })
        }
      );
      if (!response.ok) {
        status.textContent = response.status === 429
          ? 'أرسلت طلبات كثيرة خلال وقت قصير. انتظر قليلًا ثم أعد المحاولة.'
          : response.status === 409
            ? 'اختير هذا الوقت للتو. حدّث الأوقات واختر وقتًا آخر.'
            : 'تعذّر إرسال الطلب الآن. تحقق من البيانات وحاول مرة أخرى.';
        if (response.status === 409) clearAvailableSlots(form);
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
      copy.textContent = selectedSlot && selectedSlot.value
        ? `سجلنا الوقت المفضل ${selectedSlot.textContent}. هذا طلب غير مؤكد ولا يحجز الوقت؛ ستتواصل العيادة لتأكيد الموعد.`
        : 'هذا طلب تواصل وليس موعدًا مؤكدًا. ستتواصل العيادة معك لتحديد الموعد.';
      const reference = document.createElement('small');
      reference.textContent = 'رقم الطلب: ' + String(result.reference || '');
      confirmation.append(heading, copy, reference);
      form.replaceWith(confirmation);
    } catch (_) {
      status.textContent = 'تعذّر الاتصال بالخدمة. حاول مرة أخرى بعد قليل.';
      submit.disabled = false;
    }
  });
  function clearAvailableSlots(form) {
    const select = form.elements.namedItem('requestedSlot');
    const status = form.querySelector('[data-availability-status]');
    if (select) {
      select.replaceChildren();
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'اختر الطبيب واليوم أولًا';
      select.append(option);
      select.disabled = true;
    }
    if (status) status.textContent = '';
  }
  async function loadAvailableSlots(form, button) {
    const status = form.querySelector('[data-availability-status]');
    const select = form.elements.namedItem('requestedSlot');
    const date = form.elements.namedItem('requestedDate')?.value || '';
    const doctorId = form.elements.namedItem('doctorId')?.value || '';
    const serviceId = form.elements.namedItem('serviceId')?.value || '';
    const branchId = form.elements.namedItem('branchId')?.value || form.dataset.fixedBranchId || '';
    if (!date || !doctorId) {
      status.textContent = 'اختر اليوم والطبيب أولًا لعرض الأوقات المتاحة.';
      return;
    }
    const branch = form.elements.namedItem('branchId');
    if (branch && branch.required && !branchId) {
      status.textContent = 'اختر الفرع أولًا.';
      return;
    }
    clearAvailableSlots(form);
    button.disabled = true;
    status.textContent = 'جارٍ التحقق من الأوقات…';
    try {
      const query = new URLSearchParams({ date, doctorId });
      if (form.dataset.sectionId) query.set('sectionId', form.dataset.sectionId);
      if (serviceId) query.set('serviceId', serviceId);
      if (branchId) query.set('branchId', branchId);
      const response = await fetch(
        `/api/v1/public/clinic-sites/${encodeURIComponent(form.dataset.siteSlug || slug)}/availability?${query.toString()}`,
        { method: 'GET', credentials: 'omit', headers: { Accept: 'application/json' } }
      );
      if (!response.ok) {
        status.textContent = response.status === 503
          ? 'لم تُضبط سياسة المواعيد لهذه المنشأة بعد.'
          : 'تعذّر التحقق من الأوقات. راجع الاختيارات وحاول مرة أخرى.';
        return;
      }
      const result = await response.json();
      const options = Array.isArray(result.slots) ? result.slots : [];
      select.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = options.length ? 'اختر الوقت المفضل' : 'لا توجد أوقات متاحة';
      select.append(placeholder);
      options.forEach(slot => {
        const option = document.createElement('option');
        option.value = slot.startsAt;
        option.dataset.endsAt = slot.endsAt;
        option.textContent = `${slot.localStart} – ${slot.localEnd}`;
        select.append(option);
      });
      select.disabled = options.length === 0;
      const zone = result.timeZone ? ` · التوقيت ${result.timeZone}` : '';
      status.textContent = options.length
        ? `هذه الأوقات متاحة الآن كخيارات مفضلة وليست حجزًا مؤكدًا${zone}.`
        : 'لا توجد أوقات متاحة في هذا اليوم وفق سياسة المنشأة.';
    } catch (_) {
      status.textContent = 'تعذّر الاتصال بخدمة المواعيد. حاول مرة أخرى.';
    } finally {
      button.disabled = false;
    }
  }
  function show(title, message, retry) {
    const card = document.createElement('section');
    card.className = 'state-card';
    const mark = document.createElement('img');
    mark.className = 'state-mark';
    mark.src = '/assets/logo-mark.svg';
    mark.alt = '';
    mark.setAttribute('aria-hidden', 'true');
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
      const brandName = draft.brand && draft.brand.name ? draft.brand.name : 'موقع العيادة';
      const currentPage = draft.pages.find(page => page.slug === pageSlug) ||
        draft.pages.find(page => page.visible !== false);
      const hero = currentPage && Array.isArray(currentPage.sections)
        ? currentPage.sections.find(section => section.type === 'hero')
        : null;
      const heroContent = hero && hero.content && typeof hero.content === 'object'
        ? hero.content
        : {};
      document.title = [brandName, currentPage && currentPage.title].filter(Boolean).join(' · ');
      const description = String(
        draft.brand?.tagline || heroContent.body || heroContent.text || ''
      ).slice(0, 300);
      const descriptionMeta = document.querySelector('meta[name="description"]');
      const socialTitle = document.querySelector('meta[property="og:title"]');
      const socialDescription = document.querySelector('meta[property="og:description"]');
      const themeColor = document.querySelector('meta[name="theme-color"]');
      if (descriptionMeta && description) descriptionMeta.setAttribute('content', description);
      if (socialTitle) socialTitle.setAttribute('content', brandName);
      if (socialDescription && description) socialDescription.setAttribute('content', description);
      if (themeColor && /^#[0-9a-f]{6}$/i.test(draft.brand?.primaryColor || '')) {
        themeColor.setAttribute('content', draft.brand.primaryColor);
      }
      host.className = '';
      host.replaceChildren();
      window.ThanarahClinicRenderer.render(host, draft, payload.catalog || {}, { slug, pageSlug });
    } catch (_) {
      show('تعذّر الاتصال', 'تحقق من اتصالك ثم حاول تحميل الموقع مرة أخرى.', true);
    }
  }
  void load();
})();
