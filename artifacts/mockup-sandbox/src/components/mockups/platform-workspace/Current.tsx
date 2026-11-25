import './_group.css';

function ClinicDirectory({ refined = false }: { refined?: boolean }) {
  return (
    <section className="pm-card">
      <div className="pm-card-head"><div><h2>دليل العيادات</h2><p>قائمة المؤسسات ضمن نطاق الوصول الحالي</p></div><span className="pm-soft-tag">دليل المنصة</span></div>
      <div className="pm-search"><span className="pm-search-mark" />بحث باسم العيادة أو الاسم القانوني</div>
      <div className="pm-clinic-row">
        <div className="pm-clinic-title"><span className="pm-clinic-icon"><img src="/__mockup/assets/logo-mark.svg" alt="" /></span><span><strong>اسم العيادة</strong><small>الاسم القانوني · المعرّف المختصر</small></span></div>
        <span className="pm-status">الحالة الفعلية</span>
      </div>
      <div className="pm-clinic-row">
        <div className="pm-clinic-title"><span className="pm-clinic-icon"><img src="/__mockup/assets/logo-mark.svg" alt="" /></span><span><strong>اسم العيادة</strong><small>الاسم القانوني · المعرّف المختصر</small></span></div>
        <span className="pm-status">الحالة الفعلية</span>
      </div>
      {refined && <p className="pm-footnote">تظهر بيانات الدليل وحالة المؤسسة كما أعادتها المنصة. لا تتضمن هذه المساحة بيانات عميل.</p>}
    </section>
  );
}

export function Current() {
  return (
    <div className="platform-mockup">
      <div className="pm-capture-label"><strong>الحالي</strong><span dir="ltr">Current · Static illustration</span></div>
      <div className="pm-frame">
        <aside className="pm-sidebar">
          <a className="pm-brand" href="#platform-current"><img src="/__mockup/assets/logo-mark.svg" alt="" /><span><strong>ثنارة</strong><small>THANARAH</small></span></a>
          <span className="pm-kicker">إدارة المنصة</span>
          <nav className="pm-nav" aria-label="التنقل الجانبي">
            <span className="active"><i className="pm-nav-symbol">01</i>العيادات والعملاء</span>
            <span><i className="pm-nav-symbol">02</i>الاشتراكات النشطة</span>
          </nav>
          <div className="pm-sidebar-bottom"><div className="pm-scope">إدارة مركزية<strong>العيادات</strong></div><span className="pm-logout">خروج</span></div>
        </aside>
        <main className="pm-main" id="platform-current">
          <header className="pm-topbar"><div className="pm-crumbs"><span>إدارة المنصة</span><span>/</span><strong>العيادات والعملاء</strong></div><span className="pm-top-logout">خروج</span></header>
          <div className="pm-content">
            <div className="pm-heading"><span className="pm-overline">إدارة مركزية</span><h1>العيادات والعملاء</h1><span className="pm-en-title" lang="en" dir="ltr">Platform administration</span><p>دليل العيادات وحالة الاشتراك الفعلية. تظهر الروابط المتاحة حسب الصلاحيات الممنوحة.</p></div>
            <div className="pm-overview"><div className="pm-stat"><span>العيادات</span><strong>بيانات الدليل</strong></div><div className="pm-stat"><span>الاشتراكات الفعالة</span><strong>الحالة الفعلية</strong></div></div>
            <ClinicDirectory />
            <section className="pm-card" style={{ marginTop: 14 }}>
              <div className="pm-card-head"><div><h2>الاشتراكات الفعالة</h2><p>الحالة الفعلية كما أعادها الخادم</p></div><span className="pm-soft-tag">حالة الاشتراك</span></div>
              <div className="pm-effective"><div><strong>اسم العيادة</strong><small>الاشتراك المرتبط بالمؤسسة</small></div><span className="pm-status">الحالة الفعلية</span></div>
              <a className="pm-subscription-link" href="#platform-current">تفاصيل الاشتراك ←</a>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}

export function Refined() {
  return (
    <div className="platform-mockup pm-refined">
      <div className="pm-frame">
        <aside className="pm-sidebar">
          <a className="pm-brand" href="#platform-refined"><img src="/__mockup/assets/logo-mark.svg" alt="" /><span><strong>ثنارة</strong><small>THANARAH</small></span></a>
          <span className="pm-kicker">إدارة المنصة</span>
          <nav className="pm-nav" aria-label="التنقل الجانبي">
            <span className="active"><i className="pm-nav-symbol">01</i>العيادات والعملاء</span>
            <span><i className="pm-nav-symbol">02</i>الاشتراكات النشطة <small>(عند توفر الصلاحية)</small></span>
          </nav>
          <div className="pm-sidebar-bottom"><div className="pm-scope">مساحة العمل<strong>إدارة المنصة</strong></div><span className="pm-logout">خروج</span></div>
        </aside>
        <main className="pm-main" id="platform-refined">
          <header className="pm-topbar"><div className="pm-crumbs"><span>إدارة المنصة</span><span>/</span><strong>العيادات والعملاء</strong></div><span className="pm-top-logout">خروج</span></header>
          <div className="pm-content">
            <div className="pm-heading"><div><span className="pm-overline">مساحة المنصة</span><h1>العيادات والعملاء</h1><span className="pm-en-title" lang="en" dir="ltr">Platform administration workspace</span><p>مرجع تشغيلي موجز لدليل المؤسسات وحالة الاشتراك الفعلية.</p></div><span className="pm-soft-tag">حسب صلاحيات الحساب</span></div>
            <div className="pm-overview"><div className="pm-stat"><span>دليل المؤسسات</span><strong>العيادات</strong></div><div className="pm-stat"><span>الاشتراكات</span><strong>الحالة الفعلية</strong></div></div>
            <ClinicDirectory refined />
            <section className="pm-card" style={{ marginTop: 16 }}>
              <div className="pm-card-head"><div><h2>الاشتراكات الفعالة</h2><p>الحالة الفعلية للاشتراك من سجل المنصة</p></div><span className="pm-soft-tag">ملخص الاشتراك</span></div>
              <div className="pm-effective"><div><strong>اسم العيادة</strong><small>الاشتراك المرتبط بالمؤسسة</small></div><span className="pm-status">الحالة الفعلية</span></div>
              <a className="pm-subscription-link" href="#platform-refined">تفاصيل الاشتراك ←</a>
            </section>
            <div className="pm-permission-note"><strong>روابط مساحة العمل</strong>تظهر وجهات التنقل التي تسمح بها صلاحيات الحساب الحالية؛ هذه المعاينة لا تعرض رموز صلاحية أو تمنح وصولًا.</div>
          </div>
        </main>
      </div>
    </div>
  );
}
