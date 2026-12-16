import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';

export interface StandaloneClinicLaunchResult {
  tenantId: string;
  clinicSlug: string;
  clinicSiteUrl: string;
  clinicAdminLoginUrl: string;
  customDomain: string | null;
  dnsVerificationRecord: { type: 'CNAME' | 'TXT'; host: string; value: string } | null;
  adminCredentials: {
    userId: string;
    email: string;
    clinicPhone: string;
    temporaryPassword: string;
    mustChangePassword: true;
  };
  provisionedAt: string;
}

function toSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 36);
  return cleaned || `clinic-${randomBytes(3).toString('hex')}`;
}

function generateStrongTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(10);
  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    body += chars[bytes[i] % chars.length];
  }
  return `Thn#${body}9!`;
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/gu, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

@Injectable()
export class ClinicLaunchService {
  constructor(
    @Optional() @Inject(PlatformMongoClientManager) private readonly mongo?: PlatformMongoClientManager,
    @Optional() @Inject(PasswordHasherService) private readonly passwords?: PasswordHasherService,
  ) {}

  async getLaunchStatus(context: TrustedTenantContext): Promise<{
    tenantId: string;
    clinicSlug: string | null;
    clinicSiteUrl: string | null;
    clinicAdminLoginUrl: string | null;
    customDomain: string | null;
    customDomainStatus: 'UNCONFIGURED' | 'PENDING_DNS' | 'VERIFIED';
    dnsTarget: string;
    txtToken: string | null;
    adminEmail: string | null;
    clinicPhone: string | null;
    mustChangePassword: boolean;
  }> {
    if (!this.mongo) {
      return {
        tenantId: context.tenantId,
        clinicSlug: null,
        clinicSiteUrl: null,
        clinicAdminLoginUrl: null,
        customDomain: null,
        customDomainStatus: 'UNCONFIGURED',
        dnsTarget: 'thanarah.sa',
        txtToken: null,
        adminEmail: null,
        clinicPhone: null,
        mustChangePassword: false,
      };
    }
    const db = await this.mongo.getDatabase();
    const tenant = await db
      .collection<{ _id: string; slug?: string; displayName?: string }>('tenants')
      .findOne({ _id: context.tenantId });
    const slug = tenant?.slug || null;
    const domainDoc = await db
      .collection<{
        customDomain?: string;
        status?: 'PENDING_DNS' | 'VERIFIED';
        txtToken?: string;
      }>('tenant_custom_domains')
      .findOne({ tenantId: context.tenantId });
    const credDoc = await db
      .collection<{
        email?: string;
        clinicPhone?: string;
        mustChangePassword?: boolean;
      }>('clinic_standalone_credentials')
      .findOne({ tenantId: context.tenantId });

    return {
      tenantId: context.tenantId,
      clinicSlug: slug,
      clinicSiteUrl: slug ? `/clinic-sites/?slug=${encodeURIComponent(slug)}` : null,
      clinicAdminLoginUrl: slug ? `/clinic-sites/?slug=${encodeURIComponent(slug)}&admin=1` : null,
      customDomain: domainDoc?.customDomain ?? null,
      customDomainStatus: domainDoc?.status ?? 'UNCONFIGURED',
      dnsTarget: 'thanarah.sa',
      txtToken: domainDoc?.txtToken ?? null,
      adminEmail: credDoc?.email ?? null,
      clinicPhone: credDoc?.clinicPhone ?? null,
      mustChangePassword: Boolean(credDoc?.mustChangePassword),
    };
  }

