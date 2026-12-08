import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TENANT_ROLES,
  TENANT_PERMISSION_DEFINITIONS,
} from '../src/tenant/tenant-authorization.constants';

const require = createRequire(import.meta.url);
const { createDryRunReport, isProductionLikeMongoHost, isSafeDevelopmentDatabase } =
  require('../scripts/migrate-tenant-role-defaults-dev.cjs') as {
    createDryRunReport: (
      db: unknown,
      tenants: Array<{ _id: string }>,
    ) => Promise<{
      mode: string;
      tenantsScanned: number;
      tenantsWithChanges: number;
      tenantChanges: Array<{
        tenant: number;
        changes: Array<{
          roleCode: string;
          action: string;
          addedPermissions?: string[];
          removedPermissions?: string[];
        }>;
      }>;
      aiRoleDefaults: Record<string, readonly string[]>;
    }>;
    isProductionLikeMongoHost: (uri: string) => boolean;
    isSafeDevelopmentDatabase: (databaseName: string) => boolean;
  };

function inFilterMatches(document: Record<string, unknown>, filter: Record<string, unknown>) {
  return Object.entries(filter).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && '$in' in expected) {
      return (expected.$in as unknown[]).includes(document[key]);
    }
    return document[key] === expected;
  });
}

describe('tenant role defaults migration script', () => {
  it('accepts only development/test databases and rejects production-like hosts', () => {
    expect(isSafeDevelopmentDatabase('thanarah_platform_dev')).toBe(true);
    expect(isSafeDevelopmentDatabase('production')).toBe(false);
    expect(isSafeDevelopmentDatabase('admin')).toBe(false);
    expect(isProductionLikeMongoHost('mongodb://cluster-prod.example.test/db')).toBe(true);
    expect(isProductionLikeMongoHost('mongodb+srv://cluster-dev.example.test/db')).toBe(false);
    expect(isProductionLikeMongoHost('not-a-mongodb-uri')).toBe(true);
  });

  it('reports each tenant role delta without changing data', async () => {
    const tenantA = 'tenant-a';
    const tenantB = 'tenant-b';
    const roles = [
      {
        _id: 'operator-a',
        tenantId: tenantA,
        code: 'AI_OPERATOR',
        name: 'AI Operator',
        description: 'Run all assistants',
        isSystemRole: true,
      },
      {
        _id: 'admin-a',
        tenantId: tenantA,
        code: 'AI_ADMIN',
        name: 'AI Administrator',
        description: 'Manage tenant AI agents, knowledge, and budgets',
        isSystemRole: true,
      },
    ];
    const permissions = TENANT_PERMISSION_DEFINITIONS.map((permission) => ({
      _id: permission.code,
      code: permission.code,
    }));
    const links = [
      { tenantRoleId: 'operator-a', tenantPermissionId: 'tenant.ai.read' },
      { tenantRoleId: 'operator-a', tenantPermissionId: 'tenant.ai.run' },
      { tenantRoleId: 'operator-a', tenantPermissionId: 'tenant.ai.assistant.patient.run' },
      { tenantRoleId: 'admin-a', tenantPermissionId: 'tenant.ai.run' },
    ];
    let writes = 0;
    const documents: Record<string, Record<string, unknown>[]> = {
      tenant_roles: roles,
      tenant_permissions: permissions,
      tenant_role_permissions: links,
    };
    const db = {
      collection(name: string) {
        return {
          find(filter: Record<string, unknown>) {
            return {
              async toArray() {
                return (documents[name] || []).filter((document) =>
                  inFilterMatches(document, filter),
                );
              },
            };
          },
          async insertOne() {
            writes += 1;
          },
          async updateOne() {
            writes += 1;
          },
          async deleteMany() {
            writes += 1;
          },
        };
      },
    };

    const report = await createDryRunReport(db, [{ _id: tenantA }, { _id: tenantB }]);
    const operatorChanges = report.tenantChanges[0].changes.find(
      ({ roleCode }) => roleCode === 'AI_OPERATOR',
    );
    const adminChanges = report.tenantChanges[0].changes.find(
      ({ roleCode }) => roleCode === 'AI_ADMIN',
    );

    expect(report.mode).toBe('dry-run');
    expect(report.tenantsScanned).toBe(2);
    expect(report.tenantsWithChanges).toBe(2);
    expect(operatorChanges?.addedPermissions).toEqual(['tenant.ai.assistant.clinic.run']);
    expect(operatorChanges?.removedPermissions).toEqual(['tenant.ai.assistant.patient.run']);
    expect(adminChanges?.removedPermissions).toEqual(['tenant.ai.run']);
    expect(report.tenantChanges[1].changes).toHaveLength(DEFAULT_TENANT_ROLES.length);
    expect(report.aiRoleDefaults.AI_ADMIN).not.toContain('tenant.ai.run');
    expect(report.aiRoleDefaults.AI_OPERATOR).toEqual([
      'tenant.ai.read',
      'tenant.ai.run',
      'tenant.ai.assistant.clinic.run',
    ]);
    expect(writes).toBe(0);
  });
});
