(function attachPlatformCustomerCatalog(root) {
  'use strict';

  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/gu,
      (character) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[character],
    );

  const defaultPackageCodes = ['Lite', 'Pro', 'Infinity'];
  const packageDefaults = {
    Lite: { code: 'Lite', description: '', features: [], planId: null, priceMinor: '19900', published: true },
    Pro: { code: 'Pro', description: '', features: [], planId: null, priceMinor: '35900', published: true },
    Infinity: {
      code: 'Infinity',
      description: 'الباقة الأعلى ضمن باقات ثنارة، بسعر شهري 538.50 ر.س قبل الضريبة.',
      features: [],
      planId: null,
      priceMinor: '53850',
      published: true,
    },
  };

  function normalizePackages(packages) {
    const byCode = new Map(
      (Array.isArray(packages) ? packages : []).map((item) => [item.code, item]),
    );
    const legacy = byCode.get('Customize');
    if (legacy) {
      const current = byCode.get('Infinity') || legacy;
      const description =
        String(current.description || '').includes('مسودة تجريبية')
          ? packageDefaults.Infinity.description
          : current.description;
      byCode.set('Infinity', {
        ...current,
        code: 'Infinity',
        description,
        priceMinor: '53850',
      });
      byCode.delete('Customize');
    }
    if (byCode.has('Lite') && byCode.has('Pro') && !byCode.has('Infinity')) {
      byCode.set('Infinity', { ...packageDefaults.Infinity });
    }
    if (byCode.size === 0) {
      return defaultPackageCodes.map((code) => ({ ...packageDefaults[code] }));
    }
    return [...byCode.values()];
  }

  function serviceEditor(service = {}, disabled = false) {
    const lock = disabled ? 'disabled' : '';
    return `<article class="platform-card platform-catalog-row" data-catalog-service>
      <div class="form-grid">
        <label class="field"><span>مفتاح الخدمة</span><input data-field="key" maxlength="40" value="${esc(service.key)}" required ${lock}></label>
        <label class="field"><span>اسم الخدمة</span><input data-field="title" maxlength="191" value="${esc(service.title)}" required ${lock}></label>
        <label class="field span2"><span>وصف الخدمة</span><textarea data-field="description" maxlength="3000" required ${lock}>${esc(service.description)}</textarea></label>
        <label class="check"><input data-field="published" type="checkbox" ${service.published ? 'checked' : ''} ${lock}> منشورة للعملاء</label>
        <button class="btn btn-quiet" type="button" data-action="catalog-remove-row" ${lock}>إزالة الخدمة</button>
      </div>
    </article>`;
  }

  function packageEditor(item, disabled) {
    const lock = disabled ? 'disabled' : '';
    return `<article class="platform-card platform-catalog-row" data-catalog-package="${esc(item.code)}">
      <div class="platform-card-head">
        <div><h3>${esc(item.code)}</h3><p class="platform-muted">معرّف خطة الاشتراك يظل تحت إدارة مكتب الخدمة.</p></div>
        <label class="check"><input data-field="published" type="checkbox" ${item.published ? 'checked' : ''} ${lock}> منشورة</label>
      </div>
      <div class="form-grid">
        <label class="field span2"><span>وصف الباقة</span><textarea data-field="description" maxlength="1000" required ${lock}>${esc(item.description)}</textarea></label>
        <label class="field span2"><span>المزايا، ميزة واحدة في السطر</span><textarea data-field="features" maxlength="3000" ${lock}>${esc((item.features || []).join('\n'))}</textarea></label>
        <label class="field"><span>السعر بالهللات</span><input data-field="priceMinor" type="number" min="0" step="1" value="${esc(item.priceMinor)}" ${lock}></label>
      </div>
    </article>`;
  }

  function documentEditor(document = {}, disabled = false) {
    const lock = disabled ? 'disabled' : '';
    return `<article class="platform-card platform-catalog-row" data-catalog-document>
      <div class="form-grid">
        <label class="field"><span>مفتاح المستند</span><input data-field="key" maxlength="40" value="${esc(document.key)}" required ${lock}></label>
        <label class="field"><span>اسم المستند للعميل</span><input data-field="label" maxlength="191" value="${esc(document.label)}" required ${lock}></label>
        <label class="check"><input data-field="required" type="checkbox" ${document.required ? 'checked' : ''} ${lock}> مطلوب</label>
        <button class="btn btn-quiet" type="button" data-action="catalog-remove-row" ${lock}>إزالة المستند</button>
      </div>
    </article>`;
  }

  function render(record, options = {}) {
    if (options.loading) {
      return `<section id="customer-catalog" class="platform-card"><h2>استقبال طلبات العيادات</h2><p role="status">جارٍ تحميل إعدادات الكتالوج…</p></section>`;
    }
    if (!record) {
      return `<section id="customer-catalog" class="platform-card"><div class="platform-card-head"><div><h2>استقبال طلبات العيادات</h2><p class="platform-muted">إعداد الكتالوج العام وشروط الطلب.</p></div><button class="btn btn-secondary" type="button" data-action="catalog-refresh">إعادة المحاولة</button></div>${options.error ? `<p class="platform-alert error" role="alert">${esc(options.error)}</p>` : ''}</section>`;
    }

    const operation = options.operation || null;
    const draft = operation?.data || record.draft;
    const packages = normalizePackages(draft.packages);
    const locked = Boolean(operation);
    const saving = Boolean(options.saving);
    const lock = locked ? 'disabled' : '';
    const liveStatus = record.live
      ? record.live.ordersOpen
        ? 'استقبال الطلبات مفتوح في النسخة المنشورة.'
        : 'استقبال الطلبات مغلق في النسخة المنشورة.'
      : draft.ordersOpen
        ? 'الطلبات الأولية مفتوحة؛ يلزم نشر الكتالوج لاعتماد الشروط والتفعيل.'
        : 'لا توجد نسخة منشورة واستقبال الطلبات الأولية مغلق.';
    const action = operation?.action || 'save';
    const primaryLabel = saving
      ? 'جارٍ الحفظ…'
      : operation
        ? 'إعادة المحاولة بالبيانات نفسها'
        : 'حفظ المسودة';

    return `<section id="customer-catalog" class="platform-card platform-catalog-section">
      <div class="platform-card-head">
        <div><h2>استقبال طلبات العيادات</h2><p class="platform-muted">إدارة الشروط والباقات والوثائق من لوحة المنصة.</p></div>
        <span class="platform-status">${record.live ? `المنشور ${esc(record.liveVersion)}` : 'لا يوجد منشور'}</span>
      </div>
      <p class="platform-catalog-status" role="status">${esc(liveStatus)}</p>
      ${options.error ? `<p class="platform-alert error" role="alert">${esc(options.error)}</p>` : ''}
      ${options.success ? `<p class="platform-success" role="status">${esc(options.success)}</p>` : ''}
      <form class="platform-form" data-form="platform-catalog">
        <div class="form-grid">
          <label class="check"><input name="registrationOpen" type="checkbox" ${draft.registrationOpen ? 'checked' : ''} ${lock}> السماح بإنشاء حسابات العملاء</label>
          <label class="check"><input name="ordersOpen" type="checkbox" ${draft.ordersOpen ? 'checked' : ''} ${lock}> السماح باستقبال طلبات جديدة</label>
          <div class="field span2"><label for="catalog-terms-text">شروط تقديم الطلب</label><textarea id="catalog-terms-text" name="termsText" maxlength="10000" required ${lock}>${esc(draft.termsText)}</textarea><button class="btn btn-secondary" type="button" data-action="catalog-insert-terms-draft" ${lock}>إدراج مسودة للمراجعة غير المنشورة</button><small class="platform-muted">المسودة تحتوي حقولًا غير محسومة وتُمنع من النشر حتى استكمالها ومراجعتها مستقلًا.</small></div>
        </div>
        <section class="platform-catalog-group">
          <div class="platform-card-head"><div><h3>الخدمات المنشورة</h3><p class="platform-muted">استبدل أي نص تجريبي بمحتوى صحيح قبل النشر.</p></div><button class="btn btn-secondary" type="button" data-action="catalog-add-service" ${lock}>إضافة خدمة</button></div>
          <div id="platform-catalog-services">${(draft.services || []).map((service) => serviceEditor(service, locked)).join('') || '<p class="platform-empty">لا توجد خدمات مضافة.</p>'}</div>
        </section>
        <section class="platform-catalog-group">
          <div class="platform-card-head"><div><h3>الباقات</h3><p class="platform-muted">الأسعار والخصائص المعروضة للعملاء تُراجع قبل النشر.</p></div></div>
          <div class="platform-catalog-packages">${packages.map((item) => packageEditor(item, locked)).join('')}</div>
        </section>
        <section class="platform-catalog-group">
          <div class="platform-card-head"><div><h3>الوثائق المطلوبة</h3><p class="platform-muted">حدد ما يرفعه صاحب العيادة مع الطلب.</p></div><button class="btn btn-secondary" type="button" data-action="catalog-add-document" ${lock}>إضافة وثيقة</button></div>
          <div id="platform-catalog-documents">${(draft.documents || []).map((item) => documentEditor(item, locked)).join('') || '<p class="platform-empty">لا توجد وثائق محددة.</p>'}</div>
        </section>
        <div class="platform-catalog-actions">
          <button class="btn btn-primary" type="submit" data-catalog-action="${action}" ${saving ? 'disabled' : ''}>${primaryLabel}</button>
          ${!operation ? '<button class="btn btn-secondary" type="submit" data-catalog-action="publish" ' + (saving ? 'disabled' : '') + '>نشر بعد المراجعة المستقلة</button>' : ''}
          <button class="btn btn-secondary" type="button" data-action="catalog-refresh" ${saving ? 'disabled' : ''}>تحديث البيانات</button>
        </div>
        <p class="platform-muted">النشر يتطلب مراجعًا مختلفًا عن محرر المسودة. تبقى بيانات البائع وربط الباقات بخطط الاشتراك ضمن إدارة مكتب الخدمة المالية.</p>
      </form>
    </section>`;
  }

  function readForm(form, record) {
    const value = (selector) => form.querySelector(selector);
    const services = [...form.querySelectorAll('[data-catalog-service]')].map((row) => ({
      key: row.querySelector('[data-field="key"]').value.trim(),
      title: row.querySelector('[data-field="title"]').value.trim(),
      description: row.querySelector('[data-field="description"]').value.trim(),
      published: row.querySelector('[data-field="published"]').checked,
    }));
    const documents = [...form.querySelectorAll('[data-catalog-document]')].map((row) => ({
      key: row.querySelector('[data-field="key"]').value.trim(),
      label: row.querySelector('[data-field="label"]').value.trim(),
      required: row.querySelector('[data-field="required"]').checked,
    }));
    const packages = normalizePackages(record.draft.packages).map((current) => {
      const row = form.querySelector(`[data-catalog-package="${current.code}"]`);
      return {
        ...current,
        description: row.querySelector('[data-field="description"]').value.trim(),
        features: row
          .querySelector('[data-field="features"]')
          .value.split('\n')
          .map((feature) => feature.trim())
          .filter(Boolean),
        priceMinor: row.querySelector('[data-field="priceMinor"]').value.trim() || null,
        published: row.querySelector('[data-field="published"]').checked,
      };
    });
    return {
      registrationOpen: value('[name="registrationOpen"]').checked,
      ordersOpen: value('[name="ordersOpen"]').checked,
      termsText: value('[name="termsText"]').value,
      services,
      packages,
      documents,
      seller: record.draft.seller,
    };
  }

  root.PlatformCustomerCatalog = { render, readForm, serviceEditor, documentEditor, normalizePackages };
})(window);
