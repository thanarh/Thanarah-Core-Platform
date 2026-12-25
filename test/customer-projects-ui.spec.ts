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

it('hides deploy and rollback actions when the provider is not configured', async () => {
  const app = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
    querySelectorAll: () => [],
  };
  const approvedChange = {
    id: 'change-1',
    projectId: 'project-1',
    title: 'Approved synthetic change',
    description: 'A synthetic change with approval.',
    changeType: 'FEATURE',
    status: 'APPROVED',
    version: 2,
    pullRequest: {
      number: 1,
      url: 'https://github.com/example/project/pull/1',
      headSha: 'a'.repeat(40),
    },
    checks: { status: 'PASSED', headSha: 'a'.repeat(40), workflowRunCount: 1 },
  };
  const window = {
    CompanyApi: {
      session: async () => ({
        isRoot: false,
        userId: 'manager-1',
        permissions: ['projects.read', 'projects.manage', 'requests.approve'],
      }),
      projects: async () => ({
        projects: [],
        changes: [approvedChange],
        deployments: [
          {
            id: 'deployment-1',
            projectId: 'project-1',
            status: 'SUCCEEDED',
            environment: 'STAGING',
            sourceSha: 'a'.repeat(40),
            reason: null,
            createdAt: new Date().toISOString(),
          },
        ],
        deploymentProviderStatus: 'NOT_CONFIGURED',
      }),
      projectCustomers: async () => ({ customers: [] }),
      projectTemplates: async () => ({ templates: [] }),
      projectTeamOptions: async () => ({ staff: [] }),
    },
    JourneyApi: { restoreSession: async () => true },
  };

  runInNewContext(readFileSync('public/projects/app.js', 'utf8'), {
    document: { getElementById: () => app },
    window,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));

  expect(app.innerHTML).toContain('data-deployment-provider-state="not-configured"');
  expect(app.innerHTML).toContain('النشر والاسترجاع غير متاحين');
  expect(app.innerHTML).not.toContain('data-deploy-change');
  expect(app.innerHTML).not.toContain('data-rollback-project');
});

async function renderReviewerChange(
  change: Record<string, unknown>,
  assignedReviewer = true,
): Promise<string> {
  const app = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
    querySelectorAll: () => [],
  };
  const window = {
    CompanyApi: {
      session: async () => ({
        isRoot: false,
        userId: 'reviewer-1',
        permissions: ['projects.read', 'requests.approve'],
      }),
      projects: async () => ({
        projects: [
          {
            id: 'project-1',
            version: 1,
            mode: 'SOFTWARE_PROJECT',
            status: 'ACTIVE',
            tenantId: null,
            environments: [],
            name: 'Synthetic project',
            summary: '',
            template: null,
            team: assignedReviewer
              ? [{ userId: 'reviewer-1', role: 'REVIEWER', active: true }]
              : [],
            repository: { status: 'NOT_CONNECTED', fullName: null, url: null },
            customerName: 'Synthetic customer',
            pendingChanges: 1,
          },
        ],
        changes: [change],
        deployments: [],
      }),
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
    checks: {
      headSha,
      status: 'PASSED',
      completedAt: new Date().toISOString(),
      observedAt: new Date().toISOString(),
      detailsUrl: 'https://github.com/example/project/actions/runs/1',
      workflowRunCount: 1,
    },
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
      observedAt: new Date().toISOString(),
      detailsUrl: 'https://github.com/example/project/actions/runs/1',
      workflowRunCount: 1,
    },
  });
  expect(mismatchedHtml).not.toContain('data-transition="APPROVED"');
  expect(mismatchedHtml).toContain('نتيجة الاختبار لا تطابق النسخة الحالية');
});

it('hides project review actions from a user not assigned as the project reviewer', async () => {
  const headSha = 'a'.repeat(40);
  const html = await renderReviewerChange(
    {
      id: 'change-1',
      projectId: 'project-1',
      title: 'Synthetic reviewer change',
      description: 'Synthetic change for approval gating.',
      changeType: 'FEATURE',
      status: 'IN_REVIEW',
      version: 3,
      reviewNote: '',
      pullRequest: { number: 1, url: 'https://github.com/example/project/pull/1', headSha },
      checks: { headSha, status: 'PASSED', completedAt: new Date().toISOString() },
    },
    false,
  );
  expect(html).not.toContain('data-transition="APPROVED"');
  expect(html).not.toContain('data-transition="REJECTED"');
  expect(html).toContain('المراجع المعيّن للمشروع فقط');
});

