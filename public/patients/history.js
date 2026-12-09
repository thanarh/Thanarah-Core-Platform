(function attachPatientHistoryView(root) {
  'use strict';

  function render(input, escapeHtml) {
    const escape = typeof escapeHtml === 'function'
      ? escapeHtml
      : (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const visits = renderHistory(input, escape);
    const orders = renderClinicalOrders(input, escape);
    return `${visits}${orders}`;
  }

  function renderHistory(input, escapeHtml) {
    const escape = typeof escapeHtml === 'function'
      ? escapeHtml
      : (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const history = input && input.history;
    const items = history && Array.isArray(history.items) ? history.items : [];
    const heading = `<div class="profile-history-heading"><div><span class="eyebrow">السجل السريري</span><h2>الزيارات والتوثيق</h2><p>يعرض هذا القسم ما سجّله الفريق في الزيارات ضمن صلاحيات حسابك.</p></div><span class="profile-history-timezone">أوقات الزيارات حسب توقيت الجهاز</span></div>`;
    if (!input || input.authorized !== true) {
      return `<section class="patient-history-panel panel" aria-label="السجل السريري">${heading}<div class="profile-history-notice">لا تتوفر صلاحية قراءة السجل السريري لهذا الحساب. بيانات المريض الأساسية لا تتضمن هذه المعلومات.</div></section>`;
    }
    let body = '';
    if (input.loading) {
      body = `<div class="profile-history-loading" aria-label="جارٍ تحميل الزيارات">${[1, 2].map(() => '<div class="clinic-agenda-skeleton"></div>').join('')}</div>`;
    } else if (input.error) {
      body = `<div class="profile-history-error" role="alert"><span>${escape(input.error)}</span><button class="btn btn-secondary btn-small" type="button" data-action="retry-history">إعادة المحاولة</button></div>`;
    } else if (!history || !items.length) {
      body = '<div class="profile-history-empty">لا توجد زيارات سريرية مسجلة لهذا المريض ضمن النطاق المصرح به.</div>';
    } else {
      const statusLabels = { DRAFT: 'مسودة', COMPLETED: 'مكتملة', CANCELLED: 'ملغاة' };
      const entries = items.map((encounter) => {
        const clinical = encounter && encounter.clinical && typeof encounter.clinical === 'object'
          ? encounter.clinical
          : {};
        const notes = [
          ['سبب الزيارة', clinical.reason],
          ['الشكوى الرئيسية', clinical.chiefComplaint],
          ['التقييم', clinical.assessment],
          ['الخطة', clinical.plan],
        ].filter(([, value]) => typeof value === 'string' && value.trim());
        const diagnoses = Array.isArray(encounter.diagnoses)
          ? encounter.diagnoses.filter((item) => item && typeof item.description === 'string' && item.description.trim())
          : [];
        const services = Array.isArray(encounter.serviceRecords)
          ? encounter.serviceRecords.filter((item) => item && typeof item.serviceName === 'string' && item.serviceName.trim())
          : [];
        const content = [
          ...notes.map(([label, value]) => `<div class="profile-clinical-field"><small>${escape(label)}</small><p class="profile-clinical-text">${escape(value)}</p></div>`),
          diagnoses.length
            ? `<div class="profile-clinical-field"><small>التشخيصات</small><p class="profile-clinical-text">${diagnoses.map((item) => escape(item.description)).join('، ')}</p></div>`
            : '',
          services.length
            ? `<div class="profile-clinical-field"><small>الخدمات المسجلة</small><p class="profile-clinical-text">${services.map((item) => escape(item.serviceName)).join('، ')}</p></div>`
            : '',
        ].filter(Boolean).join('');
        const status = statusLabels[encounter.status] || 'غير محددة';
        return `<article class="profile-history-entry">
          <div class="profile-history-entry-head"><strong class="profile-history-date">${escape(input.formatDate ? input.formatDate(encounter.encounterAt) : encounter.encounterAt || '—')}</strong><span class="profile-history-status">${escape(status)}</span></div>
          ${content ? `<div class="profile-clinical-grid">${content}</div>` : '<p class="profile-history-empty-note">لا توجد ملاحظات سريرية مسجلة في هذه الزيارة.</p>'}
        </article>`;
      }).join('');
      const total = Number.isFinite(Number(history.total)) ? Number(history.total) : items.length;
      body = `<div class="profile-history-list">${entries}</div>
        <div class="profile-history-footer"><span>إجمالي الزيارات: ${escape(input.formatNumber ? input.formatNumber(total) : total)}</span>
        ${history.hasNext ? `<button class="btn btn-secondary btn-small" type="button" data-action="more-history" ${input.loading ? 'disabled' : ''}>تحميل زيارات أقدم</button>` : ''}</div>`;
    }
    return `<section class="patient-history-panel panel" aria-label="السجل السريري">${heading}${body}</section>`;
  }

  function renderClinicalOrders(input, escape) {
    if (!input || input.ordersAuthorized !== true) return '';
    const orders = input.orders || {};
    const titles = {
      prescriptions: 'الوصفات الطبية',
      laboratory: 'طلبات المختبر',
      imaging: 'طلبات الأشعة',
    };
    const statusLabels = {
      DRAFT: 'مسودة',
      SIGNED: 'معتمدة',
      DISPENSED: 'تم الصرف',
      ORDERED: 'مطلوب',
      RESULTED: 'اكتملت النتائج',
      REPORTED: 'اكتمل التقرير',
      CANCELLED: 'ملغاة',
    };
    const modalityLabels = {
      XRAY: 'أشعة سينية',
      CT: 'تصوير مقطعي',
      MRI: 'تصوير بالرنين المغناطيسي',
      ULTRASOUND: 'موجات فوق صوتية',
      MAMMOGRAPHY: 'تصوير الثدي',
      FLUOROSCOPY: 'تنظير تألقي',
      OTHER: 'أخرى',
    };
    const priorityLabels = { ROUTINE: 'اعتيادي', URGENT: 'عاجل' };
    const orderDate = (item) => escape(
      input.formatDate ? input.formatDate(item.createdAt) : item.createdAt || '—',
    );
    const labResultContent = (page, item) => {
      if (page.resultsAuthorized !== true) {
        return item.status === 'RESULTED'
          ? '<p class="profile-history-notice">لا تتوفر صلاحية قراءة نتائج المختبر لهذا الحساب.</p>'
          : '';
      }
      const result = item.labResult;
      if (!result || !Array.isArray(result.results) || !result.results.length) return '';
      const rows = result.results.map((row) => {
        const value = [row.value, row.unit].filter(Boolean).map(escape).join(' ');
        const reference = row.referenceRange
          ? `<small class="profile-result-reference">المدى المرجعي: ${escape(row.referenceRange)}</small>`
          : '';
        return `<div class="profile-clinical-field"><small>${escape(row.testName || 'الفحص')}</small><p class="profile-clinical-text">${value || '—'}</p>${reference}</div>`;
      }).join('');
      const recordedAt = result.recordedAt
        ? `<p class="profile-result-date">سجلت النتائج: ${escape(input.formatDate ? input.formatDate(result.recordedAt) : result.recordedAt)}</p>`
        : '';
      return `<div class="profile-clinical-field profile-clinical-field-wide"><small>نتائج المختبر</small><div class="profile-clinical-grid">${rows}</div>${recordedAt}</div>`;
    };
    const imagingReportContent = (page, item) => {
      if (page.reportsAuthorized !== true) {
        return item.status === 'REPORTED'
          ? '<p class="profile-history-notice">لا تتوفر صلاحية قراءة تقرير التصوير لهذا الحساب.</p>'
          : '';
      }
      if (!item.imagingReport) return '';
      const fields = [
        ['النتائج', item.imagingReport.findings],
        ['الانطباع', item.imagingReport.impression],
      ].filter(([, value]) => typeof value === 'string' && value.trim())
        .map(([label, value]) =>
          `<div class="profile-clinical-field"><small>${escape(label)}</small><p class="profile-clinical-text">${escape(value)}</p></div>`,
        ).join('');
      const reportedAt = item.imagingReport.reportedAt
        ? `<p class="profile-result-date">تاريخ التقرير: ${escape(input.formatDate ? input.formatDate(item.imagingReport.reportedAt) : item.imagingReport.reportedAt)}</p>`
        : '';
      return `${fields}${reportedAt}`;
    };
    const clinicalContent = (key, item, page) => {
      if (key === 'prescriptions') {
        const medication = item.medication || {};
        return [
          ['الدواء', medication.medicationName],
          ['التركيز', medication.strength],
          ['الجرعة', medication.dose],
          ['طريقة الاستخدام', medication.route],
          ['التكرار', medication.frequency],
          ['المدة بالأيام', medication.durationDays],
          ['الكمية', medication.quantity],
          ['عدد مرات إعادة الصرف', medication.refills],
          ['تعليمات', medication.instructions],
        ].filter(([, value]) => value !== null && value !== undefined && value !== '')
          .map(([label, value]) =>
            `<div class="profile-clinical-field"><small>${escape(label)}</small><p class="profile-clinical-text">${escape(value)}</p></div>`,
          ).join('');
      }
      if (key === 'laboratory') {
        const tests = Array.isArray(item.tests) ? item.tests : [];
        const testNames = tests.map((test) => {
          const specimen = test && test.specimen ? ` (${escape(test.specimen)})` : '';
          return `${escape(test && test.name || '—')}${specimen}`;
        });
        return `<div class="profile-clinical-field"><small>الفحوصات</small><p class="profile-clinical-text">${testNames.length ? testNames.join('، ') : '—'}</p></div><div class="profile-clinical-field"><small>الأولوية</small><p class="profile-clinical-text">${escape(priorityLabels[item.priority] || '—')}</p></div>${labResultContent(page, item)}`;
      }
      return `${[
        ['نوع التصوير', modalityLabels[item.modality] || item.modality],
        ['منطقة التصوير', item.bodyRegion],
        ['الأولوية', priorityLabels[item.priority]],
      ].filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) =>
          `<div class="profile-clinical-field"><small>${escape(label)}</small><p class="profile-clinical-text">${escape(value)}</p></div>`,
        ).join('')}${imagingReportContent(page, item)}`;
    };
    const renderPage = (key) => {
      const page = orders[key];
      if (!page || page.authorized !== true) {
        return `<section class="profile-order-type"><h3>${titles[key]}</h3><p class="profile-history-notice">لا تتوفر صلاحية قراءة هذا النوع من الطلبات.</p></section>`;
      }
      const items = Array.isArray(page.items) ? page.items : [];
      if (!items.length) {
        return `<section class="profile-order-type"><h3>${titles[key]}</h3><p class="profile-history-empty">لا توجد ${key === 'prescriptions' ? 'وصفات' : key === 'laboratory' ? 'طلبات مختبر' : 'طلبات أشعة'} مسجلة ضمن النطاق المصرح به.</p></section>`;
      }
      return `<section class="profile-order-type"><h3>${titles[key]} <span>(${escape(page.total ?? items.length)})</span></h3><div class="profile-history-list">${items.map((item) => {
        const status = statusLabels[item.status] || 'غير محددة';
        const visitRef = item.encounterId
          ? `<small class="profile-order-visit">مرجع الزيارة: <bdi dir="ltr">${escape(item.encounterId)}</bdi></small>`
          : '';
        return `<article class="profile-history-entry"><div class="profile-history-entry-head"><strong class="profile-history-date">${orderDate(item)}</strong><span class="profile-history-status">${escape(status)}</span></div>${visitRef}<div class="profile-clinical-grid">${clinicalContent(key, item, page)}</div></article>`;
      }).join('')}</div></section>`;
    };

    let body;
    if (input.ordersLoading && !input.orders) {
      body = `<div class="profile-history-loading" aria-label="جارٍ تحميل الوصفات وطلبات الفحوصات">${[1, 2].map(() => '<div class="clinic-agenda-skeleton"></div>').join('')}</div>`;
    } else if (input.ordersError) {
      body = `<div class="profile-history-error" role="alert"><span>${escape(input.ordersError)}</span><button class="btn btn-secondary btn-small" type="button" data-action="retry-clinical-orders">إعادة المحاولة</button></div>`;
    } else {
      const more = Object.values(orders).some((page) => page && page.hasNext);
      body = `${['prescriptions', 'laboratory', 'imaging'].map(renderPage).join('')}${more ? `<div class="profile-history-footer"><button class="btn btn-secondary btn-small" type="button" data-action="more-clinical-orders" ${input.ordersLoading ? 'disabled' : ''}>تحميل طلبات أقدم</button></div>` : ''}`;
    }
    return `<section class="patient-history-panel panel" aria-label="الوصفات وطلبات الفحوصات"><div class="profile-history-heading"><div><span class="eyebrow">أوامر المريض</span><h2>الوصفات والفحوصات</h2><p>تُعرض الحالات والتفاصيل المسموح بها فقط ضمن نطاق الزيارة والمنشأة.</p></div></div>${body}</section>`;
  }

  root.ThanarahPatientHistory = Object.freeze({ render });
})(typeof window === 'undefined' ? globalThis : window);
