(function (root) {
  'use strict';
  const labels = {
    hero: 'واجهة الموقع', richText: 'نبذة', doctorList: 'الأطباء',
    serviceList: 'الخدمات', contact: 'التواصل', booking: 'الحجز'
  };
  const fonts = {
    Tajawal: "'Tajawal', sans-serif",
    'IBM Plex Sans Arabic': "'IBM Plex Sans Arabic', sans-serif",
    'Noto Sans Arabic': "'Noto Sans Arabic', sans-serif"
  };
  const text = value => String(value == null ? '' : value);
  const clean = value => text(value).trim();
  function el(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = text(value);
    return node;
  }
  function contentOf(section) {
    return section && section.content && typeof section.content === 'object'
      ? section.content : { text: text(section && section.content) };
  }
  function appendItems(parent, ids, records, kind) {
    const found = (Array.isArray(ids) ? ids : []).map(id =>
      (records || []).find(row => String(row.id) === String(id))).filter(Boolean);
    if (!found.length) {
      parent.append(el('p', 'site-empty', 'لا توجد عناصر منشورة في هذا القسم.'));
      return;
    }
    const list = el('div', 'site-list');
    found.forEach(record => {
      const item = el('article', 'site-item');
      const name = record.displayName || record.name || '';
      item.append(el('strong', '', name));
      const detail = kind === 'doctor'
        ? [record.title, record.bio, Array.isArray(record.specialties) ? record.specialties.join('، ') : ''].filter(Boolean).join(' · ')
        : record.description || '';
      if (detail) item.append(el('small', '', detail));
      list.append(item);
    });
    parent.append(list);
  }
  function bookingSelect(label, name, records, ids, nameKey) {
    const allowed = new Set((Array.isArray(ids) ? ids : []).map(String));
    const selected = (Array.isArray(records) ? records : []).filter(record => allowed.has(String(record.id)));
    if (!selected.length) return null;
    const field = el('label', 'site-booking-field');
    field.append(el('span', '', label));
    const select = el('select', 'site-booking-control');
    select.name = name;
    const placeholder = el('option', '', `اختر ${label} (اختياري)`);
    placeholder.value = '';
    select.append(placeholder);
    selected.forEach(record => {
      const option = el('option', '', record[nameKey] || record.name || '');
      option.value = String(record.id);
      select.append(option);
    });
    field.append(select);
    return field;
  }
  function bookingForm(block, section, catalog, options, note) {
    const form = el('form', 'site-booking-form');
    form.dataset.bookingForm = 'true';
    form.dataset.siteSlug = options && options.slug ? options.slug : '';
    form.dataset.sectionId = section && section.id ? String(section.id) : '';
    const help = el('p', 'site-booking-note',
      note || 'اختر وقتًا مفضلًا إن رغبت. الطلب لا يحجز الوقت؛ ستتواصل العيادة لتأكيد الموعد.');
    form.append(help);
    const nameField = el('label', 'site-booking-field');
    nameField.append(el('span', '', 'الاسم'));
    const fullName = el('input', 'site-booking-control');
    fullName.type = 'text';
    fullName.name = 'fullName';
    fullName.autocomplete = 'name';
    fullName.required = true;
    fullName.maxLength = 100;
    nameField.append(fullName);
    form.append(nameField);

    const phoneField = el('label', 'site-booking-field');
    phoneField.append(el('span', '', 'رقم الجوال'));
    const phone = el('input', 'site-booking-control');
    phone.type = 'tel';
    phone.name = 'phone';
    phone.autocomplete = 'tel';
    phone.inputMode = 'tel';
    phone.dir = 'ltr';
    phone.required = true;
    phone.maxLength = 24;
    phoneField.append(phone);
    form.append(phoneField);

    const ids = section.sourceIds || [];
    const service = bookingSelect('الخدمة', 'serviceId', catalog && catalog.services, ids, 'name');
    const doctor = bookingSelect('الطبيب', 'doctorId', catalog && catalog.doctors, ids, 'displayName');
    if (service) form.append(service);
    if (doctor) form.append(doctor);

    const facilityId = clean(contentOf(section).facilityId);
    const facility = (catalog && catalog.facilities || []).find(item => String(item.id) === facilityId);
    const branchId = clean(contentOf(section).branchId);
    form.dataset.facilityId = facility ? facilityId : '';
    form.dataset.fixedBranchId = branchId;
    if (facility) {
      const location = el('p', 'site-booking-location', `المنشأة: ${facility.name}`);
      form.append(location);
      const branches = (catalog && catalog.branches || []).filter(item =>
        String(item.facilityId) === facilityId &&
        (!branchId || String(item.id) === branchId));
      if (branchId) {
        const fixedBranch = branches.find(item => String(item.id) === branchId);
        if (fixedBranch) location.textContent += ` · الفرع: ${fixedBranch.name}`;
      } else if (branches.length) {
        const branchField = el('label', 'site-booking-field');
        branchField.append(el('span', '', 'الفرع'));
        const select = el('select', 'site-booking-control');
        select.name = 'branchId';
        select.required = true;
        const placeholder = el('option', '', 'اختر الفرع');
        placeholder.value = '';
        select.append(placeholder);
        branches.forEach(item => {
          const option = el('option', '', item.name);
          option.value = String(item.id);
          select.append(option);
        });
        branchField.append(select);
        form.append(branchField);
      }
      const availability = el('div', 'site-booking-availability');
      const dateField = el('label', 'site-booking-field');
      dateField.append(el('span', '', 'اليوم المفضل'));
      const date = el('input', 'site-booking-control');
      date.type = 'date';
      date.name = 'requestedDate';
      dateField.append(date);
      availability.append(dateField);
      const loadSlots = el('button', 'site-booking-submit', 'عرض الأوقات المتاحة');
      loadSlots.type = 'button';
      loadSlots.dataset.loadAvailability = 'true';
      availability.append(loadSlots);
      const slotField = el('label', 'site-booking-field');
      slotField.append(el('span', '', 'الوقت المفضل'));
      const slotSelect = el('select', 'site-booking-control');
      slotSelect.name = 'requestedSlot';
      slotSelect.disabled = true;
      const emptySlot = el('option', '', 'اختر الطبيب واليوم أولًا');
      emptySlot.value = '';
      slotSelect.append(emptySlot);
      slotField.append(slotSelect);
      availability.append(slotField);
      const availabilityStatus = el('p', 'site-booking-status');
      availabilityStatus.dataset.availabilityStatus = 'true';
      availabilityStatus.setAttribute('role', 'status');
      availabilityStatus.setAttribute('aria-live', 'polite');
      availability.append(availabilityStatus);
      form.append(availability);
      form.dataset.hasAvailability = 'true';
    } else {
      form.dataset.hasAvailability = 'false';
      form.append(el('p', 'site-booking-note',
        'يمكن إرسال طلب تواصل فقط إلى أن تختار العيادة منشأة لهذا القسم.'));
    }

    const consent = el('label', 'site-booking-consent');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'consentAccepted';
    checkbox.required = true;
    consent.append(checkbox, el('span', '', 'أوافق على تواصل العيادة معي بخصوص طلب الحجز.'));
    form.append(consent);

    const status = el('p', 'site-booking-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    form.append(status);
    const button = el('button', 'site-booking-submit', options && options.privatePreview
      ? 'إرسال الطلب بعد نشر الموقع'
      : 'إرسال طلب الحجز');
    button.type = 'submit';
    button.disabled = !!(options && options.privatePreview);
    form.append(button);
    block.append(form);
  }
  function render(target, input, catalog, options) {
    target.replaceChildren();
    const draft = input || {};
    const brand = draft.brand || {};
    const pages = Array.isArray(draft.pages) ? draft.pages : [];
    const requestedSlug = options && options.pageSlug;
    const privatePreview = !!(options && options.privatePreview);
    const page = pages.find(row => row.slug === requestedSlug && (privatePreview || row.visible !== false)) ||
      pages.find(row => row.visible !== false) || null;
    const site = el('div', 'site-render');
    const primary = /^#[0-9a-f]{6}$/i.test(brand.primaryColor || '') ? brand.primaryColor : '#315d48';
    const accent = /^#[0-9a-f]{6}$/i.test(brand.accentColor || '') ? brand.accentColor : '#8b6849';
    site.style.setProperty('--site-primary', primary);
    site.style.setProperty('--site-accent', accent);
    site.style.setProperty('--site-font', fonts[brand.fontFamily] || fonts.Tajawal);
    site.dataset.template = ['clinic-calm', 'editorial', 'coastal'].includes(draft.templateId) ? draft.templateId : 'clinic-calm';
    const header = el('header', 'site-top');
    header.append(el('div', 'site-logo', brand.logoText || brand.name || ''));
    const nav = el('nav', 'site-nav');
    pages.filter(row => privatePreview || row.visible !== false).forEach(row => {
      if (privatePreview || !options || !options.slug) {
        nav.append(el('span', '', row.title || ''));
        return;
      }
      const link = el('a', '', row.title || '');
      link.href = `/clinic-sites/?slug=${encodeURIComponent(options.slug)}&page=${encodeURIComponent(row.slug)}`;
      nav.append(link);
    });
    header.append(nav);
    site.append(header);
    if (page) {
      (page.sections || []).filter(section => labels[section.type]).forEach(section => {
        const data = contentOf(section);
        const sectionTitle = clean(data.title);
        if (section.type === 'hero') {
          const hero = el('section', 'site-hero');
          if (clean(brand.tagline)) hero.append(el('p', 'site-tagline', brand.tagline));
          hero.append(el('h1', '', data.heading || data.title || brand.name || ''));
          if (clean(data.body || data.text)) hero.append(el('p', '', data.body || data.text));
          site.append(hero);
          return;
        }
        const block = el('section', `site-section${section.type === 'contact' ? ' site-contact' : ''}`);
        if (sectionTitle) block.append(el('h2', '', sectionTitle));
        if (section.type === 'richText') {
          if (clean(data.text || data.body)) {
            const copy = el('div', 'site-copy');
            copy.append(el('p', '', data.text || data.body));
            block.append(copy);
          }
        } else if (section.type === 'doctorList') {
          appendItems(block, section.sourceIds, catalog && catalog.doctors, 'doctor');
        } else if (section.type === 'serviceList') {
          appendItems(block, section.sourceIds, catalog && catalog.services, 'service');
        } else if (section.type === 'contact' || section.type === 'booking') {
          const copy = clean(data.text || data.body || data.note);
          if (copy) block.append(el('p', 'site-copy', copy));
          if (section.type === 'contact') {
            if (clean(data.phone)) block.append(el('p', 'site-copy', `الهاتف: ${data.phone}`));
            if (clean(data.email)) block.append(el('p', 'site-copy', `البريد الإلكتروني: ${data.email}`));
          }
          if (section.type === 'booking') bookingForm(block, section, catalog || {}, options || {}, copy);
        }
        site.append(block);
      });
    } else {
      site.append(el('section', 'site-hero', 'لا توجد صفحة متاحة للعرض.'));
    }
    site.append(el('footer', 'site-footer', brand.name || ''));
    target.append(site);
    return site;
  }
  root.ThanarahClinicRenderer = { render, labels };
})(window);
