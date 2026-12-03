import { afterEach, expect, it, vi } from 'vitest';
import type { ConfigService } from '../src/config/config.service';
import { GitHubRepositoriesService } from '../src/customer-projects/github-repositories.service';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('returns only writable, active repositories and never returns credentials', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify([
        {
          id: 101,
          name: 'clinic-site',
          full_name: 'thanarah/clinic-site',
          html_url: 'https://github.com/thanarah/clinic-site',
          private: true,
          archived: false,
          default_branch: 'main',
          permissions: { push: true },
        },
        {
          id: 102,
          name: 'read-only',
          full_name: 'thanarah/read-only',
          html_url: 'https://github.com/thanarah/read-only',
          private: true,
          archived: false,
          permissions: { push: false },
        },
        {
          id: 103,
          name: 'archived',
          full_name: 'thanarah/archived',
          html_url: 'https://github.com/thanarah/archived',
          private: true,
          archived: true,
          permissions: { push: true },
        },
      ]),
      {
        status: 200,
        headers: { link: '<https://api.github.com/user/repos?page=2>; rel="next"' },
      },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  const result = await service.listWritableRepositories(1);

  expect(result).toEqual({
    repositories: [
      {
        id: 101,
        name: 'clinic-site',
        fullName: 'thanarah/clinic-site',
        url: 'https://github.com/thanarah/clinic-site',
        private: true,
        defaultBranch: 'main',
      },
    ],
    page: 1,
    hasMore: true,
  });
  expect(JSON.stringify(result)).not.toContain('synthetic-test-token');
  const [url, options] = fetchMock.mock.calls[0];
  expect(String(url)).toContain('per_page=100');
  expect(String(url)).toContain('page=1');
  expect((options as RequestInit).redirect).toBe('error');
  expect(new Headers((options as RequestInit).headers).get('authorization')).toBe(
    'Bearer synthetic-test-token',
  );
});

it('fails closed when no GitHub token is configured', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: '',
  } as ConfigService);

  await expect(service.listWritableRepositories(1)).rejects.toMatchObject({
    status: 503,
    response: { code: 'GITHUB_TOKEN_NOT_CONFIGURED' },
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('maps rejected credentials to a safe service error without forwarding provider details', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response('private provider response', { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  await expect(service.listWritableRepositories(1)).rejects.toMatchObject({
    status: 503,
    response: { code: 'GITHUB_TOKEN_INVALID' },
  });
});

it('rechecks repository identity, privacy, and account push access before linking', async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        id: 201,
        name: 'clinic-source',
        full_name: 'thanarah/clinic-source',
        html_url: 'https://github.com/thanarah/clinic-source',
        private: true,
        archived: false,
        default_branch: 'main',
        permissions: { push: true },
      }),
      { status: 200 },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  await expect(
    service.verifyPrivateWritableRepository(201, 'thanarah/clinic-source'),
  ).resolves.toEqual({
    id: 201,
    name: 'clinic-source',
    fullName: 'thanarah/clinic-source',
    url: 'https://github.com/thanarah/clinic-source',
    private: true,
    defaultBranch: 'main',
  });
  expect(String(fetchMock.mock.calls[0][0])).toBe(
    'https://api.github.com/repos/thanarah/clinic-source',
  );
});

it('rejects a repository that is not private and writable by the GitHub account', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 202,
          name: 'public-source',
          full_name: 'thanarah/public-source',
          html_url: 'https://github.com/thanarah/public-source',
          private: false,
          archived: false,
          permissions: { push: true },
        }),
        { status: 200 },
      ),
    ),
  );
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  await expect(
    service.verifyPrivateWritableRepository(202, 'thanarah/public-source'),
  ).rejects.toMatchObject({
    status: 403,
    response: { code: 'GITHUB_REPOSITORY_NOT_AVAILABLE' },
  });
});

