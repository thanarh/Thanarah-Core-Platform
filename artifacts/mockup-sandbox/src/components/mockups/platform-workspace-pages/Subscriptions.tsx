import { useMemo, useState } from 'react';
import { PlatformShell } from './_shared/PlatformShell';

type SubscriptionStatus = 'active' | 'suspended' | 'expired';
type Subscription = {
  clinic: string;
  region: string;
  reference: string;
  status: SubscriptionStatus;
  statusLabel: string;
  since: string;
  until: string;
  detail: string;
};

const subscriptions: Subscription[] = [
  {
    clinic: 'عيادات رِواء الطبية',
    region: 'الرياض',
    reference: 'SUB-2048',
    status: 'active',
    statusLabel: 'نشط',
    since: '١٢ فبراير ٢٠٢٥',
    until: '١١ فبراير ٢٠٢٦',
    detail: 'الحالة الفعلية للاشتراك',
  },
  {
    clinic: 'مجمع واحة العافية',
    region: 'جدة',
    reference: 'SUB-2051',
    status: 'suspended',
    statusLabel: 'موقوف مؤقتًا',
    since: '٠٣ يونيو ٢٠٢٤',
    until: '٠٢ يونيو ٢٠٢٥',
    detail: 'الوصول موقوف حتى المراجعة',
  },
  {
    clinic: 'مركز نبض التخصصي',
    region: 'الدمام',
    reference: 'SUB-2054',
    status: 'active',
    statusLabel: 'نشط',
    since: '٢٨ أغسطس ٢٠٢٥',
    until: '٢٧ أغسطس ٢٠٢٦',
    detail: 'الحالة الفعلية للاشتراك',
  },
  {
    clinic: 'عيادات المدى للرعاية',
    region: 'المدينة المنورة',
    reference: 'SUB-2058',
    status: 'expired',
    statusLabel: 'منتهي',
    since: '١٧ يناير ٢٠٢٤',
    until: '١٦ يناير ٢٠٢٥',
    detail: 'انتهت مدة الاشتراك',
  },
  {
    clinic: 'مركز سُبل الصحي',
    region: 'مكة المكرمة',
    reference: 'SUB-2062',
    status: 'active',
    statusLabel: 'نشط',
    since: '٠٩ أكتوبر ٢٠٢٥',
    until: '٠٨ أكتوبر ٢٠٢٦',
    detail: 'الحالة الفعلية للاشتراك',
  },
  {
    clinic: 'مجمع أفق الطبي',
    region: 'الخبر',
    reference: 'SUB-2067',
    status: 'suspended',
    statusLabel: 'موقوف مؤقتًا',
    since: '٢١ مارس ٢٠٢٥',
    until: '٢٠ مارس ٢٠٢٦',
    detail: 'الوصول موقوف حتى المراجعة',
  },
  {
    clinic: 'عيادات رُكن للرعاية',
    region: 'أبها',
    reference: 'SUB-2070',
    status: 'expired',
    statusLabel: 'منتهي',
    since: '٠٥ ديسمبر ٢٠٢٣',
    until: '٠٤ ديسمبر ٢٠٢٤',
    detail: 'انتهت مدة الاشتراك',
  },
];

const filters: { value: SubscriptionStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'active', label: 'نشطة' },
  { value: 'suspended', label: 'موقوفة' },
  { value: 'expired', label: 'منتهية' },
];

