import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { HealthOsController } from '../src/health-os/health-os.controller';
import { CommunicationsController } from '../src/communications/communications.controller';
import { TenantWhatsAppBaileysService } from '../src/communications/tenant-whatsapp-baileys.service';
import {
  DEFAULT_TENANT_ROLES,
  TENANT_OWNER_PERMISSION_CODE,
} from '../src/tenant/tenant-authorization.constants';
import { TENANT_REQUIRED_PERMISSIONS } from '../src/tenant/tenant-require-permissions.decorator';
import { CustomerProjectDeploymentsService } from '../src/customer-projects/projects-deployments.service';
import { CustomerProjectsService } from '../src/customer-projects/projects.service';
import { BUILTIN_ROLES } from '../src/internal-operations/operations.model';

it('limits first-time administrator issuance to the protected owner permission', () => {
  expect(
    Reflect.getMetadata(
      TENANT_REQUIRED_PERMISSIONS,
      HealthOsController.prototype.provisionStandaloneClinic,
    ),
  ).toEqual([TENANT_OWNER_PERMISSION_CODE]);
  expect(
    DEFAULT_TENANT_ROLES.filter((r) =>
      r.permissionCodes.some((p) => p === TENANT_OWNER_PERMISSION_CODE),
    ).map((r) => r.code),
  ).toEqual(['OWNER']);
});

it('previews WhatsApp booking text without the live processor or database', async () => {
  const mongo = { getDatabase: vi.fn() };
  const service = new TenantWhatsAppBaileysService(mongo as never, {} as never);
  const live = vi.spyOn(service, 'processIncomingMessage');
  const controller = new CommunicationsController({} as never, {} as never, service);
  const result = await controller.testIncomingTenantWhatsApp({
    phone: '1234567',
    message: 'book an appointment',
  });
  expect(result).toMatchObject({
    matchedPatient: null,
    bookingCreated: null,
    deliveredViaWhatsApp: false,
    aiPowered: false,
  });
  expect(result.reply).toContain('تجريبية');
  expect(mongo.getDatabase).not.toHaveBeenCalled();
  expect(live).not.toHaveBeenCalled();
});

it.each(['EMPLOYEE', 'HR', 'ACCOUNTANT', 'ACCOUNT_MANAGER', 'CUSTOMER_SERVICE'])(
  'denies %s project data, GitHub access and writes before reading any records',
  async (role) => {
    const actor = { userId: randomUUID() } as never;
    const mongo = { getDatabase: vi.fn() };
    const operations = {
      session: async () => ({ isRoot: false, permissions: BUILTIN_ROLES[role].permissions }),
    };
    const projects = new CustomerProjectsService(mongo as never, operations as never, {} as never);
    const deployments = new CustomerProjectDeploymentsService(
      mongo as never,
      operations as never,
      projects,
    );
    const id = randomUUID();
    for (const call of [
      () => projects.ctoBoard(actor),
      () => projects.assertProjectManagementAccess(actor),
      () => projects.projectTeamOptions(actor),
      () => projects.customerOptions(actor),
      () => projects.projectTemplates(actor),
      () => deployments.internalTimeline(actor, id),
      () =>
        deployments.createDeploymentAttempt(actor, id, {
          operationId: randomUUID(),
          changeRequestId: id,
          environment: 'STAGING',
        }),
      () =>
        projects.transitionChange(actor, id, id, {
          operationId: randomUUID(),
          version: 1,
          status: 'IN_PROGRESS',
        }),
    ])
      await expect(call()).rejects.toMatchObject({ status: 403 });
    expect(mongo.getDatabase).not.toHaveBeenCalled();
  },
);

it.each(['CTO', 'CEO', 'GENERAL_DIRECTOR'])('keeps %s project access', (role) => {
  expect(BUILTIN_ROLES[role].permissions).toEqual(
    expect.arrayContaining(['projects.read', 'projects.manage']),
  );
});
