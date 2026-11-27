import { join } from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { afterEach, describe, expect, it } from 'vitest';
import { setPublicAssetCacheHeaders } from '../src/config/public-asset-cache';

describe('public static asset cache headers', () => {
  const applications: Array<ReturnType<typeof Fastify>> = [];

  afterEach(async () => {
    await Promise.all(applications.splice(0).map((app) => app.close()));
  });

  it('caches JavaScript and CSS briefly but keeps workspace HTML revalidated', async () => {
    const app = Fastify();
    applications.push(app);
    await app.register(fastifyStatic, {
      root: join(process.cwd(), 'public'),
      prefix: '/',
      decorateReply: false,
      setHeaders: setPublicAssetCacheHeaders,
    });

    const script = await app.inject({ method: 'GET', url: '/assets/thanarah-shell.js' });
    const stylesheet = await app.inject({
      method: 'GET',
      url: '/assets/thanarah-workspace-foundation.css',
    });
    const html = await app.inject({ method: 'GET', url: '/platform-setup/' });

    expect(script.statusCode).toBe(200);
    expect(script.headers['cache-control']).toBe('public, max-age=60');
    expect(stylesheet.statusCode).toBe(200);
    expect(stylesheet.headers['cache-control']).toBe('public, max-age=60');
    expect(html.statusCode).toBe(200);
    expect(html.headers['cache-control']).toBe('public, max-age=0');
  });
});
