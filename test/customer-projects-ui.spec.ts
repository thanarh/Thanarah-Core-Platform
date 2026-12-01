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
