<div align="center">
  <img src="public/assets/logo-full.png" alt="Thanarah Logo" width="340" />

  <br/>

  # ثناره — Thanarah Core Platform

  **منصة SaaS صحية للمؤسسات — Enterprise Healthcare SaaS**

  [![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?style=flat-square&logo=nestjs)](https://nestjs.com)
  [![Fastify](https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify)](https://fastify.dev)
  [![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?style=flat-square&logo=mongodb)](https://www.mongodb.com)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
  [![License](https://img.shields.io/badge/License-Private-lightgrey?style=flat-square)](#)

</div>

---

## 🌿 من نحن — About Us

**ثناره** منصة رقمية متكاملة لإدارة المؤسسات الصحية، تجمع بين كفاءة العمليات وجودة تجربة المستخدم لخدمة مرافق الرعاية الصحية في المملكة العربية السعودية والمنطقة.

**Thanarah** is an enterprise-grade healthcare SaaS platform designed to unify clinical, operational, and administrative workflows for healthcare organizations across Saudi Arabia and the wider region. We combine cutting-edge technology with deep domain expertise to deliver a seamless experience for healthcare providers and patients alike.

---

## 🏗️ المكدس التقني — Tech Stack

| Layer | Technology |
|-------|-----------|
| **Runtime** | Node.js 22 |
| **Framework** | NestJS 11 + Fastify |
| **Persistence** | MongoDB official driver for central platform and tenant data |
| **ORM / legacy schema** | Prisma artifacts remain for legacy compatibility and historical tests; not loaded by the current compiled runtime |
| **Language** | TypeScript (strict) |
| **Language** | TypeScript 5 (strict) |
| **Validation** | Zod |
| **API Docs** | Swagger / OpenAPI |
| **Testing** | Vitest |

---

## 🚀 تشغيل المشروع — Getting Started

## Persistence Architecture

Thanarah uses MongoDB as the authoritative persistence technology for
both central platform data and tenant healthcare/operations data. The current
compiled runtime uses the official MongoDB driver and does not register
PrismaService or load generated Prisma/SQL clients. Historical Prisma schemas,
SQL migrations, and legacy repositories remain in the repository for
compatibility and historical tests; they are not the current runtime
persistence direction.

- **Central platform:** MongoDB stores global identities, authentication,
  sessions, platform roles and permissions, tenant identity and membership,
  subscriptions, configuration, and audit metadata.
- **Tenant data:** MongoDB stores tenant-owned healthcare and operational data.
  Tenant boundaries are enforced by server-controlled tenant context and
  tenant-scoped repositories/indexes. Shared and isolated storage layouts are
  supported subject to explicit configuration and activation.
- **Provisioning:** Tenant storage targets are registered inactive and must be
  provisioned and activated explicitly. No automatic production database
  provisioning or data migration occurs at startup.
- **Safety:** Clients must never supply database names or connection strings.
  Do not delete or migrate production data without an approved migration plan.
- **Patient boundary:** Each operation requires trusted tenant context and a
  server-resolved active primary target. The current adapter supports one active
  target per operation; the registry can represent additional targets but does
  not shard, replicate, or automatically route across them. `memory` is an
  explicit development-only mode. Missing configuration or storage failures
  return sanitized unavailable responses; there is no central Patient fallback.
- **Runtime configuration:** use `TENANT_STORAGE_PROVIDER=memory` only in local
  development, or `TENANT_STORAGE_PROVIDER=mongodb` with
  `TENANT_STORAGE_MONGO_URI` supplied through the runtime secret manager and an
  active central registry target. `disabled` is the default. `/health` remains
  a liveness check and `/ready` checks the central database and configured
  tenant-storage provider health. It does not probe every tenant target; each
  target must pass its own activation and index-readiness checks before use.

The central Patient Prisma model/table is retained as legacy schema to protect
existing records, but the Patient application repository no longer queries it.
The registry migration adds metadata only; it does not create MongoDB databases,
move Patient records, or alter the legacy Patient table. Any future removal
requires an approved data disposition. Clients must never select a database
name or provide a connection string.

## Authorization Model and Runtime

Thanarah keeps platform and tenant authorization separate:

- **Platform:** `PlatformUser → PlatformRole → PlatformPermission`
- **Tenant:** `PlatformUser → TenantMembership → TenantRole → TenantPermission`

Tenant permissions are central, globally defined catalog entries in the
`tenant.*` namespace. Tenant roles and their permission assignments belong to
one tenant; the same role code may exist in another tenant without sharing
assignments. Tenant permissions cannot grant platform permissions, and
platform permissions do not grant tenant permissions.

Membership establishes a user's relationship to a tenant; it does not itself
authorize tenant operations. A tenant ID selects a possible scope; it is not a
permission. Tenant authorization requires a server-validated active membership,
trusted tenant context, and the permissions resolved from that membership's
tenant role assignments. The runtime chain is:

`Platform Authentication → Trusted Tenant Context → Active Tenant Membership → Tenant Role(s) → Tenant Permission(s) → Tenant Authorization Decision → Business Operation`

For tenant role APIs, `PlatformAuthGuard` authenticates the platform user.
`TenantContextGuard` treats the route's `:tenantId` only as a lookup input,
checks the tenant and that authenticated user's active membership, and creates
`TrustedTenantContext` only after validation. `TenantAuthorizationGuard` verifies
that the authenticated user and route tenant match that context, then resolves
the required permission from server-defined route metadata and central
database-backed tenant role assignments. Request headers, query parameters,
cookies, and body fields cannot supply tenant roles or permissions.

Only `ACTIVE` tenants and `ACTIVE` memberships proceed to tenant authorization.
`SUSPENDED` and `DEACTIVATED` tenants, and `INVITED`, `SUSPENDED`, or `REMOVED`
memberships, are denied normal tenant operations. Missing or invalid platform
authentication returns 401; an authenticated user without a usable membership
or required tenant permission receives 403. Tenant lookup and membership
failures use the same safe authorization response so tenant existence is not
disclosed. Cross-tenant requests fail closed.

Tenant authorization is applied only to explicitly protected tenant routes; it
is not a global guard. `/health`, `/ready`, `/docs`, and public login/refresh
routes remain outside tenant authorization. The initial-owner bootstrap route
uses platform authorization only. Missing-tenant-permission denials are recorded
by the existing platform audit service using the trusted actor and tenant
context. Platform-level Plan, Feature, and Subscription definitions are separate
from tenant authorization. Runtime feature entitlement is also a separate
decision; no existing business route is gated by it.

Each tenant receives the minimal `OWNER`, `ADMIN`, and `MEMBER` defaults through
a platform-managed bootstrap operation. The initial owner must be a different,
active tenant member selected by an authenticated platform administrator with
`platform.manage`. An existing tenant owner can assign ownership to another
active member, but cannot assign it to themselves. Owner assignments cannot be
removed, and an owner membership cannot be suspended or removed through the
current membership lifecycle API. Owner transfer and removal require a future
explicit workflow. Tenant `OWNER` is not Platform `OWNER`.

Tenant role routes use `/api/v1/tenants/:tenantId/...` and require platform
authentication, active membership validation, trusted tenant context, and an
explicit tenant permission. The initial-owner bootstrap route is
`/api/v1/platform/tenants/:tenantId/roles/bootstrap` and uses platform
authorization only.

## SaaS Plan and Feature Foundation

Plans and Features are reusable, platform-level catalog definitions stored in
the central Prisma/MySQL database. Neither record has a `tenantId`; no tenant
owns or manages catalog entries. Tenant-specific Subscription records reference
these reusable Plans.

**Authorization ≠ Entitlement. Plan ≠ Subscription. Feature ≠ Permission.**

The two flows remain separate:

`User → Tenant Membership → Tenant Permission`

`Tenant → Subscription → Plan → PlanFeature → Feature`

Authorization and commercial entitlement are separate:

- **Tenant Permission** answers whether an authenticated tenant member may
  perform an operation.
- **Feature entitlement** answers whether the Tenant's current effective
  Subscription resolves to an active Plan with an enabled relationship to an
  active Feature.
- A future business operation requires both checks. A Plan including a Feature
  does not authorize every member, and a member's permission does not grant a
  capability excluded from the tenant's commercial assignment.

`Feature` is not a tenant permission. Phase 15 defined catalog records; Phase 17
adds runtime entitlement resolution without changing any existing business
route.

Plan keys and Feature keys are normalized, unique, and immutable after creation.
Names and descriptions are presentation metadata. Plan lifecycle is `ACTIVE`,
`INACTIVE`, or terminal `ARCHIVED`; Feature lifecycle is `ACTIVE` or `INACTIVE`.
Only active Plans may have their Feature associations changed, and only active
Features may be newly attached or enabled. Deactivating a Feature preserves its
existing Plan associations. Plan and Feature records have no physical-delete
API.

`PlanFeature` is the normalized Plan-to-Feature relationship. Alongside its
controlled `enabled` flag, it can hold validated quota definitions keyed by a
server-defined resource. These are definitions only, not usage counters. The
quota decision service is separate from feature entitlement and does not
enforce any existing business route. An explicit relationship-removal endpoint
removes only that association, not either catalog record.

Platform APIs are:

- `/api/v1/platform/plans` — create, list, inspect, update metadata, change
  lifecycle, and manage Plan Features.
- `/api/v1/platform/features` — create, list, inspect, update metadata, and
  activate/deactivate Feature definitions.

These routes use `PlatformAuthGuard` followed by
`PlatformAuthorizationGuard`, with the dedicated `plans.*`, `features.*`, and
`plan_features.manage` permissions. Tenant permissions cannot substitute for
platform permissions. The baseline grants catalog administration to platform
`OWNER`, `SUPER_ADMIN`, and `PLATFORM_ADMIN`; `SECURITY_ADMIN` and `SUPPORT_ADMIN`
do not receive these catalog-management permissions.

This catalog phase adds no pricing, currency, billing, payment, trial, renewal,
usage metering, or healthcare records.

## SaaS Subscription Foundation

`Tenant → Subscription → Plan → PlanFeature → Feature` is the central-platform
commercial assignment relationship. Subscription records live in Prisma/MySQL;
they are platform SaaS metadata, not tenant healthcare data. Plans remain
reusable and do not acquire a `tenantId`.

Persisted Subscription lifecycle states are `ACTIVE`, `SUSPENDED`, `CANCELLED`,
and `EXPIRED`. The read-only `effectiveStatus` is date-aware and may report
`SCHEDULED` for a future start or `EXPIRED` for an elapsed end without silently
mutating the stored record. UTC `startsAt` is required, `endsAt` is nullable for
open-ended periods, and period ends are exclusive. `cancelledAt` is set only by
explicit cancellation. Historical rows are retained.

`TRIALING` is omitted because this phase defines no trial workflow; `PAST_DUE`
is omitted because billing is out of scope. A new assignment is stored as
`ACTIVE`, unless its period has already ended, in which case it is stored as
`EXPIRED`. A future start remains stored as `ACTIVE` but reads as `SCHEDULED`.
`ACTIVE` may transition to `SUSPENDED` or `CANCELLED`; `SUSPENDED` may transition
to `ACTIVE` or `CANCELLED`. Reactivation requires an active Tenant and an
unended period. `ACTIVE` or `SUSPENDED` may transition to `EXPIRED` only after a
non-null end date has passed. Cancellation is allowed only after the start and
before the end, if present. `CANCELLED` and `EXPIRED` are terminal states;
repeated or invalid transitions are rejected.

The current effective Subscription is an `ACTIVE` row where
`startsAt <= now < endsAt`, or where `endsAt` is null. The system rejects
overlapping `ACTIVE` periods per Tenant and fails closed if a read finds more
than one current row. Creates and lifecycle transitions lock the central Tenant
row inside a MySQL `READ COMMITTED` transaction before checking or changing
periods. This serializes competing writes for that Tenant. There is no database
partial unique index for time ranges.

Creating a Subscription requires an `ACTIVE` Tenant and an `ACTIVE` Plan.
Later Tenant or Plan lifecycle changes do not delete or rewrite existing
history. Only platform administrators can read or manage subscriptions in this
phase; no tenant-facing subscription endpoint is exposed. Required platform
permissions are `subscriptions.read` and `subscriptions.manage`; the baseline
grants them to `OWNER`, `SUPER_ADMIN`, and `PLATFORM_ADMIN`.

Platform endpoints:

- `/api/v1/platform/subscriptions` — create and list.
- `/api/v1/platform/subscriptions/current?tenantId=...` — resolve the current
  effective row for one Tenant; returns `null` when none exists.
- `/api/v1/platform/subscriptions/:subscriptionId` — read history by ID.
- `/api/v1/platform/subscriptions/:subscriptionId/activate`
- `/api/v1/platform/subscriptions/:subscriptionId/suspend`
- `/api/v1/platform/subscriptions/:subscriptionId/cancel`
- `/api/v1/platform/subscriptions/:subscriptionId/expire` — explicit lifecycle
  transition only; no scheduled expiry worker exists.

Create and lifecycle operations use the central `PlatformAuditLog` with trusted
actor/session context, tenant subject, and safe identifiers/statuses. The
subscription Prisma migration is present but has not been applied by this
implementation.

**Authorization ≠ Subscription ≠ Entitlement ≠ Quota ≠ Usage.** Authorization
answers whether a user may perform an operation. Subscription records which
commercial Plan is assigned to a Tenant. Phase 17 resolves entitlement
separately, and Phase 18 adds quota definitions and a decision foundation.
Automated billing, payment collection, authoritative usage metering,
business-route quota enforcement, automatic renewals, upgrade/downgrade
workflows, trials, and payment providers remain out of scope. The configurable
clinic invoice foundation is a separate tenant workflow; it does not add clinic
payment collection or change SaaS subscription behavior.

## Tenant Clinic Invoice Foundation

Clinic invoice settings and records are stored in the active tenant MongoDB
target, separate from central MySQL/Prisma SaaS subscriptions. The Arabic
workspace at `/finance/` supports configured invoice drafts, review, issue,
search, and tenant-local audit history with separate permissions. `SAR` is an
initial configurable currency only. Tax rules, rounding, custom fields, and
manual or sequential numbering must be explicitly configured; no rates, legal
fields, pricing, or reset policy are inferred. Issuing an invoice does not
collect payment. See [`docs/tenant-clinic-finance.md`](docs/tenant-clinic-finance.md)
for the full lifecycle, storage boundary, and decisions required before legal or
payment readiness.

## SaaS Subscription Entitlement Runtime

The runtime decision chain for a quota-protected operation is:

`Authentication → Tenant Membership → Tenant Authorization → Current Subscription → Plan → PlanFeature → Feature Entitlement`
`→ Quota Decision (when needed) → Business Operation`

`TenantEntitlementService` requires a well-formed `TrustedTenantContext` and
reuses Phase 16's current-Subscription lookup. It never selects a historical or
latest-created Subscription as a fallback. A current, date-effective
`ACTIVE` Subscription, an `ACTIVE` Plan, an enabled `PlanFeature`, and an
`ACTIVE` Feature are all required. Missing or conflicting current state fails
closed; inactive or archived Plans, inactive Features, and disabled/missing
PlanFeature relationships do not grant entitlement.

Tenant routes can opt in with server-defined metadata such as
`@RequireTenantFeature('APPOINTMENTS')` and the non-global
`TenantEntitlementGuard`. The feature key is read from route metadata, never
from request input. The guard remains separate from
`TenantAuthorizationGuard`; a business route must require both its tenant
permission and its Feature. No existing business route is entitlement-gated,
and there is no public API for querying arbitrary Tenant/Feature pairs.

Denials use the generic `FEATURE_NOT_INCLUDED` response and do not reveal Plan,
Subscription, or Feature details. Individual entitlement checks are not audited
to avoid noisy events. No cache is used; if caching is added later, Subscription,
Plan, PlanFeature, and Feature lifecycle changes must invalidate it. This
foundation does not persist `TenantEntitlement` rows or gate existing business
operations.

## Usage Limits & Quota Foundation

`PlanFeature.quotaLimits` stores validated limit definitions on the existing
Plan-to-Feature relationship; no separate quota table or usage counter is
introduced. The current server-defined quota resource key is `BRANCHES`. It is
independent of Feature keys: a server caller supplies both the required Feature
key and resource key.

Limits are either `COUNT` with a non-negative safe-integer `max`, or explicit
`UNLIMITED`. For `COUNT`, usage at or above `max` is `EXCEEDED`. A missing
definition returns `NO_LIMIT_CONFIGURED`, but only after the current
Subscription and Feature entitlement have been verified. Invalid stored
configuration fails closed. Plan Feature administrators manage definitions
through the existing protected Plan Feature update endpoint.

`TenantQuotaService` accepts `currentUsage` only as an input to the decision
contract and validates it as a finite, non-negative safe integer. No client
route supplies that value, and the service does not treat it as an authoritative
measurement or persist it. No quota guard is registered because the application
does not yet have a trusted usage source. No business route is quota-enforced;
usage counting, metering, caching, workers, and billing are not included.
The Phase 18 Prisma migration is versioned but has not been applied; startup
does not apply migrations.

## Facility Foundation

The hierarchy is `Tenant / Organization → Facility → Branch`. A tenant can
have multiple Facilities, and every Facility belongs to exactly one tenant.
Facilities and Branches are central-platform metadata stored in MySQL/MariaDB;
they are not healthcare records and do not create tenant databases.

Tenant Facility routes use
`/api/v1/tenants/:tenantId/facilities[/.../:facilityId]`. They reuse platform
authentication, trusted tenant context, and tenant permission checks. The route
tenant ID only selects the context; repository operations use the tenant ID
from that trusted context. Facility permissions use the `tenant.facilities.*`
namespace and are resolved from central tenant role assignments. The default
OWNER can perform all Facility operations; ADMIN can create, update, suspend,
and activate Facilities; MEMBER has read access. Deactivation is OWNER-only.

Facilities support create, list, read, name update, and explicit suspend,
activate, and deactivate operations. Deactivation is terminal; Facilities are
not physically deleted.

## Branch Foundation

A Facility can have multiple Branches; each Branch belongs to exactly one
Facility and derives its tenant through `Branch → Facility → Tenant`. Branch
routes are nested under both the tenant and facility:
`/api/v1/tenants/:tenantId/facilities/:facilityId/branches[/.../:branchId]`.
Tenant context is established first, the Facility is looked up within that
trusted tenant, and every Branch query verifies the Facility → Branch
relationship. Branches cannot be moved between Facilities through normal
updates.

Branch operations require an active Tenant and active parent Facility. A
suspended or deactivated Facility blocks normal Branch operations; an
unavailable Tenant is rejected by tenant-context validation. Branch lifecycle
uses `ACTIVE`, `SUSPENDED`, and terminal `DEACTIVATED` states, with no physical
delete route. Tenant permissions use `tenant.branches.*`; there is no
facility-level or branch-level RBAC.

Branches remain central platform metadata. They do not create MongoDB
databases or represent healthcare records. Doctors, clinical staff records, and
healthcare operations remain separate future phases. Tenant MongoDB target
provisioning is manual and is not performed by Branch or Patient requests.
Tenant staff profiles are documented separately below.
The entitlement runtime is implemented separately, but no existing business
route is gated by it.

## Tenant Membership Directory

The authenticated `/team-setup/` workspace includes a read-only membership
directory backed by `GET /api/v1/tenants/:tenantId/memberships`. It requires an
active trusted tenant context and `tenant.members.read`, supports the existing
status and pagination filters, and returns membership state, display name, and
platform-account state only. It does not expose email addresses, credentials, or
security/session details.

The directory is not a tenant membership lifecycle API. Invitation, activation,
suspension, and removal remain behind the existing platform-admin permission
(`platform.manage`); the tenant UI displays membership state without offering
those mutations. Existing owner-role protections and tenant-scoped role/staff
authorization continue to be enforced by the server.

## Tenant Staff Foundation

Tenant staff profiles are central-platform metadata that link an existing
`TenantMembership` to its existing platform `User`. Creating a staff profile
does not create an authentication identity or change membership roles. The
database enforces that the staff tenant, user, and membership all refer to the
same tenant membership, and allows at most one staff profile per tenant user.

Tenant staff routes use
`/api/v1/tenants/:tenantId/staff[/.../:staffId]`. The route tenant ID only
selects context; repository operations use the trusted tenant context. Creation
accepts a membership ID, optional tenant-specific display name, and optional
job title. The membership and platform user must both be active. The API does
not accept user IDs, tenant IDs, roles, clinical details, or facility and branch
assignments.

Staff profiles use `ACTIVE`, `SUSPENDED`, and terminal `DEACTIVATED` states.
They can be created, listed, read, updated, suspended, activated, and
deactivated; they cannot be physically deleted. `tenant.staff.read` is granted
to OWNER, ADMIN, and MEMBER. `tenant.staff.manage` is granted to OWNER and
ADMIN and covers the complete staff-management lifecycle. Create, update, and
lifecycle changes use central platform audit events.

The Phase 19 migration is versioned but has not been applied. Staff profiles do
not use entitlement, quota, or usage checks and do not add healthcare or other
business modules.

## Tenant Staff Role Assignments

Staff role assignments link an existing tenant staff profile to an existing
tenant role. They use a separate join model because tenant membership role
assignments are specifically membership-scoped. Composite foreign keys enforce
that the staff profile and role belong to the same tenant.

Tenant authorization continues to resolve the existing membership role grants
and adds the assigned staff role grants for an active staff profile. These are
an explicit union of role permissions, resolved from the current role
definitions on each authorization check. A linked suspended or deactivated
staff profile receives no tenant permissions; inactive memberships and
inactive tenants continue to fail the existing context checks. Removing a
staff-role assignment removes only that source; a permission still granted by
another assigned role remains effective. OWNER assignment remains owner-only
and OWNER assignments are protected from ordinary removal.

The staff-role API is tenant-scoped:
`/api/v1/tenants/:tenantId/staff/:staffId/roles`. It lists, assigns, and removes
roles without changing role definitions, tenant membership, or permission
records. Staff role assignments are tenant-wide; facility and branch scopes
are not included. The Phase 20 migration is versioned but has not been applied.

Production runs on **cPanel**:

`cPanel → Thanarah Node.js application → central Prisma/MySQL/MariaDB database`

### المتطلبات — Prerequisites

- Node.js 22+

### التثبيت — Installation

```bash
# Clone the repository
git clone https://github.com/thanarh/Thanarah-Core-Platform.git
cd Thanarah-Core-Platform

# Install dependencies
npm install

# Configure environment variables
cp .env.example .env
# For Replit development, DATABASE_URL is managed by Replit for PostgreSQL.
# This MySQL/MariaDB project uses MYSQL_DATABASE_URL only for an approved
# non-production MySQL/MariaDB database.

# Build and run
npx nest build && node dist/main
```

In development, run Prisma CLI commands through `npm run prisma:dev -- ...`.
For example, use `npm run prisma:dev -- migrate status` to check migrations
without applying them. This wrapper validates `MYSQL_DATABASE_URL` and supplies
it to Prisma as `DATABASE_URL` only in the child CLI process. Direct `npx prisma`
commands are not the supported development path because Prisma reads
`DATABASE_URL` from the schema.
To diagnose the development URL without printing it or connecting, run
`npm run build && node scripts/prisma-dev.cjs --check-config`.

### متغيرات البيئة — Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `MYSQL_DATABASE_URL` | Separate development MySQL/MariaDB connection; stored as a Replit Secret | Development |
| `DATABASE_URL` | Central MySQL/MariaDB connection; production value belongs only in cPanel | Production |
| `JWT_ACCESS_SECRET` | Access-token signing secret (minimum 32 characters in production) | ✅ |
| `AUTH_ACCESS_TOKEN_TTL_MINUTES` | Access-token lifetime in minutes (default: 15) | — |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | Refresh/session lifetime in days (default: 30) | — |
| `PORT` | Server port (default: 5000) | — |
| `NODE_ENV` | `development` or `production` | — |

Replit development must never connect to the production cPanel database.
Production database configuration belongs exclusively to the cPanel
environment.

To create the first platform administrator on a separate development database,
set `NODE_ENV=development` and configure `MYSQL_DATABASE_URL` to a MySQL database
whose name clearly includes `dev`, `development`, `test`, `sandbox`, or `local`.
After applying the existing development migrations, run
`npm run bootstrap:platform-admin:dev`. The command requires typing
`CREATE DEV SUPER_ADMIN`, then asks for a password twice without echoing it.
It creates `admin@thanarah.com` with `SUPER_ADMIN` only if the account does not
already exist and the role has every platform permission. It does not run
migrations or modify an existing account. Never use a production database URL.
The bootstrap command applies the same validated central database selection as
the application and Prisma development CLI.

---

## 📁 هيكل المشروع — Project Structure

```
Thanarah-Core-Platform/
├── src/
│   ├── main.ts              # Entry point
│   ├── app.module.ts        # Root module
│   └── ...                  # Feature modules
├── public/
│   ├── index.html           # Coming Soon splash page
│   └── assets/              # Logo and static assets
├── test/                    # E2E tests
└── README.md
```

---

## 🗺️ خارطة الطريق — Roadmap

- [x] Project scaffold — NestJS + Fastify
- [x] Central Prisma 6 + MySQL/MariaDB persistence foundation
- [x] Platform authentication, sessions, login, refresh, and logout foundation
- [x] Platform role and permission authorization foundation
- [x] Tenant organization, membership, and tenant role/permission foundations
- [x] Coming Soon splash page (Arabic typewriter effect)
- [x] Tenant storage registry and trusted server-side Patient storage resolution
- [x] Persistent Patient adapter using MongoDB (requires explicitly provisioned targets)
- [ ] Multi-target routing, automated provisioning, and storage for additional healthcare domains
- [ ] Login page — bilingual (AR/EN)
- [ ] Dashboard — multi-tenant healthcare management
- [x] API documentation — Swagger

---

## 🤝 المساهمة — Contributing

هذا مستودع خاص. التطوير مقيّد على الفريق الأساسي.

This is a private repository. Contributions are restricted to the core team.

---

<div align="center">
  <sub>صُنع بعناية في المملكة العربية السعودية 🇸🇦 — Built with care in Saudi Arabia</sub>
</div>