export function Subscriptions() {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<SubscriptionStatus | 'all'>('all');

  const filteredSubscriptions = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('ar');
    return subscriptions.filter((subscription) => {
      const matchesStatus = statusFilter === 'all' || subscription.status === statusFilter;
      const matchesQuery =
        !normalizedQuery ||
        `${subscription.clinic} ${subscription.region} ${subscription.reference}`
          .toLocaleLowerCase('ar')
          .includes(normalizedQuery);
      return matchesStatus && matchesQuery;
    });
  }, [query, statusFilter]);

  const counts = useMemo(
    () => ({
      all: subscriptions.length,
      active: subscriptions.filter((item) => item.status === 'active').length,
      suspended: subscriptions.filter((item) => item.status === 'suspended').length,
      expired: subscriptions.filter((item) => item.status === 'expired').length,
    }),
    [],
  );

  return (
    <PlatformShell
      active="subscriptions"
      title="الاشتراكات"
      description="متابعة الحالة الفعلية لاشتراكات العيادات ضمن مساحة إدارة المنصة."
    >
      <style>{`
        .subs-page { display: grid; gap: 16px; }
        .subs-intro {
          display: flex; align-items: center; justify-content: space-between; gap: 18px;
          padding: 14px 16px; border: 1px solid #dce4d9; border-radius: 8px;
          background: linear-gradient(105deg, #eaf0e8 0%, #f7f6ee 76%);
        }
        .subs-intro-copy { display: flex; align-items: flex-start; gap: 12px; }
        .subs-mark {
          display: grid; place-items: center; flex: 0 0 34px; height: 34px;
          border: 1px solid #cfdbcd; border-radius: 8px; color: #285240; background: #f8faf4;
        }
        .subs-mark svg { width: 17px; height: 17px; }
        .subs-intro strong { display: block; color: #304e40; font-size: 12px; }
        .subs-intro p { margin: 3px 0 0; color: #718076; font-size: 10px; }
        .subs-snapshot {
          display: flex; align-items: center; gap: 8px; flex: 0 0 auto;
          padding: 6px 9px; border: 1px solid #d8e1d5; border-radius: 6px;
          color: #53705e; background: rgb(255 254 250 / 76%); font-size: 9px;
        }
        .subs-snapshot span { width: 6px; height: 6px; border-radius: 50%; background: #879e82; }
        .subs-overview {
          display: grid; grid-template-columns: minmax(190px, 1.35fr) repeat(3, minmax(110px, .8fr));
          gap: 10px;
        }
        .subs-total, .subs-stat {
          min-height: 82px; padding: 12px 14px; border: 1px solid #dfe3da; border-radius: 8px;
          background: #fffefa;
        }
        .subs-total { position: relative; overflow: hidden; border-color: #d4dfd2; background: #e8efe6; }
        .subs-total::after {
          position: absolute; left: 14px; bottom: -23px; width: 74px; height: 74px;
          border: 1px solid rgb(68 111 81 / 15%); border-radius: 50%; content: '';
          box-shadow: 0 0 0 10px rgb(68 111 81 / 4%), 0 0 0 20px rgb(68 111 81 / 3%);
        }
        .subs-total span, .subs-stat span { display: block; color: #718076; font-size: 10px; }
        .subs-total strong { display: block; margin-top: 2px; color: #285240; font-size: 25px; line-height: 1.2; }
        .subs-total small { display: block; margin-top: 2px; color: #7c8b7e; font-size: 9px; }
        .subs-stat { display: flex; flex-direction: column; justify-content: space-between; }
        .subs-stat-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .subs-stat i { display: block; width: 7px; height: 7px; border-radius: 50%; background: #77977b; }
        .subs-stat strong { color: #3a5545; font-size: 22px; line-height: 1.1; }
        .subs-stat.suspended i { background: #bd965d; }
        .subs-stat.expired i { background: #ae7163; }
        .subs-stat.suspended strong { color: #806331; }
        .subs-stat.expired strong { color: #84544b; }
        .subs-panel { overflow: hidden; }
        .subs-panel .tp-panel-head { align-items: center; }
        .subs-result-count { padding: 4px 8px; border: 1px solid #e1e4dc; border-radius: 99px; color: #76847a; background: #f8f8f2; font-size: 9px; white-space: nowrap; }
        .subs-toolbar { display: grid; gap: 11px; padding: 12px 15px; border-bottom: 1px solid #e8e9e1; }
        .subs-toolbar .tp-search { flex-basis: auto; width: 100%; }
        .subs-filters { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
        .subs-filter {
          display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 4px 9px;
          border: 1px solid transparent; border-radius: 6px; color: #77847b; background: transparent;
          font: 700 10px/1.4 ThanarahTajawal, sans-serif; cursor: pointer;
          transition: color .14s ease, background-color .14s ease, border-color .14s ease;
        }
        .subs-filter:hover { color: #355444; background: #f2f4ee; }
        .subs-filter[aria-pressed='true'] { border-color: #d6e1d4; color: #285240; background: #eaf0e8; }
        .subs-filter small { min-width: 16px; text-align: center; color: #8a968b; font-size: 9px; }
        .subs-table { min-width: 690px; }
        .subs-table th { white-space: nowrap; }
        .subs-clinic { display: flex; align-items: center; gap: 10px; min-width: 190px; }
        .subs-clinic-mark {
          display: grid; place-items: center; flex: 0 0 31px; height: 31px; border: 1px solid #e0e5dc;
          border-radius: 7px; color: #54715e; background: #f1f4ed; font-size: 11px; font-weight: 800;
        }
        .subs-ref { direction: ltr; unicode-bidi: isolate; color: #748178; font: 9px ui-monospace, monospace; }
        .subs-status { display: inline-flex; align-items: center; gap: 6px; }
        .subs-status::before { width: 5px; height: 5px; border-radius: 50%; background: currentColor; content: ''; }
        .subs-dates { white-space: nowrap; }
        .subs-date-label { color: #98a198; font-size: 9px; }
        .subs-empty { display: grid; justify-items: center; gap: 5px; min-height: 182px; padding: 28px 16px; text-align: center; }
        .subs-empty-mark { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid #e0e5dc; border-radius: 50%; color: #738578; background: #f4f5ef; }
        .subs-empty-mark svg { width: 15px; height: 15px; }
        .subs-empty strong { color: #405b49; font-size: 12px; }
        .subs-empty p { margin: 0; color: #879188; font-size: 10px; }
        .subs-footnote { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 0 2px; color: #82775d; font-size: 10px; }
        .subs-footnote span { flex: 0 0 auto; color: #ad8750; font-size: 13px; line-height: 1.3; }
        @media (min-width: 900px) { .subs-toolbar { grid-template-columns: minmax(230px, 1fr) auto; align-items: center; } }
        @media (max-width: 600px) {
          .subs-page { gap: 12px; }
          .subs-intro { align-items: flex-start; flex-direction: column; gap: 10px; padding: 12px; }
          .subs-snapshot { margin-inline-start: 46px; }
          .subs-overview { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
          .subs-total { grid-column: 1 / -1; min-height: 70px; }
          .subs-stat { min-height: 70px; padding: 9px; }
          .subs-stat span { font-size: 9px; }
          .subs-stat strong { font-size: 19px; }
          .subs-panel .tp-panel-head { align-items: flex-start; }
          .subs-panel .tp-table th, .subs-panel .tp-table td { padding: 10px 9px; }
        }
      `}</style>

      <div className="subs-page">
        <section className="subs-intro" aria-label="ملخص إدارة الاشتراكات">
          <div className="subs-intro-copy">
            <span className="subs-mark" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="none">
                <path d="M5 3.5h7l3 3v10H5v-13Z" stroke="currentColor" strokeWidth="1.4" />
                <path d="M12 3.8v3h2.8M7.5 10h5M7.5 13h5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </span>
            <div>
              <strong>نظرة موحّدة على الاشتراكات</strong>
              <p>الحالة المعروضة تعكس وضع الوصول الفعلي، لا تاريخ الاشتراك وحده.</p>
            </div>
          </div>
          <div className="subs-snapshot"><span aria-hidden="true" /> لقطة توضيحية · بيانات اصطناعية</div>
        </section>

        <section className="subs-overview" aria-label="ملخص حالات الاشتراك">
          <div className="subs-total">
            <span>إجمالي السجلات المعروضة</span>
            <strong>{counts.all.toLocaleString('ar')}</strong>
            <small>عيادات تجريبية ضمن هذه المعاينة</small>
          </div>
          <div className="subs-stat">
            <div className="subs-stat-top"><span>نشطة</span><i aria-hidden="true" /></div>
            <strong>{counts.active.toLocaleString('ar')}</strong>
          </div>
          <div className="subs-stat suspended">
            <div className="subs-stat-top"><span>موقوفة مؤقتًا</span><i aria-hidden="true" /></div>
            <strong>{counts.suspended.toLocaleString('ar')}</strong>
          </div>
          <div className="subs-stat expired">
            <div className="subs-stat-top"><span>منتهية</span><i aria-hidden="true" /></div>
            <strong>{counts.expired.toLocaleString('ar')}</strong>
          </div>
        </section>

        <section className="tp-panel subs-panel" aria-labelledby="subs-list-title">
          <div className="tp-panel-head">
            <div>
              <h2 id="subs-list-title">سجل الاشتراكات</h2>
              <p>ابحث باسم العيادة أو المدينة أو مرجع الاشتراك.</p>
            </div>
            <span className="subs-result-count" aria-live="polite">
              {filteredSubscriptions.length.toLocaleString('ar')} من {counts.all.toLocaleString('ar')}
            </span>
          </div>
          <div className="subs-toolbar">
            <label className="sr-only" htmlFor="subscription-search">بحث في الاشتراكات</label>
            <input
              id="subscription-search"
              className="tp-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="اكتب اسم العيادة أو المدينة أو المرجع"
              autoComplete="off"
            />
            <div className="subs-filters" role="group" aria-label="تصفية حسب حالة الاشتراك">
              {filters.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className="subs-filter"
                  aria-pressed={statusFilter === filter.value}
                  onClick={() => setStatusFilter(filter.value)}
                >
                  {filter.label}
                  <small>{counts[filter.value].toLocaleString('ar')}</small>
                </button>
              ))}
            </div>
          </div>
          {filteredSubscriptions.length ? (
            <div className="tp-table-wrap">
              <table className="tp-table subs-table">
                <caption className="sr-only">قائمة توضيحية باشتراكات عيادات وحالاتها الفعلية</caption>
                <thead>
                  <tr>
                    <th scope="col">العيادة</th>
                    <th scope="col">الحالة الفعلية</th>
                    <th scope="col">بداية الاشتراك</th>
                    <th scope="col">نهاية الاشتراك</th>
                    <th scope="col">المرجع</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubscriptions.map((subscription) => (
                    <tr key={subscription.reference}>
                      <td>
                        <div className="subs-clinic">
                          <span className="subs-clinic-mark" aria-hidden="true">{subscription.clinic.slice(0, 1)}</span>
                          <span>
                            <strong>{subscription.clinic}</strong>
                            <small>{subscription.region}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className={`tp-status ${subscription.status === 'suspended' ? 'pending' : subscription.status === 'expired' ? 'inactive' : ''} subs-status`}>
                          {subscription.statusLabel}
                        </span>
                        <small>{subscription.detail}</small>
                      </td>
                      <td className="subs-dates">{subscription.since}</td>
                      <td className="subs-dates">{subscription.until}</td>
                      <td><span className="subs-ref">{subscription.reference}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="subs-empty" role="status">
              <span className="subs-empty-mark" aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="none"><circle cx="8.8" cy="8.8" r="5.3" stroke="currentColor" strokeWidth="1.4" /><path d="m13 13 3.4 3.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
              </span>
              <strong>لا توجد اشتراكات مطابقة</strong>
              <p>جرّب عبارة بحث مختلفة أو اختر حالة أخرى.</p>
            </div>
          )}
        </section>

        <p className="subs-footnote"><span aria-hidden="true">i</span> جميع الأسماء والمراجع والتواريخ هنا اصطناعية لأغراض معاينة الواجهة فقط، ولا تمثل بيانات إنتاجية.</p>
      </div>
    </PlatformShell>
  );
}
