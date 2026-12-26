import { describe, expect, it, vi } from 'vitest';
import { AuthenticationService } from '../src/auth/services/authentication.service';
import { PlatformAuthGuard } from '../src/auth/guards/platform-auth.guard';
import { ClinicLaunchService } from '../src/health-os/clinic-launch.service';
import { TenantService } from '../src/tenant/tenant.service';

type Row = Record<string, any>;

function createMemoryMongo() {
  const tables = new Map<string, Map<string, Row>>();
  let generatedId = 0;
  const rowsFor = (name: string) => {
    let rows = tables.get(name);
    if (!rows) {
      rows = new Map();
      tables.set(name, rows);
    }
    return rows;
  };
  const matches = (row: Row, filter: Row) =>
    Object.entries(filter).every(([key, value]) => {
      if (key === '$or') {
        return (value as Row[]).some((condition) => matches(row, condition));
      }
      return row[key] === value;
    });
  const collection = (name: string) => {
    const rows = rowsFor(name);
    return {
      findOne: vi.fn(async (filter: Row) => {
        const row = [...rows.values()].find((candidate) => matches(candidate, filter));
        return row ? structuredClone(row) : null;
      }),
      insertOne: vi.fn(async (input: Row) => {
        const row = structuredClone(input);
        row._id ??= `memory-${++generatedId}`;
        rows.set(String(row._id), row);
        return { acknowledged: true, insertedId: row._id };
      }),
      updateOne: vi.fn(async (filter: Row, update: Row, options?: Row) => {
        let row = [...rows.values()].find((candidate) => matches(candidate, filter));
        if (!row && options?.upsert) {
          row = { ...filter, _id: `memory-${++generatedId}` };
          rows.set(String(row._id), row);
        }
        if (!row) return { matchedCount: 0, modifiedCount: 0 };
        Object.assign(row, update.$set || {});
        for (const [key, amount] of Object.entries(update.$inc || {})) {
          row[key] = Number(row[key] || 0) + Number(amount);
        }
        return { matchedCount: 1, modifiedCount: 1 };
      }),
      updateMany: vi.fn(async (filter: Row, update: Row) => {
        let modifiedCount = 0;
        for (const row of rows.values()) {
          if (!matches(row, filter)) continue;
          Object.assign(row, update.$set || {});
          modifiedCount += 1;
        }
        return { matchedCount: modifiedCount, modifiedCount };
      }),
      deleteOne: vi.fn(async (filter: Row) => {
        const row = [...rows.values()].find((candidate) => matches(candidate, filter));
        if (!row) return { deletedCount: 0 };
        rows.delete(String(row._id));
        return { deletedCount: 1 };
      }),
    };
  };
  return {
    manager: { getDatabase: vi.fn().mockResolvedValue({ collection }) },
    rowsFor,
  };
}

