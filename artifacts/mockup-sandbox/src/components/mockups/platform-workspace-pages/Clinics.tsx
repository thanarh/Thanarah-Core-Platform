import { useMemo, useState, type FormEvent } from 'react';
import { PlatformShell } from './_shared/PlatformShell';
import './Clinics.css';

type ClinicStatus = 'نشطة' | 'قيد التهيئة' | 'موقوفة';

type Clinic = {
  id: string;
  name: string;
  slug: string;
  city: string;
  status: ClinicStatus;
  since: string;
  plan: string;
  storage: string;
};

const seedClinics: Clinic[] = [
  { id: 'TH-2041', name: 'عيادات نَسَق', slug: 'nasaq-clinics', city: 'الرياض', status: 'نشطة', since: '١٢ فبراير ٢٠٢٤', plan: 'الرعاية الأساسية', storage: 'جاهز' },
  { id: 'TH-2038', name: 'مركز سُرى الصحي', slug: 'sura-health', city: 'جدة', status: 'نشطة', since: '٢٨ يناير ٢٠٢٤', plan: 'الرعاية المتقدمة', storage: 'جاهز' },
  { id: 'TH-2032', name: 'عيادات مدى', slug: 'mada-clinics', city: 'الدمام', status: 'قيد التهيئة', since: '١٧ يناير ٢٠٢٤', plan: 'الرعاية الأساسية', storage: 'بانتظار الإعداد' },
  { id: 'TH-2026', name: 'مجمع أُلفة الطبي', slug: 'ulfa-medical', city: 'المدينة المنورة', status: 'نشطة', since: '٠٩ يناير ٢٠٢٤', plan: 'الرعاية المتقدمة', storage: 'جاهز' },
  { id: 'TH-2019', name: 'عيادات رِواء', slug: 'riwaa-clinics', city: 'أبها', status: 'موقوفة', since: '٢٢ ديسمبر ٢٠٢٣', plan: 'الرعاية الأساسية', storage: 'جاهز' },
  { id: 'TH-2014', name: 'مركز توازن الطبي', slug: 'tawazon-care', city: 'مكة المكرمة', status: 'نشطة', since: '١٤ ديسمبر ٢٠٢٣', plan: 'الرعاية الأساسية', storage: 'جاهز' },
];

function statusClass(status: ClinicStatus) {
  if (status === 'قيد التهيئة') return 'pending';
  if (status === 'موقوفة') return 'inactive';
  return '';
}

