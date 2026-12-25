import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from '@fastify/helmet';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { Logger } from 'nestjs-pino';
import { readFile } from 'node:fs/promises';
import { join } from 'path';
import { AppModule } from './app.module';
import { ConfigService } from './config/config.service';
import { corsPolicyFor } from './config/cors.policy';
import { setPublicAssetCacheHeaders } from './config/public-asset-cache';
import { APP_CONSTANTS } from './common/constants/app.constants';
import { clinicSubdomainFromHost } from './tenant/clinic-subdomain';

export async function createApplication(): Promise<NestFastifyApplication> {
  const trustedProxies = (process.env.AUTH_TRUSTED_PROXIES ?? '127.0.0.1,::1')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const adapter = new FastifyAdapter({
    logger: false,
    trustProxy: trustedProxies,
    bodyLimit: 5 * 1024 * 1024,
  });

  adapter.getInstance().addHook('onRoute', (route) => {
    if (route.url.includes('/public/voice/')) route.bodyLimit = 8192;
  });

  adapter.getInstance().addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.url?.includes('/public/voice/') && request.method === 'POST') {
      const expected = request.routeOptions.url.includes('/twilio/')
        ? 'application/x-www-form-urlencoded'
        : 'application/json';
      if (request.headers['content-type']?.split(';')[0] !== expected)
        return reply.code(415).send();
    }
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    bufferLogs: true,
    rawBody: true,
  });

  const config = app.get(ConfigService);
  const logger = app.get(Logger);

  app.useLogger(logger);

  app.setGlobalPrefix(APP_CONSTANTS.apiPrefix, {
    exclude: [...APP_CONSTANTS.apiPrefixExclusions],
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cookie);
  await app.register(multipart, {
    limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 8, parts: 9 },
    throwFileSizeLimit: true,
  });

  await app.register(fastifyStatic, {
    root: join(process.cwd(), 'public'),
    prefix: '/',
    decorateReply: false,
    setHeaders: setPublicAssetCacheHeaders,
  });
  const [platformRootPage, clinicRootPage] = await Promise.all([
    readFile(join(process.cwd(), 'public', 'index.html')),
    readFile(join(process.cwd(), 'public', 'clinic-sites', 'index.html')),
  ]);
  app
    .getHttpAdapter()
    .getInstance()
    .get('/', (request, reply) => {
      const isClinicSubdomain = clinicSubdomainFromHost(request.headers.host || '') !== null;
      return reply
        .type('text/html; charset=utf-8')
        .header('Cache-Control', 'no-cache')
        .header('Vary', 'Origin, Host')
        .send(isClinicSubdomain ? clinicRootPage : platformRootPage);
    });

  app.enableCors(corsPolicyFor(config.nodeEnv));

  const swaggerConfig = new DocumentBuilder()
    .setTitle(APP_CONSTANTS.swagger.title)
    .setDescription(APP_CONSTANTS.swagger.description)
    .setVersion(APP_CONSTANTS.swagger.version)
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(APP_CONSTANTS.swagger.path, app, document);

  app.enableShutdownHooks();
  return app;
}

async function bootstrap(): Promise<void> {
  const app = await createApplication();
  const config = app.get(ConfigService);
  const logger = app.get(Logger);
  const port = config.port;
  await app.listen(port, '0.0.0.0');

  logger.log(`Application running on port ${port} [${config.nodeEnv}]`);
}

if (require.main === module)
  bootstrap().catch((error: unknown) => {
    console.error('Fatal: application failed to start', error);
    process.exit(1);
  });
