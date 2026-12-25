import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const shellSource = readFileSync('public/assets/thanarah-shell.js', 'utf8');
const navStart = shellSource.indexOf('  var tenantNavigation = [');
const navEnd = shellSource.indexOf('\n  var activeWorkspacePermissions', navStart);
const navigationDefinition = shellSource.slice(navStart, navEnd);
const tenantNavigation = runInNewContext(
  `(function () { ${navigationDefinition}; return tenantNavigation; })()`,
) as Array<{ path: string; any: string[]; ar: string; en: string }>;
const renderStart = shellSource.indexOf('  function renderTenantSidebars()');
const renderEnd = shellSource.indexOf('\n  root.ThanarahWorkspaceNavigation', renderStart);
const renderTenantSidebarsSource = shellSource.slice(renderStart, renderEnd);
const groupsStart = shellSource.indexOf('  function tenantNavigationMarkup(items, activePath) {');
const groupsEnd = shellSource.indexOf('\n  function renderTenantSidebars()', groupsStart);
const tenantNavigationMarkupSource = shellSource.slice(groupsStart, groupsEnd);

const workspaceRoutes = [
  'platform-setup',
  'platform-saas',
  'platform-user-setup',
  'company',
  'customer-admin',
  'customer',
  'clinic-setup',
  'doctor-setup',
  'team-setup',
  'catalog-setup',
  'appointments',
  'patients',
  'encounters',
  'clinical-work',
  'health-os',
  'finance',
  'communications',
  'website-builder',
  'website-inquiries',
  'ai-admin',
];

function finalStylesheet(markup: string) {
  const bodyStart = markup.indexOf('<body');
  const documentHead = markup.slice(0, bodyStart < 0 ? markup.length : bodyStart);
  return [...documentHead.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/giu)].at(-1)?.[0];
}

