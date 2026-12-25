import { describe, expect, it, vi } from 'vitest';
import { resolveTxt } from 'node:dns/promises';
import { ClinicLaunchService } from '../src/health-os/clinic-launch.service';

vi.mock('node:dns/promises', () => ({ resolveTxt: vi.fn() }));

function clinicLaunchHarness(
  options: {
    linked?: boolean;
    existingUser?: Record<string, unknown> | null;
    publishedVersion?: number | null;
    currentVersion?: number;
  } = {},
) {
  const inserts: Array<{ collection: string; document: unknown }> = [];
  const updates: Array<{ collection: string; filter: unknown; update: unknown }> = [];
  const adminRole = { _id: '57f55104-c77d-4b88-a479-a2033f3c6699' };
  const collections = new Map<string, any>();
  const collection = (name: string) => {
    if (!collections.has(name)) {
      collections.set(name, {
        findOne: vi.fn(async (filter: Record<string, unknown>) => {
          if (name === 'tenants') {
            return { _id: 'tenant-1', slug: 'north-clinic', displayName: 'عيادة النور' };
          }
          if (name === 'clinic_standalone_credentials' && options.linked) return {tenantId:'tenant-1', userId:'linked'};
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
    withTransaction: (run: (session: object) => Promise<void>) => run({}),
    getDatabase: vi.fn().mockResolvedValue({ collection }),
  };
  const passwords = { hash: vi.fn().mockResolvedValue('hashed-temporary-password') };
  const tenantRoles = {
    bootstrapInitialOwner: vi.fn().mockResolvedValue({ ownerMembershipId: 'owner-membership' }),
  };
  const websites = {
    get: vi.fn().mockResolvedValue({
      currentVersion: options.currentVersion ?? 0,
      publishedVersion: options.publishedVersion ?? null,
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
      currentVersion: 1,
      draft,
    })),
    publish: vi.fn().mockResolvedValue({ publishedVersion: 1 }),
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
  it('creates an admin, forces password change, and saves an unpublished starter-site draft', async () => {
    const h = clinicLaunchHarness();
    const result = await h.service.provisionStandaloneClinic(context, {
      clinicPhone: '+966 55 123 4567',
      adminEmail: 'clinic-admin@example.test',
    });

    expect(result).toMatchObject({
      clinicSlug: 'north-clinic',
      clinicSiteUrl: null,
      clinicAdminLoginUrl: '/appointments/',
      clinicSiteStatus: 'DRAFT',
      adminCredentials: {
        email: 'clinic-admin@example.test',
        clinicPhone: '+966 55 123 4567',
        mustChangePassword: true,
      },
    });
    expect(result.adminCredentials.temporaryPassword).toMatch(/^Thn#.{10}9!$/u);
    expect(h.passwords.hash).toHaveBeenCalledWith(result.adminCredentials.temporaryPassword);
    expect(h.inserts.map((item) => item.collection)).toEqual(['clinic_standalone_credentials', 'platform_users', 'tenant_memberships', 'tenant_membership_roles', 'platform_audit_logs']);
    expect(h.inserts[0].document).toMatchObject({ phoneNormalized: '551234567', mustChangePassword: true, clinicSlug: 'north-clinic' });
    expect(h.inserts[1].document).toMatchObject({mustChangePassword: true});
    const assignment = h.inserts[3].document as { _id: string; membershipId: string; tenantRoleId: string };
    expect(assignment._id).toBe(`36:${assignment.membershipId}|36:${assignment.tenantRoleId}`);
    expect(JSON.stringify(h.inserts)).not.toContain(result.adminCredentials.temporaryPassword);
    expect(h.websites.saveDraft).toHaveBeenCalledOnce();
    expect(h.websites.publish).not.toHaveBeenCalled();
    expect(h.websites.saveDraft.mock.calls[0]?.[2]).toBe(0);
  });

  it.each([true, false])('never resets or replaces linked credentials (same user: %s)', async (same) => {
    const h = clinicLaunchHarness({ linked: true, existingUser: same ? { _id: 'linked' } : null });
    await expect(h.service.provisionStandaloneClinic(context, {clinicPhone:'0551234567'})).rejects.toThrow();
    expect(h.inserts).toEqual([]);
    expect(h.updates).toEqual([]);
    expect(h.passwords.hash).not.toHaveBeenCalled();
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

  it('keeps an already published clinic website unchanged', async () => {
    const h = clinicLaunchHarness({ currentVersion: 3, publishedVersion: 2 });
    const result = await h.service.provisionStandaloneClinic(context, {
      clinicPhone: '+966 55 123 4567',
      adminEmail: 'clinic-admin@example.test',
    });

    expect(result.clinicSiteStatus).toBe('PUBLISHED');
    expect(result.clinicSiteUrl).toBe('/clinic-sites/?slug=north-clinic');
    expect(result.clinicAdminLoginUrl).toBe('/appointments/');
    expect(h.websites.saveDraft).not.toHaveBeenCalled();
    expect(h.websites.publish).not.toHaveBeenCalled();
  });

  it('bootstraps the initial platform-created clinic account as owner and leaves its site unpublished', async () => {
    const h = clinicLaunchHarness();
    const result = await h.service.provisionInitialTenantAdmin({
      tenantId: 'tenant-1',
      clinicSlug: 'north-clinic',
      clinicName: 'عيادة النور',
      clinicPhone: '+966 55 123 4567',
      adminEmail: 'admin@north-clinic.example',
      clinicLogoUrl: '/assets/clinic-logos/lulwa-care.png',
    }, {
      userId: 'platform-operator',
      sessionId: 'platform-session',
      tokenVersion: 1,
      platformRoleIds: [],
    } as any);

    expect(result.clinicSiteUrl).toBeNull();
    expect(result.clinicAdminLoginUrl).toBe('/appointments/');
    expect(result.clinicSiteStatus).toBe('DRAFT');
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
    const savedDraft = h.websites.saveDraft.mock.calls[0]?.[3];
    expect(savedDraft).toMatchObject({
      brand: {
        name: 'عيادة النور',
        logoUrl: '/assets/clinic-logos/lulwa-care.png',
      },
    });
    expect(savedDraft.pages[0].sections).toContainEqual(
      expect.objectContaining({
        type: 'serviceList',
        content: {
          title: 'الخدمات والأسعار',
          text: 'الأسعار بالريال السعودي وشاملة الضريبة.',
        },
      }),
    );
    expect(h.websites.publish).not.toHaveBeenCalled();
  });

  it('marks a clinic domain verified only when its exact TXT ownership token resolves', async () => {
    const binding = {
      tenantId: 'tenant-1',
      customDomain: 'clinic.example.sa',
      status: 'PENDING_DNS' as const,
      txtHost: '_thanarah-verify.clinic.example.sa',
      txtToken: 'thanarah-verify=synthetic-token',
    };
    const updateOne = vi.fn().mockResolvedValue({ matchedCount: 1 });
    const domains = {
      findOne: vi.fn().mockResolvedValue(binding),
      updateOne,
    };
    const mongo = {
      getDatabase: vi.fn().mockResolvedValue({
        collection: vi.fn(() => domains),
      }),
    };
    const service = new ClinicLaunchService(mongo as any);
    vi.mocked(resolveTxt).mockResolvedValueOnce([[binding.txtToken]]);

    const result = await service.verifyCustomDomain(context);

    expect(result).toMatchObject({
      tenantId: 'tenant-1',
      customDomain: 'clinic.example.sa',
      status: 'VERIFIED',
    });
    expect(updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        status: 'PENDING_DNS',
        txtToken: binding.txtToken,
      }),
      expect.objectContaining({ $set: expect.objectContaining({ status: 'VERIFIED' }) }),
    );
  });

  it('adds a TXT-verified domain to Render and saves the DNS handoff state', async () => {
    const binding = {
      tenantId: 'tenant-1',
      customDomain: 'clinic.example.sa',
      status: 'PENDING_DNS' as const,
      txtHost: '_thanarah-verify.clinic.example.sa',
      txtToken: 'thanarah-verify=synthetic-token',
    };
    const updateOne = vi.fn().mockResolvedValue({ matchedCount: 1 });
    const domains = {
      findOne: vi.fn().mockResolvedValue(binding),
      updateOne,
    };
    const mongo = {
      getDatabase: vi.fn().mockResolvedValue({
        collection: vi.fn(() => domains),
      }),
    };
    const render = {
      attachAndVerify: vi.fn().mockResolvedValue({
        status: 'PENDING_DNS',
        domainId: 'render-domain-1',
        serviceHostname: 'thanarah-core.onrender.com',
        errorCode: null,
      }),
    };
    const service = new ClinicLaunchService(
      mongo as any,
      undefined,
      undefined,
      undefined,
      render as any,
    );
    vi.mocked(resolveTxt).mockResolvedValueOnce([[binding.txtToken]]);

    const result = await service.verifyCustomDomain(context);

    expect(render.attachAndVerify).toHaveBeenCalledWith('clinic.example.sa');
    expect(result).toMatchObject({
      status: 'VERIFIED',
      renderDomainStatus: 'PENDING_DNS',
      renderDnsTarget: 'thanarah-core.onrender.com',
    });
    expect(updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', status: 'PENDING_DNS' }),
      expect.objectContaining({ $unset: { txtToken: '' } }),
    );
    expect(updateOne).toHaveBeenCalledWith(
      { tenantId: 'tenant-1', customDomain: 'clinic.example.sa', status: 'VERIFIED' },
      expect.objectContaining({
        $set: expect.objectContaining({
          renderStatus: 'PENDING_DNS',
          renderDomainId: 'render-domain-1',
          renderServiceHostname: 'thanarah-core.onrender.com',
        }),
      }),
    );
  });

  it('leaves the clinic domain pending when its TXT value does not match', async () => {
    const binding = {
      tenantId: 'tenant-1',
      customDomain: 'clinic.example.sa',
      status: 'PENDING_DNS' as const,
      txtHost: '_thanarah-verify.clinic.example.sa',
      txtToken: 'thanarah-verify=expected',
    };
    const updateOne = vi.fn();
    const mongo = {
      getDatabase: vi.fn().mockResolvedValue({
        collection: vi.fn(() => ({
          findOne: vi.fn().mockResolvedValue(binding),
          updateOne,
        })),
      }),
    };
    const service = new ClinicLaunchService(mongo as any);
    vi.mocked(resolveTxt).mockResolvedValueOnce([['thanarah-verify=other']]);

    await expect(service.verifyCustomDomain(context)).rejects.toMatchObject({ status: 409 });
    expect(updateOne).not.toHaveBeenCalled();
  });

  it('creates a pending ownership challenge without inventing a DNS routing target', async () => {
    const h = clinicLaunchHarness();
    const result = await h.service.bindCustomDomain(context, 'https://Clinic.Example.SA/path');

    expect(result).toMatchObject({
      tenantId: 'tenant-1',
      customDomain: 'clinic.example.sa',
      status: 'PENDING_DNS',
      txtHost: '_thanarah-verify.clinic.example.sa',
    });
    expect(result.txtToken).toMatch(/^thanarah-verify=[a-f0-9]{24}$/u);
    expect(result).not.toHaveProperty('cnameTarget');
    expect(h.updates.find((item) => item.collection === 'tenant_custom_domains')?.update)
      .toMatchObject({ $set: { status: 'PENDING_DNS', txtHost: result.txtHost } });
  });
});
