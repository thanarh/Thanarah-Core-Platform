import { describe, expect, it } from 'vitest';
import { clinicSubdomainFromHost } from '../src/tenant/clinic-subdomain';
import { createTenantSchema } from '../src/tenant/tenant.dto';

describe('clinic subdomain routing', () => {
  it.each([
    ['north-clinic.thanarah.com', 'north-clinic'],
    ['NORTH-CLINIC.THANARAH.COM:443', 'north-clinic'],
    ['north-clinic.thanarah.com.', 'north-clinic'],
  ])('resolves the clinic slug from %s', (host, slug) => {
    expect(clinicSubdomainFromHost(host)).toBe(slug);
  });

  it.each([
    'thanarah.com',
    'www.thanarah.com',
    'sa.thanarah.com',
    'api.thanarah.com',
    'deep.north-clinic.thanarah.com',
    'north_clinic.thanarah.com',
    'north-.thanarah.com',
    'north-clinic.example.com',
    '[::1]:5000',
  ])('does not route reserved or invalid host %s', (host) => {
    expect(clinicSubdomainFromHost(host)).toBeNull();
  });

  it('rejects reserved and overlong clinic slugs at tenant creation', () => {
    const base = {
      legalName: 'عيادة تجريبية',
      clinicAdminPhone: '+966500000000',
    };

    expect(createTenantSchema.safeParse({ ...base, slug: 'sa' }).success).toBe(false);
    expect(createTenantSchema.safeParse({ ...base, slug: 'a'.repeat(64) }).success).toBe(false);
    expect(createTenantSchema.safeParse({ ...base, slug: 'north-clinic' }).success).toBe(true);
  });
});
