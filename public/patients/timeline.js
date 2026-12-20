(function attachPatientTimelineView(root) {
  'use strict';

  const TYPE_LABELS = {
    visit: 'زيارة سريرية',
    prescriptions: 'وصفة طبية',
    laboratory: 'طلب مختبر',
    imaging: 'طلب تصوير',
    insurance: 'طلب تأمين',
    treatmentPlans: 'خطة علاج ومتابعة',
  };
  const STATUS_LABELS = {
    DRAFT: 'مسودة',
    COMPLETED: 'مكتملة',
    CANCELLED: 'ملغاة',
    SIGNED: 'معتمدة',
    DISPENSED: 'تم الصرف',
    ORDERED: 'مطلوب',
    RESULTED: 'اكتملت النتائج',
    REPORTED: 'اكتمل التقرير',
    SUBMITTED: 'مُرسَل للمراجعة',
    APPROVED: 'موافق عليه',
    DENIED: 'مرفوض',
    ACTIVE: 'قيد المتابعة',
    PLANNED: 'مخططة',
    IN_PROGRESS: 'قيد التنفيذ',
    DECLINED: 'مرفوضة',
    PENDING: 'بانتظار الاعتماد',
  };
  const MODALITY_LABELS = {
    XRAY: 'أشعة سينية',
    CT: 'تصوير مقطعي',
    MRI: 'تصوير بالرنين المغناطيسي',
    ULTRASOUND: 'موجات فوق صوتية',
    MAMMOGRAPHY: 'تصوير الثدي',
    FLUOROSCOPY: 'تنظير تألقي',
    OTHER: 'أخرى',
  };
  const PRIORITY_LABELS = { ROUTINE: 'اعتيادي', URGENT: 'عاجل' };
  const ORDER_TYPES = ['prescriptions', 'laboratory', 'imaging', 'insurance'];

  function render(input, escapeHtml) {
    const escape = typeof escapeHtml === 'function'
      ? escapeHtml
      : (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const safeInput = input || {};
    const history = safeInput.history || {};
    const orders = safeInput.orders || {};
    const historyReady = safeInput.authorized !== true || !!safeInput.history;
    const ordersReady = safeInput.ordersAuthorized !== true || !!safeInput.orders;
    const plansReady = safeInput.plansAuthorized !== true || !!safeInput.treatmentPlans;
    const timelineReady = historyReady && ordersReady && plansReady;
    const events = [];

    if (timelineReady && safeInput.authorized === true && Array.isArray(history.items)) {
      history.items.forEach((item) => events.push({
        type: 'visit',
        timestamp: item && item.encounterAt,
        id: item && item.id,
        item,
      }));
    }
    if (timelineReady && safeInput.ordersAuthorized === true) {
      ORDER_TYPES.forEach((type) => {
        const page = orders[type];
        if (!page || page.authorized !== true || !Array.isArray(page.items)) return;
        page.items.forEach((item) => events.push({
          type,
          timestamp: item && item.createdAt,
          id: item && item.id,
          item,
          page,
        }));
      });
    }
    if (
      timelineReady &&
      safeInput.plansAuthorized === true &&
      safeInput.treatmentPlans?.authorized === true &&
      Array.isArray(safeInput.treatmentPlans.items)
    ) {
      safeInput.treatmentPlans.items.forEach((item) => events.push({
        type: 'treatmentPlans',
        timestamp: item && item.createdAt,
        id: item && item.id,
        item,
      }));
    }

    events.sort((left, right) => {
      const timeDifference = toTimestamp(right.timestamp) - toTimestamp(left.timestamp);
      if (timeDifference) return timeDifference;
      const typeDifference = left.type.localeCompare(right.type);
      if (typeDifference) return typeDifference;
      return String(left.id || '').localeCompare(String(right.id || ''));
    });
    const limit = Math.max(1, Number(safeInput.timelineLimit) || 10);
    const hasHistoryNext =
      safeInput.authorized === true && history.hasNext === true;
    const hasOrdersNext =
      safeInput.ordersAuthorized === true &&
      ORDER_TYPES.some((type) => orders[type] && orders[type].hasNext === true);
    const allSourcesExhausted = timelineReady && !hasHistoryNext && !hasOrdersNext;
    const visibleEvents = events.slice(0, allSourcesExhausted ? events.length : limit);
    const loading =
      safeInput.loading === true ||
      safeInput.ordersLoading === true ||
      safeInput.plansLoading === true;
    const canLoadMore =
      (hasHistoryNext || hasOrdersNext) &&
      !loading &&
      !safeInput.error &&
      !safeInput.ordersError;

    const notices = [];
    if (safeInput.authorized !== true) {
      notices.push('<div class="profile-history-notice">لا تتوفر صلاحية قراءة السجل السريري لهذا الحساب.</div>');
    }
    if (safeInput.ordersAuthorized === true) {
      ORDER_TYPES.forEach((type) => {
        const page = orders[type];
        if (page && page.authorized !== true) {
          notices.push(`<div class="profile-history-notice">لا تتوفر صلاحية قراءة ${escape(TYPE_LABELS[type])}.</div>`);
        }
      });
    }
    if (safeInput.error) {
      notices.push(`<div class="profile-history-error" role="alert"><span>${escape(safeInput.error)}</span>${safeInput.timelineRetryPending === true ? '' : '<button class="btn btn-secondary btn-small" type="button" data-action="retry-history">إعادة المحاولة</button>'}</div>`);
    }
    if (safeInput.ordersError) {
      notices.push(`<div class="profile-history-error" role="alert"><span>${escape(safeInput.ordersError)}</span>${safeInput.timelineRetryPending === true ? '' : '<button class="btn btn-secondary btn-small" type="button" data-action="retry-clinical-orders">إعادة المحاولة</button>'}</div>`);
    }
    if (safeInput.plansError) {
      notices.push(`<div class="profile-history-error" role="alert"><span>${escape(safeInput.plansError)}</span><button class="btn btn-secondary btn-small" type="button" data-action="retry-treatment-plans">إعادة المحاولة</button></div>`);
    }
    if (
      safeInput.plansAuthorized === true &&
      safeInput.treatmentPlans &&
      safeInput.treatmentPlans.authorized !== true
    ) {
      notices.push('<div class="profile-history-notice">لا تتوفر صلاحية قراءة خطط العلاج لهذا الحساب.</div>');
    }

    const entries = visibleEvents.map((event) => renderEvent(event, safeInput, escape)).join('');
    let body = notices.join('');
    if (loading && (!historyReady || !ordersReady)) {
      body += `<div class="profile-history-loading" aria-label="جارٍ تحميل السجل السريري">${[1, 2].map(() => '<div class="clinic-agenda-skeleton"></div>').join('')}</div>`;
    }
    if (entries) {
      body += `<ol class="patient-history-timeline" aria-label="السجل مرتب من الأحدث إلى الأقدم">${entries}</ol>`;
    } else if (!loading && timelineReady && !safeInput.error && !safeInput.ordersError) {
      body += '<div class="profile-history-empty">لا توجد سجلات سريرية ظاهرة ضمن الصلاحيات الحالية.</div>';
    }
    if (canLoadMore) {
      body += `<div class="profile-history-footer"><span>السجلات مرتبة من الأحدث إلى الأقدم</span><button class="btn btn-secondary btn-small" type="button" data-action="more-patient-timeline">تحميل سجلات أقدم</button></div>`;
    } else if (safeInput.timelineRetryPending === true) {
      body += `<div class="profile-history-footer"><span>تعذّر تحميل الصفحة التالية كاملة.</span><button class="btn btn-secondary btn-small" type="button" data-action="retry-patient-timeline">إعادة تحميل السجلات الأقدم</button></div>`;
    } else if (loading && events.length) {
      body += '<div class="profile-history-footer"><span>جارٍ تحديث السجل…</span></div>';
    }

    return `<section class="patient-history-panel panel" aria-label="السجل السريري">${header()}${body}</section>`;
  }

  function header() {
    return `<div class="profile-history-heading"><div><span class="eyebrow">السجل السريري</span><h2>الخط الزمني للمريض</h2><p>الزيارات والوصفات وطلبات الفحوصات والتأمين مرتبة حسب تاريخها، مع احترام صلاحيات كل نوع.</p><small>الأوقات المعروضة حسب توقيت الجهاز.</small></div></div>`;
  }

  function renderEvent(event, input, escape) {
    const item = event.item || {};
    const typeLabel = TYPE_LABELS[event.type];
    const status = STATUS_LABELS[item.status] || 'غير محددة';
    const date = escape(
      input.formatDate ? input.formatDate(event.timestamp) : event.timestamp || '—',
    );
    const content = event.type === 'visit'
      ? renderVisit(item, escape)
      : event.type === 'treatmentPlans'
        ? renderTreatmentPlan(item, escape)
      : renderOrder(event.type, item, event.page || {}, input, escape);
    const visitRef = event.type !== 'visit' && item.encounterId
      ? `<small class="profile-order-visit">مرجع الزيارة: <bdi dir="ltr">${escape(item.encounterId)}</bdi></small>`
      : '';
    return `<li class="patient-history-timeline-item"><article><div class="patient-timeline-head"><div><span class="patient-timeline-kind">${escape(typeLabel)}</span><strong class="profile-history-date">${date}</strong></div><span class="profile-history-status">${escape(status)}</span></div>${visitRef}<div class="profile-clinical-grid">${content}</div></article></li>`;
  }

  function renderTreatmentPlan(plan, escape) {
    const phases = Array.isArray(plan.phases) ? plan.phases : [];
    const stageText = phases.map((phase) => [
      phase.serviceName || 'خدمة',
      STATUS_LABELS[phase.status] || phase.status || '—',
      phase.plannedFor ? `التاريخ ${phase.plannedFor}` : '',
      phase.followUpAt ? `المتابعة ${phase.followUpAt}` : '',
    ].filter(Boolean).join(' · ')).join('؛ ');
    const fields = [
      renderField('عنوان الخطة', plan.title || '—', escape),
      renderField('المراحل والمتابعة', stageText || '—', escape),
    ];
    if (plan.notes) fields.push(renderField('ملاحظات الخطة', plan.notes, escape));
    return fields.join('');
  }

  function renderVisit(encounter, escape) {
    const clinical = encounter.clinical && typeof encounter.clinical === 'object'
      ? encounter.clinical
      : {};
    const fields = [
      ['سبب الزيارة', clinical.reason],
      ['الشكوى الرئيسية', clinical.chiefComplaint],
      ['التقييم', clinical.assessment],
      ['الخطة', clinical.plan],
    ].filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([label, value]) => renderField(label, value, escape));
    const diagnoses = Array.isArray(encounter.diagnoses)
      ? encounter.diagnoses.filter((item) => item && typeof item.description === 'string' && item.description.trim())
      : [];
    const services = Array.isArray(encounter.serviceRecords)
      ? encounter.serviceRecords.filter((item) => item && typeof item.serviceName === 'string' && item.serviceName.trim())
      : [];
    if (diagnoses.length) {
      fields.push(renderField('التشخيصات', diagnoses.map((item) => item.description).join('، '), escape));
    }
    if (services.length) {
      fields.push(renderField('الخدمات المسجلة', services.map((item) => item.serviceName).join('، '), escape));
    }
    return fields.length
      ? fields.join('')
      : '<p class="profile-history-empty-note">لا توجد ملاحظات سريرية مسجلة في هذه الزيارة.</p>';
  }

  function renderOrder(type, item, page, input, escape) {
    if (type === 'prescriptions') {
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
        .map(([label, value]) => renderField(label, value, escape))
        .join('');
    }
    if (type === 'laboratory') {
      const tests = Array.isArray(item.tests) ? item.tests : [];
      const testNames = tests.map((test) => {
        const specimen = test && test.specimen ? ` (${escape(test.specimen)})` : '';
        return `${escape(test && test.name || '—')}${specimen}`;
      });
      return [
        renderField('الفحوصات', testNames.length ? testNames.join('، ') : '—', escape),
        renderField('الأولوية', PRIORITY_LABELS[item.priority] || '—', escape),
        renderLabResult(page, item, input, escape),
      ].join('');
    }
    if (type === 'imaging') {
      return [
        renderField('نوع التصوير', MODALITY_LABELS[item.modality] || item.modality || '—', escape),
        renderField('منطقة التصوير', item.bodyRegion || '—', escape),
        renderField('الأولوية', PRIORITY_LABELS[item.priority] || '—', escape),
        renderImagingReport(page, item, input, escape),
      ].join('');
    }
    const fields = [
      renderField('جهة التأمين', item.payerName || '—', escape),
      renderField('الخدمة المطلوبة', item.serviceDescription || '—', escape),
    ];
    if (item.submittedAt) {
      fields.push(
        renderField(
          'تاريخ الإرسال',
          input.formatDate ? input.formatDate(item.submittedAt) : item.submittedAt,
          escape,
        ),
      );
    }
    if (item.insuranceDecision) {
      const decisionLabel =
        STATUS_LABELS[item.insuranceDecision.decision] || item.insuranceDecision.decision || '—';
      fields.push(renderField('قرار المراجعة', decisionLabel, escape));
      if (typeof item.insuranceDecision.reason === 'string' && item.insuranceDecision.reason.trim()) {
        fields.push(renderField('سبب القرار', item.insuranceDecision.reason, escape));
      }
      if (item.insuranceDecision.decidedAt) {
        fields.push(
          `<p class="profile-result-date profile-clinical-field-wide">تاريخ القرار: ${escape(input.formatDate ? input.formatDate(item.insuranceDecision.decidedAt) : item.insuranceDecision.decidedAt)}</p>`,
        );
      }
    }
    return fields.join('');
  }

  function renderLabResult(page, item, input, escape) {
    if (page.resultsAuthorized !== true) {
      return item.status === 'RESULTED'
        ? '<p class="profile-history-notice profile-clinical-field-wide">لا تتوفر صلاحية قراءة نتائج المختبر لهذا الحساب.</p>'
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
  }

  function renderImagingReport(page, item, input, escape) {
    if (page.reportsAuthorized !== true) {
      return item.status === 'REPORTED'
        ? '<p class="profile-history-notice profile-clinical-field-wide">لا تتوفر صلاحية قراءة تقرير التصوير لهذا الحساب.</p>'
        : '';
    }
    if (!item.imagingReport) return '';
    const fields = [
      ['النتائج', item.imagingReport.findings],
      ['الانطباع', item.imagingReport.impression],
    ].filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([label, value]) => renderField(label, value, escape))
      .join('');
    const reportedAt = item.imagingReport.reportedAt
      ? `<p class="profile-result-date">تاريخ التقرير: ${escape(input.formatDate ? input.formatDate(item.imagingReport.reportedAt) : item.imagingReport.reportedAt)}</p>`
      : '';
    return `${fields}${reportedAt}`;
  }

  function renderField(label, value, escape) {
    return `<div class="profile-clinical-field"><small>${escape(label)}</small><p class="profile-clinical-text">${escape(value)}</p></div>`;
  }

  function toTimestamp(value) {
    const timestamp = value ? Date.parse(value) : Number.NaN;
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  root.ThanarahPatientHistory = Object.freeze({ render });
})(typeof window === 'undefined' ? globalThis : window);
