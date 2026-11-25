import './_group.css';
import './Refined.css';

const progress = [
  ['01', 'إنشاء الحساب'],
  ['02', 'ملف المنشأة'],
  ['03', 'إرسال الطلب'],
  ['04', 'مراجعة الفريق'],
  ['05', 'استلام العيادة'],
];

function CaptureLabel() {
  return <div className="capture-label"><span>الحالي</span><span lang="en" dir="ltr">Current · Static illustration</span></div>;
}

export function Current() {
  return (
    <div className="customer-current customer-capture" dir="rtl" lang="ar">
      <CaptureLabel />
      <header className="appbar">
        <div className="wrap appbar-inner">
          <a className="brand" href="#customer-capture-main" aria-label="ثنارة، مساحة العميل">
            <img src="/__mockup/assets/logo-mark.svg" alt="" />
            <span>ثنارة<small>حساب العيادة</small></span>
          </a>
          <div className="capture-header-actions">
            <a className="btn outline small" href="#customer-capture-main">العودة للخدمات</a>
            <span className="capture-placeholder-action">خروج</span>
          </div>
        </div>
      </header>
      <main className="wrap app-main current-main" id="customer-capture-main">
        <div className="page-title">
          <div>
            <span className="eyebrow">مساحة العميل</span>
            <h1>مرحبًا بك</h1>
            <span className="capture-en" lang="en" dir="ltr">Clinic owner workspace</span>
            <p>تابع بيانات المنشأة والطلبات وسجل المراجعة من هنا.</p>
          </div>
          <span className="btn primary capture-static-button">طلب جديد</span>
        </div>
        <section className="customer-dashboard-summary" aria-label="ملخص حساب العميل">
          {['إجمالي الطلبات', 'تحتاج إلى إجراء', 'قيد المتابعة', 'عيادات مفعّلة'].map((label) => (
            <article className="customer-summary-card" key={label}>
              <span>{label}</span><strong>—</strong><small>تُعرض بيانات الحساب هنا</small>
            </article>
          ))}
        </section>
        <section className="customer-journey-card current-journey" aria-label="مسار العميل">
          <div className="customer-journey-intro">
            <span className="eyebrow">مسار العميل</span>
            <h2>من إنشاء الحساب إلى استلام العيادة</h2>
            <p>تظهر الخطوة التالية وفق حالة المنشأة والطلب.</p>
            <span className="btn primary capture-static-button">تابع طلبك</span>
          </div>
          <ol className="customer-journey-steps">
            {progress.map(([number, label]) => (
              <li key={number}><span className="customer-journey-number">{number}</span><span>{label}</span><small>حسب الحالة</small></li>
            ))}
          </ol>
        </section>
        <div className="grid-main">
          <div className="stack">
            <section className="panel">
              <div className="panel-head"><h2>طلباتك</h2><span className="tag">— طلب</span></div>
              <div className="panel-body">
                <div className="row">
                  <div><div className="row-title">طلب المنشأة <span className="tag">حالة الطلب</span></div><div className="text-muted">نوع الطلب · تاريخ التحديث</div></div>
                  <span className="btn outline small capture-static-button">التفاصيل</span>
                </div>
              </div>
            </section>
            <section className="panel">
              <div className="panel-head"><h2>تفاصيل الطلب · الباقة</h2><span className="tag">سياق الطلب</span></div>
              <div className="panel-body stack">
                <div className="statusline">تظهر حالة الطلب الفعلية هنا.</div>
                <div className="text-muted">مسؤول الحساب: عند التعيين</div>
                <section><h3>المستندات</h3><p className="text-muted">تظهر متطلبات الطلب وحالة كل مستند هنا.</p></section>
                <section><h3>سجل الإجراءات</h3><div className="event"><time>التاريخ</time><span>إجراء الطلب</span></div></section>
              </div>
            </section>
          </div>
          <aside className="stack">
            <section className="panel">
              <div className="panel-head"><h2>ملف المنشأة</h2></div>
              <div className="panel-body capture-profile-list">
                {['الاسم القانوني للمنشأة', 'الاسم التجاري', 'رقم السجل التجاري', 'الرقم الضريبي', 'المدينة', 'العنوان', 'اسم جهة التواصل', 'رقم الجوال'].map((label) => (
                  <div className="capture-profile-field" key={label}><span>{label}</span><strong>يُعرض من الملف</strong></div>
                ))}
                <span className="btn outline small capture-static-button">حفظ بيانات المنشأة</span>
              </div>
            </section>
            <section className="panel">
              <div className="panel-head"><h2>حالة التحقق</h2></div>
              <div className="panel-body"><span className="tag warn">حالة الرقم</span><p className="text-muted">تظهر حالة التحقق الفعلية هنا.</p><span className="btn outline small capture-static-button">إرسال رمز التحقق</span></div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
