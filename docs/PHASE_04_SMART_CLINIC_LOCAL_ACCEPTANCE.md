# المرحلة الرابعة — قبول Smart Clinic محليًا

## الحالة — 2026-12-03

اجتازت رحلة Smart Clinic الاصطناعية اختبار الوحدة واختبار التشغيل المحلي على
MongoDB ذي replica set مع Chromium. القبول محلي؛ لا تُعد النتيجة اعتمادًا
سريريًا أو تنظيميًا أو جاهزية إنتاج.

## ما تم التحقق منه

- اجتازت خمسة ملفات اختبار مركزة 18/18 حالة: دورة العمل، مرشحات Mongo،
  الصلاحيات، ظهور عناصر الواجهة بحسب الدور، والرحلة الاصطناعية.
- اجتاز `npm run test:website-builder` سيناريو MongoDB المؤقت كاملًا، بما فيه
  الموعد والزيارة، المسودة/التوقيع/الصرف للوصفة، طلب ونتيجة المختبر، طلب
  وتقرير الأشعة، طلب التأمين ومراجعته، إغلاق الزيارة وإنشاء مسودة الفاتورة.
- اختبر السيناريو حدود الأدوار والعزل بين العيادات؛ ثم أعاد تشغيل التطبيق
  وقرأ السجلات الاصطناعية من عملية جديدة. شمل Chromium أدوار العيادة والواجهة
  العامة للموقع وطابور طلبات الحجز.
- لم يُستخدم Atlas أو قاعدة تطوير مشتركة أو بيانات مريض حقيقية.

## الحدود

- الوصفة تتبع إنشاء المسودة والتوقيع والصرف؛ لا يوجد كتالوج دوائي موثق أو
  تحقق تفاعلات وجرعات أو مخزون صيدلي أو سجل دفعات دواء.
- نتائج المختبر وتقارير الأشعة محلية؛ لا يوجد ربط بمختبر أو PACS أو جهاز
  تصوير. مسار التأمين يطلب مراجعة/موافقة محلية ولا يرسل مطالبة إلى شركة تأمين.
- لا يصدر النظام حكمًا طبيًا ولا يثبت اعتماد طبيب أو دواء أو مختبر أو شركة
  تأمين. يلزم تحقق متخصص وبيانات اختبار منفصلة قبل أي استخدام سريري.
- واتساب والرسائل وOTP والدفع والفواتير الحقيقية والنطاق العام ومزودو الخدمة
  الخارجيون لم تُفعّل.

## إعادة التحقق

```text
env -u PLATFORM_MONGO_URI -u TENANT_STORAGE_MONGO_URI \
  PLATFORM_MONGO_DATABASE=thanarah_platform_dev_probe NODE_ENV=development \
  npx vitest run test/clinical-workflow.service.spec.ts \
  test/clinical-workflow.mongo-filter.spec.ts \
  test/clinical-work.permissions.spec.ts \
  test/clinical-work-ui-permissions.spec.ts \
  test/smart-clinic.journey.spec.ts

env -u PLATFORM_MONGO_URI -u TENANT_STORAGE_MONGO_URI \
  PLATFORM_MONGO_DATABASE=thanarah_platform_dev_probe NODE_ENV=development \
  npm run test:website-builder
```
