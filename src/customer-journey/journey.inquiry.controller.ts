import { publicQuotaIp } from '../common/public-quota-ip';
import type { FastifyRequest } from 'fastify';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Headers,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentPlatformUser } from '../auth/decorators/current-platform-user.decorator';
import { PlatformAuthGuard } from '../auth/guards/platform-auth.guard';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { OperationsError } from '../internal-operations/operations.errors';
import { JourneyInquiries } from './journey.inquiries';
import { id } from './journey.model';
import { parse } from './journey.store';

@ApiTags('Public website inquiries')
@Controller('v1/customer-public/inquiries')
export class JourneyPublicInquiryController {
  constructor(@Inject(JourneyInquiries) readonly inquiries: JourneyInquiries) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  create(
    @Body() input: unknown,
    @Req() request: FastifyRequest,
    @Headers('x-request-proof') proof?: string,
  ): Promise<{ reference: string; receivedAt: string }> {
    return this.inquiries.create(input, { ip: publicQuotaIp(request), proof });
  }
}

@ApiTags('Customer operations administration')
@ApiBearerAuth()
@UseGuards(PlatformAuthGuard)
@Controller('v1/customer-admin/inquiries')
export class JourneyAdminInquiryController {
  constructor(@Inject(JourneyInquiries) readonly inquiries: JourneyInquiries) {}

  @Get()
  async list(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Query() query: unknown,
  ): ReturnType<JourneyInquiries['list']> {
    try {
      return await this.inquiries.list(actor.userId, query);
    } catch (error) {
      if (error instanceof OperationsError) throw error.toHttp();
      throw error;
    }
  }

  @Post(':id/actions')
  @HttpCode(200)
  async action(
    @CurrentPlatformUser() actor: AuthenticatedPlatformUser,
    @Param('id') value: string,
    @Body() input: unknown,
  ) {
    try {
      return await this.inquiries.action(actor.userId, parse(id, value), input);
    } catch (error) {
      if (error instanceof OperationsError) throw error.toHttp();
      throw error;
    }
  }
}
