import { describe, expect, it, vi } from 'vitest';
import { ClinicLaunchService } from '../src/health-os/clinic-launch.service';

function clinicLaunchHarness(options: { existingUser?: Record<string, unknown> | null } = {}) {
  const inserts: Array<{ collection: string; document: unknown }> = [];
  const updates: Array<{ collection: string; filter: unknown; update: unknown }> = [];
  const adminRole = { _id: 'tenant-admin-role' };
  const collections = new Map<string, any>();
  const collection = (name: string) => {
    if (!collections.has(name)) {
      collections.set(name, {
        findOne: vi.fn(async (filter: Record<string, unknown>) => {
          if (name === 'tenants') {
            return { _id: 'tenant-1', slug: 'north-clinic', displayName: 'عيادة النور' };
          }
          if (name === 'tenant_roles' && filter.code === 'ADMIN') return adminRole;
          if (name === 'platform_users' && options.existingUser) return options.existingUser;
          return null;
        }),
        insertOne: vi.fn(async (document: unknown) => inserts.push({ collection: name, document })),
        updateOne: vi.fn(async (filter: unknown, update: unknown) => {
          updates.push({ collection: name, filter, update });
        }),
        updateMany: vi.fn(),
      });
    }
    return collections.get(name);
  };
  const mongo = {
    getDatabase: vi.fn().mockResolvedValue({ collection }),
  };
  const passwords = { hash: vi.fn().mockResolvedValue('hashed-temporary-password') };
  const tenantRoles = {
    bootstrapInitialOwner: vi.fn().mockResolvedValue({ ownerMembershipId: 'owner-membership' }),
  };
  const websites = {
    get: vi.fn().mockResolvedValue({
      currentVersion: 1,
      publishedVersion: null,
      draft: {
        slug: 'clinic-initial',
        brand: { name: 'اسم العيادة', primaryColor: '#286557' },
        pages: [{
          slug: 'home',
          sections: [{ type: 'contact', content: { phone: '' } }],
        }],
      },
    }),
    saveDraft: vi.fn().mockImplementation(async (_context, _actorId, _version, draft) => ({
      currentVersion: 2,
      draft,
    })),
    publish: vi.fn().mockResolvedValue({ publishedVersion: 2 }),
  };
  return {
    service: new ClinicLaunchService(mongo as any, passwords as any, websites as any, tenantRoles as any),
    inserts,
    updates,
    passwords,
    websites,
    tenantRoles,
    collection,
  };
}

const context = {
  tenantId: 'tenant-1',
  platformUserId: 'owner-1',
  membershipId: 'membership-1',
} as any;

describe('clinic standalone onboarding', () => {
  it('creates an admin, forces password change, publishes the starter site, and returns clinic URLs', async () => {
    const h = clinicLaunchHarness();
    const result = await h.service.provisionStandaloneClinic(context, {
      clinicPhone: '+966 55 123 4567',
      adminEmail: 'clinic-admin@example.test',
    });

    expect(result).toMatchObject({
      clinicSlug: 'north-clinic',
      clinicSiteUrl: '/clinic-sites/?slug=north-clinic',
      clinicAdminLoginUrl: '/clinic-sites/?slug=north-clinic&admin=1',
      adminCredentials: {
        email: 'clinic-admin@example.test',
        clinicPhone: '+966 55 123 4567',
        mustChangePassword: true,
      },
    });
    expect(result.adminCredentials.temporaryPassword).toMatch(/^Thn#.{10}9!$/u);
    expect(h.passwords.hash).toHaveBeenCalledWith(result.adminCredentials.temporaryPassword);
    expect(h.inserts.map((item) => item.collection)).toEqual(['platform_users', 'tenant_memberships']);
    const credentialUpdate = h.updates.find((item) => item.collection === 'clinic_standalone_credentials');
    expect(credentialUpdate?.update).toMatchObject({
      $set: { phoneNormalized: '551234567', mustChangePassword: true, clinicSlug: 'north-clinic' },
    });
    expect(h.websites.saveDraft).toHaveBeenCalledOnce();
    expect(h.websites.publish).toHaveBeenCalledOnce();
  });

  it('does not overwrite an unrelated platform account with the requested clinic email', async () => {
    const h = clinicLaunchHarness({
      existingUser: { _id: 'unrelated-user', email: 'clinic-admin@example.test' },
    });
    await expect(h.service.provisionStandaloneClinic(context, {
      clinicPhone: '+966 55 123 4567',
      adminEmail: 'clinic-admin@example.test',
    })).rejects.toThrow('Admin email already belongs to an existing account');
    expect(h.inserts).toEqual([]);
    expect(h.updates).toEqual([]);
  });

  it('bootstraps the initial platform-created clinic account as owner and publishes its site', async () => {
    const h = clinicLaunchHarness();
    const result = await h.service.provisionInitialTenantAdmin({
      tenantId: 'tenant-1',
      clinicSlug: 'north-clinic',
      clinicName: 'عيادة النور',
      clinicPhone: '+966 55 123 4567',
      adminEmail: 'admin@north-clinic.example',
    }, {
      userId: 'platform-operator',
      sessionId: 'platform-session',
      tokenVersion: 1,
      platformRoleIds: [],
    } as any);

    expect(result.clinicSiteUrl).toBe('/clinic-sites/?slug=north-clinic');
    expect(result.adminCredentials.mustChangePassword).toBe(true);
    expect(h.tenantRoles.bootstrapInitialOwner).toHaveBeenCalledWith(
      'tenant-1',
      { platformUserId: result.adminCredentials.userId, createMembershipIfTenantEmpty: true },
      expect.objectContaining({ userId: 'platform-operator' }),
    );
    expect(h.inserts.map((item) => item.collection)).toEqual([
      'platform_users',
      'clinic_standalone_credentials',
    ]);
    expect(h.websites.publish).toHaveBeenCalledOnce();
  });
});
