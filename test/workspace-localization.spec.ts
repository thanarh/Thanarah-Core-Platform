import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const localizedRoutes = [
  {
    route: 'company',
    arabic: 'عمليات الشركة',
    english: 'Company operations',
    spotChecks: [
      { arabic: 'الأدوار المخصصة', english: 'Custom roles' },
      { arabic: 'إدارة الشركة،', english: 'Company operations,' },
    ],
  },
  {
    route: 'customer-admin',
    arabic: 'مكتب خدمة العيادات',
    english: 'Clinic service desk',
    spotChecks: [
      { arabic: 'ربط التهيئة الجاهزة وتفعيل', english: 'Link prepared setup and activate' },
      {
        arabic: 'طلبات أرسلها العملاء ولم تُسند بعد. يستلمها فريق خدمة العملاء المخوّل.',
        english:
          'Customer-submitted requests not yet assigned. Authorized customer service staff can claim them.',
      },
    ],
  },
  {
    route: 'website-builder',
    arabic: 'موقع العيادة',
    english: 'Clinic website',
    spotChecks: [
      { arabic: 'حذف الصفحة؟', english: 'Delete this page?' },
      { arabic: 'الخط العربي', english: 'Arabic font' },
    ],
  },
  {
    route: 'website-inquiries',
    arabic: 'استفسارات الموقع',
    english: 'Website inquiries',
    spotChecks: [
      { arabic: 'الموقع العام', english: 'Public site' },
      { arabic: 'تسجيل الخروج', english: 'Sign out' },
    ],
  },
  {
    route: 'platform-user-setup',
    arabic: 'تفعيل حساب مسؤول المنصة',
    english: 'Activate platform administrator account',
    spotChecks: [{ arabic: 'ثنارة', english: 'Thanarah' }],
  },
];

describe('workspace English localization', () => {
  it.each(localizedRoutes)('loads translations before the renderer on /$route/', (page) => {
    const html = readFileSync(`public/${page.route}/index.html`, 'utf8');
    const common = html.indexOf('/assets/thanarah-translations.js');
    const workspace = html.indexOf('/assets/thanarah-workspace-translations.js');
    const localeEngine = html.indexOf('/assets/thanarah-i18n.js');
    const renderer = html.indexOf(`/${page.route}/app.js`);

    expect(common).toBeGreaterThanOrEqual(0);
    expect(workspace).toBeGreaterThan(common);
    expect(localeEngine).toBeGreaterThan(workspace);
    if (renderer >= 0) expect(localeEngine).toBeLessThan(renderer);

    const source = readFileSync('public/assets/thanarah-workspace-translations.js', 'utf8');
    const translations = { ThanarahTranslations: {} as Record<string, Record<string, string>> };
    runInNewContext(source, { window: translations });
    const dictionary = translations.ThanarahTranslations[`/${page.route}/`];
    expect(dictionary[page.arabic]).toBe(page.english);
    for (const phrase of page.spotChecks) {
      expect(dictionary[phrase.arabic]).toBe(phrase.english);
    }
  });

  it('provides a language control host on the one-time platform activation page', () => {
    const html = readFileSync('public/platform-user-setup/index.html', 'utf8');
    expect(html).toContain('<div class="top-actions" aria-label="اختيار اللغة"></div>');
    expect(html).toContain('name="password"');
    expect(html).toContain('name="confirmPassword"');
  });

  it('formats company dates and website inquiry dates in the selected locale', () => {
    const company = readFileSync('public/company/app.js', 'utf8');
    const inquiries = readFileSync('public/website-inquiries/app.js', 'utf8');
    expect(company).toContain("ThanarahLocale?.dateLocale('ar-SA')");
    expect(inquiries).toContain("ThanarahLocale?.dateLocale('ar-SA')");
  });

  it('keeps platform sign-out in one place', () => {
    const styles = readFileSync('public/platform-saas/styles.css', 'utf8');
    expect(styles).toContain('body .platform-signout { display: none !important; }');
  });
});
