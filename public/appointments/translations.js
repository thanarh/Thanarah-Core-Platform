(function addAppointmentDashboardTranslations(root) {
  'use strict';
  root.ThanarahTranslations = root.ThanarahTranslations || {};
  root.ThanarahTranslations['/appointments/'] = Object.assign(
    root.ThanarahTranslations['/appointments/'] || {},
    {
      'العمل اليومي': 'Daily operations',
      'مواعيد العيادة القادمة': 'Upcoming clinic appointments',
      'تاريخ المنشأة:': 'Facility date:',
      'يعرض الجدول مواعيد اليوم حسب سياسة توقيت المنشأة النشطة.': 'The schedule uses today’s date from the facility’s active time-zone policy.',
      'المنشأة': 'Facility',
      'لا توجد منشأة متاحة ضمن صلاحياتك': 'No facility is available within your permissions',
      'عرض جدول اليوم': 'View today’s schedule',
      'موعد جديد': 'New appointment',
      'إعادة المحاولة': 'Retry',
      'يلزم توفر صلاحية قراءة المنشآت لتحديد سياسة توقيت اليوم.': 'Facility read permission is required to determine today’s time-zone policy.',
      'لا توجد مواعيد مجدولة متبقية اليوم': 'No scheduled appointments remain today',
      'سيظهر هنا جدول اليوم عند توفر مواعيد ضمن هذه المنشأة.': 'Today’s schedule will appear here when this facility has appointments.',
      'موعد مجدول': 'Scheduled appointment',
      'تفاصيل الموعد': 'Appointment details',
      'موعدًا متبقيًا اليوم': 'appointments remaining today',
      'لا توجد سياسة توقيت نشطة للمنشأة. فعّل سياسة الجدولة قبل عرض طابور اليوم.': 'This facility has no active time-zone policy. Activate its scheduling policy before viewing today’s queue.',
      'تعذّر تحديد المنطقة الزمنية المعتمدة لليوم.': 'Could not determine the approved time zone for today.',
    },
  );
})(window);
