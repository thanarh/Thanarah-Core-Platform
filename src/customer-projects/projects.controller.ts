import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import type { FastifyReply } from 'fastify';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import { linkProjectRepositorySchema, projectIdSchema } from './projects.model';
import { CustomerProjectDeploymentsService } from './projects-deployments.service';
import { GitHubRepositoriesService } from './github-repositories.service';
import { CustomerProjectsService } from './projects.service';

function parseProjectId(value: string): string {
  const result = projectIdSchema.safeParse(value);
  if (!result.success) throw new BadRequestException({ code: 'PROJECT_ID_INVALID' });
  return result.data;
}

@ApiTags('Customer projects')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard)
@Controller('v1/customer/projects')
export class CustomerProjectsController {
  constructor(
    private readonly projects: CustomerProjectsService,
    private readonly deployments: CustomerProjectDeploymentsService,
  ) {}

  @Get()
  list(@CurrentPlatformUser() actor: AuthenticatedPlatformUser) {
    return this.projects.listForCustomer(actor);
  }

  @Get(':projectId/changes')
  changes(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
  ) {
    return this.projects.listCustomerChanges(actor, parseProjectId(projectId));
  }

  @Get(':projectId/timeline')
  timeline(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
  ) {
    return this.deployments.customerTimeline(actor, parseProjectId(projectId));
  }

  @Post(':projectId/changes')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  requestChange(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    return this.projects.requestChange(actor, parseProjectId(projectId), body);
  }
}

@ApiTags('Company customer projects')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard)
@Controller('v1/internal/projects')
export class InternalProjectsController {
  constructor(
    private readonly projects: CustomerProjectsService,
    private readonly deployments: CustomerProjectDeploymentsService,
    private readonly github: GitHubRepositoriesService,
  ) {}

  @Get('customers')
  customerOptions(@CurrentPlatformUser() actor: AuthenticatedPlatformUser) {
    return this.projects.customerOptions(actor);
  }

  @Get('templates')
  templates(@CurrentPlatformUser() actor: AuthenticatedPlatformUser) {
    return this.projects.projectTemplates(actor);
  }

  @Get('github/repositories')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async githubRepositories(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Query('page') rawPage?: string,
  ) {
    await this.projects.assertProjectManagementAccess(actor);
    const parsed = z.coerce
      .number()
      .int()
      .min(1)
      .max(20)
      .safeParse(rawPage ?? '1');
    if (!parsed.success) throw new BadRequestException({ code: 'GITHUB_PAGE_INVALID' });
    return this.github.listWritableRepositories(parsed.data);
  }

  @Patch(':projectId/repository')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async linkRepository(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    const parsed = linkProjectRepositorySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ code: 'INVALID_PROJECT_REPOSITORY' });
    await this.projects.assertProjectManagementAccess(actor);
    const repository = await this.github.verifyPrivateWritableRepository(
      parsed.data.repositoryId,
      parsed.data.fullName,
    );
    return this.projects.linkProjectRepository(
      actor,
      parseProjectId(projectId),
      parsed.data,
      repository,
    );
  }

  @Get('templates/:templateId/:version/archive')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async downloadTemplate(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('templateId') templateId: string,
    @Param('version') version: string,
    @Res() reply: FastifyReply,
  ) {
    const archive = await this.projects.downloadProjectTemplate(actor, templateId, version);
    return reply
      .header('Cache-Control', 'no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Type', 'application/gzip')
      .header(
        'Content-Disposition',
        `attachment; filename="${archive.fileName}"; filename*=UTF-8''${encodeURIComponent(archive.fileName)}`,
      )
      .send(archive.bytes);
  }

  @Get('team-options')
  teamOptions(@CurrentPlatformUser() actor: AuthenticatedPlatformUser) {
    return this.projects.projectTeamOptions(actor);
  }

  @Get()
  ctoBoard(@CurrentPlatformUser() actor: AuthenticatedPlatformUser) {
    return this.projects.ctoBoard(actor);
  }

  @Get(':projectId/timeline')
  timeline(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
  ) {
    return this.deployments.internalTimeline(actor, parseProjectId(projectId));
  }

  @Post()
  createProject(@CurrentPlatformUser() actor: AuthenticatedPlatformUser, @Body() body: unknown) {
    return this.projects.createProject(actor, body);
  }

  @Patch(':projectId/team')
  updateTeam(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    return this.projects.updateProjectTeam(actor, parseProjectId(projectId), body);
  }

  @Patch(':projectId/changes/:changeId')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  transition(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Param('changeId') changeId: string,
    @Body() body: unknown,
  ) {
    return this.projects.transitionChange(
      actor,
      parseProjectId(projectId),
      parseProjectId(changeId),
      body,
    );
  }

  @Post(':projectId/changes/:changeId/github/sync')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  syncChangeGitHub(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Param('changeId') changeId: string,
    @Body() body: unknown,
  ): ReturnType<CustomerProjectsService['syncChangeGitHub']> {
    return this.projects.syncChangeGitHub(
      actor,
      parseProjectId(projectId),
      parseProjectId(changeId),
      body,
    );
  }

  @Post(':projectId/deployments')
  deploy(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    return this.deployments.createDeploymentAttempt(actor, parseProjectId(projectId), body);
  }

  @Post(':projectId/deployments/:deploymentId/rollback')
  rollback(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('projectId') projectId: string,
    @Param('deploymentId') deploymentId: string,
    @Body() body: unknown,
  ) {
    return this.deployments.createRollbackAttempt(
      actor,
      parseProjectId(projectId),
      parseProjectId(deploymentId),
      body,
    );
  }
}
