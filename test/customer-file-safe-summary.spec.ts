import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { JourneyAdmin } from '../src/customer-journey/journey.admin';
import type { JourneyStore } from '../src/customer-journey/journey.store';
import type { Work } from '../src/internal-operations/operations.store';

function accountFixture(customerId: string) {
  const profile = {
    legalName: 'Synthetic Health Company',
    displayName: 'Synthetic Clinic',
    registrationNumber: 'SYNTHETIC-REG',
    taxNumber: 'SYNTHETIC-TAX',
    city: 'Riyadh',
    address: 'Synthetic test address',
    contactName: 'Synthetic Contact',
    phoneE164: '+966500000001',
  };
  const now = new Date('2026-12-06T10:00:00.000Z');
  return {
    profile,
    account: {
      _id: customerId,
      userId: randomUUID(),
      email: 'owner@example.test',
      fullName: 'Synthetic Owner',
      profile,
      version: 1,
      phoneVerification: { status: 'UNVERIFIED', phoneE164: null, verifiedAt: null },
      createdAt: now,
      updatedAt: now,
    },
    order: {
      _id: randomUUID(),
      customerId,
      version: 1,
      preliminary: false,
      purpose: 'NEW',
      packageCode: 'Pro',
      packageSnapshot: {
        code: 'Pro',
        description: 'Synthetic plan',
        features: ['Synthetic business feature'],
        planId: null,
        priceMinor: null,
        published: true,
      },
      requirements: [],
      termsVersion: 1,
      termsText: 'Synthetic accepted terms for this test only.',
      profile,
      status: 'SUBMITTED',
      open: true,
      managerId: randomUUID(),
      clientId: null,
      tenantId: null,
      subscriptionId: null,
      parentOrderId: null,
      reason: null,
      createdAt: now,
      updatedAt: now,
      approvedBy: null,
      activatedBy: null,
      deliveredAt: null,
    },
  };
}

describe('customer file safe business summary', () => {
  it.each([
    { isRoot: true, granted: true },
    { isRoot: false, granted: true },
    { isRoot: false, granted: false },
  ])(
    'allows customer file access with scoped projects (root: $isRoot, projects.read: $granted)',
    async ({ isRoot, granted }) => {
      const customerId = randomUUID();
      const { account, order } = accountFixture(customerId);
      const projectId = randomUUID();
      const project = {
        _id: projectId,
        customerId,
        name: 'Synthetic clinic site',
        summary: 'A synthetic site project.',
        mode: 'ISOLATED_SITE',
        status: 'ACTIVE',
        tenantId: null,
        repository: {
          provider: 'GITHUB',
          status: 'VERIFIED',
          fullName: 'thanarah-test/synthetic-site',
          url: 'https://github.com/thanarah-test/synthetic-site',
        },
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-06T10:00:00.000Z'),
        githubAccessToken: 'synthetic-secret-must-not-leak',
      };
      const emptyRows = {
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        toArray: vi.fn(async () => []),
      };
      const orderRows = {
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        toArray: vi.fn(async () => [order]),
      };
      const projectRows = {
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        toArray: vi.fn(async () => [project]),
      };
      const collection = vi.fn((name: string) => ({
        find: vi.fn(() =>
          name === 'customer_orders'
            ? orderRows
            : name === 'customer_projects'
              ? projectRows
              : emptyRows,
        ),
        findOne: vi.fn(async () => (name === 'customer_accounts' ? account : null)),
        countDocuments: vi.fn(async () => (name === 'project_change_requests' ? 3 : 0)),
      }));
      const work: Work = {
        db: { collection } as unknown as Work['db'],
        session: {} as Work['session'],
        actor: {
          userId: randomUUID(),
          employeeId: isRoot ? null : order.managerId,
          isRoot,
          permissions: isRoot
            ? ['projects.read']
            : ['customers.read', granted ? 'projects.read' : 'requests.manage'],
          roles: isRoot ? ['SUPER_ADMIN'] : ['SYNTHETIC'],
        },
      };
      const company = {
        read: vi.fn(async (_userId: string, _permission: unknown, run: (input: Work) => unknown) =>
          run(work),
        ),
      };
      const store = { company, scope: vi.fn(() => ({ managerId: order.managerId })) };
      const admin = new JourneyAdmin(store as unknown as JourneyStore, {} as never, {} as never);

      const result = await admin.customerFile(work.actor.userId, customerId);
      const serialized = JSON.stringify(result);

      expect(result.account).toMatchObject({ fullName: account.fullName, email: account.email });
      expect(result.profile).toMatchObject({
        displayName: 'Synthetic Clinic',
        registrationNumber: 'SYNTHETIC-REG',
      });
      expect(result.access.canReadProjects).toBe(granted);
      if (!granted) {
        expect(result.projects).toEqual([]);
        expect(result.usage).toMatchObject({ projectCount: 0, projectChangeCount: 0 });
        expect(collection).not.toHaveBeenCalledWith('customer_projects');
        expect(collection).not.toHaveBeenCalledWith('project_change_requests');
        expect(serialized).not.toContain(project.repository.fullName);
        return;
      }
      expect(result.projects[0]).toMatchObject({
        name: project.name,
        repository: { fullName: project.repository.fullName, status: 'VERIFIED' },
      });
      expect(result.usage).toMatchObject({
        projectCount: 1,
        projectChangeCount: 3,
        clinicalUsage: null,
      });
      expect(serialized).not.toContain('githubAccessToken');
      expect(serialized).not.toContain('synthetic-secret-must-not-leak');
      expect(serialized).not.toContain('patient');
      expect(collection).not.toHaveBeenCalledWith('patient_records');
    },
  );

  it('denies unrelated staff before reading customer records', async () => {
    const collection = vi.fn();
    const work: Work = {
      db: { collection } as unknown as Work['db'],
      session: {} as Work['session'],
      actor: {
        userId: randomUUID(),
        employeeId: null,
        isRoot: false,
        permissions: [],
        roles: [],
      },
    };
    const company = {
      read: vi.fn(async (_userId: string, _permission: unknown, run: (input: Work) => unknown) =>
        run(work),
      ),
    };
    const store = { company, scope: vi.fn(() => ({})) };
    const admin = new JourneyAdmin(store as unknown as JourneyStore, {} as never, {} as never);

    await expect(admin.customerFile(work.actor.userId, randomUUID())).rejects.toMatchObject({
      code: 'COMPANY_PERMISSION_DENIED',
    });
    expect(collection).not.toHaveBeenCalled();
  });
});
