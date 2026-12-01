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
    new Response(JSON.stringify({
      id: 201,
      name: 'clinic-source',
      full_name: 'thanarah/clinic-source',
      html_url: 'https://github.com/thanarah/clinic-source',
      private: true,
      archived: false,
      default_branch: 'main',
      permissions: { push: true },
    }), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const service = new GitHubRepositoriesService({
    githubPersonalAccessToken: 'synthetic-test-token',
  } as ConfigService);

  await expect(service.verifyPrivateWritableRepository(201, 'thanarah/clinic-source')).resolves.toEqual({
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
      new Response(JSON.stringify({
        id: 202,
        name: 'public-source',
        full_name: 'thanarah/public-source',
        html_url: 'https://github.com/thanarah/public-source',
        private: false,
        archived: false,
        permissions: { push: true },
      }), { status: 200 }),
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
