import './_group.css';
import './Refined.css';

function ClinicRows() {
  return (
    <>
      <div className="pm-clinic-row">
        <div className="pm-clinic-title"><span className="pm-clinic-icon"><img src="/__mockup/assets/logo-mark.svg" alt="" /></span><span><strong>اسم العيادة</strong><small>الاسم القانوني · المعرّف المختصر</small></span></div>
        <span className="pm-status">الحالة الفعلية</span>
      </div>
      <div className="pm-clinic-row">
        <div className="pm-clinic-title"><span className="pm-clinic-icon"><img src="/__mockup/assets/logo-mark.svg" alt="" /></span><span><strong>اسم العيادة</strong><small>الاسم القانوني · المعرّف المختصر</small></span></div>
        <span className="pm-status">الحالة الفعلية</span>
      </div>
    </>
  );
}

export function Refined() {
  return (
    <div className="platform-mockup pm-refined" dir="rtl" lang="ar">
      <div className="pm-frame">
        <aside className="pm-sidebar">
          <a className="pm-brand" href="#platform-refined"><img src="/__mockup/assets/logo-mark.svg" alt="" /><span><strong>ثنارة</strong><small>THANARAH</small></span></a>
          <span className="pm-kicker">إدارة المنصة</span>
          <nav className="pm-nav" aria-label="التنقل الرئيسي">
            <a className="active" href="#clinic-directory"><i className="pm-nav-symbol">01</i>دليل العيادات</a>
            <a className="conditional" href="#subscription-status"><i className="pm-nav-symbol">02</i><span>الاشتراكات النشطة</span><small>عند توفر الصلاحية</small></a>
          </nav>
          <div className="pm-sidebar-bottom">
            <div className="pm-scope">مساحة العمل<strong>إدارة المنصة</strong></div>
            <span className="pm-refined-signout">خروج</span>
          </div>
        </aside>
        <main className="pm-main" id="platform-refined">
          <div className="pm-content">
            <div className="pm-heading">
              <div><span className="pm-overline">مساحة المنصة</span><h1>دليل العيادات</h1><span className="pm-en-title" lang="en" dir="ltr">Clinic directory · Platform workspace</span><p>مرجع تشغيلي موجز لدليل المؤسسات وحالة الاشتراك الفعلية.</p></div>
            </div>
            <section className="pm-card" id="clinic-directory">
              <div className="pm-card-head"><div><h2>دليل العيادات</h2><p>مؤسسات المنصة وفق صلاحية القراءة</p></div><span className="pm-soft-tag">دليل المنصة</span></div>
              <div className="pm-search"><span className="pm-search-mark" />بحث باسم العيادة أو الاسم القانوني</div>
              <ClinicRows />
              <p className="pm-footnote">تظهر بيانات الدليل وحالة المؤسسة كما أعادتها المنصة. لا تتضمن هذه المساحة بيانات عميل.</p>
            </section>
            <section className="pm-card pm-refined-subscriptions" id="subscription-status">
              <div className="pm-card-head"><div><h2>الاشتراكات الفعالة</h2><p>الحالة الفعلية للاشتراك من سجل المنصة</p></div><span className="pm-soft-tag">ملخص الاشتراك</span></div>
              <div className="pm-effective"><div><strong>اسم العيادة</strong><small>الاشتراك المرتبط بالمؤسسة</small></div><span className="pm-status">الحالة الفعلية</span></div>
              <span className="pm-subscription-link">تفاصيل الاشتراك</span>
            </section>
            <div className="pm-permission-note"><strong>روابط مساحة العمل</strong>تظهر وجهات التنقل التي تسمح بها صلاحيات الحساب الحالية؛ هذه المعاينة لا تعرض رموز صلاحية أو تمنح وصولًا.</div>
          </div>
        </main>
      </div>
    </div>
  );
}