describe('shared workspace visual foundation', () => {
  it.each(workspaceRoutes)('loads after the route styles on /%s/', (route) => {
    const markup = readFileSync(`public/${route}/index.html`, 'utf8');
    expect(finalStylesheet(markup)).toContain('/assets/thanarah-workspace-foundation.css');
  });

  it.each(['services', 'packages', 'patient-portal', 'clinic-sites'])(
    'does not change the public or patient-facing /%s/ surface',
    (route) => {
      const markup = readFileSync(`public/${route}/index.html`, 'utf8');
      expect(markup).not.toContain('thanarah-workspace-foundation.css');
    },
  );

  it('scopes the foundation to authenticated workspace classes', () => {
    const styles = readFileSync('public/assets/thanarah-workspace-foundation.css', 'utf8');
    expect(styles).toContain('body.thanarah-workspace-route');
    expect(styles).toContain('body.thanarah-customer-workspace-route');
    expect(styles).not.toMatch(/^\s*body\s*\{/mu);
  });

  it('links Health OS only to the permission required by its read APIs', () => {
    const healthOs = tenantNavigation.find((item) => item.path === '/health-os');
    expect(healthOs?.any).toEqual(['tenant.patients.read']);
    expect(shellSource).not.toMatch(/\w+Section\.dataset\s*=/u);
  });

  it('opens clinic overview first and filters setup shortcuts by existing permissions', () => {
    const healthOs = readFileSync('public/health-os/app.js', 'utf8');
    expect(healthOs).toContain("tab: 'overview'");
    expect(healthOs).toContain("state.tab !== 'overview' && !state.workspaceDataLoaded");
    expect(healthOs).toContain("can('tenant.settings.manage')");
    expect(healthOs).toContain("can('tenant.members.manage')");
    expect(healthOs).toContain("can('tenant.website.manage')");
  });

  it('explains request-review prerequisites without granting new staff permissions', () => {
    const customerAdmin = readFileSync('public/customer-admin/app.js', 'utf8');
    expect(customerAdmin).toContain("const mayAssign=has('customers.manage_all')");
    expect(customerAdmin).toContain("const mayReview=has('customers.review')");
    expect(customerAdmin).toContain('Boolean(session.employeeId)');
    expect(customerAdmin).toContain("if(!mayActivate||!order.managerId||!['SUBMITTED','APPROVED'].includes(order.status)");
    expect(customerAdmin).toContain('لا يوجد موظف نشط لتعيين الطلب.');
    expect(customerAdmin).toContain('إدارة حسابات العملاء');
  });

  it('offers direct activation after assigning an employee without extra approval gates', () => {
    const customerAdmin = readFileSync('public/customer-admin/app.js', 'utf8');
    expect(customerAdmin).toContain('تفعيل العميل');
    expect(customerAdmin).toContain('مراجعة المستندات وموافقة العميل على الشروط اختيارية للتفعيل');
    expect(customerAdmin).toContain('العيادة والاشتراك مرتبطان بالطلب تلقائيًا');
    expect(customerAdmin).not.toContain('data-activation-field');
    expect(customerAdmin).not.toContain('admin-tenant');
    expect(customerAdmin).not.toContain('admin-subscription');
  });

  it('offers an explicitly unpublished terms draft in both catalog workspaces', () => {
    const draft = readFileSync('public/assets/thanarah-catalog-terms-draft.js', 'utf8');
    const customerAdmin = readFileSync('public/customer-admin/app.js', 'utf8');
    const platformCatalog = readFileSync('public/platform-setup/catalog.js', 'utf8');
    const platformApp = readFileSync('public/platform-setup/app.js', 'utf8');

    for (const heading of [
      'طبيعة الكتالوج والخدمات والباقات',
      'التسجيل والتحقق من بيانات المنشأة',
      'الأسعار والضريبة ومدة الاشتراك',
      'حماية البيانات والسرية الطبية',
      'حدود المسؤولية والتنبيه الطبي',
      'الاختصاص القضائي والقانون واجب التطبيق',
    ])
      expect(draft).toContain(heading);
    expect(draft).toContain('غير معتمدة وغير منشورة');
    expect(customerAdmin).toContain('إدراج مسودة للمراجعة غير المنشورة');
    expect(platformCatalog).toContain('catalog-insert-terms-draft');
    expect(platformApp).toContain('ThanarahCatalogTermsDraft?.apply(textarea)');
  });

  it('keeps AI workspace navigation role-filtered without duplicate mobile tabs', () => {
    const styles = readFileSync('public/assets/thanarah-workspace-foundation.css', 'utf8');
    const aiSidebar = createAiSidebar();
    const section = renderAiWorkspaceLinks(aiSidebar, ['tenant.ai.read', 'tenant.finance.read']);

    expect(section.innerHTML).toContain('href="/ai-admin/"');
    expect(section.innerHTML).toContain('href="/finance/"');
    expect(section.innerHTML).not.toContain('href="/appointments/"');
    expect(section.innerHTML).toContain('aria-current="page"');
    expect(styles).toContain('body.thanarah-injected-workspace-nav #app .ai-bottom-mobile');
  });

  it('renders tenant destinations as expandable, grouped links', () => {
    const renderMarkup = runInNewContext(
      `(function (items, escapeHtml, activePath) {
        var language = 'ar';
        ${tenantNavigationMarkupSource}
        return tenantNavigationMarkup(items, activePath);
      })`,
    ) as (
      items: Array<{ path: string; group: string; ar: string; en: string }>,
      escapeHtml: (value: unknown) => string,
      activePath: string,
    ) => string;
    const markup = renderMarkup(
      [
        { path: '/patients', group: 'care', ar: 'المرضى', en: 'Patients' },
        { path: '/finance', group: 'operations', ar: 'المالية', en: 'Finance' },
      ],
      (value) => String(value),
      '/patients',
    );

    expect(markup).toContain('data-workspace-nav-group="care" open');
    expect(markup).toContain('href="/patients/" aria-current="page">المرضى</a>');
    expect(markup).toContain('data-workspace-nav-group="operations"');
    expect(markup).toContain('href="/finance/">المالية</a>');
    const financeMarkup = renderMarkup(
      [
        { path: '/patients', group: 'care', ar: 'المرضى', en: 'Patients' },
        { path: '/finance', group: 'operations', ar: 'المالية', en: 'Finance' },
      ],
      (value) => String(value),
      '/finance',
    );
    expect(financeMarkup).toContain('data-workspace-nav-group="operations" open');
    expect(financeMarkup).not.toContain('data-workspace-nav-group="care" open');
  });

  it('uses a vertical mobile workspace drawer without revealing permission-hidden links', () => {
    const styles = readFileSync('public/assets/thanarah-workspace-foundation.css', 'utf8');
    const shellStyles = readFileSync('public/assets/thanarah-shell.css', 'utf8');

    expect(styles).toContain('thanarah-injected-workspace-nav.thanarah-workspace-route');
    expect(styles).toContain('grid-template-columns: minmax(0, 1fr) !important;');
    expect(styles).toContain('.side-nav > .nav-item[hidden]');
    expect(styles).toContain('display: none !important;');
    expect(shellStyles).toContain('.thanarah-workspace-menu-toggle');
    expect(shellStyles).toContain('#app .workspace-layout > .rail');
    expect(shellStyles).toContain(
      'body.thanarah-injected-workspace-nav.thanarah-workspace-nav-open',
    );
    expect(shellStyles).toContain('thanarah-workspace-language-inline');
    expect(styles).toContain('.thanarah-tenant-nav-group');
  });
});

function createAiSidebar() {
  const aiNav = { parentNode: { insertBefore: () => undefined }, nextSibling: null };
  const sidebar = {
    querySelector(selector: string) {
      if (selector === '.ai-nav') return aiNav;
      return null;
    },
    appendChild: () => undefined,
  };
  return sidebar;
}

function renderAiWorkspaceLinks(
  sidebar: ReturnType<typeof createAiSidebar>,
  permissions: string[],
) {
  let generatedSection:
    { className?: string; dataset: Record<string, string>; innerHTML?: string } | undefined;
  const document = {
    body: {},
      querySelector: (selector: string) => selector === '#app .ai-sidebar' ? sidebar : null,
    querySelectorAll: () => [],
    createElement: () => {
      generatedSection = { dataset: {}, innerHTML: '' };
      return generatedSection;
    },
  };
  runInNewContext(
    `(function () {
      ${tenantNavigationMarkupSource}
      ${renderTenantSidebarsSource}
      renderTenantSidebars();
    })()`,
    {
      document,
      tenantNavigation,
      activeWorkspacePermissions: permissions,
      activeWorkspaceName: '',
      isTenantWorkspaceRoute: true,
      language: 'ar',
      path: '/ai-admin',
      escapeHtml: (value: unknown) =>
        String(value).replace(
          /[&<>"']/gu,
          (character) =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
        ),
    },
  );
  if (!generatedSection) throw new Error('AI workspace links were not generated');
  return generatedSection;
}
