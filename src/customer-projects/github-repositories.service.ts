import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import { ConfigService } from '../config/config.service';

const repositorySchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(100),
  full_name: z.string().min(3).max(255),
  html_url: z.string().url(),
  private: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean().optional(),
  default_branch: z.string().max(255).nullable().optional(),
  permissions: z
    .object({
      push: z.boolean().optional(),
    })
    .passthrough()
    .optional(),
});

const repositoryNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/u);
const branchNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((branch) => {
    const forbidden = new Set(['~', '^', ':', '?', '*', '[', '\\', ']']);
    return (
      !/[\u0000-\u0020\u007f]/u.test(branch) &&
      ![...branch].some((character) => forbidden.has(character)) &&
      !branch.startsWith('/') &&
      !branch.endsWith('/') &&
      !branch.endsWith('.') &&
      !branch.includes('..') &&
      !branch.includes('//') &&
      !branch.includes('@{')
    );
  });
const gitShaSchema = z.string().regex(/^[a-f0-9]{40}$/iu);

const pullRequestSchema = z
  .object({
    number: z.number().int().positive(),
    state: z.enum(['open', 'closed']),
    html_url: z.string().url(),
    head: z.object({ sha: gitShaSchema, ref: branchNameSchema }).passthrough(),
    base: z
      .object({
        ref: branchNameSchema,
        repo: z.object({ id: z.number().int().positive() }).passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const workflowRunSchema = z
  .object({
    id: z.number().int().positive(),
    workflow_id: z.number().int().positive(),
    run_attempt: z.number().int().positive(),
    head_sha: gitShaSchema,
    status: z.string().min(1).max(40),
    conclusion: z.string().max(40).nullable(),
    html_url: z.string().url(),
    updated_at: z.string().datetime(),
  })
  .passthrough();

const workflowRunsResponseSchema = z
  .object({
    total_count: z.number().int().nonnegative(),
    workflow_runs: z.array(workflowRunSchema).max(100),
  })
  .passthrough();

export interface VerifiedGitHubRepository {
  id: number;
  name: string;
  fullName: string;
  url: string;
  private: boolean;
  defaultBranch: string | null;
}

export interface GitHubPullRequestSnapshot {
  sourceBranch: string;
  pullRequest: { number: number; url: string; headSha: string };
  checks: {
    headSha: string;
    status: 'PASSED' | 'FAILED' | 'PENDING';
    completedAt: Date | null;
    observedAt: Date;
    detailsUrl: string | null;
    workflowRunCount: number;
  };
  repositoryVerified: boolean;
}

@Injectable()
export class GitHubRepositoriesService {
  constructor(private readonly config: ConfigService) {}

  async listWritableRepositories(page: number) {
    const { payload, response } = await this.githubGet(
      `/user/repos?visibility=all&affiliation=owner%2Ccollaborator%2Corganization_member&sort=updated&direction=desc&per_page=100&page=${page}`,
    );
    if (!Array.isArray(payload)) {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }

    const parsed = z.array(repositorySchema).safeParse(payload);
    if (!parsed.success) {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }

    const repositories = parsed.data
      .filter(
        (repository) =>
          repository.private &&
          repository.permissions?.push === true &&
          !repository.archived &&
          repository.disabled !== true,
      )
      .map((repository) => this.toSafeRepository(repository));

    return {
      repositories,
      page,
      hasMore: /rel="next"/u.test(response.headers.get('link') || ''),
    };
  }

  async verifyPrivateWritableRepository(
    repositoryId: number,
    fullName: string,
  ): Promise<VerifiedGitHubRepository> {
    const parsedName = repositoryNameSchema.safeParse(fullName);
    if (!parsedName.success) {
      throw new ForbiddenException({ code: 'GITHUB_REPOSITORY_NOT_AVAILABLE' });
    }
    const [owner, repository] = parsedName.data.split('/');
    const { payload } = await this.githubGet(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`,
      true,
    );
    const parsed = repositorySchema.safeParse(payload);
    if (!parsed.success) {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }
    const safeRepository = this.toSafeRepository(parsed.data);
    if (
      safeRepository.id !== repositoryId ||
      safeRepository.fullName.toLowerCase() !== parsedName.data.toLowerCase() ||
      !safeRepository.private ||
      parsed.data.archived ||
      parsed.data.disabled === true ||
      parsed.data.permissions?.push !== true
    ) {
      throw new ForbiddenException({ code: 'GITHUB_REPOSITORY_NOT_AVAILABLE' });
    }
    return safeRepository;
  }

  async readPullRequestAndActions(
    repositoryId: number,
    fullName: string,
    pullRequestNumber: number,
  ): Promise<GitHubPullRequestSnapshot> {
    if (!Number.isSafeInteger(pullRequestNumber) || pullRequestNumber < 1) {
      throw new ForbiddenException({ code: 'GITHUB_PULL_REQUEST_NOT_AVAILABLE' });
    }
    const repository = await this.verifyPrivateWritableRepository(repositoryId, fullName);
    const [owner, name] = repository.fullName.split('/');
    if (!repository.defaultBranch) {
      throw new ForbiddenException({ code: 'GITHUB_REPOSITORY_NOT_AVAILABLE' });
    }

    const pullRequestResult = await this.githubGet(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls/${pullRequestNumber}`,
      true,
    );
    const pullRequest = pullRequestSchema.safeParse(pullRequestResult.payload);
    if (!pullRequest.success) {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }
    const pr = pullRequest.data;
    const expectedPullUrl = `/${owner}/${name}/pull/${pullRequestNumber}`;
    if (
      pr.number !== pullRequestNumber ||
      pr.state !== 'open' ||
      pr.base.repo.id !== repository.id ||
      pr.base.ref !== repository.defaultBranch ||
      !this.isGitHubUrl(pr.html_url, expectedPullUrl)
    ) {
      throw new ForbiddenException({ code: 'GITHUB_PULL_REQUEST_NOT_AVAILABLE' });
    }

    const workflowResult = await this.githubGet(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/actions/runs?head_sha=${encodeURIComponent(pr.head.sha)}&per_page=100`,
      true,
    );
    const parsedRuns = workflowRunsResponseSchema.safeParse(workflowResult.payload);
    if (!parsedRuns.success) {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }
    if (parsedRuns.data.total_count > parsedRuns.data.workflow_runs.length) {
      throw new ServiceUnavailableException({ code: 'GITHUB_ACTIONS_RESULTS_INCOMPLETE' });
    }
    const runsForHead = parsedRuns.data.workflow_runs.filter((run) => run.head_sha === pr.head.sha);
    const latestByWorkflow = new Map<number, z.infer<typeof workflowRunSchema>>();
    for (const run of runsForHead) {
      const prior = latestByWorkflow.get(run.workflow_id);
      if (
        !prior ||
        run.run_attempt > prior.run_attempt ||
        (run.run_attempt === prior.run_attempt && run.updated_at > prior.updated_at)
      ) {
        latestByWorkflow.set(run.workflow_id, run);
      }
    }
    const latestRuns = [...latestByWorkflow.values()].sort((left, right) =>
      right.updated_at.localeCompare(left.updated_at),
    );
    for (const run of latestRuns) {
      const runPath = `/${owner}/${name}/actions/runs/${run.id}`;
      if (!this.isGitHubUrl(run.html_url, runPath)) {
        throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
      }
    }
    const allCompleted =
      latestRuns.length > 0 && latestRuns.every((run) => run.status === 'completed');
    const status: GitHubPullRequestSnapshot['checks']['status'] =
      !latestRuns.length || !allCompleted
        ? 'PENDING'
        : latestRuns.every((run) => run.conclusion === 'success')
          ? 'PASSED'
          : 'FAILED';
    const detailsRun =
      latestRuns.find((run) => run.status !== 'completed' || run.conclusion !== 'success') ||
      latestRuns[0];
    const completedAt =
      allCompleted && latestRuns.length
        ? new Date(Math.max(...latestRuns.map((run) => new Date(run.updated_at).getTime())))
        : null;

    return {
      sourceBranch: pr.head.ref,
      pullRequest: {
        number: pr.number,
        url: pr.html_url,
        headSha: pr.head.sha,
      },
      checks: {
        headSha: pr.head.sha,
        status,
        completedAt,
        observedAt: new Date(),
        detailsUrl: detailsRun?.html_url || null,
        workflowRunCount: latestRuns.length,
      },
      repositoryVerified: latestRuns.length > 0,
    };
  }

  private async githubGet(path: string, hideMissing = false) {
    const token = this.config.githubPersonalAccessToken.trim();
    if (!token) {
      throw new ServiceUnavailableException({ code: 'GITHUB_TOKEN_NOT_CONFIGURED' });
    }

    let response: Response;
    try {
      response = await fetch(new URL(path, 'https://api.github.com'), {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Thanarah-Projects',
        },
      });
    } catch {
      throw new ServiceUnavailableException({ code: 'GITHUB_API_UNAVAILABLE' });
    }

    if (response.status === 401) {
      throw new ServiceUnavailableException({ code: 'GITHUB_TOKEN_INVALID' });
    }
    if (response.status === 403) {
      const rateLimited = response.headers.get('x-ratelimit-remaining') === '0';
      throw new ServiceUnavailableException({
        code: rateLimited ? 'GITHUB_API_RATE_LIMITED' : 'GITHUB_TOKEN_SCOPE_INSUFFICIENT',
      });
    }
    if (response.status === 404 && hideMissing) {
      throw new ForbiddenException({ code: 'GITHUB_REPOSITORY_NOT_AVAILABLE' });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({ code: 'GITHUB_API_UNAVAILABLE' });
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }
    return { payload, response };
  }

  private toSafeRepository(
    repository: z.infer<typeof repositorySchema>,
  ): VerifiedGitHubRepository {
    let url: URL;
    try {
      url = new URL(repository.html_url);
    } catch {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'github.com' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new ServiceUnavailableException({ code: 'GITHUB_RESPONSE_INVALID' });
    }
    return {
      id: repository.id,
      name: repository.name,
      fullName: repository.full_name,
      url: url.href,
      private: repository.private,
      defaultBranch: repository.default_branch || null,
    };
  }

  private isGitHubUrl(value: string, expectedPath: string): boolean {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        url.hostname === 'github.com' &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        url.pathname === expectedPath
      );
    } catch {
      return false;
    }
  }
}
