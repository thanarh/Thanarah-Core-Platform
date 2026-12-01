import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

it('renders customer project events and deployment attempts in one newest-first timeline', async () => {
  let openProject: (() => Promise<void>) | undefined;
  const detail = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
  };
  const button = {
    dataset: { openProject: 'project-1' },
    addEventListener: (_event: string, listener: () => Promise<void>) => {
      openProject = listener;
    },
  };
  const app = {
    innerHTML: '',
    querySelector: (selector: string) =>
      selector === '#project-detail' ? detail : { addEventListener: () => undefined },
    querySelectorAll: (selector: string) => (selector === '[data-open-project]' ? [button] : []),
  };
  const window = {
    CompanyApi: {
      session: async () => {
        throw new Error('No company session');
      },
    },
    JourneyApi: {
      restoreSession: async () => true,
      me: async () => ({ id: 'customer-1' }),
      projects: async () => ({
        projects: [
          {
            id: 'project-1',
            mode: 'ISOLATED_SITE',
            status: 'ACTIVE',
            repository: { status: 'NOT_CONNECTED' },
            tenantId: null,
            environments: ['DEVELOPMENT'],
            name: 'Synthetic project',
            summary: '',
          },
        ],
      }),
      projectChanges: async () => ({ project: { name: 'Synthetic project' }, changes: [] }),
      projectTimeline: async () => ({
        events: [
          {
            eventType: 'CHANGE_REQUESTED',
            toStatus: 'REQUESTED',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
          {
            eventType: 'DEPLOYMENT_BLOCKED',
            toStatus: 'BLOCKED',
            createdAt: '2026-01-02T00:00:00.000Z',
          },
        ],
        deployments: [
          {
            id: 'deployment-1',
            projectId: 'project-1',
            status: 'BLOCKED',
            environment: 'STAGING',
            reason: 'GITHUB_NOT_CONNECTED',
            createdAt: '2026-01-02T00:00:00.000Z',
          },
        ],
      }),
    },
  };

  runInNewContext(readFileSync('public/projects/app.js', 'utf8'), {
    document: { getElementById: () => app },
    window,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(openProject).toBeTypeOf('function');
  await openProject?.();

  const deploymentIndex = detail.innerHTML.indexOf('لا يوجد مستودع GitHub متحقق منه لهذا المشروع.');
  const requestIndex = detail.innerHTML.indexOf('أُرسل طلب تعديل');
  expect(deploymentIndex).toBeGreaterThanOrEqual(0);
  expect(requestIndex).toBeGreaterThan(deploymentIndex);
  expect(detail.innerHTML).not.toContain('توقفت محاولة النشر');
});

async function renderReviewerChange(change: Record<string, unknown>): Promise<string> {
  const app = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
    querySelectorAll: () => [],
  };
  const window = {
    CompanyApi: {
      session: async () => ({ isRoot: false, permissions: ['requests.approve'] }),
      projects: async () => ({ projects: [], changes: [change], deployments: [] }),
    },
    JourneyApi: { restoreSession: async () => true },
  };
  runInNewContext(readFileSync('public/projects/app.js', 'utf8'), {
    document: { getElementById: () => app },
    window,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  return app.innerHTML;
}

it('offers change approval only when passing checks match the reviewed commit', async () => {
  const headSha = 'a'.repeat(40);
  const baseChange = {
    id: 'change-1',
    projectId: 'project-1',
    title: 'Synthetic reviewer change',
    description: 'Synthetic change for approval gating.',
    changeType: 'FEATURE',
    status: 'IN_REVIEW',
    version: 3,
    reviewNote: '',
  };
  const matchingHtml = await renderReviewerChange({
    ...baseChange,
    pullRequest: { number: 1, url: 'https://github.com/example/project/pull/1', headSha },
    checks: { headSha, status: 'PASSED', completedAt: new Date().toISOString() },
  });
  expect(matchingHtml).toContain('data-transition="APPROVED"');
  expect(matchingHtml).not.toContain('لا يمكن اعتماد التغيير');

  const mismatchedHtml = await renderReviewerChange({
    ...baseChange,
    pullRequest: { number: 1, url: 'https://github.com/example/project/pull/1', headSha },
    checks: {
      headSha: 'b'.repeat(40),
      status: 'PASSED',
      completedAt: new Date().toISOString(),
    },
  });
  expect(mismatchedHtml).not.toContain('data-transition="APPROVED"');
  expect(mismatchedHtml).toContain('نتيجة الاختبار لا تطابق النسخة الحالية');
});

it('renders versioned setup templates and permission-gated project team controls', async () => {
  const app = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
    querySelectorAll: () => [],
  };
  const window = {
    CompanyApi: {
      session: async () => ({ isRoot: false, permissions: ['requests.manage'] }),
      projects: async () => ({
        projects: [{
          id: 'project-1',
          version: 4,
          mode: 'ISOLATED_SITE',
          status: 'PLANNING',
          repository: { status: 'NOT_CONNECTED' },
          tenantId: null,
          environments: ['DEVELOPMENT', 'STAGING'],
          name: 'Synthetic project',
          summary: '',
          template: { id: 'clinic-site-basic', version: '1.0.0' },
          team: [{
            userId: 'owner-1',
            role: 'PROJECT_OWNER',
            name: 'Synthetic owner',
            active: true,
          }],
          customerName: 'Synthetic customer',
          pendingChanges: 0,
        }],
        changes: [],
        deployments: [],
      }),
      projectCustomers: async () => ({ customers: [] }),
      projectTemplates: async () => ({
        templates: [{
          id: 'clinic-site-basic',
          version: '1.0.0',
          name: 'موقع عيادة أساسي',
          mode: 'ISOLATED_SITE',
          sourceStatus: 'DOWNLOADABLE_SOURCE',
        }],
      }),
      projectTeamOptions: async () => ({
        staff: [{ userId: 'owner-1', name: 'Synthetic owner', jobTitle: 'CTO' }],
      }),
    },
    JourneyApi: { restoreSession: async () => true },
  };
  runInNewContext(readFileSync('public/projects/app.js', 'utf8'), {
    document: { getElementById: () => app },
    window,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(app.innerHTML).toContain('موقع عيادة أساسي');
  expect(app.innerHTML).toContain('قالب المشروع');
  expect(app.innerHTML).toContain('data-team-project="project-1"');
  expect(app.innerHTML).toContain('Synthetic owner');
  expect(app.innerHTML).toContain('الإسناد تنظيمي فقط ولا يغيّر صلاحيات حسابات الموظفين');
  expect(app.innerHTML).toContain('data-template-download="clinic-site-basic"');
});
