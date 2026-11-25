import { useState } from 'react';
import { PlatformShell } from './_shared/PlatformShell';

type PackageKey = 'lite' | 'pro' | 'customize';

type ServicePackage = {
  key: PackageKey;
  name: string;
  descriptor: string;
  price: string;
  cadence: string;
  status: 'متاح' | 'مخفي';
  details: string[];
  accent: string;
};

const initialPackages: ServicePackage[] = [
  {
    key: 'lite',
    name: 'Lite',
    descriptor: 'الأساسيات للانطلاق',
    price: '١٬٢٥٠',
    cadence: 'شهريًا',
    status: 'متاح',
    details: ['إعداد مساحة العيادة', 'ملف تعريفي وساعات العمل', 'دعم عبر مركز المساعدة'],
    accent: 'sage',
  },
  {
    key: 'pro',
    name: 'Pro',
    descriptor: 'تشغيل أكثر تكاملًا',
    price: '٢٬٤٠٠',
    cadence: 'شهريًا',
    status: 'متاح',
    details: ['كل مزايا Lite', 'إعدادات تشغيل موسّعة', 'جلسة تهيئة عن بُعد'],
    accent: 'forest',
  },
  {
    key: 'customize',
    name: 'Customize',
    descriptor: 'نطاق عمل يُحدّد بالتوافق',
    price: 'حسب النطاق',
    cadence: 'عرض مخصص',
    status: 'متاح',
    details: ['تحديد الاحتياج قبل التسعير', 'نطاق وجدول تنفيذ متفق عليه', 'مراجعة مستقلة قبل التفعيل'],
    accent: 'brass',
  },
];

