(function () {
  'use strict';
  const host = document.getElementById('public-site');
  const params = new URLSearchParams(location.search);
  let slug = params.get('slug');
  const pageSlug = params.get('page');
  const adminRequested = params.get('admin') === '1';

  // The old "?admin=1" doorway now lands on the single sign-in page.
  if (adminRequested) location.assign('/login/?as=staff' + (slug ? '&clinic=' + encodeURIComponent(slug) : ''));
  host.addEventListener('change', event => {
    const form = event.target.closest('form[data-booking-form]');
    if (!form || !host.contains(form)) return;
    if (event.target.matches('[name="doctorId"], [name="serviceId"], [name="branchId"], [name="requestedDate"]')) {
      clearAvailableSlots(form);
    }
  });
  host.addEventListener('click', async event => {
    const bookServiceBtn = event.target.closest('button[data-book-service]');
    if (bookServiceBtn && host.contains(bookServiceBtn)) {
      const serviceId = bookServiceBtn.dataset.bookService || '';
      const bookingForm = host.querySelector('form[data-booking-form]');
      if (bookingForm) {
        const serviceSelect = bookingForm.elements.namedItem('serviceId');
        if (serviceSelect && serviceId) {
          serviceSelect.value = serviceId;
          serviceSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
        bookingForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const nameInput = bookingForm.elements.namedItem('fullName');
        if (nameInput) nameInput.focus({ preventScroll: true });
      }
      return;
    }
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
  function show(title, message, retry, adminLink) {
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
    if (adminLink) {
      const link = document.createElement('a');
      link.className = 'btn btn-primary';
      link.href = '/website-builder/';
      link.textContent = 'مسؤول العيادة: افتح محرر الموقع';
      const actions = document.createElement('div');
      actions.className = 'state-actions';
      actions.append(link);
      card.append(actions);
    }
    host.className = 'state-screen';
    host.replaceChildren(card);
  }
  async function load() {
    host.className = '';
    host.innerHTML = '<section class="state-card"><div class="skeleton" style="width:55%;margin:0 auto 14px"></div><div class="skeleton" style="width:80%;margin:auto"></div><p style="margin-top:18px">جارٍ تحميل موقع العيادة…</p></section>';
    let reached = false;
    try {
      const endpoint = slug
        ? '/api/v1/public/clinic-sites/' + encodeURIComponent(slug)
        : '/api/v1/public/clinic-sites/by-host';
      const response = await fetch(endpoint, {
        method: 'GET', credentials: 'omit', headers: { Accept: 'application/json' }
      });
      reached = true;
      if (!response.ok) {
        if (!slug && response.status === 404) {
          show('الرابط لا يحدد عيادة', 'استخدم رابط العيادة الكامل الذي وصلك منها.', false, true);
          return;
        }
        show(response.status === 404 ? 'الموقع غير متاح' : 'تعذّر تحميل الموقع',
          response.status === 404 ? 'لم يُعثر على موقع منشور بهذا الرابط.' : 'حدث خطأ أثناء تحميل الموقع. حاول مرة أخرى.',
          response.status !== 404);
        return;
      }
      const payload = await response.json();
      if (!slug && typeof payload?.slug === 'string') slug = payload.slug;
      if (!slug) {
        show('الرابط غير مكتمل', 'لم يُحدّد موقع العيادة لهذا النطاق.');
        return;
      }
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
      const site = window.ThanarahClinicRenderer.render(host, draft, payload.catalog || {}, { slug, pageSlug });
      const ownPage = draft.pages.some(page => page.slug === pageSlug);
      if (!ownPage || pageSlug === 'home') void showClinicPages(site, draft);
      try {
        mountClinicAssistant(brandName, slug);
      } catch (error) {
        // The assistant is optional; its failure must not replace the clinic site.
        console.error('Clinic assistant failed to load', error);
      }
    } catch (error) {
      console.error('Clinic site failed to load', error);
      // fetch() rejects with TypeError when the network is unreachable.
      if (!reached) show('تعذّر الاتصال', 'تحقق من اتصالك ثم حاول تحميل الموقع مرة أخرى.', true);
      else show('تعذّر عرض الموقع', 'حدث خطأ أثناء عرض الموقع. حاول مرة أخرى.', true);
    }
  }
  async function showClinicPages(site, draft) {
    let catalogue = {};
    try {
      const response = await fetch(`/api/v1/public/store/by-clinic-site/${encodeURIComponent(slug)}`,
        { method: 'GET', credentials: 'omit', headers: { Accept: 'application/json' } });
      if (response.ok) catalogue = await response.json();
    } catch (error) {
      // The catalogue is optional; the rest of the site stays usable without it.
      console.error('Clinic catalogue failed to load', error);
    }
    const phone = draft.pages.flatMap(page => page.sections || [])
      .map(section => section.type === 'contact' && section.content && section.content.phone).find(Boolean);
    window.ThanarahClinicRenderer.renderClinicPages(site,
      { ...catalogue, slug, view: pageSlug || 'home', category: params.get('category'), service: params.get('service'), phone });
  }
  host.addEventListener('submit', async event => {
    const form = event.target.closest('form[data-contact-form]');
    if (!form || !host.contains(form)) return;
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const status = form.querySelector('.site-booking-status');
    submit.disabled = true;
    status.textContent = 'جارٍ الإرسال…';
    try {
      const value = name => form.elements.namedItem(name).value;
      const booking = form.dataset.contactForm === 'booking';
      const message = booking
        ? ['طلب حجز موعد', form.elements.namedItem('service') && `الخدمة: ${value('service')}`,
          `اليوم: ${value('date')}`, `الفترة: ${value('period')}`, value('message').trim()].filter(Boolean).join(' · ')
        : value('message');
      const response = await fetch(`/api/v1/public/clinic-sites/${encodeURIComponent(slug)}/contact`, {
        method: 'POST', credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: value('fullName'), phone: value('phone'), message, consentAccepted: true })
      });
      if (!response.ok) throw new Error(String(response.status));
      form.reset();
      status.textContent = booking ? 'وصل طلب الحجز. الموعد غير مؤكد حتى تتواصل معك العيادة.' : 'وصلت رسالتك. ستتواصل معك العيادة.';
    } catch (_) {
      status.textContent = 'تعذّر الإرسال. تحقق من رقم الجوال وحاول مرة أخرى.';
    } finally {
      submit.disabled = false;
    }
  });
  function mountClinicAssistant(clinicName, siteSlug) {
    const existing = document.getElementById('clinic-ai-widget');
    if (existing) existing.remove();
    const wrap = document.createElement('aside');
    wrap.id = 'clinic-ai-widget';
    wrap.className = 'clinic-ai-widget';
    wrap.innerHTML =
      `<button type="button" class="clinic-ai-fab" data-ai-toggle aria-expanded="false">` +
      `<span class="clinic-ai-fab-dot" aria-hidden="true"></span><span>مساعد ${clinicName.replace(/[<>&"]/g, '')} الذكي</span></button>` +
      `<div class="clinic-ai-drawer" data-ai-drawer hidden>` +
      `<div class="clinic-ai-head"><div><strong>مساعد العيادة الذكي</strong><small>مرتبط ببيانات ومعرفة العيادة فقط</small></div><button type="button" class="clinic-ai-close" data-ai-close aria-label="إغلاق">×</button></div>` +
      `<div class="clinic-ai-messages" data-ai-messages><div class="clinic-ai-msg is-bot">أهلاً بك! اسألني عن الخدمات المتوفرة، الأطباء، الفروع، أو حجز موعدك.</div></div>` +
      `<div class="clinic-ai-chips"><button type="button" data-ai-q="ما الخدمات المتوفرة؟">الخدمات المتوفرة</button><button type="button" data-ai-q="الأطباء والفروع">الأطباء والفروع</button><button type="button" data-ai-q="أرغب بحجز موعد">حجز موعد</button></div>` +
      `<form class="clinic-ai-form" data-ai-form><input type="text" name="question" maxlength="500" placeholder="اكتب سؤالك هنا…" required><button type="submit">إرسال</button></form>` +
      `</div>`;
    document.body.append(wrap);
    const toggle = wrap.querySelector('[data-ai-toggle]');
    const closeBtn = wrap.querySelector('[data-ai-close]');
    const drawer = wrap.querySelector('[data-ai-drawer]');
    const messages = wrap.querySelector('[data-ai-messages]');
    const form = wrap.querySelector('[data-ai-form]');
    function setOpen(open) {
      drawer.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) form.elements.namedItem('question')?.focus();
    }
    toggle.addEventListener('click', () => setOpen(drawer.hidden));
    closeBtn.addEventListener('click', () => setOpen(false));
    async function ask(question) {
      const q = String(question || '').trim();
      if (q.length < 2) return;
      const userBubble = document.createElement('div');
      userBubble.className = 'clinic-ai-msg is-user';
      userBubble.textContent = q;
      messages.append(userBubble);
      messages.scrollTop = messages.scrollHeight;
      const submitBtn = form.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      try {
        const proof = await import('/site/request-proof.js').then(({ requestProof }) => requestProof(`assistant:${siteSlug}:${q}`)).catch(() => '');
        const res = await fetch(`/api/v1/public/clinic-sites/${encodeURIComponent(siteSlug)}/assistant`, {
          method: 'POST',
          credentials: 'omit',
          headers: { 'X-Request-Proof': proof, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q }),
        });
        const data = await res.json().catch(() => null);
        const botBubble = document.createElement('div');
        botBubble.className = 'clinic-ai-msg is-bot';
        botBubble.textContent = res.ok && data?.reply
          ? data.reply
          : (data?.error?.message || 'تعذّر الحصول على رد الآن. حاول مرة أخرى.');
        if (res.ok && data?.suggestedAction === 'BOOK_APPOINTMENT') {
          const jump = document.createElement('button');
          jump.type = 'button';
          jump.className = 'clinic-ai-jump';
          jump.textContent = 'انتقل لحجز الموعد الآن ←';
          jump.addEventListener('click', () => {
            setOpen(false);
            const bf = host.querySelector('form[data-booking-form]');
            if (bf) bf.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
          botBubble.append(jump);
        }
        messages.append(botBubble);
        messages.scrollTop = messages.scrollHeight;
      } catch (_) {
        const errBubble = document.createElement('div');
        errBubble.className = 'clinic-ai-msg is-bot';
        errBubble.textContent = 'تعذّر الاتصال بمساعد العيادة حالياً.';
        messages.append(errBubble);
      } finally {
        submitBtn.disabled = false;
      }
    }
    wrap.querySelectorAll('[data-ai-q]').forEach(chip => {
      chip.addEventListener('click', () => void ask(chip.dataset.aiQ));
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const input = form.elements.namedItem('question');
      const q = input.value;
      input.value = '';
      void ask(q);
    });
  }
  void load();
})();
