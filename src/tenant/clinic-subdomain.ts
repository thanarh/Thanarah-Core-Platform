import { domainToASCII } from 'node:url';

export const CLINIC_SUBDOMAIN_BASE_DOMAIN = 'thanarah.com';

export const RESERVED_CLINIC_SUBDOMAINS = new Set([
  'admin',
  'api',
  'app',
  'appointments',
  'assets',
  'auth',
  'cdn',
  'clinic',
  'clinics',
  'customer',
  'docs',
  'finance',
  'health',
  'help',
  'login',
  'mail',
  'patient',
  'patients',
  'platform',
  'portal',
  'register',
  'sa',
  'staging',
  'status',
  'support',
  'www',
]);

export function clinicSubdomainFromHost(hostHeader: string): string | null {
  const rawHost = hostHeader.trim().toLowerCase().replace(/\.$/u, '');
  const hostname = rawHost.startsWith('[') ? '' : rawHost.replace(/:\d+$/u, '');
  const host = domainToASCII(hostname);
  if (
    !host ||
    host.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(host)
  ) {
    return null;
  }

  const suffix = `.${CLINIC_SUBDOMAIN_BASE_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const subdomain = host.slice(0, -suffix.length);
  if (
    subdomain.includes('.') ||
    subdomain.length < 3 ||
    subdomain.length > 63 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(subdomain) ||
    RESERVED_CLINIC_SUBDOMAINS.has(subdomain)
  ) {
    return null;
  }

  return subdomain;
}
