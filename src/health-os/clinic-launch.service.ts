import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { resolveTxt } from 'node:dns/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { domainToASCII } from 'node:url';
import { PlatformMongoClientManager } from '../platform-mongo/platform-mongo.client.manager';
import { PasswordHasherService } from '../auth/security/password-hasher.service';
import type { TrustedTenantContext } from '../tenant/tenant-context.contract';
import { ClinicWebsiteService } from '../tenant/clinic-website.service';
import type { AuthenticatedPlatformUser } from '../auth/auth.types';
import { TenantRoleService } from '../tenant/tenant-role.service';

export interface StandaloneClinicLaunchResult {
  tenantId: string;
  clinicSlug: string;
  clinicSiteUrl: string | null;
  clinicAdminLoginUrl: string | null;
  clinicSiteStatus: 'DRAFT' | 'PUBLISHED';
  customDomain: string | null;
  dnsVerificationRecord: { type: 'TXT'; host: string; value: string } | null;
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

function normalizeCustomDomain(raw: string): string {
  const withoutScheme = raw.trim().toLowerCase().replace(/^https?:\/\//u, '');
  const hostname = withoutScheme.split(/[/?#]/u, 1)[0].replace(/\.$/u, '');
  if (!hostname || hostname.includes(':')) {
    throw new BadRequestException('Enter a hostname without a port or path');
  }
  const ascii = domainToASCII(hostname);
  if (
    !ascii ||
    ascii.length > 253 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u.test(ascii)
  ) {
    throw new BadRequestException('Invalid custom domain name');
  }
  return ascii;
}

@Injectable()
export class ClinicLaunchService {
  constructor(
    @Optional() @Inject(PlatformMongoClientManager) private readonly mongo?: PlatformMongoClientManager,
    @Optional() @Inject(PasswordHasherService) private readonly passwords?: PasswordHasherService,
    @Optional() @Inject(ClinicWebsiteService) private readonly websites?: ClinicWebsiteService,
    @Optional() @Inject(TenantRoleService) private readonly tenantRoles?: TenantRoleService,
  ) {}

  async validateInitialTenantAdmin(
    input: { clinicPhone: string; adminEmail?: string; clinicSlug: string },
  ): Promise<{ clinicPhone: string; phoneNormalized: string; adminEmail: string }> {
    if (!this.mongo) throw new BadRequestException('Clinic account storage is unavailable');
    const phoneClean = input.clinicPhone.trim();
    const phoneNormalized = normalizePhone(phoneClean);
    if (phoneNormalized.length < 7) {
      throw new BadRequestException('Valid clinic phone number is required');
    }
    const adminEmail = (
      input.adminEmail?.trim() || `admin.${toSlug(input.clinicSlug)}@clinic.thanarah.sa`
    ).toLowerCase();
    const db = await this.mongo.getDatabase();
    const existingPhone = await db
      .collection<{ tenantId: string }>('clinic_standalone_credentials')
      .findOne({ phoneNormalized });
    if (existingPhone) {
      throw new BadRequestException('This phone number is already assigned to a clinic admin');
    }
    const existingUser = await db
      .collection<{ _id: string }>('platform_users')
      .findOne({ email: adminEmail }, { collation: { locale: 'en', strength: 1 } });
    if (existingUser) {
      throw new BadRequestException('Admin email already belongs to an existing account');
    }
    return { clinicPhone: phoneClean, phoneNormalized, adminEmail };
  }

  async provisionInitialTenantAdmin(
    input: {
      tenantId: string;
      clinicSlug: string;
      clinicName: string;
      clinicPhone: string;
      adminEmail?: string;
    },
    actor: AuthenticatedPlatformUser,
  ): Promise<StandaloneClinicLaunchResult> {
    if (!this.mongo || !this.passwords || !this.tenantRoles) {
      throw new BadRequestException('Clinic provisioning dependencies unavailable');
    }
    const contact = await this.validateInitialTenantAdmin({
      clinicPhone: input.clinicPhone,
      adminEmail: input.adminEmail,
      clinicSlug: input.clinicSlug,
    });
    const temporaryPassword = generateStrongTemporaryPassword();
    const passwordHash = await this.passwords.hash(temporaryPassword);
    const now = new Date();
    const userId = randomUUID();
    const db = await this.mongo.getDatabase();
    await db.collection<Record<string, unknown> & { _id: string }>('platform_users').insertOne({
      _id: userId,
      email: contact.adminEmail,
      passwordHash,
      fullName: `${input.clinicName.trim()} — Admin`,
      status: 'ACTIVE',
      tokenVersion: 1,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1,
    });
    await db.collection('clinic_standalone_credentials').insertOne({
      tenantId: input.tenantId,
      userId,
      email: contact.adminEmail,
      clinicPhone: contact.clinicPhone,
      phoneNormalized: contact.phoneNormalized,
      clinicSlug: input.clinicSlug,
      mustChangePassword: true,
      provisionedAt: now.toISOString(),
    });

    let ownerMembershipId: string;
    try {
      const bootstrap = await this.tenantRoles.bootstrapInitialOwner(
        input.tenantId,
        { platformUserId: userId, createMembershipIfTenantEmpty: true },
        actor,
      );
      ownerMembershipId = bootstrap.ownerMembershipId;
    } catch (error) {
      const membership = await db.collection('tenant_memberships').findOne({
        tenantId: input.tenantId,
        platformUserId: userId,
      });
      if (!membership) {
        await db.collection('clinic_standalone_credentials').deleteOne({
          tenantId: input.tenantId,
          userId,
        });
        await db
          .collection<Record<string, unknown> & { _id: string }>('platform_users')
          .deleteOne({ _id: userId });
      }
      throw error;
    }

    const tenantContext = {
      tenantId: input.tenantId,
      platformUserId: userId,
      membershipId: ownerMembershipId,
    } as TrustedTenantContext;
    const clinicSiteStatus = this.websites
      ? await this.prepareStarterSiteDraft(
          tenantContext,
          input.clinicName.trim(),
          contact.clinicPhone,
          input.clinicSlug,
        )
      : 'DRAFT';

    return {
      tenantId: input.tenantId,
      clinicSlug: input.clinicSlug,
      clinicSiteUrl:
        clinicSiteStatus === 'PUBLISHED'
          ? `/clinic-sites/?slug=${encodeURIComponent(input.clinicSlug)}`
          : null,
      clinicAdminLoginUrl:
        clinicSiteStatus === 'PUBLISHED'
          ? `/clinic-sites/?slug=${encodeURIComponent(input.clinicSlug)}&admin=1`
          : null,
      clinicSiteStatus,
      customDomain: null,
      dnsVerificationRecord: null,
      adminCredentials: {
        userId,
        email: contact.adminEmail,
        clinicPhone: contact.clinicPhone,
        temporaryPassword,
        mustChangePassword: true,
      },
      provisionedAt: now.toISOString(),
    };
  }

  async getLaunchStatus(context: TrustedTenantContext): Promise<{
    tenantId: string;
    clinicSlug: string | null;
    clinicSiteUrl: string | null;
    clinicAdminLoginUrl: string | null;
    clinicSiteStatus: 'NOT_CREATED' | 'DRAFT' | 'PUBLISHED';
    customDomain: string | null;
    customDomainStatus: 'UNCONFIGURED' | 'PENDING_DNS' | 'VERIFIED';
    txtHost: string | null;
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
        clinicSiteStatus: 'NOT_CREATED',
        customDomain: null,
        customDomainStatus: 'UNCONFIGURED',
        txtHost: null,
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
        txtHost?: string;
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
    const website = this.websites
      ? await this.websites.get(context, context.platformUserId)
      : null;
    const clinicSiteStatus = !website
      ? 'NOT_CREATED'
      : website.publishedVersion !== null
        ? 'PUBLISHED'
        : website.currentVersion > 0
          ? 'DRAFT'
          : 'NOT_CREATED';

    return {
      tenantId: context.tenantId,
      clinicSlug: slug,
      clinicSiteUrl:
        clinicSiteStatus === 'PUBLISHED' && slug
          ? `/clinic-sites/?slug=${encodeURIComponent(slug)}`
          : null,
      clinicAdminLoginUrl:
        clinicSiteStatus === 'PUBLISHED' && slug
          ? `/clinic-sites/?slug=${encodeURIComponent(slug)}&admin=1`
          : null,
      clinicSiteStatus,
      customDomain: domainDoc?.customDomain ?? null,
      customDomainStatus: domainDoc?.status ?? 'UNCONFIGURED',
      txtHost: domainDoc?.status === 'PENDING_DNS' ? domainDoc.txtHost ?? null : null,
      txtToken: domainDoc?.status === 'PENDING_DNS' ? domainDoc.txtToken ?? null : null,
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
    const existingCredential = await db
      .collection<{ tenantId: string; userId: string }>('clinic_standalone_credentials')
      .findOne({ phoneNormalized });
    if (existingCredential && existingCredential.tenantId !== context.tenantId) {
      throw new BadRequestException('This phone number is already assigned to another clinic admin');
    }
    const temporaryPassword = generateStrongTemporaryPassword();
    const passwordHash = await this.passwords.hash(temporaryPassword);
    const now = new Date();

    // Never reset an unrelated existing platform account during tenant provisioning.
    const usersCol = db.collection<Record<string, unknown> & { _id: string }>('platform_users');
    const existingUser = await usersCol.findOne({ email: adminEmail });
    const previousCredential = await db
      .collection<{ tenantId: string; userId: string }>('clinic_standalone_credentials')
      .findOne({ tenantId: context.tenantId });
    if (
      existingUser &&
      (!previousCredential || previousCredential.userId !== String(existingUser._id))
    ) {
      throw new BadRequestException('Admin email already belongs to an existing account');
    }
    // Validate the role before creating or changing any account records.
    const adminRole = await db.collection<{ _id: string }>('tenant_roles').findOne({
      tenantId: context.tenantId,
      code: 'ADMIN',
    });
    if (!adminRole) {
      throw new BadRequestException('Clinic ADMIN role is not initialized for this tenant');
    }
    let userId: string;
    if (existingUser) {
      userId = String(existingUser._id);
      await usersCol.updateOne(
        { _id: existingUser._id },
        {
          $set: {
            passwordHash,
            status: 'ACTIVE',
            failedLoginAttempts: 0,
            lockedUntil: null,
            updatedAt: now,
            tokenVersion: Number(existingUser.tokenVersion || 0) + 1,
          },
        },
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
        schemaVersion: 1,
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
        {
          $set: {
            status: 'ACTIVE',
            statusChangedAt: now,
            activatedAt: existingMem.activatedAt || now,
            suspendedAt: null,
            removedAt: null,
            updatedAt: now,
          },
        },
      );
    } else {
      membershipId = randomUUID();
      await membershipsCol.insertOne({
        _id: membershipId,
        tenantId: context.tenantId,
        platformUserId: userId,
        status: 'ACTIVE',
        statusChangedAt: now,
        activatedAt: now,
        suspendedAt: null,
        removedAt: null,
        createdAt: now,
        updatedAt: now,
        schemaVersion: 1,
      });
    }

    // Use the tenant's existing ADMIN role, not the OWNER role or a copied permission set.
    await db.collection('tenant_membership_roles').updateOne(
      { tenantId: context.tenantId, membershipId, tenantRoleId: adminRole._id },
      {
        $setOnInsert: {
          _id: randomUUID(),
          tenantId: context.tenantId,
          membershipId,
          tenantRoleId: adminRole._id,
          assignedAt: now,
        },
      },
      { upsert: true },
    );

    // 3. Persist standalone credential binding (phone login + mustChangePassword = true)
    await db.collection('clinic_standalone_credentials').updateOne(
      { tenantId: context.tenantId },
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

    const clinicSiteStatus = await this.prepareStarterSiteDraft(
      context,
      clinicName,
      phoneClean,
      clinicSlug,
    );

    return {
      tenantId: context.tenantId,
      clinicSlug,
      clinicSiteUrl:
        clinicSiteStatus === 'PUBLISHED'
          ? `/clinic-sites/?slug=${encodeURIComponent(clinicSlug)}`
          : null,
      clinicAdminLoginUrl:
        clinicSiteStatus === 'PUBLISHED'
          ? `/clinic-sites/?slug=${encodeURIComponent(clinicSlug)}&admin=1`
          : null,
      clinicSiteStatus,
      customDomain: null,
      dnsVerificationRecord: null,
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
    txtHost: string;
    txtToken: string;
  }> {
    if (!this.mongo) throw new ServiceUnavailableException('Custom domain storage is unavailable');
    const clean = normalizeCustomDomain(rawDomain);
    const txtToken = `thanarah-verify=${randomBytes(12).toString('hex')}`;
    const db = await this.mongo.getDatabase();
    const domains = db.collection('tenant_custom_domains');
    const owner = await domains.findOne({ customDomain: clean });
    if (owner && owner.tenantId !== context.tenantId) {
      throw new ConflictException('This domain is already assigned to another clinic');
    }
    try {
      await domains.updateOne(
        { tenantId: context.tenantId },
        {
          $set: {
            tenantId: context.tenantId,
            customDomain: clean,
            status: 'PENDING_DNS',
            txtHost: `_thanarah-verify.${clean}`,
            txtToken,
            updatedAt: new Date().toISOString(),
            verifiedAt: null,
          },
        },
        { upsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException('This domain is already assigned to another clinic');
      }
      throw error;
    }
    return {
      tenantId: context.tenantId,
      customDomain: clean,
      status: 'PENDING_DNS',
      txtHost: `_thanarah-verify.${clean}`,
      txtToken,
    };
  }

  async verifyCustomDomain(context: TrustedTenantContext): Promise<{
    tenantId: string;
    customDomain: string;
    status: 'VERIFIED';
    verifiedAt: string;
  }> {
    if (!this.mongo) throw new ServiceUnavailableException('Custom domain storage is unavailable');
    const db = await this.mongo.getDatabase();
    const domains = db.collection<{
      tenantId: string;
      customDomain: string;
      status: 'PENDING_DNS' | 'VERIFIED';
      txtHost: string;
      txtToken: string;
      verifiedAt?: string;
    }>('tenant_custom_domains');
    const binding = await domains.findOne({ tenantId: context.tenantId });
    if (!binding) throw new NotFoundException('No custom domain is configured for this clinic');
    if (binding.status === 'VERIFIED') {
      return {
        tenantId: context.tenantId,
        customDomain: binding.customDomain,
        status: 'VERIFIED',
        verifiedAt: binding.verifiedAt || new Date().toISOString(),
      };
    }

    let records: string[][];
    try {
      records = await resolveTxt(binding.txtHost);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENODATA' || code === 'ENOTFOUND' || code === 'ESERVFAIL') {
        throw new ConflictException('DNS verification record was not found yet');
      }
      throw new ServiceUnavailableException('DNS verification could not be checked right now');
    }
    const values = records.map((record) => record.join(''));
    if (!values.includes(binding.txtToken)) {
      throw new ConflictException('DNS verification record does not match this clinic');
    }

    const verifiedAt = new Date().toISOString();
    const result = await domains.updateOne(
      {
        tenantId: context.tenantId,
        customDomain: binding.customDomain,
        status: 'PENDING_DNS',
        txtToken: binding.txtToken,
      },
      { $set: { status: 'VERIFIED', verifiedAt, updatedAt: verifiedAt } },
    );
    if (!result.matchedCount) {
      const latest = await domains.findOne({ tenantId: context.tenantId });
      if (latest?.status !== 'VERIFIED') {
        throw new ConflictException('Custom domain setup changed; reload and try again');
      }
    }
    return {
      tenantId: context.tenantId,
      customDomain: binding.customDomain,
      status: 'VERIFIED',
      verifiedAt,
    };
  }

  private async prepareStarterSiteDraft(
    context: TrustedTenantContext,
    clinicName: string,
    clinicPhone: string,
    clinicSlug: string,
  ): Promise<'DRAFT' | 'PUBLISHED'> {
    if (!this.websites) return 'DRAFT';
    const site = await this.websites.get(context, context.platformUserId);
    if (site.publishedVersion !== null) return 'PUBLISHED';
    if (site.currentVersion > 1) return 'DRAFT';
    const draft = {
      ...site.draft,
      slug: clinicSlug,
      brand: { ...site.draft.brand, name: clinicName },
      pages: site.draft.pages.map((page) => ({
        ...page,
        sections: page.sections.map((section) =>
          section.type === 'contact'
            ? { ...section, content: { ...section.content, phone: clinicPhone } }
            : section,
        ),
      })),
    };
    await this.websites.saveDraft(
      context,
      context.platformUserId,
      site.currentVersion,
      draft,
    );
    return 'DRAFT';
  }
}