  async provisionStandaloneClinic(
    context: TrustedTenantContext,
    input: {
      clinicNameAr?: string;
      clinicPhone: string;
      adminEmail?: string;
      desiredSlug?: string;
      customDomain?: string;
    },
  ): Promise<StandaloneClinicLaunchResult> {
    if (!this.mongo || !this.passwords) {
      throw new BadRequestException('Provisioning dependencies unavailable');
    }
    const db = await this.mongo.getDatabase();
    const tenant = await db
      .collection<{ _id: string; slug?: string; displayName?: string; legalName?: string }>('tenants')
      .findOne({ _id: context.tenantId });

    const clinicSlug = toSlug(input.desiredSlug || tenant?.slug || input.clinicNameAr || context.tenantId.slice(0, 8));
    const clinicName = (input.clinicNameAr || tenant?.displayName || 'عيادة ثنارة').trim();
    const phoneClean = input.clinicPhone.trim();
    const phoneNormalized = normalizePhone(phoneClean);
    if (phoneNormalized.length < 7) {
      throw new BadRequestException('Valid clinic phone number is required');
    }

    const adminEmail = (
      input.adminEmail?.trim() || `admin.${clinicSlug}@clinic.thanarah.sa`
    ).toLowerCase();
    const temporaryPassword = generateStrongTemporaryPassword();
    const passwordHash = await this.passwords.hash(temporaryPassword);
    const now = new Date();

    // 1. Create or update the Clinic Admin user in platform_users with random temporary password
    const usersCol = db.collection<Record<string, unknown> & { _id: string }>('platform_users');
    const existingUser = await usersCol.findOne({ email: adminEmail });
    let userId: string;
    if (existingUser) {
      userId = String(existingUser._id);
      await usersCol.updateOne(
        { _id: existingUser._id },
        { $set: { passwordHash, status: 'ACTIVE', failedLoginAttempts: 0, lockedUntil: null, updatedAt: now } },
      );
    } else {
      userId = randomUUID();
      await usersCol.insertOne({
        _id: userId,
        email: adminEmail,
        passwordHash,
        fullName: `${clinicName} — Admin`,
        status: 'ACTIVE',
        tokenVersion: 1,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    // 2. Ensure active tenant membership + Clinic Owner/Admin role assignment
    const membershipsCol = db.collection<Record<string, unknown> & { _id: string }>('tenant_memberships');
    const existingMem = await membershipsCol.findOne({
      tenantId: context.tenantId,
      platformUserId: userId,
    });
    let membershipId: string;
    if (existingMem) {
      membershipId = String(existingMem._id);
      await membershipsCol.updateOne(
        { _id: existingMem._id },
        { $set: { status: 'ACTIVE', updatedAt: now } },
      );
    } else {
      membershipId = randomUUID();
      await membershipsCol.insertOne({
        _id: membershipId,
        tenantId: context.tenantId,
        platformUserId: userId,
        status: 'ACTIVE',
        invitedByUserId: context.platformUserId,
        activatedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Copy owner's tenant roles to the newly provisioned clinic admin so they have full clinic control
    const invokerMem = await membershipsCol.findOne({
      tenantId: context.tenantId,
      platformUserId: context.platformUserId,
    });
    if (invokerMem) {
      const roleLinks = await db
        .collection<{ tenantRoleId: string }>('tenant_membership_roles')
        .find({ tenantId: context.tenantId, membershipId: String(invokerMem._id) })
        .toArray();
      for (const link of roleLinks) {
        await db.collection('tenant_membership_roles').updateOne(
          { tenantId: context.tenantId, membershipId, tenantRoleId: link.tenantRoleId },
          {
            $setOnInsert: {
              _id: randomUUID(),
              tenantId: context.tenantId,
              membershipId,
              tenantRoleId: link.tenantRoleId,
              assignedByUserId: context.platformUserId,
              createdAt: now,
            },
          },
          { upsert: true },
        );
      }
    }

    // 3. Persist standalone credential binding (phone login + mustChangePassword = true)
    await db.collection('clinic_standalone_credentials').updateOne(
      { tenantId: context.tenantId, userId },
      {
        $set: {
          tenantId: context.tenantId,
          userId,
          email: adminEmail,
          clinicPhone: phoneClean,
          phoneNormalized,
          clinicSlug,
          mustChangePassword: true,
          provisionedAt: now.toISOString(),
        },
      },
      { upsert: true },
    );

    // 4. Optional custom domain binding
    let customDomain: string | null = null;
    let dnsVerificationRecord: StandaloneClinicLaunchResult['dnsVerificationRecord'] = null;
    if (input.customDomain?.trim()) {
      const bound = await this.bindCustomDomain(context, input.customDomain.trim());
      customDomain = bound.customDomain;
      dnsVerificationRecord = {
        type: 'TXT',
        host: `_thanarah-verify.${bound.customDomain}`,
        value: bound.txtToken,
      };
    }

    return {
      tenantId: context.tenantId,
      clinicSlug,
      clinicSiteUrl: `/clinic-sites/?slug=${encodeURIComponent(clinicSlug)}`,
      clinicAdminLoginUrl: `/clinic-sites/?slug=${encodeURIComponent(clinicSlug)}&admin=1`,
      customDomain,
      dnsVerificationRecord,
      adminCredentials: {
        userId,
        email: adminEmail,
        clinicPhone: phoneClean,
        temporaryPassword,
        mustChangePassword: true,
      },
      provisionedAt: now.toISOString(),
    };
  }

  async bindCustomDomain(
    context: TrustedTenantContext,
    rawDomain: string,
  ): Promise<{
    tenantId: string;
    customDomain: string;
    status: 'PENDING_DNS';
    cnameTarget: string;
    txtHost: string;
    txtToken: string;
  }> {
    const clean = rawDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//u, '')
      .replace(/\/.*$/u, '');
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(clean)) {
      throw new BadRequestException('Invalid custom domain name');
    }
    const txtToken = `thanarah-verify=${randomBytes(12).toString('hex')}`;
    if (this.mongo) {
      const db = await this.mongo.getDatabase();
      await db.collection('tenant_custom_domains').updateOne(
        { tenantId: context.tenantId },
        {
          $set: {
            tenantId: context.tenantId,
            customDomain: clean,
            status: 'PENDING_DNS',
            cnameTarget: 'thanarah.sa',
            txtHost: `_thanarah-verify.${clean}`,
            txtToken,
            updatedAt: new Date().toISOString(),
          },
        },
        { upsert: true },
      );
    }
    return {
      tenantId: context.tenantId,
      customDomain: clean,
      status: 'PENDING_DNS',
      cnameTarget: 'thanarah.sa',
      txtHost: `_thanarah-verify.${clean}`,
      txtToken,
    };
  }
}
