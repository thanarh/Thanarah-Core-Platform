(function () {
  'use strict';
  const tenants = [
    { id: 'demo-tenant-001', slug: 'rawda-demo', legalName: 'شركة عيادات الروضة الطبية التجريبية', displayName: 'عيادات الروضة التجريبية', status: 'ACTIVE' },
    { id: 'demo-tenant-002', slug: 'hayat-demo', legalName: 'مركز حياة الطبي التجريبي', displayName: 'مركز حياة التجريبي', status: 'SUSPENDED' },
    { id: 'demo-tenant-003', slug: 'nour-demo', legalName: 'مؤسسة نور الصحية التجريبية', displayName: 'مؤسسة نور التجريبية', status: 'DEACTIVATED' }
  ];
  const memberships = {
    'demo-tenant-001': [
      { id: 'demo-membership-001', platformUserId: 'demo-platform-user-001', status: 'ACTIVE' },
      { id: 'demo-membership-002', platformUserId: 'demo-platform-user-002', status: 'INVITED' }
    ],
    'demo-tenant-002': [{ id: 'demo-membership-003', platformUserId: 'demo-platform-user-003', status: 'SUSPENDED' }],
    'demo-tenant-003': []
  };
  const storage = {
    'demo-tenant-001': { status: 'NOT_CONFIGURED', canManage: true },
    'demo-tenant-002': { status: 'READY', canManage: true },
    'demo-tenant-003': { status: 'REVIEW_REQUIRED', canManage: false }
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const previewOnly = async function () {
    const error = new Error('هذه معاينة تجريبية؛ لم يُحفظ أي تغيير.');
    error.status = 409;
    throw error;
  };
  window.ThanarahApi = {
    restoreSession: async () => true,
    getCurrentPlatformPermissions: async () => ({ permissionCodes: ['platform.manage', 'plans.read', 'features.read', 'subscriptions.read'] }),
    listPlatformTenants: async () => ({ items: clone(tenants) }),
    listPlatformTenantMemberships: async tenantId => ({ items: clone(memberships[tenantId] || []) }),
    getPlatformTenantStorage: async tenantId => clone(storage[tenantId] || { status: 'NOT_CONFIGURED', canManage: true }),
    logout: async () => true,
    login: previewOnly,
    createPlatformTenant: previewOnly,
    changePlatformTenantStatus: previewOnly,
    provisionPlatformTenantStorage: previewOnly,
    invitePlatformTenantMembership: previewOnly,
    changePlatformTenantMembershipStatus: previewOnly
  };
  window.confirm = function () { return true; };
})();