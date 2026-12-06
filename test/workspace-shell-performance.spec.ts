import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync('public/assets/thanarah-shell.js', 'utf8');
const scheduleStart = source.indexOf('  var workspaceEnhancementScheduled = false;');
const observerStart = source.indexOf(
  '  if (root.MutationObserver && document.body)',
  scheduleStart,
);
const observerEnd = source.indexOf('\n  function enhanceWorkspaceNavigation()', observerStart);
const enhancementSource = source.slice(scheduleStart, observerEnd);
const authSource = readFileSync('public/assets/thanarah-auth.js', 'utf8');
const authScheduleFunctionStart = authSource.indexOf('  function scheduleDiscover()');
const authScheduleEnd = authSource.indexOf('\n  function initialize()', authScheduleFunctionStart);
const authScheduleSource = authSource.slice(authScheduleFunctionStart, authScheduleEnd);

function setupWorkspaceObserver(customerPage: boolean) {
  const appRoot = {};
  const body = {};
  const frames: Array<() => void> = [];
  const observations: Array<{ target: object; options: MutationObserverInit }> = [];
  const renderTenantSidebars = vi.fn();
  const ensureCustomerLanguageControl = vi.fn();
  const ensureTenantLanguageControl = vi.fn();
  const enhanceWorkspaceNavigation = vi.fn();

  class FakeMutationObserver {
    constructor(_callback: MutationCallback) {}

    observe(target: object, options: MutationObserverInit) {
      observations.push({ target, options });
    }
  }

  const run = runInNewContext(
    `(function () {
      ${enhancementSource}
      return scheduleWorkspaceEnhancements;
    })()`,
    {
      root: {
        MutationObserver: FakeMutationObserver,
        requestAnimationFrame: (callback: () => void) => frames.push(callback),
      },
      document: {
        body,
        getElementById: () => appRoot,
      },
      customerPage,
      renderTenantSidebars,
      ensureCustomerLanguageControl,
      ensureTenantLanguageControl,
      enhanceWorkspaceNavigation,
    },
  ) as () => void;

  return {
    appRoot,
    body,
    frames,
    observations,
    schedule: run,
    renderTenantSidebars,
    ensureCustomerLanguageControl,
    ensureTenantLanguageControl,
    enhanceWorkspaceNavigation,
  };
}

describe('workspace shell mutation handling', () => {
  it('retires temporary navigation when the real workspace sidebar arrives', () => {
    const start = source.indexOf('  function enhanceWorkspaceNavigation()');
    const end = source.indexOf('\n  function escapeHtml', start);
    const native = { id: 'native-sidebar' };
    const generated = { remove: vi.fn() };
    const toggle = { setAttribute: vi.fn() };
    const backdrop = { setAttribute: vi.fn(), tabIndex: 0 };
    const body = { classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() } };
    const app = {};
    runInNewContext(`(${source.slice(start, end)})()`, {
      document: {
        body,
        querySelector: (selector: string) => selector.includes('#app >') ? native : null,
        getElementById: (id: string) => ({
          app,
          'thanarah-generated-workspace-nav': generated,
          'thanarah-workspace-menu-toggle': toggle,
          'thanarah-workspace-menu-backdrop': backdrop,
        } as Record<string, unknown>)[id],
      },
      root: { ThanarahWorkspaceNavigation: { getItems: () => [{ path: '/patients/' }] } },
      isStaffRoute: true,
      isTenantWorkspaceRoute: true,
      tenantRoutesWithNativeSidebar: ['/patients'],
      path: '/patients',
      customerPage: false,
      language: 'ar',
    });
    expect(generated.remove).toHaveBeenCalledOnce();
    expect(body.classList.remove).toHaveBeenCalledWith('thanarah-generated-nav');
    expect(toggle.setAttribute).toHaveBeenCalledWith('aria-controls', 'native-sidebar');
  });

  it('batches repeated workspace mutations into one animation-frame pass', () => {
    const {
      frames,
      schedule,
      renderTenantSidebars,
      ensureCustomerLanguageControl,
      ensureTenantLanguageControl,
      enhanceWorkspaceNavigation,
    } = setupWorkspaceObserver(false);
    schedule();
    schedule();
    schedule();

    expect(frames).toHaveLength(1);
    frames[0]();
    expect(renderTenantSidebars).toHaveBeenCalledOnce();
    expect(ensureCustomerLanguageControl).toHaveBeenCalledOnce();
    expect(ensureTenantLanguageControl).toHaveBeenCalledOnce();
    expect(enhanceWorkspaceNavigation).toHaveBeenCalledOnce();
    schedule();
    expect(frames).toHaveLength(2);
  });

  it('observes the workspace root and only adds the body observer for the customer portal', () => {
    const staff = setupWorkspaceObserver(false);
    expect(staff.observations).toHaveLength(1);
    expect(staff.observations[0].target).toBe(staff.appRoot);

    const customer = setupWorkspaceObserver(true);
    expect(customer.observations).toHaveLength(2);
    expect(customer.observations.map((observation) => observation.target)).toContain(
      customer.appRoot,
    );
    expect(customer.observations.map((observation) => observation.target)).toContain(customer.body);
  });

  it('batches the auth-gate observer without changing the discovery check', () => {
    const frames: Array<() => void> = [];
    const discover = vi.fn();
    const schedule = runInNewContext(
      `(function () {
        let discoverScheduled = false;
        ${authScheduleSource}
        return scheduleDiscover;
      })()`,
      {
        root: {
          requestAnimationFrame: (callback: () => void) => frames.push(callback),
        },
        discover,
      },
    ) as () => void;

    schedule();
    schedule();
    expect(frames).toHaveLength(1);
    frames[0]();
    expect(discover).toHaveBeenCalledOnce();
    expect(authSource).toContain('new MutationObserver(scheduleDiscover)');
  });
});
