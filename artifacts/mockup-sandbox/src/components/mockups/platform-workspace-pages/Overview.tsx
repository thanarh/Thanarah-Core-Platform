import { PlatformShell } from './_shared/PlatformShell';

const metrics = [
  { label: 'العيادات المسجلة', value: '٤٦', detail: 'ضمن هذا النموذج التجريبي', tone: 'green', mark: 'ع' },
  { label: 'الاشتراكات النشطة', value: '٣٨', detail: 'قيمة توضيحية للمعاينة', tone: 'sand', mark: 'ش' },
  { label: 'تحتاج تهيئة', value: '٥', detail: 'حالات افتراضية للمراجعة', tone: 'blue', mark: 'ت' },
  { label: 'تحتاج مراجعة', value: '٣', detail: 'تنبيهات تشغيلية تجريبية', tone: 'rose', mark: 'م' },
];

const attentionItems = [
  {
    title: 'تهيئة تخزين لعيادتين',
    note: 'حالة افتراضية · يتطلب الأمر مراجعة إعدادات التخزين',
    tag: 'تهيئة',
    tone: 'pending',
    link: '#clinics',
    action: 'فتح دليل العيادات',
  },
  {
    title: 'اشتراك واحد يقترب من تاريخ المراجعة',
    note: 'مثال توضيحي · لا يمثل اشتراكًا حقيقيًا',
    tag: 'مراجعة',
    tone: 'review',
    link: '#subscriptions',
    action: 'عرض الاشتراكات',
  },
  {
    title: 'مراجعة صلاحية قراءة الاشتراكات',
    note: 'تنبيه تجريبي ضمن مساحة مسؤول المنصة',
    tag: 'صلاحيات',
    tone: 'access',
    link: '#access',
    action: 'مراجعة الصلاحيات',
  },
];

const destinations = [
  { href: '#clinics', index: '٠١', title: 'دليل العيادات', detail: 'الحالة والإعدادات الأساسية' },
  { href: '#subscriptions', index: '٠٢', title: 'الاشتراكات', detail: 'ملخص الخطط والحالات' },
  { href: '#access', index: '٠٣', title: 'صلاحياتي', detail: 'نطاق الوصول الحالي' },
];

