(function attachPatientHistoryView(root) {
  'use strict';

  function render(input, escapeHtml) {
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

  root.ThanarahPatientHistory = Object.freeze({ render });
})(typeof window === 'undefined' ? globalThis : window);
