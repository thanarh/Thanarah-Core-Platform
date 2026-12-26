import { describe, expect, it, vi } from 'vitest';
import { MongoTenantAuthorizationContext } from '../src/platform-mongo/mongo-tenant-authorization.context';
import { TrustedTenantContextFactoryService } from '../src/tenant/tenant-context.service';
import { TenantStaffScopeService } from '../src/tenant/tenant-staff-scope.service';

const tenant = '11111111-1111-4111-8111-111111111111';
const user = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';

describe('platform support inside a clinic', () => {
  it('is not limited to facilities it was never assigned to', async () => {
    const resolveMembershipScope = vi.fn();
    const service = new TenantStaffScopeService({ resolveMembershipScope } as never, {} as never);
    const context = new TrustedTenantContextFactoryService().fromPlatformSuperAdmin(tenant, user);
    expect(await service.resolveMembershipScope(context)).toBeNull();
    expect(resolveMembershipScope).not.toHaveBeenCalled();
  });

  it('can change records only when the database holds the platform role', async () => {
    const context = (role: boolean) =>
      Object.assign(Object.create(MongoTenantAuthorizationContext.prototype), {
        membership: async () => null,
        db: {
          collection: (name: string) => ({
            findOne: async () =>
              name === 'platform_user_roles' && !role ? null : { _id: 'row' },
          }),
        },
      }) as MongoTenantAuthorizationContext;
    expect(await context(true).eligibleActor(tenant, user, user)).toBe(true);
    expect(await context(false).eligibleActor(tenant, user, user)).toBe(false);
    expect(await context(true).eligibleActor(tenant, other, user)).toBe(false);
  });
});