export function Clinics() {
  const [clinics, setClinics] = useState(seedClinics);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('الكل');
  const [selectedId, setSelectedId] = useState(seedClinics[0].id);
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const visibleClinics = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('ar');
    return clinics.filter((clinic) => {
      const matchesText = !term || `${clinic.name} ${clinic.slug} ${clinic.city}`.toLocaleLowerCase('ar').includes(term);
      const matchesStatus = statusFilter === 'الكل' || clinic.status === statusFilter;
      return matchesText && matchesStatus;
    });
  }, [clinics, search, statusFilter]);

  const selectedClinic = clinics.find((clinic) => clinic.id === selectedId) ?? visibleClinics[0] ?? null;
  const activeCount = clinics.filter((clinic) => clinic.status === 'نشطة').length;
  const pendingCount = clinics.filter((clinic) => clinic.status === 'قيد التهيئة').length;
  const pausedCount = clinics.filter((clinic) => clinic.status === 'موقوفة').length;

  function createClinic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('clinicName') ?? '').trim();
    const city = String(form.get('clinicCity') ?? '').trim();
    const slug = String(form.get('clinicSlug') ?? '').trim();
    if (!name || !city || !slug) return;
    const nextClinic: Clinic = {
      id: `TH-${2042 + clinics.length - seedClinics.length}`,
      name,
      slug,
      city,
      status: 'قيد التهيئة',
      since: 'اليوم',
      plan: 'لم يُحدد بعد',
      storage: 'بانتظار الإعداد',
    };
    setClinics((current) => [nextClinic, ...current]);
    setSelectedId(nextClinic.id);
    setSearch('');
    setStatusFilter('الكل');
    setCreateOpen(false);
    setNotice(`أُضيفت ${name} إلى قائمة المعاينة.`);
  }

  return (
    <PlatformShell
      active="clinics"
      title="العيادات"
      description="دليل المؤسسات المسجّلة وحالة إعدادها على المنصة."
    >
      <div className="clinics-page">
        <section className="clinics-overview" aria-label="ملخص دليل العيادات">
          <div className="clinics-highlight">
            <div className="clinics-highlight-copy">
              <span>إجمالي المؤسسات في الدليل</span>
              <strong>{clinics.length.toLocaleString('ar')}</strong>
              <p>مؤسسات توضيحية لإظهار حالات الدليل وإدارته.</p>
            </div>
            <button className="tp-primary-button" type="button" onClick={() => { setNotice(''); setCreateOpen(true); }}>
              <span aria-hidden="true">＋</span>
              إنشاء عيادة
            </button>
          </div>
          <div className="clinics-mini-stats" aria-label="توزيع الحالات">
            <div className="clinics-mini-stat"><span>نشطة</span><strong>{activeCount.toLocaleString('ar')}</strong></div>
            <div className="clinics-mini-stat"><span>قيد التهيئة</span><strong>{pendingCount.toLocaleString('ar')}</strong></div>
            <div className="clinics-mini-stat"><span>موقوفة</span><strong>{pausedCount.toLocaleString('ar')}</strong></div>
            <div className="clinics-mini-stat"><span>مطابقة الآن</span><strong>{visibleClinics.length.toLocaleString('ar')}</strong></div>
          </div>
        </section>

        {notice && <div className="tp-notice" role="status">{notice} هذه الإضافة محلية للمعاينة فقط.</div>}

        <div className="clinics-directory-layout">
          <section className="tp-panel clinics-directory" aria-labelledby="clinic-directory-title">
            <div className="tp-panel-head">
              <div>
                <h2 id="clinic-directory-title">دليل العيادات</h2>
                <p>بحث سريع حسب الاسم أو المعرّف أو المدينة.</p>
              </div>
              <span className="tp-status">{visibleClinics.length.toLocaleString('ar')} نتيجة</span>
            </div>
            <div className="tp-toolbar">
              <label className="clinics-search-wrap">
                <span className="sr-only">ابحث عن عيادة</span>
                <input
                  className="tp-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="اسم العيادة، المعرّف، أو المدينة"
                  autoComplete="off"
                />
              </label>
              <label>
                <span className="sr-only">تصفية حسب الحالة</span>
                <select className="clinics-filter" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option>الكل</option>
                  <option>نشطة</option>
                  <option>قيد التهيئة</option>
                  <option>موقوفة</option>
                </select>
              </label>
              <span className="clinics-result-count" aria-live="polite">
                عرض {visibleClinics.length.toLocaleString('ar')} من {clinics.length.toLocaleString('ar')} عيادات توضيحية
              </span>
            </div>
            {visibleClinics.length ? (
              <div className="tp-table-wrap">
                <table className="tp-table clinics-table">
                  <thead>
                    <tr>
                      <th scope="col">العيادة</th>
                      <th scope="col">المدينة</th>
                      <th scope="col">تاريخ الإضافة</th>
                      <th scope="col">الحالة</th>
                      <th scope="col"><span className="sr-only">اختيار</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleClinics.map((clinic) => (
                      <tr key={clinic.id}>
                        <td>
                          <button className="clinics-name-button" type="button" onClick={() => setSelectedId(clinic.id)} aria-pressed={selectedClinic?.id === clinic.id}>
                            <span className="clinics-monogram" aria-hidden="true">{clinic.name.slice(0, 1)}</span>
                            <span>
                              <strong>{clinic.name}</strong>
                              <small dir="ltr">{clinic.slug}</small>
                            </span>
                          </button>
                        </td>
                        <td>{clinic.city}</td>
                        <td>{clinic.since}</td>
                        <td className="clinics-status-cell"><span className={`tp-status ${statusClass(clinic.status)}`}>{clinic.status}</span></td>
                        <td className="clinics-actions-cell">
                          <button className="tp-quiet-button" type="button" onClick={() => setSelectedId(clinic.id)} aria-label={`عرض ملخص ${clinic.name}`}>عرض</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="clinics-empty" role="status">
                <strong>لا توجد نتائج مطابقة</strong>
                <p>جرّب تعديل عبارة البحث أو اختيار حالة مختلفة.</p>
                <button className="tp-secondary-button" type="button" onClick={() => { setSearch(''); setStatusFilter('الكل'); }}>مسح البحث والتصفية</button>
              </div>
            )}
          </section>

          <aside className="tp-panel clinics-selected" aria-labelledby="selected-clinic-title">
            <div className="tp-panel-head">
              <div>
                <h2 id="selected-clinic-title">ملخص العيادة</h2>
                <p>تفاصيل توضيحية للعنصر المحدد.</p>
              </div>
              <span aria-hidden="true" className="tp-nav-icon">⌕</span>
            </div>
            <div className="tp-panel-body">
              {selectedClinic ? (
                <>
                  <div className="clinics-detail-top">
                    <span className="clinics-monogram" aria-hidden="true">{selectedClinic.name.slice(0, 1)}</span>
                    <div>
                      <strong>{selectedClinic.name}</strong>
                      <small dir="ltr">{selectedClinic.id} · {selectedClinic.slug}</small>
                    </div>
                  </div>
                  <dl className="clinics-detail-list">
                    <div className="clinics-detail-row"><dt>المدينة</dt><dd>{selectedClinic.city}</dd></div>
                    <div className="clinics-detail-row"><dt>حالة المنصة</dt><dd><span className={`tp-status ${statusClass(selectedClinic.status)}`}>{selectedClinic.status}</span></dd></div>
                    <div className="clinics-detail-row"><dt>الخطة</dt><dd>{selectedClinic.plan}</dd></div>
                    <div className="clinics-detail-row"><dt>التخزين</dt><dd>{selectedClinic.storage}</dd></div>
                    <div className="clinics-detail-row"><dt>تاريخ الإضافة</dt><dd>{selectedClinic.since}</dd></div>
                  </dl>
                  <div className="clinics-detail-note">بيانات العيادات وحالاتها في هذا العرض مصطنعة لأغراض المعاينة، وليست سجلات حقيقية.</div>
                </>
              ) : (
                <div className="clinics-empty">اختر عيادة لعرض ملخصها.</div>
              )}
            </div>
          </aside>
        </div>

        {createOpen && (
          <div className="clinics-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateOpen(false); }}>
            <section className="clinics-modal" role="dialog" aria-modal="true" aria-labelledby="create-clinic-title">
              <div className="clinics-modal-head">
                <div>
                  <h2 id="create-clinic-title">إضافة عيادة توضيحية</h2>
                  <p>أدخل بيانات تجريبية لإظهار حالة الإنشاء في الدليل.</p>
                </div>
                <button className="clinics-modal-close" type="button" aria-label="إغلاق" onClick={() => setCreateOpen(false)}>×</button>
              </div>
              <form onSubmit={createClinic}>
                <label className="tp-field">
                  اسم العيادة
                  <input name="clinicName" required maxLength={90} placeholder="مثال: عيادات أفق" autoFocus />
                </label>
                <label className="tp-field">
                  المدينة
                  <select name="clinicCity" required defaultValue="">
                    <option value="" disabled>اختر المدينة</option>
                    <option>الرياض</option><option>جدة</option><option>الدمام</option><option>المدينة المنورة</option><option>مكة المكرمة</option><option>أبها</option>
                  </select>
                </label>
                <label className="tp-field">
                  المعرّف المختصر
                  <input name="clinicSlug" required maxLength={64} dir="ltr" pattern="[a-z0-9-]+" placeholder="clinic-name" />
                </label>
                <p className="clinics-footnote">لن تُرسل هذه البيانات إلى خادم؛ الإضافة محلية ومؤقتة للمعاينة فقط.</p>
                <div className="clinics-modal-actions">
                  <button className="tp-primary-button" type="submit">إضافة إلى الدليل</button>
                  <button className="tp-secondary-button" type="button" onClick={() => setCreateOpen(false)}>إلغاء</button>
                </div>
              </form>
            </section>
          </div>
        )}
      </div>
    </PlatformShell>
  );
}
