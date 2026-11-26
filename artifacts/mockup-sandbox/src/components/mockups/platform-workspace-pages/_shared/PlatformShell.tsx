import type { ReactNode } from 'react';
import '../_group.css';

type PageKey = 'overview' | 'clinics' | 'subscriptions' | 'catalog' | 'access';

const navItems: { key: PageKey; route: string; label: string; icon: string; permission?: string }[] = [
  { key: 'overview', route: 'Overview', label: 'نظرة عامة', icon: '⌂' },
  { key: 'clinics', route: 'Clinics', label: 'العيادات', icon: '▤', permission: 'platform.read' },
  { key: 'subscriptions', route: 'Subscriptions', label: 'الاشتراكات', icon: '◷', permission: 'subscriptions.read' },
  { key: 'catalog', route: 'Catalog', label: 'استقبال الطلبات', icon: '↗', permission: 'platform.manage' },
  { key: 'access', route: 'Access', label: 'صلاحياتي', icon: '◈' },
];

export function PlatformShell({
  active,
  title,
  description,
  children,
}: {
  active: PageKey;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="thanarah-platform-preview" dir="rtl" lang="ar">
      <div className="tp-shell">
        <aside className="tp-sidebar">
          <a className="tp-brand" href="/__mockup/preview/platform-workspace-pages/Overview">
            <img src="/__mockup/assets/logo-mark.svg" alt="" />
            <span className="tp-brand-copy">
              <strong>ثنارة</strong>
              <small>THANARAH · PLATFORM</small>
            </span>
          </a>
          <div className="tp-workspace-label">مساحة إدارة المنصة</div>
          <nav className="tp-nav" aria-label="التنقل الرئيسي">
            {navItems.map((item, index) => (
              <a
                key={item.key}
                className="tp-nav-link"
                href={`/__mockup/preview/platform-workspace-pages/${item.route}`}
                aria-current={active === item.key ? 'page' : undefined}
              >
                <span className="tp-nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{item.label}</span>
                {item.permission && <small className="tp-nav-badge">حسب الصلاحية</small>}
                <span className="sr-only">{String(index + 1).padStart(2, '0')}</span>
              </a>
            ))}
          </nav>
          <div className="tp-sidebar-footer">
            <div className="tp-scope">
              <span>الحساب الحالي</span>
              <strong>مسؤول المنصة</strong>
            </div>
            <button className="tp-signout" type="button">
              تسجيل الخروج
            </button>
          </div>
        </aside>
        <main className="tp-main">
          <header className="tp-topbar">
            <div className="tp-breadcrumbs">
              <span>إدارة المنصة</span>
              <span aria-hidden="true">/</span>
              <strong>{title}</strong>
            </div>
            <div className="tp-top-user">
              <span className="tp-user-mark" aria-hidden="true">
                م
              </span>
              <span>مسؤول المنصة</span>
            </div>
          </header>
          <div className="tp-content">
            <div className="tp-page-heading">
              <div>
                <span className="tp-eyebrow">إدارة المنصة</span>
                <h1>{title}</h1>
                <p>{description}</p>
              </div>
              <span className="tp-demo-note">بيانات تجريبية للمعاينة</span>
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
