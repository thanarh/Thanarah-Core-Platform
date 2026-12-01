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

export interface VerifiedGitHubRepository {
  id: number;
  name: string;
  fullName: string;
  url: string;
  private: boolean;
  defaultBranch: string | null;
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
}
