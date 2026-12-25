import { Logger } from '@nestjs/common';
import { BlockList, isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

function networks(cidrs: string[]): BlockList {
  const list = new BlockList();
  for (const cidr of cidrs) {
    const [address, prefix] = cidr.split('/');
    list.addSubnet(address, Number(prefix), isIP(address) === 6 ? 'ipv6' : 'ipv4');
  }
  return list;
}

// Quota-only trust boundary. Do not broaden proxy trust for authentication.
const renderIngress = networks(['10.28.0.0/16', '10.30.0.0/16']);
// Cloudflare published proxy ranges: https://www.cloudflare.com/ips/
const edges = networks([
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
]);
const internal = networks([
  '0.0.0.0/8',
  '127.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '::/128',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
]);
function contains(list: BlockList, ip: string): boolean {
  return list.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}
let warnAfter = 0;
function unresolved(): null {
  if (Date.now() >= warnAfter) {
    warnAfter = Date.now() + 60_000;
    Logger.warn(
      'Client IP not resolved; skipped daily IP quota. Verify trusted proxy ranges.',
      'PublicQuota',
    );
  }
  return null;
}

export function publicQuotaIp(request: FastifyRequest): string | null {
  // Start with Fastify's trusted-chain result. Only peel an additional hop
  // from the right when its address is known; never take the leftmost value.
  let candidate = request.ip;
  const chain = String(request.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((ip) => ip.trim());
  let index = chain.length - (request.ips?.length || 1);
  if (contains(renderIngress, candidate) && request.socket.remoteAddress === candidate) {
    candidate = chain[index--];
  }
  if (!isIP(candidate)) return unresolved();
  if (contains(edges, candidate)) candidate = chain[index];
  if (
    !isIP(candidate) ||
    candidate.includes('%') ||
    contains(internal, candidate) ||
    contains(edges, candidate)
  )
    return unresolved();
  if (isIP(candidate) === 4) return candidate;
  const normalized = new URL(`http://[${candidate}]/`).hostname.slice(1, -1);
  if (normalized.startsWith('::ffff:')) {
    const [hi, lo] = normalized
      .slice(7)
      .split(':')
      .map((part) => parseInt(part, 16));
    return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
  }
  return normalized;
}