export function Catalog() {
  const [intakeOpen, setIntakeOpen] = useState(true);
  const [terms, setTerms] = useState({ currency: 'ر.س', tax: '15', response: 'يومي عمل', note: 'تُراجع تفاصيل النطاق قبل اعتماد أي عرض.' });
  const [packages, setPackages] = useState(initialPackages);
  const [editingPackage, setEditingPackage] = useState<PackageKey | null>(null);
  const [message, setMessage] = useState('');
  const [savedAt, setSavedAt] = useState('آخر حفظ تجريبي · اليوم ١٠:٤٢ ص');

  const saveTerms = () => {
    setSavedAt('حُفظت التغييرات التجريبية · الآن');
    setMessage('تم حفظ شروط العرض في هذه المعاينة فقط.');
    window.setTimeout(() => setMessage(''), 3600);
  };

  const updatePackage = (key: PackageKey, field: 'price' | 'descriptor', value: string) => {
    setPackages((items) => items.map((item) => item.key === key ? { ...item, [field]: value } : item));
  };

  const togglePackageStatus = (key: PackageKey) => {
    setPackages((items) => items.map((item) => item.key === key ? { ...item, status: item.status === 'متاح' ? 'مخفي' : 'متاح' } : item));
  };

  return (
    <PlatformShell
      active="catalog"
      title="استقبال الطلبات"
      description="إدارة ظهور مسار الطلبات وباقات الخدمة وشروطها التجارية."
    >
      <div className="tp-catalog">
        <style>{`
          .tp-catalog { display:grid; gap:17px; color:var(--tp-ink); }
          .tp-catalog * { box-sizing:border-box; }
          .tp-catalog button, .tp-catalog input, .tp-catalog textarea { font:inherit; }
          .tp-catalog .cat-hero { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:20px; padding:18px 20px; border:1px solid #d9e2d7; border-radius:10px; background:linear-gradient(110deg,#e6eee5 0%,#f6f5ed 72%); }
          .tp-catalog .cat-hero-copy { display:flex; align-items:flex-start; gap:14px; }
          .tp-catalog .cat-mark { display:grid; place-items:center; flex:none; width:42px; height:42px; border:1px solid #c8d8ca; border-radius:9px; color:#285240; background:#f8faf5; font-size:19px; }
          .tp-catalog .cat-hero h2 { margin:0; color:#294b3c; font-size:15px; }
          .tp-catalog .cat-hero p { max-width:620px; margin:4px 0 0; color:#68776c; font-size:11px; }
          .tp-catalog .cat-switch-area { display:grid; justify-items:end; gap:6px; }
          .tp-catalog .cat-switch-line { display:flex; align-items:center; gap:10px; color:#586b5d; font-size:10px; font-weight:700; }
          .tp-catalog .cat-switch { position:relative; width:48px; height:26px; padding:0; border:1px solid #b5c5b8; border-radius:99px; background:#d5ddd5; cursor:pointer; transition:background .18s ease; }
          .tp-catalog .cat-switch[aria-checked="true"] { border-color:#1f5143; background:#1f5143; }
          .tp-catalog .cat-switch::after { position:absolute; top:3px; right:3px; width:18px; height:18px; border-radius:50%; background:#fffefa; content:""; transition:transform .18s ease; }
          .tp-catalog .cat-switch[aria-checked="true"]::after { transform:translateX(-22px); }
          .tp-catalog .cat-switch-note { color:#829087; font-size:9px; }
          .tp-catalog .cat-columns { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(260px,.8fr); gap:15px; align-items:start; }
          .tp-catalog .cat-panel { min-width:0; overflow:hidden; border:1px solid var(--tp-line); border-radius:9px; background:var(--tp-surface); }
          .tp-catalog .cat-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding:14px 16px; border-bottom:1px solid #e8e9e1; }
          .tp-catalog .cat-head h2 { margin:0; color:#304e40; font-size:14px; }
          .tp-catalog .cat-head p { margin:3px 0 0; color:#7a877e; font-size:10px; }
          .tp-catalog .cat-body { padding:15px 16px; }
          .tp-catalog .cat-fields { display:grid; grid-template-columns:1fr 1fr; gap:11px 13px; }
          .tp-catalog .cat-field { display:grid; gap:5px; color:#627167; font-size:10px; font-weight:700; }
          .tp-catalog .cat-field input, .tp-catalog .cat-field textarea { width:100%; min-height:37px; padding:7px 10px; border:1px solid #dfe3da; border-radius:6px; color:#31483b; background:#fffefa; font-size:11px; }
          .tp-catalog .cat-field textarea { min-height:62px; resize:vertical; }
          .tp-catalog .cat-field.full { grid-column:1/-1; }
          .tp-catalog .cat-select { display:flex; align-items:center; gap:8px; }
          .tp-catalog .cat-select select { width:100%; min-height:37px; padding:7px 10px; border:1px solid #dfe3da; border-radius:6px; color:#31483b; background:#fffefa; font-size:11px; }
          .tp-catalog .cat-terms-foot { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-top:14px; padding-top:12px; border-top:1px solid #ecece5; }
          .tp-catalog .cat-save-meta { color:#859087; font-size:9px; }
          .tp-catalog .cat-policy { display:grid; gap:12px; }
          .tp-catalog .cat-policy-item { display:flex; align-items:flex-start; gap:10px; padding-bottom:11px; border-bottom:1px solid #ecece5; }
          .tp-catalog .cat-policy-item:last-child { padding-bottom:0; border-bottom:0; }
          .tp-catalog .cat-policy-icon { display:grid; place-items:center; flex:none; width:26px; height:26px; border-radius:7px; color:#41644e; background:#eaf0e8; font-size:11px; }
          .tp-catalog .cat-policy-item strong { display:block; color:#3d5948; font-size:11px; }
          .tp-catalog .cat-policy-item small { display:block; margin-top:2px; color:#818c83; font-size:9px; line-height:1.55; }
          .tp-catalog .cat-package-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
          .tp-catalog .cat-package { position:relative; display:flex; flex-direction:column; min-width:0; padding:15px; border:1px solid #dfe3da; border-radius:8px; background:#fffefa; transition:transform .16s ease,border-color .16s ease; }
          .tp-catalog .cat-package:hover { transform:translateY(-2px); border-color:#b8c9b9; }
          .tp-catalog .cat-package.sage { border-top:3px solid #99ae95; }
          .tp-catalog .cat-package.forest { border-top:3px solid #1f5143; background:#f8faf6; }
          .tp-catalog .cat-package.brass { border-top:3px solid #ad8750; }
          .tp-catalog .cat-package-top { display:flex; justify-content:space-between; gap:8px; align-items:center; }
          .tp-catalog .cat-package-name { color:#2c4939; font:700 15px/1.3 ui-monospace,monospace; direction:ltr; text-align:right; }
          .tp-catalog .cat-package .tp-status { font-size:9px; }
          .tp-catalog .cat-package h3 { margin:11px 0 1px; color:#405c49; font-size:12px; }
          .tp-catalog .cat-package-desc { min-height:20px; margin:0; color:#7c887e; font-size:9px; }
          .tp-catalog .cat-price { display:flex; align-items:baseline; gap:5px; margin:13px 0 10px; color:#284c3b; }
          .tp-catalog .cat-price strong { font-size:21px; line-height:1; }
          .tp-catalog .cat-price span { color:#7c897e; font-size:9px; }
          .tp-catalog .cat-price em { font-style:normal; font-size:12px; }
          .tp-catalog .cat-package ul { display:grid; gap:7px; margin:0 0 15px; padding:0; list-style:none; }
          .tp-catalog .cat-package li { display:flex; gap:7px; color:#657369; font-size:10px; line-height:1.5; }
          .tp-catalog .cat-package li::before { flex:none; color:#6d8c70; content:"—"; }
          .tp-catalog .cat-package-actions { display:flex; gap:7px; margin-top:auto; padding-top:10px; border-top:1px solid #ecece5; }
          .tp-catalog .cat-package-actions button { flex:1; }
          .tp-catalog .cat-package-edit { display:grid; gap:8px; margin:1px 0 11px; }
          .tp-catalog .cat-package-edit label { display:grid; gap:3px; color:#758176; font-size:9px; }
          .tp-catalog .cat-package-edit input { min-height:32px; padding:5px 8px; border:1px solid #dfe3da; border-radius:5px; color:#31483b; background:#fffefa; font-size:10px; }
          .tp-catalog .cat-footer-note { display:flex; align-items:center; gap:9px; padding:10px 13px; border-inline-start:2px solid #ad8750; color:#75684e; background:#f7f3e8; font-size:10px; line-height:1.65; }
          .tp-catalog .cat-footer-note b { color:#695936; font-size:11px; white-space:nowrap; }
          .tp-catalog .cat-toast { padding:9px 12px; border:1px solid #cbdccd; border-radius:7px; color:#315943; background:#edf4eb; font-size:11px; }
          .tp-catalog .tp-quiet-button { cursor:pointer; }
          .tp-catalog .tp-quiet-button:hover, .tp-catalog .tp-secondary-button:hover { background:#f0f4ee; }
          .tp-catalog .tp-primary-button:hover { background:#28634f; }
          .tp-catalog button:focus-visible, .tp-catalog input:focus-visible, .tp-catalog textarea:focus-visible, .tp-catalog select:focus-visible { outline:3px solid rgb(173 135 80 / 45%); outline-offset:2px; }
          @media(max-width:900px) { .tp-catalog .cat-columns { grid-template-columns:1fr; } }
          @media(max-width:680px) { .tp-catalog .cat-hero { grid-template-columns:1fr; } .tp-catalog .cat-switch-area { justify-items:start; padding-inline-start:56px; } .tp-catalog .cat-package-grid { grid-template-columns:1fr; } .tp-catalog .cat-package { padding:14px; } .tp-catalog .cat-fields { grid-template-columns:1fr; } .tp-catalog .cat-field.full { grid-column:auto; } .tp-catalog .cat-terms-foot { align-items:flex-start; flex-direction:column; } .tp-catalog .cat-footer-note { align-items:flex-start; flex-direction:column; gap:3px; } }
        `}</style>

        <section className="cat-hero" aria-labelledby="intake-title">
          <div className="cat-hero-copy">
            <span className="cat-mark" aria-hidden="true">↗</span>
            <div>
              <h2 id="intake-title">مسار استقبال الطلبات</h2>
              <p>تحكّم في إتاحة تقديم طلب اهتمام بالخدمات. عند الإيقاف، تبقى إعدادات الباقات محفوظة ولا يظهر المسار للزوار.</p>
            </div>
          </div>
          <div className="cat-switch-area">
            <div className="cat-switch-line">
              <span>{intakeOpen ? 'الاستقبال مفتوح' : 'الاستقبال متوقف'}</span>
              <button
                className="cat-switch"
                type="button"
                role="switch"
                aria-checked={intakeOpen}
                aria-label="تغيير حالة استقبال الطلبات"
                onClick={() => {
                  setIntakeOpen((open) => !open);
                  setMessage(intakeOpen ? 'أُوقف مسار الاستقبال في هذه المعاينة.' : 'فُتح مسار الاستقبال في هذه المعاينة.');
                  window.setTimeout(() => setMessage(''), 3600);
                }}
              />
            </div>
            <span className="cat-switch-note">تغيير محلي للمعاينة · لا يُرسل أو ينشر بيانات</span>
          </div>
        </section>

        {message && <div className="cat-toast" role="status">{message}</div>}

        <div className="cat-columns">
          <section className="cat-panel" aria-labelledby="terms-title">
            <div className="cat-head">
              <div>
                <h2 id="terms-title">الشروط التجارية</h2>
                <p>قيم إرشادية قابلة للتحرير قبل اعتمادها في مسار العمل.</p>
              </div>
              <span className="tp-status pending">مسودة تجريبية</span>
            </div>
            <div className="cat-body">
              <div className="cat-fields">
                <label className="cat-field">
                  العملة المعروضة
                  <select value={terms.currency} onChange={(event) => setTerms({ ...terms, currency: event.target.value })}>
                    <option>ر.س</option>
                    <option>د.إ</option>
                    <option>د.ك</option>
                  </select>
                </label>
                <label className="cat-field">
                  ضريبة القيمة المضافة (%)
                  <input inputMode="decimal" value={terms.tax} onChange={(event) => setTerms({ ...terms, tax: event.target.value })} aria-label="نسبة الضريبة" />
                </label>
                <label className="cat-field">
                  زمن الرد الاسترشادي
                  <select value={terms.response} onChange={(event) => setTerms({ ...terms, response: event.target.value })}>
                    <option>يوم عمل واحد</option>
                    <option>يومي عمل</option>
                    <option>ثلاثة أيام عمل</option>
                  </select>
                </label>
                <label className="cat-field full">
                  ملاحظة تجارية للعرض
                  <textarea value={terms.note} onChange={(event) => setTerms({ ...terms, note: event.target.value })} />
                </label>
              </div>
              <div className="cat-terms-foot">
                <span className="cat-save-meta">{savedAt}</span>
                <button className="tp-primary-button" type="button" onClick={saveTerms}>حفظ التغييرات</button>
              </div>
            </div>
          </section>

          <section className="cat-panel" aria-labelledby="guardrails-title">
            <div className="cat-head">
              <div>
                <h2 id="guardrails-title">ضوابط العرض</h2>
                <p>إعدادات الإدارة لا تعرض بيانات مقدمي الطلبات.</p>
              </div>
            </div>
            <div className="cat-body cat-policy">
              <div className="cat-policy-item">
                <span className="cat-policy-icon" aria-hidden="true">١</span>
                <div><strong>لا توجد طلبات في هذه الصفحة</strong><small>تقتصر هذه المساحة على إعدادات الاستقبال والباقات التجارية.</small></div>
              </div>
              <div className="cat-policy-item">
                <span className="cat-policy-icon" aria-hidden="true">٢</span>
                <div><strong>لا تحصيل أو اعتماد مالي</strong><small>الأسعار إرشادية، ولا تُنفّذ أي عملية دفع أو تعاقد من هنا.</small></div>
              </div>
              <div className="cat-policy-item">
                <span className="cat-policy-icon" aria-hidden="true">٣</span>
                <div><strong>تغييرات المعاينة محلية</strong><small>تحتاج التغييرات إلى مسار مراجعة مستقل قبل أي نشر فعلي.</small></div>
              </div>
            </div>
          </section>
        </div>

        <section className="cat-panel" aria-labelledby="packages-title">
          <div className="cat-head">
            <div>
              <h2 id="packages-title">باقات الخدمات</h2>
              <p>إدارة العرض المختصر لكل باقة · جميع القيم تجريبية وغير ملزمة.</p>
            </div>
            <span className="tp-status">{packages.filter((item) => item.status === 'متاح').length} باقات ظاهرة</span>
          </div>
          <div className="cat-body">
            <div className="cat-package-grid">
              {packages.map((item) => (
                <article className={`cat-package ${item.accent}`} key={item.key}>
                  <div className="cat-package-top">
                    <span className="cat-package-name">{item.name}</span>
                    <span className={`tp-status ${item.status === 'مخفي' ? 'inactive' : ''}`}>{item.status}</span>
                  </div>
                  <h3>{item.descriptor}</h3>
                  <p className="cat-package-desc">{item.key === 'lite' ? 'للاحتياج التشغيلي الأساسي' : item.key === 'pro' ? 'للفرق ذات المتطلبات الأوسع' : 'للجهات ذات النطاق الخاص'}</p>
                  <div className="cat-price"><strong>{item.price}</strong><span>{item.key !== 'customize' && <em>{terms.currency}</em>} · {item.cadence}</span></div>
                  {editingPackage === item.key ? (
                    <div className="cat-package-edit">
                      <label>وصف الباقة<input value={item.descriptor} onChange={(event) => updatePackage(item.key, 'descriptor', event.target.value)} /></label>
                      <label>السعر الإرشادي<input value={item.price} onChange={(event) => updatePackage(item.key, 'price', event.target.value)} /></label>
                    </div>
                  ) : (
                    <ul>{item.details.map((detail) => <li key={detail}>{detail}</li>)}</ul>
                  )}
                  <div className="cat-package-actions">
                    <button className="tp-quiet-button" type="button" onClick={() => setEditingPackage(editingPackage === item.key ? null : item.key)}>
                      {editingPackage === item.key ? 'إنهاء التحرير' : 'تحرير'}
                    </button>
                    <button className="tp-quiet-button" type="button" onClick={() => togglePackageStatus(item.key)}>
                      {item.status === 'متاح' ? 'إخفاء الباقة' : 'إظهار الباقة'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <div className="cat-footer-note">
          <b>قبل النشر</b>
          <span>راجع شروط التسعير والوصف مع أصحاب الصلاحية. هذه الصفحة نموذج لإدارة الكتالوج، وليست صندوق طلبات أو واجهة لإدارة ملفات العملاء.</span>
        </div>
      </div>
    </PlatformShell>
  );
}
