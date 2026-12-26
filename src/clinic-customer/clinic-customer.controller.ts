import { Body, Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Public } from '../auth/decorators/public.decorator';
import { APP_CONSTANTS } from '../common/constants/app.constants';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ClinicCustomerService, SESSION_MS } from './clinic-customer.service';

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64);
const phone = z.string().trim().min(8).max(24);
const email = z.string().trim().toLowerCase().email().max(191);
const otpBody = z.object({ phone, consentAccepted: z.literal(true) }).strict();
const verifyBody = z.object({ phone, code: z.string().regex(/^\d{6}$/u), name: z.string().trim().max(100).optional() }).strict();
const registerBody = z.object({ name: z.string().trim().min(2).max(100), email, password: z.string().min(8).max(128) }).strict();
const loginBody = z.object({ email, password: z.string().min(1).max(128) }).strict();

const COOKIE = 'thanarah_clinic_customer';
const PATH = `/api/${APP_CONSTANTS.apiVersion}/public/clinic-customer`;

@Controller(`${APP_CONSTANTS.apiVersion}/public/clinic-customer/:slug`)
export class ClinicCustomerController {
  constructor(@Inject(ClinicCustomerService) private readonly customers: ClinicCustomerService) {}

  @Post('otp')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  otp(
    @Param('slug', new ZodValidationPipe(slug)) site: string,
    @Body(new ZodValidationPipe(otpBody)) body: z.infer<typeof otpBody>,
    @Req() request: FastifyRequest,
  ) {
    return this.customers.sendCode(site, body.phone!, request.ip);
  }

  @Post('otp/verify')
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verify(
    @Param('slug', new ZodValidationPipe(slug)) site: string,
    @Body(new ZodValidationPipe(verifyBody)) body: z.infer<typeof verifyBody>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.signedIn(await this.customers.verifyCode(site, body.phone!, body.code!, body.name, request.ip), request, reply);
  }

  @Post('register')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(
    @Param('slug', new ZodValidationPipe(slug)) site: string,
    @Body(new ZodValidationPipe(registerBody)) body: z.infer<typeof registerBody>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const input = body as { name: string; email: string; password: string };
    return this.signedIn(await this.customers.register(site, input, request.ip), request, reply);
  }

  @Post('login')
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Param('slug', new ZodValidationPipe(slug)) site: string,
    @Body(new ZodValidationPipe(loginBody)) body: z.infer<typeof loginBody>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const input = body as { email: string; password: string };
    return this.signedIn(await this.customers.login(site, input, request.ip), request, reply);
  }

  @Get('me')
  @Public()
  me(
    @Param('slug', new ZodValidationPipe(slug)) site: string,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Cache-Control', 'no-store');
    return this.customers.me(site, request.cookies?.[COOKIE]);
  }

  @Post('logout')
  @Public()
  async logout(@Req() request: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    await this.customers.logout(request.cookies?.[COOKIE]);
    reply.clearCookie(COOKIE, { path: PATH });
    return { signedOut: true };
  }

  private signedIn(session: { token: string; name: string }, request: FastifyRequest, reply: FastifyReply) {
    reply.setCookie(COOKIE, session.token, {
      path: PATH, httpOnly: true, sameSite: 'lax', maxAge: SESSION_MS / 1000,
      secure: request.protocol === 'https' || process.env.NODE_ENV === 'production',
    });
    reply.header('Cache-Control', 'no-store');
    return { name: session.name };
  }
}
