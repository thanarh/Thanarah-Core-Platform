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

  it('uses a vertical mobile workspace drawer without revealing permission-hidden links', () => {
    const styles = readFileSync('public/assets/thanarah-workspace-foundation.css', 'utf8');
    const shellStyles = readFileSync('public/assets/thanarah-shell.css', 'utf8');

    expect(styles).toContain('thanarah-injected-workspace-nav.thanarah-workspace-route');
    expect(styles).toContain('grid-template-columns: minmax(0, 1fr) !important;');
    expect(styles).toContain('.side-nav > .nav-item[hidden]');
    expect(styles).toContain('display: none !important;');
    expect(shellStyles).toContain('.thanarah-workspace-menu-toggle');
    expect(shellStyles).toContain(
      'body.thanarah-injected-workspace-nav.thanarah-workspace-nav-open',
    );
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
    querySelector: () => sidebar,
    querySelectorAll: () => [],
    createElement: () => {
      generatedSection = { dataset: {}, innerHTML: '' };
      return generatedSection;
    },
  };
  runInNewContext(
    `(function () {
      ${renderTenantSidebarsSource}
      renderTenantSidebars();
    })()`,
    {
      document,
      tenantNavigation,
      activeWorkspacePermissions: permissions,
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
