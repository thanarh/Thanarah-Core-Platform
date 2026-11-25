import { PlatformShell } from './_shared/PlatformShell';

const permissions = [
  {
    code: 'platform.read',
    title: 'قراءة بيانات المنصة',
    scope: 'دليل العيادات والبيانات التشغيلية الأساسية',
    access: 'قراءة فقط',
    tone: 'read',
  },
  {
    code: 'subscriptions.read',
    title: 'قراءة الاشتراكات',
    scope: 'حالات الاشتراك والملخصات المرتبطة بها',
    access: 'قراءة فقط',
    tone: 'read',
  },
  {
    code: 'plans.read',
    title: 'قراءة الباقات',
    scope: 'تعريفات الباقات المتاحة على المنصة',
    access: 'قراءة فقط',
    tone: 'read',
  },
  {
    code: 'features.read',
    title: 'قراءة المزايا',
    scope: 'قائمة مزايا المنصة وإعداداتها المعروضة',
    access: 'قراءة فقط',
    tone: 'read',
  },
];

export function Access() {
  return (
    <PlatformShell
      active="access"
      title="صلاحياتي"
      description="عرض توضيحي للصلاحيات ونطاق البيانات المرتبطين بحساب مسؤول المنصة الحالي."
    >
      <style>{`
        .access-page { display: grid; gap: 16px; }
        .access-overview {
          display: grid;
          grid-template-columns: minmax(0, 1.35fr) minmax(250px, .65fr);
          gap: 14px;
        }
        .access-identity {
          display: flex;
          align-items: center;
          gap: 15px;
          min-height: 120px;
          padding: 18px 20px;
          border: 1px solid #dce4d8;
          border-radius: 9px;
          background: linear-gradient(112deg, #e8efe6 0%, #f6f6ef 72%);
        }
        .access-seal {
          display: grid;
          place-items: center;
          flex: 0 0 48px;
          width: 48px;
          height: 48px;
          border: 1px solid #c9d8c9;
          border-radius: 50%;
          color: #315b47;
          background: #f8faf4;
          font-size: 20px;
        }
        .access-identity-copy { min-width: 0; }
        .access-kicker { color: #8b7654; font-size: 10px; font-weight: 800; }
        .access-identity h2 { margin: 2px 0 1px; color: #294a39; font-size: 19px; line-height: 1.45; }
        .access-identity p { margin: 0; color: #718075; font-size: 11px; }
        .access-count {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          padding: 16px 18px;
          border: 1px solid #e2e2d8;
          border-radius: 9px;
          background: #fffefa;
        }
        .access-count-copy { display: grid; gap: 3px; }
        .access-count-copy span { color: #77847a; font-size: 10px; }
        .access-count-copy strong { color: #2b5040; font-size: 28px; line-height: 1.2; }
        .access-count-copy small { color: #879188; font-size: 9px; }
        .access-count-mark {
          display: grid;
          place-items: center;
          width: 40px;
          height: 40px;
          border: 1px solid #e5e1d3;
          border-radius: 8px;
          color: #967749;
          background: #f8f4e9;
          font: 17px ui-monospace, monospace;
        }
        .access-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.6fr) minmax(245px, .8fr);
          align-items: start;
          gap: 15px;
        }
        .access-list { display: grid; }
        .access-item {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: 14px;
          padding: 13px 0;
          border-bottom: 1px solid #ecece5;
        }
        .access-item:last-child { border-bottom: 0; }
        .access-item-main { display: grid; gap: 3px; min-width: 0; }
        .access-item-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
        .access-item-title strong { color: #355444; font-size: 12px; }
        .access-item-main p { margin: 0; color: #7f8b81; font-size: 10px; }
        .access-item-meta { display: flex; align-items: center; gap: 8px; }
        .access-readonly {
          padding: 4px 8px;
          border: 1px solid #dce7da;
          border-radius: 99px;
          color: #42694f;
          background: #edf3e9;
          font-size: 9px;
          white-space: nowrap;
        }
        .access-scope-panel .tp-panel-body { padding-top: 12px; }
        .access-scope-list { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
        .access-scope-list li {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          padding: 10px 0;
          border-bottom: 1px solid #ecece5;
          color: #53665a;
          font-size: 10px;
        }
        .access-scope-list li:last-child { border-bottom: 0; }
        .access-scope-dot {
          flex: 0 0 6px;
          width: 6px;
          height: 6px;
          margin-top: 7px;
          border-radius: 50%;
          background: #9aab91;
        }
        .access-boundary {
          display: grid;
          grid-template-columns: auto 1fr;
          align-items: start;
          gap: 11px;
          padding: 13px 15px;
          border: 1px solid #e7dfc8;
          border-radius: 8px;
          color: #746749;
          background: #f8f4e9;
          font-size: 10px;
          line-height: 1.75;
        }
        .access-boundary-mark {
          display: grid;
          place-items: center;
          width: 22px;
          height: 22px;
          border: 1px solid #e2d6b5;
          border-radius: 50%;
          color: #8d7345;
          font: 700 11px ui-monospace, monospace;
        }
        .access-boundary strong { color: #665638; }
        .access-footnote { margin: 0; color: #879188; font-size: 9px; }
        @media (max-width: 820px) {
          .access-overview, .access-grid { grid-template-columns: 1fr; }
          .access-count { min-height: 86px; }
        }
        @media (max-width: 520px) {
          .access-identity { align-items: flex-start; padding: 15px; }
          .access-seal { width: 40px; height: 40px; flex-basis: 40px; font-size: 17px; }
          .access-identity h2 { font-size: 16px; }
          .access-item { grid-template-columns: 1fr; gap: 8px; }
          .access-item-meta { justify-content: space-between; }
        }
      `}</style>
      <div className="access-page">
        <section className="access-overview" aria-label="ملخص الحساب والصلاحيات">
          <div className="access-identity">
            <span className="access-seal" aria-hidden="true">◈</span>
            <div className="access-identity-copy">
              <span className="access-kicker">الحساب الحالي · عرض توضيحي</span>
              <h2>مسؤول المنصة</h2>
              <p>صلاحيات هذا الحساب تُقرأ من الجلسة وتُطبّق على الخادم.</p>
            </div>
          </div>
          <div className="access-count" aria-label="أربعة رموز صلاحية للقراءة">
            <div className="access-count-copy">
              <span>رموز الصلاحية المعروضة</span>
              <strong>٤</strong>
              <small>كلها للقراءة فقط في هذا المثال</small>
            </div>
            <span className="access-count-mark" aria-hidden="true">R</span>
          </div>
        </section>

        <div className="access-grid">
          <section className="tp-panel" aria-labelledby="access-permissions-title">
            <div className="tp-panel-head">
              <div>
                <h2 id="access-permissions-title">الصلاحيات الحالية</h2>
                <p>رموز اصطناعية لشرح ما يمكن للحساب قراءته في مساحة إدارة المنصة.</p>
              </div>
              <span className="tp-status">عرض فقط</span>
            </div>
            <div className="tp-panel-body">
              <div className="access-list">
                {permissions.map((permission) => (
                  <article className="access-item" key={permission.code}>
                    <div className="access-item-main">
                      <div className="access-item-title">
                        <strong>{permission.title}</strong>
                        <code className="tp-permission-code">{permission.code}</code>
                      </div>
                      <p>{permission.scope}</p>
                    </div>
                    <div className="access-item-meta">
                      <span className="access-readonly">{permission.access}</span>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section className="tp-panel access-scope-panel" aria-labelledby="access-scope-title">
            <div className="tp-panel-head">
              <div>
                <h2 id="access-scope-title">نطاق البيانات</h2>
                <p>مساحة المنصة، لا مساحة العميل.</p>
              </div>
            </div>
            <div className="tp-panel-body">
              <ul className="access-scope-list">
                <li><span className="access-scope-dot" aria-hidden="true" />بيانات دليل العيادات وملخصاتها التشغيلية.</li>
                <li><span className="access-scope-dot" aria-hidden="true" />حالات الاشتراكات وتعريفات الباقات والمزايا.</li>
                <li><span className="access-scope-dot" aria-hidden="true" />لا يشمل هذا العرض طلبات العملاء أو مستنداتهم الخاصة.</li>
              </ul>
            </div>
          </section>
        </div>

        <aside className="access-boundary" aria-label="حدود الصلاحيات">
          <span className="access-boundary-mark" aria-hidden="true">i</span>
          <div>
            <strong>التحكم الفعلي على الخادم.</strong>
            هذا العرض للقراءة فقط؛ الخادم هو المرجع في التحقق من الصلاحيات ونطاق البيانات لكل طلب.
            لا يمكن تعديل الأدوار أو منح صلاحيات من هذه الصفحة.
          </div>
        </aside>
        <p className="access-footnote">الرموز والنطاقات أعلاه بيانات اصطناعية توضيحية، وليست كشفًا لصلاحيات حساب حقيقي.</p>
      </div>
    </PlatformShell>
  );
}
