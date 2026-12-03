import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '../config/config.module';
import { OperationsModule } from '../internal-operations/operations.module';
import { PlatformMongoModule } from '../platform-mongo/platform-mongo.module';
import { CustomerProjectsController, InternalProjectsController } from './projects.controller';
import { CustomerProjectDeploymentsService } from './projects-deployments.service';
import { GitHubRepositoriesService } from './github-repositories.service';
import { CustomerProjectsService } from './projects.service';

@Module({
  imports: [AuthModule, ConfigModule, OperationsModule, PlatformMongoModule],
  controllers: [CustomerProjectsController, InternalProjectsController],
  providers: [
    CustomerProjectsService,
    CustomerProjectDeploymentsService,
    GitHubRepositoriesService,
  ],
})
export class CustomerProjectsModule {}
