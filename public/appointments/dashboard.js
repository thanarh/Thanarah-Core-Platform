(function attachClinicDashboard(root) {
  'use strict';

  function localDateAt(instant, timeZone) {
    if (!timeZone) throw new RangeError('لم تُحدد المنطقة الزمنية لسياسة المنشأة.');
    const date = new Date(instant);
    if (Number.isNaN(date.getTime())) throw new RangeError('تعذّر تحديد التاريخ الحالي.');
    const values = new Map(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        calendar: 'iso8601',
        numberingSystem: 'latn',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(date)
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, part.value]),
    );
    return `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
  }

  function nextCalendarDate(localDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(localDate || ''));
    if (!match) throw new RangeError('تعذّر تحديد يوم المنشأة.');
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new RangeError('تاريخ المنشأة غير صالح.');
    }
    date.setUTCDate(date.getUTCDate() + 1);
    return [
      String(date.getUTCFullYear()).padStart(4, '0'),
      String(date.getUTCMonth() + 1).padStart(2, '0'),
      String(date.getUTCDate()).padStart(2, '0'),
    ].join('-');
  }

  function getFacilityDayWindow(now, timeZone) {
    const instant = new Date(now);
    const localDate = localDateAt(instant, timeZone);
    const nextDate = nextCalendarDate(localDate);
    const timezone = root.ThanarahTimezone;
    if (!timezone || typeof timezone.localDateTimeToIso !== 'function') {
      throw new Error('تعذّر تحميل محوّل توقيت المنشأة.');
    }
    const to = timezone.localDateTimeToIso(`${nextDate}T00:00`, timeZone);
    if (Date.parse(to) <= instant.getTime()) {
      throw new RangeError('تعذّر تحديد نهاية يوم المنشأة الحالي.');
    }
    return { localDate, from: instant.toISOString(), to, timeZone };
  }

  function renderAgenda(input, escapeHtml) {
    if (!input || input.visible !== true) return '';
    const escape = typeof escapeHtml === 'function'
      ? escapeHtml
      : (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const facilities = Array.isArray(input.facilities) ? input.facilities : [];
    const items = Array.isArray(input.items) ? input.items : [];
    const hasFacility = Boolean(input.facilityId);
    const facilityControl = facilities.length > 1
      ? `<div class="clinic-agenda-facility"><label for="overview-facility">المنشأة</label><select class="control" id="overview-facility">${facilities.map((facility) => `<option value="${escape(facility.id)}" ${String(facility.id) === String(input.facilityId) ? 'selected' : ''}>${escape(facility.label)}</option>`).join('')}</select></div>`
      : facilities.length === 1
        ? `<span class="clinic-agenda-facility-name">${escape(facilities[0].label)}</span>`
        : '<span class="clinic-agenda-facility-name">لا توجد منشأة متاحة ضمن صلاحياتك</span>';
    const actions = [
      hasFacility && input.localDate
        ? '<button class="btn btn-secondary btn-small" type="button" data-action="view-today-appointments">عرض جدول اليوم</button>'
        : '',
      input.canCreate
        ? '<button class="btn btn-primary btn-small" type="button" data-action="new-appointment">موعد جديد</button>'
        : '',
    ].filter(Boolean).join('');
    const body = input.loading
      ? `<div class="clinic-agenda-loading" aria-label="جارٍ تحميل المواعيد">${[1, 2, 3].map(() => '<div class="clinic-agenda-skeleton"></div>').join('')}</div>`
      : input.error
        ? `<div class="clinic-agenda-message clinic-agenda-error" role="alert"><span>${escape(input.error)}</span><button class="btn btn-secondary btn-small" type="button" data-action="retry-overview-agenda">إعادة المحاولة</button></div>`
        : !hasFacility
          ? '<div class="clinic-agenda-message" role="status">يلزم توفر صلاحية قراءة المنشآت لتحديد سياسة توقيت اليوم.</div>'
          : !items.length
            ? '<div class="clinic-agenda-empty"><span class="clinic-agenda-empty-mark" aria-hidden="true">✓</span><div><strong>لا توجد مواعيد مجدولة متبقية اليوم</strong><p>سيظهر هنا جدول اليوم عند توفر مواعيد ضمن هذه المنشأة.</p></div></div>'
            : `<div class="clinic-agenda-list">${items.map((item) => `<article class="clinic-agenda-row">
                <div class="clinic-agenda-time"><time>${escape(item.time || '—')}</time><small>موعد مجدول</small></div>
                <div class="clinic-agenda-patient">
                  ${item.patientHref
                    ? `<a class="clinic-agenda-patient-link" href="${escape(item.patientHref)}">${escape(item.patientName || 'مريض')}</a>`
                    : `<span class="clinic-agenda-patient-name">${escape(item.patientName || 'مريض')}</span>`}
                  <div class="clinic-agenda-details">
                    ${item.doctorName ? `<span>${escape(item.doctorName)}</span>` : ''}
                    ${item.serviceName ? `<span>${escape(item.serviceName)}</span>` : ''}
                  </div>
                </div>
                <span class="clinic-agenda-status">مجدول</span>
                <button class="clinic-agenda-open" type="button" data-action="open-appointment" data-id="${escape(item.id)}">تفاصيل الموعد</button>
              </article>`).join('')}</div>`;
    const count = Number.isFinite(Number(input.total)) ? Number(input.total) : items.length;
    return `<section class="clinic-day-agenda panel" aria-labelledby="clinic-day-agenda-title">
      <div class="clinic-agenda-header">
        <div class="clinic-agenda-title">
          <span class="eyebrow">العمل اليومي</span>
          <h2 id="clinic-day-agenda-title">مواعيد العيادة القادمة</h2>
          <p>${input.localDate ? `تاريخ المنشأة: <bdi class="clinic-agenda-date" dir="ltr">${escape(input.localDate)}</bdi>` : 'يعرض الجدول مواعيد اليوم حسب سياسة توقيت المنشأة النشطة.'}</p>
        </div>
        <div class="clinic-agenda-controls">${facilityControl}${actions ? `<div class="clinic-agenda-actions">${actions}</div>` : ''}</div>
      </div>
      ${input.error ? '' : hasFacility && input.timeZoneLabel ? `<div class="clinic-agenda-policy" role="note">${escape(input.timeZoneLabel)}${!input.loading ? ` · ${escape(input.countLabel || String(count))} موعدًا متبقيًا اليوم` : ''}</div>` : ''}
      ${body}
    </section>`;
  }

  root.ThanarahClinicDashboard = Object.freeze({
    getFacilityDayWindow,
    localDateAt,
    renderAgenda,
  });
})(typeof window === 'undefined' ? globalThis : window);
