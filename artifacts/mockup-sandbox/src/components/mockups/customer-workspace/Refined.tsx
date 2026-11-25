import { useState } from 'react';
import './_group.css';
import './Refined.css';

const profileFields = [
  ['الاسم القانوني للمنشأة', 'بيانات المنشأة المسجلة'],
  ['الاسم التجاري', 'يظهر بعد تحميل الملف'],
  ['رقم السجل التجاري', '••••••••'],
  ['الرقم الضريبي', '••••••••'],
  ['المدينة', '—'],
  ['العنوان', '—'],
];

export function Refined() {
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [navigationOpen, setNavigationOpen] = useState(false);
  return (
    <div className="customer-refined" dir="rtl" lang="ar">
      <header className="thanarah-shell thanarah-shell-header refined-shell">
        <a className="thanarah-shell-skip" href="#customer-main">تجاوز إلى المحتوى</a>
        <div className="thanarah-shell-inner">
          <a className="thanarah-shell-brand" href="#customer-main" aria-label="ثنارة، حساب العيادة">
            <img src="/__mockup/assets/logo-mark.svg" alt="" />
            <span>ثنارة<small>حساب العيادة</small></span>
          </a>
          <nav className={`thanarah-shell-nav${navigationOpen ? ' is-open' : ''}`} aria-label="التنقل الرئيسي">
            <a href="#requests" onClick={() => setNavigationOpen(false)}>طلباتي</a>
            <a href="#clinic-profile" onClick={() => setNavigationOpen(false)}>ملف المنشأة</a>
          </nav>
          <div className="thanarah-shell-actions">
            <span className="thanarah-shell-auth-status" lang="en" dir="ltr">Clinic owner</span>
            <button className="thanarah-shell-menu" type="button" aria-label={navigationOpen ? 'إغلاق القائمة' : 'فتح القائمة'} aria-expanded={navigationOpen} onClick={() => setNavigationOpen(!navigationOpen)}>
              <span className="thanarah-shell-menu-glyph" aria-hidden="true"><i /><i /></span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap app-main refined-main" id="customer-main">
        <div className="refined-title-row">
          <div className="page-title refined-title">
            <div><span className="eyebrow"><i aria-hidden="true" /> مساحة العميل</span><h1>مساحة عيادتك</h1><span className="refined-en-title" lang="en" dir="ltr">Clinic owner workspace</span><p>بيانات المنشأة والطلب الحالي، بوضوح ومن دون تكرار.</p></div>
          </div>
          <span className="refined-view-note"><span className="refined-live-dot" /> عرض مساحة العميل</span>
        </div>
        <section className="refined-next-step">
          <div className="refined-next-copy">
            <span className="refined-section-kicker">الخطوة التالية</span>
            <h2>تابع طلب المنشأة</h2>
            <p>تظهر الخطوة التالية عند توفر تحديث في ملف المنشأة أو سجل الطلب.</p>
            <a className="btn primary" href="#order-detail">الانتقال إلى تفاصيل الطلب</a>
          </div>
          <div className="refined-stage-rail" aria-label="مراحل رحلة العميل">
            <div className="refined-stage"><span>١</span><b>الحساب</b></div><i />
            <div className="refined-stage"><span>٢</span><b>المنشأة</b></div><i />
            <div className="refined-stage"><span>٣</span><b>الطلب</b></div><i />
            <div className="refined-stage"><span>٤</span><b>المراجعة</b></div><i />
            <div className="refined-stage"><span>٥</span><b>الاستلام</b></div>
          </div>
          <div className="refined-next-foot"><span>حالة الطلب</span><strong>تُحمّل من النظام</strong></div>
        </section>
        <div className="refined-grid">
          <div className="stack">
            <section className="panel refined-panel" id="requests">
              <div className="panel-head refined-heading">
                <div><span className="refined-section-kicker">مساحة العمل</span><h2>طلبات المنشأة</h2></div>
                <span className="refined-count">قائمة الطلبات</span>
              </div>
              <div className="refined-request">
                <span className="refined-request-index" aria-hidden="true">01</span>
                <div className="refined-request-copy"><strong>طلب المنشأة</strong><span>الباقة والحالة حسب سجل الطلب</span></div>
                <span className="refined-status-pill"><i /> الحالة الحالية</span>
                <button className="refined-open-button" type="button" aria-expanded={detailsOpen} aria-controls="order-detail" onClick={() => setDetailsOpen(!detailsOpen)}>{detailsOpen ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}</button>
              </div>
            </section>
            {detailsOpen && <section className="panel refined-panel refined-detail" id="order-detail">
              <div className="panel-head refined-heading">
                <div><span className="refined-section-kicker">سياق الطلب</span><h2>تفاصيل الطلب</h2></div>
                <span className="refined-status-pill"><i /> الحالة من النظام</span>
              </div>
              <div className="refined-detail-content">
                <div className="refined-state-banner"><span className="refined-state-symbol">·</span><div><strong>حالة المراجعة</strong><p>تُعرض هنا الحالة الفعلية وأي تحديث مسجل للطلب.</p></div></div>
                <div className="refined-detail-meta"><span>الباقة</span><strong>تفاصيل الباقة المرتبطة بالطلب</strong></div>
                <section className="refined-history">
                  <div className="refined-heading"><div><span className="refined-section-kicker">سجل الطلب</span><h3>آخر الإجراءات</h3></div><span className="refined-count">من سجل النظام</span></div>
                  <div className="refined-timeline-row"><span className="refined-timeline-mark" /><div><strong>تحديثات الطلب</strong><p>تظهر التواريخ والإجراءات المسجلة هنا.</p></div><time>—</time></div>
                </section>
                <p className="refined-disclosure">لا توجد مستندات أو تعليمات مطلوبة معروضة في هذه المعاينة.</p>
              </div>
            </section>}
          </div>
          <aside className="stack">
            <section className="panel refined-panel refined-clinic-card" id="clinic-profile">
              <div className="panel-head refined-heading">
                <div><span className="refined-section-kicker">بيانات الحساب</span><h2>ملف المنشأة</h2></div>
                <span className="refined-saved-mark">ملف المنشأة</span>
              </div>
              <div className="refined-clinic-profile">
                <div className="refined-clinic-sign" aria-hidden="true"><img src="/__mockup/assets/logo-mark.svg" alt="" /></div>
                <div><strong>اسم المنشأة</strong><span>البيانات المسجلة في الملف</span></div>
              </div>
              <dl className="refined-profile-grid">
                {profileFields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
              <div className="refined-profile-foot"><span>يُدار الملف من مساحة العميل</span><span className="refined-lock-mark">بيانات الحساب</span></div>
            </section>
            <section className="refined-help-strip">
              <span className="refined-help-rule" />
              <div><strong>تحتاج إلى مراجعة؟</strong><p>ارجع إلى تفاصيل الطلب للاطلاع على حالته وسجله.</p></div>
              <a href="#order-detail" aria-label="الانتقال إلى تفاصيل الطلب">←</a>
            </section>
          </aside>
        </div>
        <footer className="refined-footer"><img src="/__mockup/assets/logo-mark.svg" alt="" /><span>ثنارة</span><span>مساحة العميل</span></footer>
      </main>
    </div>
  );
}