describe('clinic creation to first administrator login', () => {
  it('creates the owner, accepts phone login, forces a password change, then allows the workspace', async () => {
    const mongo = createMemoryMongo();
    const platformUsers = mongo.rowsFor('platform_users');
    const credentials = mongo.rowsFor('clinic_standalone_credentials');
    const passwordHasher = {
      hash: vi.fn(async (password: string) => `test-hash:${password}`),
      verify: vi.fn(async (hash: string, password: string) => hash === `test-hash:${password}`),
    };
    const website = {
      get: vi.fn().mockResolvedValue({
        currentVersion: 1,
        publishedVersion: null,
        draft: {
          slug: 'initial',
          brand: { name: 'Clinic' },
          pages: [{ slug: 'home', sections: [] }],
        },
      }),
      saveDraft: vi.fn().mockImplementation(async (_context, _actor, _version, draft) => ({
        currentVersion: 2,
        draft,
      })),
      publish: vi.fn().mockResolvedValue({ publishedVersion: 2 }),
    };
    const roles = {
      bootstrapInitialOwner: vi.fn().mockResolvedValue({ ownerMembershipId: 'owner-membership' }),
    };
    const clinicLaunch = new ClinicLaunchService(
      mongo.manager as any,
      passwordHasher as any,
      website as any,
      roles as any,
    );
    const tenantRepository = {
      findBySlug: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: '6f1d3a52-6d0e-4c3b-9a57-2b8f1e4c7a10',
        slug: 'north-clinic',
        legalName: 'North Clinic',
        displayName: 'North Clinic',
        status: 'ACTIVE',
      }),
    };
    const audit = { recordAudit: vi.fn().mockResolvedValue(undefined) };
    const tenantService = new TenantService(tenantRepository as any, audit as any, clinicLaunch);
    const created = await tenantService.create(
      {
        slug: 'north-clinic',
        legalName: 'North Clinic',
        clinicAdminPhone: '+966 55 123 4567',
        clinicAdminEmail: 'admin@north-clinic.example',
      },
      {
        userId: '0b7f4a2e-93c1-4d5a-8f26-71e0a9c3d5b4',
        sessionId: 'platform-session',
        tokenVersion: 1,
        platformRoleIds: [],
      } as any,
    );
    const credentialsIssued = created.clinicLaunch.adminCredentials;

    expect(roles.bootstrapInitialOwner).toHaveBeenCalledWith(
      '6f1d3a52-6d0e-4c3b-9a57-2b8f1e4c7a10',
      {
        platformUserId: credentialsIssued.userId,
        createMembershipIfTenantEmpty: true,
      },
      expect.objectContaining({ userId: '0b7f4a2e-93c1-4d5a-8f26-71e0a9c3d5b4' }),
    );
    // A new clinic site is prepared as a draft; publishing stays an explicit clinic action.
    expect(website.saveDraft).toHaveBeenCalledOnce();
    expect(website.publish).not.toHaveBeenCalled();
    expect([...mongo.rowsFor('facility_scheduling_policies').values()][0]).toMatchObject({
      timeZone: 'Asia/Riyadh',
      status: 'ACTIVE',
    });
    expect([...credentials.values()][0]).toMatchObject({
      userId: credentialsIssued.userId,
      phoneNormalized: '551234567',
      mustChangePassword: true,
    });

    let sessionNumber = 0;
    const sessions = new Map<string, Row>();
    const sessionsPort = {
      create: vi.fn(async (input: Row) => {
        const session = {
          id: `session-${++sessionNumber}`,
          userId: input.userId,
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + 60_000),
        };
        sessions.set(session.id, session);
        return session;
      }),
      revokeAllForUser: vi.fn(async (userId: string) => {
        for (const session of sessions.values()) {
          if (session.userId === userId) session.status = 'REVOKED';
        }
      }),
      findById: vi.fn(async (id: string) => sessions.get(id) || null),
    };
    const accessClaims = new Map<string, Row>();
    const accessTokens = {
      sign: vi.fn(async (claims: Row) => {
        const token = `access-${accessClaims.size + 1}`;
        accessClaims.set(token, claims);
        return token;
      }),
      verify: vi.fn(async (token: string) => accessClaims.get(token)),
    };
    const userPort = {
      findLoginRecordByEmail: vi.fn(async (email: string) => {
        const user = [...platformUsers.values()].find(
          (candidate) => candidate.email.toLowerCase() === email.toLowerCase(),
        );
        if (!user) return null;
        return {
          id: String(user._id),
          email: user.email,
          passwordHash: user.passwordHash,
          status: user.status,
          tokenVersion: user.tokenVersion,
          failedLoginAttempts: user.failedLoginAttempts,
          lockedUntil: user.lockedUntil,
        };
      }),
      recordFailedLogin: vi.fn(),
      resetFailedLogins: vi.fn(),
      findAuthRecordById: vi.fn(async (id: string) => {
        const user = platformUsers.get(id);
        return user ? { id, status: user.status, tokenVersion: user.tokenVersion } : null;
      }),
    };
    const auth = new AuthenticationService(
      userPort as any,
      passwordHasher as any,
      { maxFailedLoginAttempts: 5, loginLockMinutes: 15, refreshTokenTtlDays: 30 } as any,
      sessionsPort as any,
      { issue: () => ({ token: 'refresh', hash: 'refresh-hash' }) } as any,
      accessTokens as any,
      { generateTokenFamilyId: () => 'family' } as any,
      { getRoleIdsByUserId: vi.fn().mockResolvedValue(['clinic-owner-role']) } as any,
      undefined,
      mongo.manager as any,
      {
        login: async (user: { tokenVersion: number }) => ({
          version: user.tokenVersion,
          at: new Date(),
        }),
        bind: vi.fn(),
        assert: vi.fn(),
      } as never,
    );
    const loginContext = { ipAddress: '127.0.0.1', userAgent: 'test' };
    const firstLogin = await auth.login(
      credentialsIssued.clinicPhone,
      credentialsIssued.temporaryPassword,
      loginContext,
    );
    expect(firstLogin).toMatchObject({
      mustChangePassword: true,
      clinicSlug: 'north-clinic',
    });

    const guard = new PlatformAuthGuard(
      { getAllAndOverride: () => false } as any,
      accessTokens as any,
      userPort as any,
      sessionsPort as any,
      mongo.manager as any,
      {
        login: async (user: { tokenVersion: number }) => ({
          version: user.tokenVersion,
          at: new Date(),
        }),
        bind: vi.fn(),
        assert: vi.fn(),
      } as never,
    );
    const request = {
      headers: { authorization: `Bearer ${firstLogin.accessToken}` },
      url: '/api/v1/tenants/6f1d3a52-6d0e-4c3b-9a57-2b8f1e4c7a10/patients',
    };
    const executionContext = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    } as any;
    await expect(guard.canActivate(executionContext)).rejects.toMatchObject({
      response: { code: 'AUTH_PASSWORD_CHANGE_REQUIRED' },
    });

    await auth.changePassword(
      credentialsIssued.userId,
      credentialsIssued.temporaryPassword,
      'StrongPassword#123',
    );
    expect(sessionsPort.revokeAllForUser).toHaveBeenCalledWith(
      credentialsIssued.userId,
      credentialsIssued.userId,
      'PASSWORD_CHANGED',
    );
    expect([...credentials.values()][0]).toMatchObject({ mustChangePassword: false });

    const secondLogin = await auth.login(
      credentialsIssued.clinicPhone,
      'StrongPassword#123',
      loginContext,
    );
    expect(secondLogin).not.toHaveProperty('mustChangePassword');
    request.headers.authorization = `Bearer ${secondLogin.accessToken}`;
    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect((request as any).authenticatedPlatformUser).toMatchObject({
      userId: credentialsIssued.userId,
      sessionId: 'session-2',
    });
  });
});
