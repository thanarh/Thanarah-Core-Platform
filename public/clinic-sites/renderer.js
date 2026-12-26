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
    const list = el('div', `site-card-grid site-card-grid--${kind}`);
    found.forEach(record => {
      const item = el('article', `site-card site-card--${kind}`);
      const name = record.displayName || record.name || '';
      item.append(el('strong', '', name));
      const detail = kind === 'doctor'
        ? [record.title, record.bio, Array.isArray(record.specialties) ? record.specialties.join('، ') : ''].filter(Boolean).join(' · ')
        : record.description || '';
      if (detail) item.append(el('small', '', detail));
      if (kind === 'service') {
        const price = record.websitePrice;
        if (price && price.currencyCode === 'SAR' && Number.isSafeInteger(price.amountMinor)) {
          const priceBox = el('div', 'site-service-price');
          priceBox.append(el(
            'strong',
            '',
            new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR', maximumFractionDigits: 2 })
              .format(price.amountMinor / 100)
          ));
          if (price.includesTax) priceBox.append(el('small', '', 'شامل الضريبة'));
          item.append(priceBox);
        }
        const bookBtn = el('button', 'site-card-book-btn', 'احجز هذه الخدمة الآن ←');
        bookBtn.type = 'button';
        bookBtn.dataset.bookService = String(record.id);
        item.append(bookBtn);
      }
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
    const sections = page && Array.isArray(page.sections)
      ? page.sections.filter(section => labels[section.type])
      : [];
    const sectionId = index => `clinic-section-${index + 1}`;
    const bookingIndex = sections.findIndex(section => section.type === 'booking');
    const contactIndex = sections.findIndex(section => section.type === 'contact');
    const servicesIndex = sections.findIndex(section => section.type === 'serviceList');
    const primaryTarget = bookingIndex >= 0
      ? sectionId(bookingIndex)
      : contactIndex >= 0 ? sectionId(contactIndex) : '';
    const header = el('header', 'site-top');
    const brandName = clean(brand.logoText || brand.name);
    const identity = options && options.slug && !privatePreview
      ? el('a', 'site-brand')
      : el('div', 'site-brand');
    if (options && options.slug && !privatePreview) {
      identity.href = `/clinic-sites/?slug=${encodeURIComponent(options.slug)}`;
      identity.setAttribute('aria-label', brand.name || brandName);
    }
    if (brand.logoUrl) {
      const logo = el('img', 'site-brand-logo');
      logo.src = brand.logoUrl;
      logo.alt = brand.name || brandName;
      identity.append(logo);
    } else {
      identity.append(el('span', 'site-brand-mark', brandName ? brandName.slice(0, 1) : ''));
      identity.append(el('span', 'site-logo', brandName));
    }
    header.append(identity);
    const nav = el('nav', 'site-nav');
    nav.setAttribute('aria-label', 'صفحات العيادة');
    pages.filter(row => privatePreview || row.visible !== false).forEach(row => {
      if (privatePreview || !options || !options.slug) {
        nav.append(el('span', row.slug === page?.slug ? 'site-nav-current' : '', row.title || ''));
        return;
      }
      const link = el('a', row.slug === page?.slug ? 'site-nav-current' : '', row.title || '');
      link.href = `/clinic-sites/?slug=${encodeURIComponent(options.slug)}&page=${encodeURIComponent(row.slug)}`;
      if (row.slug === page?.slug) link.setAttribute('aria-current', 'page');
      nav.append(link);
    });
    header.append(nav);
    if (primaryTarget) {
      const callToAction = el('a', 'site-header-cta', bookingIndex >= 0 ? 'اطلب موعدًا' : 'تواصل مع العيادة');
      callToAction.href = `#${primaryTarget}`;
      header.append(callToAction);
    }
    site.append(header);
    const main = el('main', 'site-main');
    if (page) {
      sections.forEach((section, index) => {
        const data = contentOf(section);
        const sectionTitle = clean(data.title);
        if (section.type === 'hero') {
          const hero = el('section', 'site-hero');
          hero.id = sectionId(index);
          const copy = el('div', 'site-hero-copy');
          if (clean(brand.tagline)) copy.append(el('p', 'site-tagline', brand.tagline));
          copy.append(el('h1', '', data.heading || data.title || brand.name || ''));
          if (clean(data.body || data.text)) copy.append(el('p', 'site-hero-description', data.body || data.text));
          const actions = el('div', 'site-hero-actions');
          if (primaryTarget) {
            const primaryAction = el('a', 'site-action site-action-primary',
              bookingIndex >= 0 ? 'اطلب موعدًا' : 'تواصل مع العيادة');
            primaryAction.href = `#${primaryTarget}`;
            actions.append(primaryAction);
          }
          if (servicesIndex >= 0) {
            const servicesAction = el('a', 'site-action site-action-secondary', 'استكشف الخدمات');
            servicesAction.href = `#${sectionId(servicesIndex)}`;
            actions.append(servicesAction);
          }
          if (actions.childElementCount) copy.append(actions);
          if (bookingIndex >= 0) {
            copy.append(el('p', 'site-hero-note',
              'إرسال الطلب لا يؤكد الموعد؛ ستتواصل العيادة معك لتأكيده.'));
          }
          hero.append(copy);
          const artwork = el('div', brand.logoUrl ? 'site-hero-art site-hero-art--logo' : 'site-hero-art');
          artwork.setAttribute('aria-hidden', 'true');
          if (brand.logoUrl) {
            const heroLogo = el('img', 'site-hero-logo');
            heroLogo.src = brand.logoUrl;
            heroLogo.alt = '';
            artwork.append(heroLogo);
          } else artwork.append(
            el('span', 'site-art-orbit site-art-orbit-one'),
            el('span', 'site-art-orbit site-art-orbit-two'),
            el('span', 'site-art-cross'),
            el('span', 'site-art-core'),
            el('span', 'site-art-panel')
          );
          hero.append(artwork);
          main.append(hero);
          return;
        }
        const sectionClasses = {
          richText: 'site-section site-story',
          doctorList: 'site-section site-team',
          serviceList: 'site-section site-services',
          contact: 'site-section site-contact',
          booking: 'site-section site-booking'
        };
        const block = el('section', sectionClasses[section.type] || 'site-section');
        block.id = sectionId(index);
        block.dataset.sectionType = section.type;
        const inner = el('div', 'site-section-inner');
        if (sectionTitle) inner.append(el('h2', 'site-section-title', sectionTitle));
        if (section.type === 'richText') {
          if (clean(data.text || data.body)) {
            inner.append(el('p', 'site-copy', data.text || data.body));
          }
        } else if (section.type === 'doctorList') {
          appendItems(inner, section.sourceIds, catalog && catalog.doctors, 'doctor');
        } else if (section.type === 'serviceList') {
          const copy = clean(data.text || data.body);
          if (copy) inner.append(el('p', 'site-copy', copy));
          appendItems(inner, section.sourceIds, catalog && catalog.services, 'service');
        } else if (section.type === 'contact' || section.type === 'booking') {
          const copy = clean(data.text || data.body || data.note);
          if (section.type === 'contact') {
            if (copy) inner.append(el('p', 'site-copy', copy));
            const contactDetails = el('div', 'site-contact-details');
            if (clean(data.phone)) {
              const phone = el('a', 'site-contact-link');
              phone.href = `tel:${clean(data.phone).replace(/[^\d+]/gu, '')}`;
              phone.append(el('span', '', 'الهاتف: '));
              const phoneValue = el('bdi', 'site-contact-value', data.phone);
              phoneValue.dir = 'ltr';
              phone.append(phoneValue);
              contactDetails.append(phone);
            }
            if (clean(data.email)) {
              const email = el('a', 'site-contact-link');
              email.href = `mailto:${clean(data.email)}`;
              email.append(el('span', '', 'البريد الإلكتروني: '));
              const emailValue = el('bdi', 'site-contact-value', data.email);
              emailValue.dir = 'ltr';
              email.append(emailValue);
              contactDetails.append(email);
            }
            if (contactDetails.childElementCount) inner.append(contactDetails);
          }
          if (section.type === 'booking') {
            if (copy) inner.append(el('p', 'site-copy', copy));
            const panel = el('div', 'site-booking-panel');
            bookingForm(panel, section, catalog || {}, options || {});
            inner.append(panel);
          }
        }
        block.append(inner);
        main.append(block);
      });
    } else {
      main.append(el('section', 'site-empty-page', 'لا توجد صفحة متاحة للعرض.'));
    }
    site.append(main);
    const footer = el('footer', 'site-footer');
    if (brand.logoUrl) {
      const footerLogo = el('img', 'site-footer-logo');
      footerLogo.src = brand.logoUrl;
      footerLogo.alt = '';
      footerLogo.loading = 'lazy';
      footer.append(footerLogo);
    }
    footer.append(el('span', 'site-footer-brand', brand.name || brandName));
    if (clean(brand.tagline)) footer.append(el('span', 'site-footer-tagline', brand.tagline));
    site.append(footer);
    target.append(site);
    return site;
  }
  const categories = [
    ['الليزر', /ليزر/],
    ['الأسنان', /أسنان|اسنان|تقويم|تركيب|تبييض|ابتسامة|زراعة/],
  ];
  const categoryOf = name => (categories.find(([, pattern]) => pattern.test(name)) || ['البشرة والحقن'])[0];
  function productCard(product, storeSlug, bookingLink) {
    const card = el('article', 'site-offer');
    const category = categoryOf(product.name);
    card.dataset.category = category;
    if (product.imageUrl) {
      const photo = el('img', 'site-offer-photo');
      photo.src = product.imageUrl;
      photo.alt = product.name;
      photo.loading = 'lazy';
      card.append(photo);
    }
    card.append(el('span', 'site-offer-tag', category), el('h3', '', product.name));
    if (clean(product.description)) card.append(el('p', '', product.description));
    const bottom = el('div', 'site-offer-bottom');
    const price = el('strong', 'site-offer-price',
      new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(Number(product.priceSar)));
    price.append(el('small', '', ' ر.س'));
    const order = el('a', 'site-offer-order', 'اطلب الآن');
    order.href = `/store/?slug=${encodeURIComponent(storeSlug)}&add=${encodeURIComponent(product.id)}`;
    const book = el('a', 'site-offer-book', 'احجز موعد');
    book.href = `${bookingLink}&service=${encodeURIComponent(product.id)}`;
    const actions = el('span', 'site-offer-actions');
    actions.append(book, order);
    bottom.append(price, actions);
    card.append(bottom);
    return card;
  }
  function catalogue(data, view, bookingLink) {
    const products = data && data.store && Array.isArray(data.products) ? data.products : [];
    if (!products.length) return null;
    const block = el('section', 'site-section site-offers');
    block.id = 'clinic-offers';
    const inner = el('div', 'site-section-inner');
    inner.append(el(view === 'services' ? 'h1' : 'h2', 'site-section-title', view === 'services' ? 'كل خدماتنا' : 'خدماتنا وعروضنا'));
    const grid = el('div', 'site-offer-grid');
    const shown = view === 'services' ? products : products.slice(0, 8);
    shown.forEach(product => grid.append(productCard(product, data.store.slug, bookingLink)));
    if (view === 'services') {
      const present = [...new Set(products.map(product => categoryOf(product.name)))];
      const tools = el('div', 'site-offer-filters');
      const search = el('input', 'site-offer-search');
      search.type = 'search';
      search.placeholder = 'ابحث عن خدمة';
      search.setAttribute('aria-label', 'ابحث عن خدمة');
      let category = data.category && present.includes(data.category) ? data.category : 'الكل';
      const apply = () => [...grid.children].forEach(card => {
        card.hidden = (category !== 'الكل' && card.dataset.category !== category) ||
          !card.querySelector('h3').textContent.includes(search.value.trim());
      });
      ['الكل', ...present].forEach(label => {
        const button = el('button', label === category ? 'is-active' : '', label);
        button.type = 'button';
        button.addEventListener('click', () => {
          category = label;
          tools.querySelectorAll('button').forEach(other => other.classList.toggle('is-active', other === button));
          apply();
        });
        tools.append(button);
      });
      search.addEventListener('input', apply);
      tools.append(search);
      inner.append(tools);
      inner.append(grid);
      apply();
    } else inner.append(grid);
    block.append(inner);
    return block;
  }
  function categoryTiles(products, link) {
    const counts = new Map();
    products.forEach(product => counts.set(categoryOf(product.name), (counts.get(categoryOf(product.name)) || 0) + 1));
    const block = el('section', 'site-section site-categories');
    const inner = el('div', 'site-section-inner');
    inner.append(el('h2', 'site-section-title', 'أقسامنا'));
    const grid = el('div', 'site-category-grid');
    const icons = { 'الأسنان': '🦷', 'الليزر': '✨', 'البشرة والحقن': '🌿' };
    counts.forEach((count, name) => {
      const tile = el('a', 'site-category');
      tile.href = link('services') + '&category=' + encodeURIComponent(name);
      tile.append(el('span', 'site-category-icon', icons[name] || '•'), el('strong', '', name), el('small', '', `عدد الخدمات: ${count}`));
      grid.append(tile);
    });
    inner.append(grid);
    block.append(inner);
    return block;
  }
  function steps() {
    const block = el('section', 'site-section site-steps');
    const inner = el('div', 'site-section-inner');
    inner.append(el('h2', 'site-section-title', 'كيف تطلب خدمتك؟'));
    const list = el('ol', 'site-step-list');
    [['اختر الخدمة', 'تصفّح الخدمات والأسعار.'], ['أرسل طلبك', 'اكتب اسمك ورقم جوالك. لا يوجد دفع عبر الموقع.'], ['نتواصل معك', 'العيادة تؤكد التفاصيل والموعد.']]
      .forEach(([title, body]) => { const item = el('li'); item.append(el('strong', '', title), el('span', '', body)); list.append(item); });
    inner.append(list);
    block.append(inner);
    return block;
  }
  function contactForm(phone, view) {
    const block = el('section', 'site-section site-enquiry');
    block.id = 'clinic-enquiry';
    const inner = el('div', 'site-section-inner');
    inner.append(el(view === 'contact' ? 'h1' : 'h2', 'site-section-title', 'تواصل معنا'));
    inner.append(el('p', 'site-copy', 'اكتب سؤالك وسنتواصل معك.'));
    const digits = clean(phone).replace(/\D/g, '').replace(/^0/, '966');
    if (digits) {
      const quick = el('div', 'site-enquiry-quick');
      const whatsapp = el('a', 'site-action site-action-primary', 'واتساب العيادة');
      whatsapp.href = `https://wa.me/${digits}`;
      whatsapp.target = '_blank';
      whatsapp.rel = 'noopener';
      const call = el('a', 'site-action site-action-secondary', 'اتصل بنا');
      call.href = `tel:+${digits}`;
      quick.append(whatsapp, call);
      inner.append(quick);
    }
    const form = el('form', 'site-enquiry-form');
    form.dataset.contactForm = 'true';
    const field = (label, name, type, max) => {
      const wrap = el('label', 'site-booking-field');
      wrap.append(el('span', '', label));
      const input = el(type === 'textarea' ? 'textarea' : 'input', 'site-booking-control');
      if (type === 'textarea') input.rows = 4; else input.type = type;
      input.name = name;
      input.required = true;
      input.maxLength = max;
      wrap.append(input);
      return wrap;
    };
    const consent = el('label', 'site-booking-consent');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'consentAccepted';
    checkbox.required = true;
    consent.append(checkbox, el('span', '', 'أوافق على تواصل العيادة معي.'));
    const status = el('p', 'site-booking-status');
    status.setAttribute('role', 'status');
    const submit = el('button', 'site-booking-submit', 'إرسال');
    submit.type = 'submit';
    form.append(field('الاسم', 'fullName', 'text', 100), field('رقم الجوال', 'phone', 'tel', 24), field('رسالتك', 'message', 'textarea', 600), consent, status, submit);
    inner.append(form);
    block.append(inner);
    return block;
  }
  // A booking is a request: the clinic confirms the time, so nothing is reserved here.
  function bookingPage(products, chosen) {
    const block = el('section', 'site-section site-enquiry');
    const inner = el('div', 'site-section-inner');
    inner.append(el('h1', 'site-section-title', 'احجز موعدك'));
    inner.append(el('p', 'site-copy', 'اختر الخدمة والوقت المناسب، وتتواصل معك العيادة لتأكيد الموعد.'));
    const form = el('form', 'site-enquiry-form');
    form.dataset.contactForm = 'booking';
    const field = (label, control, name, required) => {
      const wrap = el('label', 'site-booking-field');
      control.name = name;
      control.required = required !== false;
      wrap.append(el('span', '', label), control);
      return wrap;
    };
    const choices = (values) => {
      const select = el('select', 'site-booking-control');
      values.forEach(([value, label]) => { const option = el('option', '', label); option.value = value; select.append(option); });
      return select;
    };
    const input = (type, max) => {
      const control = el('input', 'site-booking-control');
      control.type = type;
      if (max) control.maxLength = max;
      return control;
    };
    const service = choices([['', 'اختر الخدمة'], ...products.map(product => [product.name, product.name])]);
    service.value = (products.find(product => String(product.id) === chosen) || {}).name || '';
    const date = input('date');
    // Riyadh is UTC+3 all year.
    date.min = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
    const period = choices([['', 'اختر الفترة'], ['الصباح', 'الصباح'], ['بعد الظهر', 'بعد الظهر'], ['المساء', 'المساء']]);
    const notes = el('textarea', 'site-booking-control');
    notes.rows = 3;
    notes.maxLength = 300;
    const consent = el('label', 'site-booking-consent');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'consentAccepted';
    checkbox.required = true;
    consent.append(checkbox, el('span', '', 'أوافق على تواصل العيادة معي.'));
    const status = el('p', 'site-booking-status');
    status.setAttribute('role', 'status');
    const submit = el('button', 'site-booking-submit', 'إرسال طلب الحجز');
    submit.type = 'submit';
    form.append(
      ...(products.length ? [field('الخدمة', service, 'service')] : []),
      field('اليوم', date, 'date'), field('الفترة', period, 'period'),
      field('الاسم', input('text', 100), 'fullName'), field('رقم الجوال', input('tel', 24), 'phone'),
      field('ملاحظات (اختياري)', notes, 'message', false), consent, status, submit);
    inner.append(form);
    block.append(inner);
    return block;
  }
  // Turns a rendered site into home, services, booking and contact views with one sign-in button.
  function renderClinicPages(site, data) {
    if (!site) return;
    const slug = encodeURIComponent(data.slug);
    const link = view => `/clinic-sites/?slug=${slug}${view === 'home' ? '' : `&page=${view}`}`;
    const view = ['services', 'contact', 'booking'].includes(data.view) ? data.view : 'home';
    const main = site.querySelector('.site-main');
    const header = site.querySelector('.site-top');
    const nav = header.querySelector('.site-nav');
    nav.replaceChildren();
    [['home', 'الرئيسية'], ['services', 'خدماتنا'], ['booking', 'احجز موعد'], ['contact', 'تواصل معنا']].forEach(([key, label]) => {
      const item = el('a', key === view ? 'site-nav-current' : '', label);
      item.href = link(key);
      nav.append(item);
    });
    const oldCta = header.querySelector('.site-header-cta');
    if (oldCta) oldCta.remove();
    const login = el('a', 'site-header-cta', 'تسجيل الدخول');
    login.href = `/login/?clinic=${slug}`;
    header.append(login);
    const products = data.store && Array.isArray(data.products) ? data.products : [];
    const offers = catalogue(data, view, link('booking'));
    const hero = main.querySelector('.site-hero');
    if (view !== 'home') main.replaceChildren();
    else if (hero) hero.querySelectorAll('.site-action').forEach(action => action.remove());
    if (view === 'services') {
      main.append(offers || el('section', 'site-empty-page', 'لا توجد خدمات منشورة بعد.'));
      return;
    }
    if (view === 'booking') {
      main.append(bookingPage(products, data.service));
      return;
    }
    if (view === 'contact') {
      main.append(contactForm(data.phone, view));
      return;
    }
    if (hero) {
      let actions = hero.querySelector('.site-hero-actions');
      if (!actions) { actions = el('div', 'site-hero-actions'); hero.querySelector('.site-hero-copy').append(actions); }
      const book = el('a', 'site-action site-action-primary', 'احجز موعدك');
      book.href = link('booking');
      const browse = el('a', 'site-action site-action-secondary', 'تصفّح الخدمات والأسعار');
      browse.href = link('services');
      const ask = el('a', 'site-action site-action-secondary', 'تواصل معنا');
      ask.href = link('contact');
      actions.append(book, browse, ask);
    }
    // The plain contact block is replaced by the enquiry form below.
    main.querySelectorAll('.site-contact').forEach(block => block.remove());
    if (offers) {
      const all = el('a', 'site-action site-action-primary site-offers-all', `عرض كل الخدمات (${products.length})`);
      all.href = link('services');
      offers.querySelector('.site-section-inner').append(all);
      const after = hero ? hero.nextSibling : main.firstChild;
      [categoryTiles(products, link), offers, steps()].forEach(block => main.insertBefore(block, after));
    }
    main.append(contactForm(data.phone, view));
  }
  root.ThanarahClinicRenderer = { render, renderClinicPages, labels };
})(window);