it('renders versioned setup templates and permission-gated project team controls', async () => {
  const app = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
    querySelectorAll: () => [],
  };
  const window = {
    CompanyApi: {
      session: async () => ({ isRoot: false, permissions: ['projects.read', 'projects.manage'] }),
      projects: async () => ({
        projects: [
          {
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
            team: [
              {
                userId: 'owner-1',
                role: 'PROJECT_OWNER',
                name: 'Synthetic owner',
                active: true,
              },
            ],
            customerName: 'Synthetic customer',
            pendingChanges: 0,
          },
        ],
        changes: [],
        deployments: [],
      }),
      projectCustomers: async () => ({ customers: [] }),
      projectTemplates: async () => ({
        templates: [
          {
            id: 'clinic-site-basic',
            version: '1.0.0',
            name: 'موقع عيادة أساسي',
            mode: 'ISOLATED_SITE',
            sourceStatus: 'DOWNLOADABLE_SOURCE',
          },
        ],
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

it('loads GitHub repository metadata only after a manager requests the read-only list', async () => {
  let loadRepositories: (() => Promise<void>) | undefined;
  let linkRepository: ((event: unknown) => Promise<void>) | undefined;
  let linkedInput: Record<string, unknown> | undefined;
  const message = { textContent: '', className: '' };
  const list = {
    innerHTML: '',
    insertAdjacentHTML: (_position: string, html: string) => {
      list.innerHTML += html;
    },
    addEventListener: (_event: string, listener: (event: unknown) => Promise<void>) => {
      linkRepository = listener;
    },
  };
  const nextButton = {
    hidden: true,
    disabled: false,
    dataset: {} as Record<string, string>,
    addEventListener: () => undefined,
  };
  const targetProject = { value: 'project-1' };
  const repositoryButton = {
    disabled: false,
    dataset: {
      repositoryId: '1',
      repositoryFullName: '<script>synthetic</script>/private-test',
    },
  };
  const loadButton = {
    disabled: false,
    addEventListener: (_event: string, listener: () => Promise<void>) => {
      loadRepositories = listener;
    },
  };
  const app = {
    innerHTML: '',
    querySelector: (selector: string) => {
      if (selector === '[data-load-github-repositories]') return loadButton;
      if (selector === '[data-next-github-page]') return nextButton;
      if (selector === '[data-github-message]') return message;
      if (selector === '[data-github-repositories]') return list;
      if (selector === '[data-github-target-project]') return targetProject;
      return { addEventListener: () => undefined, textContent: '' };
    },
    querySelectorAll: () => [],
  };
  let calls = 0;
  let repositoryStatus = 'NOT_CONNECTED';
  const window = {
    CompanyApi: {
      session: async () => ({ isRoot: false, permissions: ['projects.read', 'projects.manage'] }),
      projects: async () => ({
        projects: [
          {
            id: 'project-1',
            version: 1,
            mode: 'SOFTWARE_PROJECT',
            status: 'PLANNING',
            tenantId: null,
            environments: ['DEVELOPMENT', 'STAGING'],
            name: 'Synthetic project',
            summary: '',
            team: [],
            repository: {
              status: repositoryStatus,
              id: repositoryStatus === 'PENDING_VERIFICATION' ? 1 : null,
              fullName:
                repositoryStatus === 'PENDING_VERIFICATION' ? 'synthetic/private-test' : null,
              url:
                repositoryStatus === 'PENDING_VERIFICATION'
                  ? 'https://github.com/synthetic/private-test'
                  : null,
            },
            customerName: 'Synthetic customer',
            pendingChanges: 0,
          },
        ],
        changes: [],
        deployments: [],
      }),
      projectCustomers: async () => ({ customers: [] }),
      projectTemplates: async () => ({ templates: [] }),
      projectTeamOptions: async () => ({ staff: [] }),
      githubRepositories: async (page: number) => {
        calls += 1;
        expect(page).toBe(1);
        if (calls === 1) {
          return { repositories: [], page: 1, hasMore: false };
        }
        return {
          repositories: [
            {
              id: 1,
              name: 'private-test',
              fullName: '<script>synthetic</script>/private-test',
              url: 'https://github.com/synthetic/private-test',
              private: true,
              defaultBranch: 'main',
            },
          ],
          page: 1,
          hasMore: false,
        };
      },
      newOperationId: () => 'synthetic-operation-id',
      linkProjectRepository: async (_projectId: string, input: Record<string, unknown>) => {
        repositoryStatus = 'PENDING_VERIFICATION';
        linkedInput = input;
      },
    },
    JourneyApi: { restoreSession: async () => true },
  };

  runInNewContext(readFileSync('public/projects/app.js', 'utf8'), {
    document: { getElementById: () => app },
    window,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));

  expect(app.innerHTML).toContain('تحميل المستودعات');
  expect(app.innerHTML).toContain('لا يوجد مستودع مرتبط بأي مشروع حتى الآن.');
  expect(app.innerHTML).toContain('قراءة فقط');
  expect(calls).toBe(0);
  expect(loadRepositories).toBeTypeOf('function');
  await loadRepositories?.();
  expect(calls).toBe(1);
  expect(message.textContent).toContain('حساب الرمز يملك صلاحية كتابة');
  expect(message.textContent).toContain('Repository access');
  expect(message.textContent).toContain('Metadata بصلاحية Read');
  expect(message.textContent).toContain('Pull requests وActions');
  expect(message.textContent).toContain('إلا إذا أنشأت رمزًا جديدًا');
  await loadRepositories?.();
  expect(calls).toBe(2);
  expect(list.innerHTML).toContain('&lt;script&gt;synthetic&lt;/script&gt;');
  expect(list.innerHTML).not.toContain('<script>');
  expect(message.textContent).toContain('مستودعًا');
  expect(list.innerHTML).toContain('data-link-github-repo');
  expect(linkRepository).toBeTypeOf('function');
  await linkRepository?.({ target: { closest: () => repositoryButton } });
  expect(linkedInput).toMatchObject({
    operationId: 'synthetic-operation-id',
    projectVersion: 1,
    repositoryId: 1,
    fullName: '<script>synthetic</script>/private-test',
  });
  expect(app.innerHTML).toContain('تم تسجيل 1 مستودع بانتظار التحقق');
  expect(app.innerHTML).not.toContain('لا يوجد مستودع مرتبط بأي مشروع حتى الآن.');
});

it('offers server-side PR and Actions sync for a linked project change', async () => {
  let submitSync: ((event: { preventDefault: () => void }) => Promise<void>) | undefined;
  let syncInput: Record<string, unknown> | undefined;
  const input = { value: '2' };
  const button = { disabled: false };
  const form = {
    dataset: { project: 'project-1', change: 'change-1', version: '3' },
    addEventListener: (
      event: string,
      listener: (event: { preventDefault: () => void }) => Promise<void>,
    ) => {
      if (event === 'submit') submitSync = listener;
    },
    querySelector: (selector: string) => (selector.includes('pullRequestNumber') ? input : button),
  };
  const app = {
    innerHTML: '',
    querySelector: () => ({ addEventListener: () => undefined }),
    querySelectorAll: (selector: string) => (selector === '[data-sync-github]' ? [form] : []),
  };
  const change = {
    id: 'change-1',
    projectId: 'project-1',
    title: 'Synthetic PR sync',
    description: 'Read a private pull request and its Actions state.',
    changeType: 'FEATURE',
    status: 'IN_PROGRESS',
    version: 3,
    sourceBranch: 'feature/opening-hours',
    pullRequest: {
      number: 2,
      url: 'https://github.com/synthetic/private-test/pull/2',
      headSha: 'a'.repeat(40),
    },
    checks: {
      headSha: 'a'.repeat(40),
      status: 'PASSED',
      completedAt: new Date().toISOString(),
      observedAt: new Date().toISOString(),
      detailsUrl: 'https://github.com/synthetic/private-test/actions/runs/2',
      workflowRunCount: 1,
    },
    reviewNote: '',
  };
  const window = {
    CompanyApi: {
      session: async () => ({
        isRoot: false,
        userId: 'manager-1',
        permissions: ['projects.read', 'projects.manage'],
      }),
      projects: async () => ({
        projects: [
          {
            id: 'project-1',
            version: 4,
            mode: 'SOFTWARE_PROJECT',
            status: 'ACTIVE',
            tenantId: null,
            environments: ['DEVELOPMENT', 'STAGING'],
            name: 'Synthetic project',
            summary: '',
            template: null,
            team: [],
            repository: {
              id: 1,
              status: 'VERIFIED',
              fullName: 'synthetic/private-test',
              url: 'https://github.com/synthetic/private-test',
            },
            customerName: 'Synthetic customer',
            pendingChanges: 1,
          },
        ],
        changes: [change],
        deployments: [],
      }),
      projectCustomers: async () => ({ customers: [] }),
      projectTemplates: async () => ({ templates: [] }),
      projectTeamOptions: async () => ({ staff: [] }),
      newOperationId: () => 'synthetic-sync-operation',
      syncProjectChangeGitHub: async (
        projectId: string,
        changeId: string,
        value: Record<string, unknown>,
      ) => {
        syncInput = { projectId, changeId, ...value };
        return { changeRequest: change };
      },
    },
    JourneyApi: { restoreSession: async () => true },
  };

  runInNewContext(readFileSync('public/projects/app.js', 'utf8'), {
    document: { getElementById: () => app },
    window,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(app.innerHTML).toContain('feature/opening-hours');
  expect(app.innerHTML).toContain('فتح نتائج Actions');
  expect(app.innerHTML).toContain('data-sync-github');
  expect(submitSync).toBeTypeOf('function');
  await submitSync?.({ preventDefault: () => undefined });
  expect(syncInput).toEqual({
    projectId: 'project-1',
    changeId: 'change-1',
    operationId: 'synthetic-sync-operation',
    version: 3,
    pullRequestNumber: 2,
  });
});
