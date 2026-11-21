(function exposeClinicalWorkPermissions(root) {
  'use strict';

  const tabPermissions = {
    prescriptions: {
      read: 'tenant.prescriptions.read',
      create: 'tenant.prescriptions.create',
    },
    labs: {
      read: 'tenant.labs.orders.read',
      create: 'tenant.labs.orders.create',
    },
    imaging: {
      read: 'tenant.imaging.orders.read',
      create: 'tenant.imaging.orders.create',
    },
    insurance: {
      read: 'tenant.insurance.read',
      create: 'tenant.insurance.manage',
      actions: ['tenant.insurance.manage', 'tenant.insurance.submit', 'tenant.insurance.review'],
    },
  };

  function has(permissions, code) {
    return permissions instanceof Set
      ? permissions.has(code)
      : Array.isArray(permissions) && permissions.includes(code);
  }

  function visibleTabs(permissions) {
    return Object.keys(tabPermissions).filter((tab) => {
      const policy = tabPermissions[tab];
      return (
        has(permissions, policy.read) ||
        (policy.actions || []).some((code) => has(permissions, code))
      );
    });
  }

  function canCreate(permissions, tab) {
    const policy = tabPermissions[tab];
    return Boolean(policy && has(permissions, policy.create));
  }

  function rowActions(kind, status, permissions) {
    if (kind === 'PRESCRIPTION') {
      return [
        ...(status === 'DRAFT' && has(permissions, 'tenant.prescriptions.sign') ? ['sign'] : []),
        ...(status === 'SIGNED' && has(permissions, 'tenant.prescriptions.dispense')
          ? ['dispense']
          : []),
        ...(status === 'DRAFT' && has(permissions, 'tenant.prescriptions.cancel')
          ? ['cancel-prescription']
          : []),
      ];
    }
    if (kind === 'LAB') {
      return [
        ...(status === 'ORDERED' && has(permissions, 'tenant.labs.results.write')
          ? ['record-lab']
          : []),
        ...(has(permissions, 'tenant.labs.results.read') ? ['show-lab'] : []),
      ];
    }
    if (kind === 'IMAGING') {
      return [
        ...(status === 'ORDERED' && has(permissions, 'tenant.imaging.reports.write')
          ? ['record-imaging']
          : []),
        ...(has(permissions, 'tenant.imaging.reports.read') ? ['show-imaging'] : []),
      ];
    }
    if (kind === 'INSURANCE') {
      return [
        ...(status === 'DRAFT' && has(permissions, 'tenant.insurance.submit')
          ? ['submit-insurance']
          : []),
        ...(status === 'SUBMITTED' && has(permissions, 'tenant.insurance.review')
          ? ['review-insurance']
          : []),
        ...(status === 'DRAFT' && has(permissions, 'tenant.insurance.manage')
          ? ['cancel-insurance']
          : []),
      ];
    }
    return [];
  }

  const api = Object.freeze({ has, visibleTabs, canCreate, rowActions });
  root.ClinicalWorkPermissions = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
