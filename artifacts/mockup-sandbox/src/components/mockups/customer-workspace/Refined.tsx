import { useState } from 'react';
import './_group.css';
import './Refined.css';

const steps = [
  ['01', 'إنشاء الحساب', 'مكتمل', true],
  ['02', 'ملف المنشأة', 'مكتمل', true],
  ['03', 'إرسال الطلب', 'مكتمل', true],
  ['04', 'مراجعة الفريق', 'الخطوة الحالية', false],
  ['05', 'استلام العيادة', 'لاحقًا', false],
] as const;

const profileFields = [
  ['الاسم القانوني للمنشأة', 'عيادات توازن للرعاية'],
  ['الاسم التجاري', 'عيادات توازن'],
  ['رقم السجل', '1010987654'],
  ['المدينة', 'الرياض'],
  ['العنوان', 'حي النخيل، طريق الملك عبدالعزيز'],
  ['اسم جهة التواصل', 'سارة الحربي'],
  ['رقم الجوال بصيغة دولية (+966…)', '+966 55 000 0012'],
];

export function Refined() {
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderForm, setOrderForm] = useState(false);
  const [notice, setNotice] = useState('');

  const showOrder = () => {
    setOrderOpen(true);
    document.getElementById('order-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="customer-refined" dir="rtl" lang="ar">
      <header className="appbar refined-appbar">
        <div className="wrap appbar-inner">
          <a className="brand" href="#customer-main" aria-label="ثنارة، حساب العيادة">
            <img src="/__mockup/assets/logo-mark.svg" alt="" />
            <span>ثنارة<small>حساب العيادة</small></span>
          </a>
          <div className="refined-header-actions">
            <a className="btn outline small" href="#customer-main">العودة للخدمات</a>
            <button className="btn outline small" type="button" onClick={() => setNotice('تم تسجيل الخروج من مساحة العميل.')}>خروج</button>
          </div>
        </div>
      </header>

      <main className="wrap app-main refined-main" id="customer-main">
        <div className="page-title refined-title">
          <div>
            <span className="eyebrow">مساحة العميل <i aria-hidden="true" /></span>
            <h1>مرحبًا، سارة الحربي</h1>
            <p>بيانات العيادة وطلبك الحالي في مكان واحد.</p>
          </div>
          <button className="btn primary refined-new-order" type="button" onClick={() => { setOrderForm(true); setOrderOpen(true); }}>
            <span aria-hidden="true">＋</span> طلب جديد
          </button>
        </div>

        <section className="customer-journey-card refined-journey" aria-label="مسار العميل في ثنارة">
          <div className="customer-journey-intro">
            <span className="eyebrow">مسار تأسيس العيادة</span>
            <h2>طلبك قيد المراجعة</h2>
            <p>استلم فريق ثنارة طلب باقة الانطلاقة. سنعرض هنا أي تحديث أو خطوة مطلوبة منك.</p>
            <button className="btn primary" type="button" onClick={showOrder}>عرض تفاصيل الطلب</button>
          </div>
          <ol className="customer-journey-steps">
            {steps.map(([number, label, status, complete], index) => (
              <li className={complete ? 'is-complete' : ''} aria-current={index === 3 ? 'step' : undefined} key={number}>
                <span className="customer-journey-number">{number}</span>
                <span>{label}</span>
                <small>{status}</small>
              </li>
            ))}
          </ol>
        </section>

        {notice && <div className="refined-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="إغلاق التنبيه">×</button></div>}

        <div className="grid-main refined-grid">
          <div className="stack">
            <section className="panel refined-panel">
              <div className="panel-head">
                <div><span className="refined-section-kicker">متابعة</span><h2>طلباتك</h2></div>
                <span className="tag">طلب واحد</span>
              </div>
              <div className="panel-body">
                <div className="refined-order-row">
                  <div className="refined-order-copy">
                    <span className="refined-order-mark" aria-hidden="true">ط</span>
                    <div>
                      <div className="row-title">باقة الانطلاقة</div>
                      <div className="text-muted">طلب جديد <span className="refined-dot">·</span> ١٢ نوفمبر ٢٠٢٦</div>
                    </div>
                  </div>
                  <div className="refined-order-actions">
                    <span className="tag refined-review-tag">قيد المراجعة</span>
                    <button className="btn outline small" type="button" onClick={showOrder}>التفاصيل</button>
                  </div>
                </div>
              </div>
            </section>

            <section className="panel refined-panel refined-detail" id="order-detail">
              <div className="panel-head refined-detail-head">
                <div><span className="refined-section-kicker">الطلب الحالي</span><h2>تفاصيل الطلب · باقة الانطلاقة</h2></div>
                <span className="tag refined-review-tag">قيد المراجعة</span>
              </div>
              {orderOpen && (
                <div className="panel-body refined-detail-body">
                  {orderForm ? (
                    <div className="refined-new-panel">
                      <div><h3>بدء طلب جديد</h3><p className="text-muted">اختر الباقة لبدء مسودة طلبك.</p></div>
                      <label className="field">
                        <span>الباقة</span>
                        <select className="select" defaultValue="باقة الانطلاقة" aria-label="اختر الباقة">
                          <option>باقة الانطلاقة</option>
                        </select>
                      </label>
                      <div className="refined-new-actions">
                        <button className="btn primary small" type="button" onClick={() => { setOrderForm(false); setNotice('تم فتح مسودة طلب باقة الانطلاقة للمعاينة.'); }}>إنشاء الطلب</button>
                        <button className="btn outline small" type="button" onClick={() => { setOrderForm(false); setOrderOpen(false); }}>إلغاء</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="refined-status-message"><span className="refined-status-icon" aria-hidden="true">✓</span><span>طلبك لدى الفريق للمراجعة.</span></div>
                      <div className="refined-manager"><span>مسؤول الحساب</span><strong>يظهر عند التعيين</strong></div>
                      <section className="refined-detail-section">
                        <div className="refined-subhead"><h3>المستندات</h3><span>٠ مستندات</span></div>
                        <p className="text-muted">لا توجد مستندات مطلوبة في هذه المرحلة.</p>
                      </section>
                      <section className="refined-detail-section">
                        <div className="refined-subhead"><h3>سجل الإجراءات</h3><span>آخر تحديث ١٢ نوفمبر</span></div>
                        <div className="event"><time>١٢ نوفمبر ٢٠٢٦</time><span>إرسال الطلب للمراجعة</span></div>
                        <div className="event"><time>١٠ نوفمبر ٢٠٢٦</time><span>إنشاء مسودة الطلب</span></div>
                      </section>
                    </>
                  )}
                </div>
              )}
              {!orderOpen && <div className="refined-detail-closed"><span>تفاصيل الحالة وسجل المراجعة</span><button type="button" className="refined-text-button" onClick={() => setOrderOpen(true)}>فتح التفاصيل ←</button></div>}
            </section>
          </div>

          <aside className="stack">
            <section className="panel refined-panel">
              <div className="panel-head">
                <div><span className="refined-section-kicker">بيانات الحساب</span><h2>ملف المنشأة</h2></div>
                <span className="refined-lock" aria-label="بيانات محفوظة">محفوظ</span>
              </div>
              <div className="panel-body">
                <form className="form-grid refined-profile" onSubmit={(event) => { event.preventDefault(); setNotice('تم حفظ بيانات المنشأة.'); }}>
                  {profileFields.map(([label, value], index) => (
                    <div className={`field ${index === 4 ? 'span2' : ''}`} key={label}>
                      <label>{label}</label>
                      <input className="input" readOnly value={value} />
                    </div>
                  ))}
                  <div className="span2 actions refined-profile-actions">
                    <button className="btn outline small" type="submit">حفظ بيانات المنشأة</button>
                  </div>
                </form>
              </div>
            </section>

            <section className="panel refined-panel refined-verification">
              <div className="panel-head">
                <div><span className="refined-section-kicker">أمان الحساب</span><h2>حالة التحقق</h2></div>
                <span className="tag warn">غير متحقق</span>
              </div>
              <div className="panel-body">
                <p>رقم الجوال المسجل</p>
                <strong className="refined-phone" dir="ltr">+966 55 000 0012</strong>
                <div className="refined-verification-note">لا يمكن إجراء التحقق عبر واتساب حاليًا. لن نعرض تحققًا غير مؤكد.</div>
                <button className="btn outline small" type="button" onClick={() => setNotice('طلب التحقق عبر واتساب غير متاح حاليًا.')}>طلب التحقق عبر واتساب</button>
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