it('reads a pull request and the latest GitHub Actions run from the selected private repository', async () => {
  const repository = {
    id: 301,
    name: 'clinic-project',
    full_name: 'synthetic-owner/clinic-project',
    html_url: 'https://github.com/synthetic-owner/clinic-project',
    private: true,
    archived: false,
    default_branch: 'main',
    permissions: { push: true },
  };
  const headSha = 'a'.repeat(40);
  const responses = [
    new Response(JSON.stringify(repository), { status: 200 }),
    new Response(
      JSON.stringify({
        number: 17,
        state: 'open',
        html_url: 'https://github.com/synthetic-owner/clinic-project/pull/17',
        head: { sha: headSha, ref: 'feature/clinic-copy' },
        base: { ref: 'main', repo: { id: repository.id } },
      }),
      { status: 200 },
    ),
    new Response(
      JSON.stringify({
        total_count: 2,
        workflow_runs: [
          {
            id: 4101,
            workflow_id: 99,
            run_attempt: 1,
            head_sha: headSha,
            status: 'completed',
            conclusion: 'failure',
            html_url: 'https://github.com/synthetic-owner/clinic-project/actions/runs/4101',
            updated_at: '2026-12-02T09:00:00.000Z',
          },
          {
            id: 4102,
            workflow_id: 99,
            run_attempt: 2,
            head_sha: headSha,
            status: 'completed',
            conclusion: 'success',
            html_url: 'https://github.com/synthetic-owner/clinic-project/actions/runs/4102',
            updated_at: '2026-12-02T09:05:00.000Z',
          },
        ],
      }),
      { status: 200 },
    ),
  ];
  const fetchMock = vi.fn(() => Promise.resolve(responses.shift()!));
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  const snapshot = await service.readPullRequestAndActions(repository.id, repository.full_name, 17);

  expect(snapshot).toMatchObject({
    sourceBranch: 'feature/clinic-copy',
    pullRequest: {
      number: 17,
      url: 'https://github.com/synthetic-owner/clinic-project/pull/17',
      headSha,
    },
    checks: {
      headSha,
      status: 'PASSED',
      workflowRunCount: 1,
      detailsUrl: 'https://github.com/synthetic-owner/clinic-project/actions/runs/4102',
    },
    repositoryVerified: true,
  });
  expect(snapshot.checks.completedAt).toEqual(new Date('2026-12-02T09:05:00.000Z'));
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(String(fetchMock.mock.calls[2][0])).toContain(`/actions/runs?head_sha=${headSha}`);
  for (const [, options] of fetchMock.mock.calls) {
    expect((options as RequestInit).redirect).toBe('error');
    expect(new Headers((options as RequestInit).headers).get('authorization')).toBe(
      'Bearer synthetic-test-token',
    );
  }
  expect(JSON.stringify(snapshot)).not.toContain('synthetic-test-token');
});

it('does not verify a repository without Actions runs and rejects PRs targeting another repository', async () => {
  const repository = {
    id: 302,
    name: 'clinic-project',
    full_name: 'synthetic-owner/clinic-project',
    html_url: 'https://github.com/synthetic-owner/clinic-project',
    private: true,
    archived: false,
    default_branch: 'main',
    permissions: { push: true },
  };
  const headSha = 'c'.repeat(40);
  const responses = [
    new Response(JSON.stringify(repository), { status: 200 }),
    new Response(
      JSON.stringify({
        number: 3,
        state: 'open',
        html_url: 'https://github.com/synthetic-owner/clinic-project/pull/3',
        head: { sha: headSha, ref: 'feature/no-actions' },
        base: { ref: 'main', repo: { id: repository.id } },
      }),
      { status: 200 },
    ),
    new Response(JSON.stringify({ total_count: 0, workflow_runs: [] }), { status: 200 }),
  ];
  const fetchMock = vi.fn(() => Promise.resolve(responses.shift()!));
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  const snapshot = await service.readPullRequestAndActions(repository.id, repository.full_name, 3);
  expect(snapshot.checks.status).toBe('PENDING');
  expect(snapshot.checks.workflowRunCount).toBe(0);
  expect(snapshot.repositoryVerified).toBe(false);

  const mismatchFetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(repository), { status: 200 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          number: 4,
          state: 'open',
          html_url: 'https://github.com/synthetic-owner/clinic-project/pull/4',
          head: { sha: headSha, ref: 'feature/wrong-base' },
          base: { ref: 'main', repo: { id: repository.id + 1 } },
        }),
        { status: 200 },
      ),
    );
  vi.stubGlobal('fetch', mismatchFetch);
  await expect(
    service.readPullRequestAndActions(repository.id, repository.full_name, 4),
  ).rejects.toMatchObject({
    status: 403,
    response: { code: 'GITHUB_PULL_REQUEST_NOT_AVAILABLE' },
  });
  expect(mismatchFetch).toHaveBeenCalledTimes(2);

  const incompleteFetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(repository), { status: 200 }))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          number: 5,
          state: 'open',
          html_url: 'https://github.com/synthetic-owner/clinic-project/pull/5',
          head: { sha: headSha, ref: 'feature/too-many-runs' },
          base: { ref: 'main', repo: { id: repository.id } },
        }),
        { status: 200 },
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          total_count: 101,
          workflow_runs: [
            {
              id: 5101,
              workflow_id: 501,
              run_attempt: 1,
              head_sha: headSha,
              status: 'completed',
              conclusion: 'success',
              html_url: 'https://github.com/synthetic-owner/clinic-project/actions/runs/5101',
              updated_at: '2026-12-02T09:00:00.000Z',
            },
          ],
        }),
        { status: 200 },
      ),
    );
  vi.stubGlobal('fetch', incompleteFetch);
  await expect(
    service.readPullRequestAndActions(repository.id, repository.full_name, 5),
  ).rejects.toMatchObject({
    status: 503,
    response: { code: 'GITHUB_ACTIONS_RESULTS_INCOMPLETE' },
  });
});
