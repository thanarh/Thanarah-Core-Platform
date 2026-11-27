import type { FastifyReply } from 'fastify';

/**
 * Keep document and API freshness unchanged while avoiding asset revalidation
 * on every internal workspace navigation.
 */
export function setPublicAssetCacheHeaders(reply: FastifyReply, filePath: string): void {
  if (/\.(?:css|js)$/iu.test(filePath)) {
    reply.header('Cache-Control', 'public, max-age=60');
  }
}