export function Overview() {
  return (
    <PlatformShell
      active="overview"
      title="نظرة عامة"
      description="لقطة تشغيلية موجزة لمساحة إدارة المنصة."
    >
      <style>{`
        .tp-overview { display: grid; gap: 17px; }
        .tp-overview * { box-sizing: border-box; }
        .tp-overview-topline { display:flex; justify-content:space-between; align-items:center; gap:12px; color:#77847b; font-size:10px; }
        .tp-overview-stamp { display:inline-flex; align-items:center; gap:7px; padding:5px 9px; border:1px solid #dbe4d8; border-radius:999px; color:#496653; background:#edf2ea; font-weight:700; white-space:nowrap; }
        .tp-overview-stamp::before { width:6px; height:6px; border-radius:50%; background:#8d9e75; content:''; }
        .tp-overview-metrics { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:11px; }
        .tp-overview-metric { position:relative; min-height:116px; padding:14px 15px 13px; overflow:hidden; border:1px solid #dfe3d9; border-radius:9px; background:#fffefa; }
        .tp-overview-metric::after { position:absolute; inset-inline-end:-18px; bottom:-31px; width:91px; height:91px; border:1px solid currentColor; border-radius:50%; opacity:.11; content:''; }
        .tp-overview-metric-head { display:flex; align-items:center; justify-content:space-between; gap:8px; color:#66766a; font-size:10px; }
        .tp-overview-metric-mark { display:grid; place-items:center; width:26px; height:26px; border-radius:7px; font-size:12px; font-weight:800; }
        .tp-overview-metric strong { display:block; margin-top:8px; color:#294a3b; font-size:27px; line-height:1; font-weight:800; }
        .tp-overview-metric small { display:block; margin-top:7px; color:#879188; font-size:9px; }
        .tp-overview-metric.green { color:#38624b; background:linear-gradient(140deg,#fffefa 63%,#f0f4eb); }
        .tp-overview-metric.green .tp-overview-metric-mark { color:#3d654d; background:#eaf0e6; }
        .tp-overview-metric.sand { color:#8c7145; background:linear-gradient(140deg,#fffefa 63%,#f8f3e8); }
        .tp-overview-metric.sand .tp-overview-metric-mark { color:#80683f; background:#f4efdf; }
        .tp-overview-metric.blue { color:#58726a; background:linear-gradient(140deg,#fffefa 63%,#edf2ee); }
        .tp-overview-metric.blue .tp-overview-metric-mark { color:#4f6e62; background:#e7efea; }
        .tp-overview-metric.rose { color:#986c5c; background:linear-gradient(140deg,#fffefa 63%,#f7efea); }
        .tp-overview-metric.rose .tp-overview-metric-mark { color:#8b6254; background:#f3e9e3; }
        .tp-overview-grid { display:grid; grid-template-columns:minmax(0,1.45fr) minmax(255px,.8fr); gap:14px; align-items:stretch; }
        .tp-overview .tp-panel { overflow:hidden; }
        .tp-attention-list { display:grid; }
        .tp-attention-item { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:10px 14px; align-items:center; padding:13px 0; border-bottom:1px solid #ecece5; }
        .tp-attention-item:first-child { padding-top:1px; }
        .tp-attention-item:last-child { padding-bottom:1px; border-bottom:0; }
        .tp-attention-copy { min-width:0; }
        .tp-attention-title { display:flex; align-items:center; gap:8px; margin:0; color:#344d40; font-size:12px; font-weight:800; }
        .tp-attention-copy p { margin:3px 0 0; color:#849087; font-size:9px; }
        .tp-attention-tag { flex:0 0 auto; padding:3px 7px; border-radius:999px; font-size:9px; font-weight:700; }
        .tp-attention-tag.pending { color:#806331; background:#f5efdf; }
        .tp-attention-tag.review { color:#895f4e; background:#f5ebe5; }
        .tp-attention-tag.access { color:#4e6b5b; background:#e8f0e6; }
        .tp-attention-link { display:inline-flex; align-items:center; gap:5px; min-height:32px; padding:5px 8px; border:1px solid #e1e5dc; border-radius:6px; color:#45634f; font-size:9px; font-weight:700; white-space:nowrap; transition:background-color .14s ease,border-color .14s ease; }
        .tp-attention-link:hover,.tp-destination:hover { border-color:#c7d5c7; background:#f3f6f0; }
        .tp-attention-link span { font-size:13px; }
        .tp-overview-side { display:grid; grid-template-rows:auto 1fr; gap:14px; }
        .tp-period-card { padding:16px; color:#f7f5ec; background:#315344; }
        .tp-period-top { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
        .tp-period-top span { color:#d2ddcf; font-size:10px; }
        .tp-period-top strong { color:#fffdf6; font-size:12px; }
        .tp-period-number { display:flex; align-items:baseline; gap:7px; margin-top:13px; }
        .tp-period-number strong { color:#fffdf6; font-size:29px; line-height:1; }
        .tp-period-number span { color:#d0dacd; font-size:10px; }
        .tp-period-rule { height:1px; margin:13px 0 10px; background:rgb(255 255 255 / 18%); }
        .tp-period-foot { display:flex; justify-content:space-between; gap:8px; color:#d2ddcf; font-size:9px; }
        .tp-period-foot b { color:#fff8e5; font-size:10px; }
        .tp-destinations { display:grid; gap:2px; padding:4px 13px 8px; }
        .tp-destination { display:grid; grid-template-columns:28px minmax(0,1fr) 14px; align-items:center; gap:9px; min-height:57px; padding:7px 5px; border-bottom:1px solid #ecece5; border-radius:5px; transition:background-color .14s ease; }
        .tp-destination:last-child { border-bottom:0; }
        .tp-destination-index { display:grid; place-items:center; width:26px; height:26px; border-radius:6px; color:#6b7c6e; background:#edf1e9; font-size:9px; font-weight:800; }
        .tp-destination-copy strong { display:block; color:#365343; font-size:11px; }
        .tp-destination-copy small { display:block; color:#879188; font-size:9px; }
        .tp-destination-arrow { color:#859487; font-size:13px; }
        .tp-overview-note { display:flex; align-items:flex-start; gap:9px; padding:10px 12px; border:1px solid #e6e1d2; border-radius:7px; color:#75694d; background:#f8f5eb; font-size:9px; line-height:1.7; }
        .tp-overview-note strong { flex:0 0 auto; color:#766440; }
        @media (max-width:900px) { .tp-overview-metrics { grid-template-columns:repeat(2,minmax(0,1fr)); } .tp-overview-grid { grid-template-columns:1fr; } .tp-overview-side { grid-template-columns:repeat(2,minmax(0,1fr)); grid-template-rows:auto; } }
        @media (max-width:560px) { .tp-overview { gap:12px; } .tp-overview-topline { align-items:flex-start; flex-direction:column; } .tp-overview-metrics { gap:7px; } .tp-overview-metric { min-height:106px; padding:11px; } .tp-overview-metric strong { font-size:24px; } .tp-overview-side { grid-template-columns:1fr; } .tp-attention-item { grid-template-columns:1fr; gap:8px; } .tp-attention-link { justify-self:start; } .tp-attention-title { flex-wrap:wrap; } }
      `}</style>
      <div className="tp-overview">
        <div className="tp-overview-topline">
          <span>مؤشرات تشغيلية مختارة · أرقام نموذجية للاطلاع على ترتيب الصفحة</span>
          <span className="tp-overview-stamp">بيانات تجريبية فقط — ليست بيانات مباشرة</span>
        </div>

        <section className="tp-overview-metrics" aria-label="مؤشرات المنصة التوضيحية">
          {metrics.map((metric) => (
            <article className={`tp-overview-metric ${metric.tone}`} key={metric.label}>
              <div className="tp-overview-metric-head">
                <span>{metric.label}</span>
                <span className="tp-overview-metric-mark" aria-hidden="true">{metric.mark}</span>
              </div>
              <strong>{metric.value}</strong>
              <small>{metric.detail}</small>
            </article>
          ))}
        </section>

        <div className="tp-overview-grid">
          <section className="tp-panel" aria-labelledby="tp-attention-heading">
            <header className="tp-panel-head">
              <div>
                <h2 id="tp-attention-heading">تحتاج إلى متابعة</h2>
                <p>أمثلة افتراضية لمهام تشغيلية — لا تتضمن بيانات منشآت حقيقية.</p>
              </div>
              <span className="tp-status pending">٣ عناصر توضيحية</span>
            </header>
            <div className="tp-panel-body">
              <div className="tp-attention-list">
                {attentionItems.map((item) => (
                  <article className="tp-attention-item" key={item.title}>
                    <div className="tp-attention-copy">
                      <h3 className="tp-attention-title">
                        {item.title}
                        <span className={`tp-attention-tag ${item.tone}`}>{item.tag}</span>
                      </h3>
                      <p>{item.note}</p>
                    </div>
                    <a className="tp-attention-link" href={item.link}>
                      {item.action}<span aria-hidden="true">←</span>
                    </a>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <div className="tp-overview-side">
            <section className="tp-panel tp-period-card" aria-label="ملخص تجريبي للفترة">
              <div className="tp-period-top">
                <span>ملخص الفترة</span>
                <strong>نموذج توضيحي</strong>
              </div>
              <div className="tp-period-number">
                <strong>٤</strong>
                <span>تسجيلات عيادات افتراضية</span>
              </div>
              <div className="tp-period-rule" />
              <div className="tp-period-foot">
                <span>الفترة المعروضة</span>
                <b>آخر ٣٠ يومًا · مثال</b>
              </div>
            </section>

            <section className="tp-panel" aria-labelledby="tp-destinations-heading">
              <header className="tp-panel-head">
                <div>
                  <h2 id="tp-destinations-heading">وصول سريع</h2>
                  <p>انتقل إلى أقسام الإدارة الأساسية.</p>
                </div>
              </header>
              <nav className="tp-destinations" aria-label="روابط أقسام إدارة المنصة">
                {destinations.map((destination) => (
                  <a className="tp-destination" href={destination.href} key={destination.href}>
                    <span className="tp-destination-index" aria-hidden="true">{destination.index}</span>
                    <span className="tp-destination-copy">
                      <strong>{destination.title}</strong>
                      <small>{destination.detail}</small>
                    </span>
                    <span className="tp-destination-arrow" aria-hidden="true">←</span>
                  </a>
                ))}
              </nav>
            </section>
          </div>
        </div>

        <aside className="tp-overview-note" aria-label="ملاحظة حول البيانات">
          <strong>تنويه</strong>
          <span>جميع الأعداد والحالات الظاهرة هنا مصطنعة لأغراض المعاينة فقط، ولا تمثل بيانات حية أو سجلات عيادات فعلية.</span>
        </aside>
      </div>
    </PlatformShell>
  );
}
