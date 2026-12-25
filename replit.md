# Thanarah Core Platform

Enterprise healthcare SaaS backend — NestJS 11 + Fastify + MongoDB, targeting Saudi Arabia and the wider region.

## Authoritative database direction

The user explicitly requires **MongoDB (NoSQL) for the entire platform**,
including central accounts, sessions, authorization, tenants, subscriptions,
configuration, and tenant healthcare data. This supersedes the earlier hybrid
architecture. Do not request a MySQL connection as a prerequisite for completing
the product.

All 22 central persistence ports now resolve to MongoDB implementations.
Subscription transfers/settings, the encounter operation ledger, and tenant
storage registration/activation also use MongoDB. The application does not
register PrismaService or load generated Prisma classes/SQL clients during its
compiled runtime test. Historical SQL repositories/migrations remain in the
repository for reference and legacy tests; do not use their operating
instructions for the current application.

See `THANARAH_MONGODB_CONVERSION_PROGRESS.md` for current verification results
and limitations. Source registration alone is not production acceptance.
Keep tenant isolation and transaction/recovery guarantees intact.
Do not delete or migrate production data or publish without separate approval.
The user subsequently explicitly requested Phase 02 (internal company operations)
and approved configurable policies with independent approval before payroll,
commission or profit posting. Phase 02 development is now authorized; this does
not retroactively mark Phase 01 as accepted or authorize production rollout.
Geidea and publishing remain deferred.

The user then explicitly requested Phase 03 (customer journey and packages),
with closure requiring the real journey from registration through account receipt.
Customer-journey WhatsApp delivery remains unconfigured unless separately
approved. The user has separately approved the QIROX WhatsApp project API for
patient-portal OTP in development only. Keep its API key and the distinct OTP
HMAC secret in Replit Secrets, enable sending only in development, and never send
real test messages or activate production delivery without separate approval.
Before publishing, replace development credentials with production-specific
credentials in the production app secrets. Patient verification and stored-phone
matching remain mandatory. See `docs/PHASE_03_CUSTOMER_JOURNEY.md`; no production
rollout is implicitly accepted. Configure and independently publish real package
terms, document requirements, and seller information instead of inventing
prices, legal policies, or tax rates.

## Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js 22+ |
| Framework | NestJS 11 + Fastify 5 |
| Central persistence | MongoDB official driver; snapshot/majority transactions require a replica set or supported sharded deployment |
| Tenant persistence | MongoDB Patient, Appointment, and Encounter adapters with a central registry; approved customer-order submissions provision the configured target automatically |
| Language | TypeScript 5 (strict) |
| Validation | Zod |
| API Docs | Swagger / OpenAPI at `/docs` |
| Testing | Vitest |

## Current implementation — MongoDB-only persistence

| System | ORM | Database | Scope |
|--------|-----|----------|-------|
| **Thanarah Central Platform** | Official MongoDB driver | Configured central MongoDB database | Global identities, authentication, sessions, roles, permissions, tenant identity and memberships, subscriptions, configuration and audit metadata |
| **Tenant Healthcare and Operations** | Official MongoDB driver | Shared configured MongoDB database in shared layout | Tenant-owned healthcare and operational data, partitioned by tenant ID |

Phase 14A adds a central-platform Tenant/Organization identity; Phase 14B adds
its central platform-user membership relationship. Phase 28 established the
trusted Patient storage boundary; Phase 29 adds central target metadata and a
bounded official MongoDB client manager. A tenant may have multiple registered
targets, but the current Patient adapter resolves exactly one active primary
target and does not shard or automatically route across targets. With
`TENANT_STORAGE_LAYOUT=shared`, all clinic storage operations use
`PLATFORM_MONGO_DATABASE`; each clinic remains isolated by server-controlled
tenant IDs in its documents and indexes. `isolated` remains available for
deployments intentionally using separate clinic databases.
Development memory storage is opt-in and only selected with
`TENANT_STORAGE_PROVIDER=memory` while `NODE_ENV=development`. Persistent
runtime selection requires `TENANT_STORAGE_PROVIDER=mongodb` and an active
primary registry target. Shared layout uses the existing platform Mongo URI and
database; isolated layout may use the optional `TENANT_STORAGE_MONGO_URI`
runtime secret.
Targets are registered inactive. When a customer submits a clinic request, the
approved journey provisions the target through the existing storage service,
ensures required indexes, and marks it active and primary. This follows the
configured provider and layout; shared layout continues to use the central
MongoDB database. Other storage changes remain operator-controlled. The central
Patient model remains as legacy schema for data preservation; the runtime
repository does not use it. No Patient data is moved or deleted by this phase.
All tenant-scoped business decisions must be server-side:

`Authenticated Platform Identity → Tenant Membership → Trusted Tenant Context → Tenant Authorization (where required) → Subscription Entitlement (where required) → Business Service → Tenant Storage Resolver → Tenant Database Registry → Storage Placement/Routing Policy → Tenant Repository → Tenant Data`

Clients must never provide a database name or connection string. Central
registry rows store only a connection-reference alias and a database name;
MongoDB URIs remain runtime secrets. Registry operations are internal and have
no public CRUD endpoints. Automatic storage provisioning is limited to the
explicitly approved customer-request flow; no production migration is performed.
`/health` is liveness-only and `/ready` checks only
central MongoDB transaction/index readiness, never every tenant database.

The `primary` connection reference fails closed for unknown aliases. In shared
layout it resolves only to the configured central Mongo URI and database; in
isolated layout it resolves to `TENANT_STORAGE_MONGO_URI`, falling back to the
central URI when that optional secret is absent. The manager caches at most four
clients by connection reference and configures each driver pool with a maximum
of 20 connections and bounded connection timeouts.
For an existing, manually provisioned tenant database, operators register the
target inactive. When an operator uses `MongoTenantStorageActivationService` to set
the target `ACTIVE` or assign an already ACTIVE target as primary, the service
invokes `MongoTenantPatientStorage.ensureIndexesForTarget` before the registry
change. This is not run at startup or during ordinary Patient requests; relevant
write paths perform readiness checks.

For an explicitly approved development clinic, operators can register and activate
its persistent storage with
`npm run tenant-storage:activate:dev -- <tenant-uuid> <clinic_database_dev>`.
The command accepts only a separate dev/test database, requires the exact
confirmation `ACTIVATE DEV TENANT STORAGE`, refuses to replace a different active
primary, and never drops or copies existing records. Production target changes
remain an operator-controlled process and must not use this development command.

For a compromised development SUPER_ADMIN password, use
`npm run reset:platform-admin:dev`. This development-only command requires hidden
password entry and exact confirmation, changes only the fixed development
administrator, increments its token version, and revokes its active sessions.

The provisioning method requests six indexes: the Patient-number unique index,
two list indexes, and three Phase 33 duplicate-prevention unique indexes. The
current readiness helper checks the Patient-number and duplicate indexes, but
does not check the two list indexes. It checks compound-key fields and
directions without checking their order, and the Patient-number check does not
validate collation. Do not treat the current helper as full index-definition
verification. It also does not establish collection sharding state, shard-key
compatibility, or production topology. Patient creation and duplicate-identity
updates check the write-enforcement indexes; Patient-number-only updates check
the Patient-number index; unrelated updates do not query index metadata. The
relevant write paths fail closed when the current helper detects a missing or
mismatched required index. Because the helper does not verify compound-key order
or Patient-number collation, it does not detect every definition mismatch.

The registry method registers targets as inactive and non-primary. Supported
activation paths provision indexes before setting a target `ACTIVE` or primary
and recheck its routing identity inside the tenant-locked transaction. Index DDL
and the central registry transaction are not atomic with each other. The
indexes enforce `(tenant, patientNumber)` uniqueness and the Phase 33 duplicate
rules when their definitions and deployment topology support those guarantees;
the list indexes support the current status/creation-time order.

Platform audit logs and security events are central-platform records stored in
MongoDB collections `platform_audit_logs` and `platform_security_events`. They
are platform-scoped, append-oriented, and keep security-event resolution
separate from the original event evidence. Their metadata is constrained to
safe scalar values; authentication credentials and raw internal errors are
never persisted.

## Thanarah AI Platform Boundaries

The repository includes a tenant-scoped AI administration foundation and an
isolated inference runtime. The authenticated NestJS control plane owns tenant
permissions, storage routing, audit, budgets, and knowledge retrieval. The
runtime is a separate process without database credentials or direct clinical
repository access. See `docs/ai-platform-boundaries.md`.

- Hosted and local model adapters remain disabled unless explicitly configured.
- The user selected OpenAI for inference and authorized the existing
  `OPENAI_API_KEY` secret. The default model is `gpt-6.1-sol`; set
  `OPENAI_MODEL` to override it. Never expose the key to browser code, MongoDB,
  audit data, or logs.
- The Thanarah API integration remains for embedded-session bootstrap and
  WhatsApp messaging only. Do not reuse `THANARAH_API_KEY` or
  `THANARAH_EMBED_KEY` for model calls, and do not call Thanarah AI's
  unauthenticated internal FastAPI `/chat` route.
- The owner approved only a temporary local synthetic evaluation with
  `qwen2.5:1.5b` through the existing Ollama adapter. It passed one synthetic
  prompt, but this is not the hosted Thanarah service or production approval.
  Keep `AI_OLLAMA_ENABLED=false` outside isolated tests; the local path has no
  per-request model API fee, while production compute cost remains unpriced.
- OpenAI inference is available only when `OPENAI_API_KEY` is configured.
  Generic agent requests remain synthetic-only. Keep patient-portal inference
  disabled unless its separate privacy approval is explicitly set; provider
  selection alone does not authorize patient or other real personal data.
  OpenAI API usage can incur charges; tenant token budgets do not establish a
  monetary price limit.
- Clinical copilot is **local structured only**, including when portal inference
  is approved. No external clinical processor, region or retention period is
  approved; no summary prompts/completions are generated or retained externally.
  Before any future external processing, record audited clinical and tenant
  approval, processor and region, retention/deletion terms and patient notice
  (and consent where required). Require the central AI controls, de-identification,
  tenant budgets, bounded requests and content-free logs/audits.
- Live voice callbacks never use caller ID for patient identification or send
  speech to the model. Both routes reject missing provider configuration (503)
  and invalid signatures (401). Store tokens and signing keys in secret storage.
  - Twilio: configure `TWILIO_AUTH_TOKEN` and `TWILIO_VOICE_WEBHOOK_URL` with
    the exact canonical HTTPS URL ending in `/api/v1/public/voice/twilio/incoming`
    (no query). Configure Twilio to POST signed URL-encoded forms to this URL.
  - JSON: share a dedicated random `VOICE_WEBHOOK_SECRET` (at least 32 characters)
    with the gateway. POST JSON to `/api/v1/public/voice/webhook/incoming` with
    `X-Voice-Timestamp` (Unix seconds, within 300 seconds) and `X-Voice-Signature`
    (lowercase hex HMAC-SHA-384 of the timestamp, a literal period, then exact
    raw body bytes). Never log signatures or bodies. Freshness limits replay;
    it does not deduplicate retries within that interval.
- Do not send patient data or secrets to an external model without explicit
  approval, secret-manager setup, and privacy/security review.
- Tenant tools must be a fixed allowlist of authorized Thanarah service
  operations. Never grant raw database, arbitrary query, or free-form webhook
  access to an agent.
- Knowledge sources are tenant-scoped; inference accepts synthetic test prompts
  only in the current workspace.
- Telemetry and audit records must not contain prompts, completions, patient
  information, credentials, or knowledge text.

### Selected AI engine source

- The selected source is the public repository
  `thanarh/ai-platformcore-thanarahsystem`. Integrate its AI engine only; do not
  replace this application's web interface, authentication, tenant control
  plane, or MongoDB storage with the standalone platform.
- This application remains authoritative for identity, trusted tenant context,
  permissions, budgets, and tenant-scoped knowledge. The engine may receive
  only bounded inference input and must not receive platform MongoDB
  credentials or clinical repository access.
- The current local adapter reuses only the source engine's bilingual style
  profile and Ollama `/api/chat` request shape through the existing isolated
  child process. It does not import the source FastAPI service, its database,
  web search, memory, voice, or Core adapter.
- OpenAI hosted inference fails closed without its secret. The patient portal
  still requires its separate privacy approval; selection of OpenAI does not
  authorize clinical or personal-data processing.
- `AI_OLLAMA_ENABLED` remains false unless an operator explicitly enables a
  local runtime. Ollama and a model are not installed in the current workspace,
  so this is an adapter integration, not proof of live inference.
- Do not expose the engine's HTTP port publicly. Any runtime bridge must remain
  process-local or use an authenticated private channel.

## FUTURE / PLANNED — Thanarah AI Voice Receptionist

Thanarah may offer an optional paid AI voice receptionist add-on for healthcare
tenants. The tenant AI administration foundation does not include live voice or
telephony, which remains a future implementation.

### Tenant isolation and configuration

- Every call must have an explicit tenant context; no global receptionist may
  access multiple tenants' data.
- Each tenant must independently control its phone number, voice configuration,
  AI agent, approved knowledge and FAQs, allowed actions, business hours, and
  human-handoff behavior.
- Future call records, metadata, history, usage, and analytics must remain
  tenant-scoped.

Conceptually:

`Tenant → Phone Number → Voice Configuration → AI Agent → Knowledge / FAQs → Allowed Actions → Controlled Thanarah APIs → Call Record / Metadata`

### Capabilities and language

The agent should eventually support natural, conversational Saudi Arabic and
common healthcare and appointment terminology, while leaving room for Modern
Standard Arabic and English. Tenant-approved capabilities may include clinic
information, hours, location, services, doctors, availability, policies, FAQs,
appointment status, booking, rescheduling, cancellation, confirmation, and
escalation to staff.

### Safety and authorization boundary

- The voice agent must authenticate and authorize through the same application
  services used by web, mobile, staff dashboards, and APIs.
- It may call only tenant-enabled, controlled Thanarah APIs and must never
  receive unrestricted database access or execute arbitrary queries.
- Existing business rules must remain authoritative:
  `Voice AI → AppointmentService → AppointmentRepository`, never
  `Voice AI → database`.
- Voice AI must not become a parallel business-logic system.

### Provider-neutral telephony

No telephony or voice provider is selected. Future implementation must use
provider abstractions so providers can change without rewriting healthcare
domain logic:

`Phone Number → Telephony Provider → Voice Session → Speech Recognition → Thanarah Voice Agent → Tenant Context → Controlled Thanarah Services → Voice Response → Caller`

### Commercial model

The architecture must allow per-tenant enablement, plan and call-minute limits,
usage tracking, billing integration, overage handling, call history, analytics,
configurable business hours, and human handoff. Billing and usage tracking are
not implemented yet. A general PlanFeature quota-definition and decision
foundation exists, but authoritative call-minute usage and enforcement do not.

Do not add voice- or telephony-specific dependencies, database models or
migrations, authentication changes, APIs, or tests until a future
implementation phase explicitly authorizes that work.

## How to run on Replit

**Workflow:** `Start application` — runs `npm run build && npm start`.

The app uses Node.js 22 and serves on **port 5000** in development mode. This
workspace selects `TENANT_STORAGE_PROVIDER=mongodb` and
`TENANT_STORAGE_LAYOUT=shared`. `PLATFORM_MONGO_DATABASE` is preconfigured for
development; add `PLATFORM_MONGO_URI` as a Replit Secret before starting the
server. The environment requires the URI and database name together, and the
MongoDB deployment must support replica-set transactions. Use a development
database, not production.

In shared layout, clinic records use the configured platform Mongo database and
are partitioned by the trusted tenant ID. Tenant-owned routes still require an
active storage target in the central registry; a healthy `/ready` response proves
Mongo connectivity, not that every clinic target is configured or that a
particular clinic record survived a process restart. For a persistence check,
use a uniquely synthetic tenant-scoped record, read it through the Mongo tenant
adapter after restarting `Start application`, then remove only that exact test
record. Never use production credentials, data, or targets from this workspace.

### Authentication configuration

`JWT_ACCESS_SECRET` signs access tokens and must contain at least 32 characters
in production. The current authentication foundation does not use
`SESSION_SECRET`.

### Required in production

| Variable | Purpose |
|----------|---------|
| `PLATFORM_MONGO_URI` | Secret MongoDB connection URI with TLS validation |
| `PLATFORM_MONGO_DATABASE` | Central platform database name |
| `JWT_ACCESS_SECRET` | Secret signing key, at least 32 characters |

`OPENAI_API_KEY` is an optional runtime secret that enables the hosted AI
provider; `OPENAI_MODEL` optionally overrides the default `gpt-6.1-sol`.
Configure these separately in each environment that should use OpenAI.

### Customer final-terms email

The customer-journey `send_final_terms` action sends the approved terms through
Thanarah's SMTP account using implicit TLS on port 465. `SMTP_ENABLED` defaults
to false; the Replit workspace currently enables it with `SMTP_PASSWORD` stored
only as a Replit Secret. A separate Render deployment must receive its own SMTP
environment variables and secret before it can send email. Automated tests use
a synthetic transport and never send customer messages. The email embeds its
brand and product images as inline CID attachments and links to `/customer/`
under `THANARAH_PUBLIC_APP_URL` (default `https://thanarah.com`); set that
non-secret variable to the deployed web origin when it differs.

### Render clinic custom domains

The clinic-launch flow verifies the tenant TXT challenge, then attaches the
verified hostname to the configured Render service and asks Render to verify its
DNS. Configure both `RENDER_API_KEY` (secret) and `RENDER_SERVICE_ID` in the
production Render service; do not use a Replit workspace key for production.
Incomplete Render configuration is ignored in development and fails startup in
staging or production. The API key must allow reading the service and
adding/verifying its custom domains. Thanarah does not edit the customer's DNS provider. Show the returned `onrender.com` service
hostname for a subdomain CNAME, and require the exact Render instructions for
apex domains. Do not delete or replace a verified Render domain automatically:
it may be live and may have a recurring domain charge.

### Optional GitHub project discovery

`GITHUB_PERSONAL_ACCESS_TOKEN` is an optional Replit Secret used by authenticated
company-project features to list repository metadata and read pull-request and
GitHub Actions status for a repository explicitly linked to a project. Requests
are limited to company project managers. The server rechecks private/write
access, the open PR's repository and default-branch target, and Actions runs for
the exact commit; it never accepts check status or repository identity from the
browser. The token is never returned to the browser, stored in MongoDB, or
logged. A separate explicit project action can record a repository as pending
verification after a fresh private/push-access check. The integration is
read-only: no repository creation, source push, deployment, or rollback is
performed. Approval and staging attempts re-read PR and Actions state; a changed
commit or failed checks invalidate the approval. Downloadable starter archives
include a read-only GitHub Actions workflow for basic checks; it is not installed
or run on an external repository until a user selects and uses one there. Review
decisions also require the existing approval permission and an active reviewer
explicitly assigned to that project.

### Non-secret env vars (already set)

| Variable | Value |
|----------|-------|
| `NODE_ENV` | `development` |
| `PORT` | `5000` |
| `AUTH_ACCESS_TOKEN_TTL_MINUTES` | `15` |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | `30` |
| `THROTTLE_TTL` | `60000` |
| `THROTTLE_LIMIT` | `100` |

## Project structure

```
src/
├── main.ts              # Entry point — Fastify adapter, Swagger, static files
├── app.module.ts        # Root module
├── app.controller.ts    # Liveness (/health) and database readiness (/ready)
├── config/              # Env validation (Zod schema), ConfigService
├── database/            # PrismaService (mock-safe), DatabaseModule
├── tenant/              # Tenant, central membership, and future isolation contracts
├── platform-catalog/    # Central Plan and Feature definitions
├── subscriptions/       # Tenant-specific platform Subscription foundation
├── platform-security/   # Central audit-log and security-event repository/service
└── common/              # Shared constants, filters, interceptors, pipes
prisma/
├── schema.prisma        # Current central platform models and audit/security records
├── migrations/          # Versioned schema changes; authorization baseline data is migration-owned
public/                  # Public landing page and authenticated staff/platform workspaces, shared API, locale, and UI assets
```

## Key URLs (development)

- `/` — Coming Soon splash page (static)
- `/health` — process liveness; does not claim database availability
- `/ready` — central database readiness; returns 503 when unavailable
- `/docs` — Swagger UI

## Web workspace language

The authenticated clinic and platform workspaces support Arabic/RTL and English/LTR through the shared language control. The choice is stored in browser local storage and changes presentation only; API contracts, authorization, and stored data remain unchanged. Shared locale behavior, translations, and presentation styles live under `public/assets/`.

## Platform API and guard conventions

- Application APIs use `/api/v1/...`: `api` is the global prefix and controllers
  use the `v1` path segment. Do not add a competing versioning mechanism or
  `/api/v2` without an approved architecture change.
- Infrastructure routes remain unversioned and outside platform authentication:
  `/health`, `/ready`, and `/docs`. Health is liveness; readiness reports central
  database availability without exposing credentials or raw database errors.
- Public application routes are deliberately marked with `@Public()`.
  Protected application routes explicitly use `PlatformAuthGuard`; it is not a
  global authentication guard.
- Permission-protected routes use
  `@UseGuards(PlatformAuthGuard, PlatformAuthorizationGuard)` in that order and
  declare server-owned requirements with `@RequirePermissions(...)`.
- `PlatformAuthGuard` establishes the trusted user/session context.
  `PlatformAuthorizationGuard` separately resolves permissions server-side from
  that authenticated user. Authentication is not authorization.
- Never derive authentication or permissions from tenant hostnames, request
  bodies, query parameters, headers, cookies, or client-supplied role/permission
  IDs. Clients cannot choose `@RequirePermissions` values.

## Tenant foundation and isolation boundary

**Tenant identity, membership, and tenant authorization are implemented. Patient
storage isolation is available when a provisioned target is configured.** Phase
14A adds the platform Tenant record and administration endpoints. Phase 14B adds central
TenantMembership persistence, lifecycle operations, audit events, and
membership administration endpoints. Phase 14C adds trusted tenant context,
tenant roles/permissions, and the `TenantAuthorizationGuard`. Patient APIs use
the tenant-storage boundary. Persistent storage is available when the explicit
MongoDB provider, runtime URI secret, and active central registry target are
configured; otherwise Patient storage fails closed. The development memory
adapter is also explicit and unavailable outside development.

- Platform administrators use `/api/v1/platform/tenants` to create, list, and
  inspect tenants, and `/api/v1/platform/tenants/:id/status` to change status.
  Reads require existing `platform.read`; mutations require existing
  `platform.manage`. The routes are authenticated and are not public.
- A tenant has a normalized unique slug, legal/display names, and the explicit
  `ACTIVE`, `SUSPENDED`, or `DEACTIVATED` lifecycle state. Deactivation is
  terminal. The slug and UUID identify a record; neither grants membership or
  authorization. `ACTIVE` may become `SUSPENDED` or `DEACTIVATED`;
  `SUSPENDED` may become `ACTIVE` or `DEACTIVATED`; a repeated status is an
  idempotent no-op.
- Tenant creation and lifecycle changes record the trusted authenticated actor
  and tenant subject in central platform audit records. Request bodies cannot
  supply the actor or initial lifecycle state.
- Membership is the explicit central-platform relationship
  `Platform User (User) → TenantMembership → Tenant`. A user has no tenant
  access merely because they are authenticated or know a tenant ID. Membership
  belongs in the central Prisma database, not tenant MongoDB.
- Membership creation is an administrative invitation and always starts in
  `INVITED`; delivery by email, SMS, or WhatsApp is not implemented. One
  membership row is allowed per tenant/platform-user pair, including after
  removal. `REMOVED` is terminal and cannot be reactivated or recreated in
  Phase 14B.
- Membership lifecycle transitions are explicit: `INVITED → ACTIVE` or
  `REMOVED`; `ACTIVE → SUSPENDED` or `REMOVED`; `SUSPENDED → ACTIVE` or
  `REMOVED`. Repeating the current transition is an idempotent no-op.
  Platform administrators cannot create or manage their own membership.
- Membership management routes are nested under
  `/api/v1/platform/tenants/:tenantId/memberships`. Reads require existing
  `platform.read`; invitations and lifecycle mutations require existing
  `platform.manage`. The tenant and membership IDs are always checked together
  for membership operations.
- The active-membership lookup requires both tenant ID and platform-user ID and
  returns true only for an `ACTIVE` row for that exact pair. It is a relationship
  check only: it does not authenticate users, create `TrustedTenantContext`, or
  authorize tenant operations. Tenant roles/permissions and the
  `TenantAuthorizationGuard` are implemented separately in Phase 14C.
- Invitation, activation, suspension, and removal write central audit events
  with actor, platform-user subject, and tenant subject. Actor identity comes
  only from authenticated server context; request bodies cannot choose actors,
  statuses, tenant roles, or permissions.
- The versioned Prisma migration is present but has not been applied to
  production. No production database was used for Phase 14A or 14B.

- A tenant ID supplied by a caller is only a selection candidate. Ordinary
  tenant users must have an active membership verified against trusted platform
  data before a `TrustedTenantContext` can be created. The exact server-resolved
  `SUPER_ADMIN` role has a separate platform-support path for active tenants:
  the guard creates a distinctly marked support context after checking the role
  and tenant status. This context is not a membership, must never be accepted
  from a request or token claim, and must not create or assign a synthetic
  membership. An opaque ID or hostname alone grants no access.
- The platform-support context gets the tenant permission catalog only through
  its server-created marker. It remains bound to one selected active tenant per
  request and uses the same tenant storage resolver and registry as ordinary
  members. Sensitive clinical reads and writes are audited against the
  authenticated platform actor and selected tenant; writes require a reason.
  Platform-support HTTP `DELETE` requests for clinical resources are denied.
  Use reversible clinical deactivation/archive flows instead of permanent
  deletion; keep nonclinical delete operations subject to their own permissions.
- The context keeps platform user, tenant, and membership identities distinct.
  Tenant authorization remains separate from platform authentication and from
  subscription/feature entitlement. A valid tenant member is not automatically
  entitled to every feature.
- The generic tenant repository contract requires `TrustedTenantContext`; the
  current Tenant identity repository is platform-scoped, not a tenant-owned
  data repository. There is no default tenant or global-database fallback.
  Future tenant-owned implementations must scope every query with trusted
  context so one tenant's context cannot access another tenant's records.
- `TenantStorageResolver` and `TenantDatabaseRegistry` both require trusted
  context. Storage routes contain one or more opaque registry-owned placements
  to allow future multi-database tenants; clients never supply physical
  database identifiers or connection strings. Development resolves only to the
  process-local adapter; non-development environments return a safe 503 until
  a real registry/backend is configured.
- Missing or invalid context fails closed with stable
  `TENANT_CONTEXT_REQUIRED` or `TENANT_CONTEXT_INVALID` errors. An empty storage
  route is invalid; it must not fall back to platform/global data.
- Facility and branch scope is subordinate:
  `Platform → Tenant/Organization → Facility → Branch → Business resources`.
  Tenant is not a facility; a facility or branch ID cannot replace tenant
  authorization or widen tenant scope.
- Platform storage is reserved for platform identities, authentication,
  sessions, roles/permissions, current tenant identity/lifecycle and membership
  metadata, the platform-level SaaS Plan/Feature catalog and Subscription
  assignments, tenant storage-registry metadata, and platform audit/security
  records. Tenant MongoDB storage is for tenant operational/healthcare data such as
  patients, doctors, staff, departments/specialties, scheduling/appointments/
  visits, medical records/clinical notes/prescriptions, documents, billing/
  insurance, and notifications. Patient runtime persistence uses the MongoDB
  storage boundary when configured. Phase 28 retains the central Patient
  schema temporarily for data preservation while removing it from runtime
  persistence. The Phase 29 migration adds registry metadata only; it does not
  provision MongoDB targets or move/delete production data, and it has not been
  applied from this workspace.
- Plans and Feature definitions are reusable central-platform metadata, not
  tenant-owned permissions. Subscription is a Tenant-specific assignment to a
  reusable Plan, stored centrally with retained history. Creating one requires
  an active Tenant and active Plan; later Plan lifecycle changes do not rewrite
  existing assignments.
- The platform-only subscription API is
  `/api/v1/platform/subscriptions`. Reads require `subscriptions.read`;
  mutations require `subscriptions.manage`. It does not use
  `TenantAuthorizationGuard` and exposes no tenant-facing subscription route.
  `ACTIVE`, `SUSPENDED`, `CANCELLED`, and `EXPIRED` are persisted states;
  `SCHEDULED` and date-derived `EXPIRED` are effective read states. Periods are
  UTC and end-exclusive, and history is never physically deleted.
- Only one effective subscription period may exist for a Tenant. Create and
  lifecycle writes lock the central Tenant row in a `READ COMMITTED` transaction
  before checking overlap, serializing competing writes. Reads fail closed on
  contradictory current records. Explicit expiration exists; there is no
  expiration/renewal job.
- Tenant entitlement is a separate runtime decision. The non-global
  `TenantEntitlementGuard` reads server-defined `@RequireTenantFeature(...)`
  metadata and resolves only from a well-formed `TrustedTenantContext`, the
  Phase 16 current-Subscription service, an active Plan, an enabled PlanFeature,
  and an active Feature. No current Subscription, historical fallback,
  inactive/archived Plan, inactive Feature, or disabled/missing relationship
  grants entitlement.
- Entitlement does not replace tenant permission checks. A future business
  route must compose `TenantAuthorizationGuard` with
  `TenantEntitlementGuard`; neither guard is global. Existing business routes
  are not entitlement-gated, and there is no public arbitrary
  Tenant/Feature-check endpoint. Denials use the generic `FEATURE_NOT_INCLUDED`
  response; checks are not audited individually and no cache is used.
- Entitlement is runtime-only: no `TenantEntitlement` table, usage counters,
  usage metering, business-route quota enforcement, billing, payments, invoices,
  trials, renewals, upgrades, or downgrades. Any future entitlement cache must
  be invalidated on Subscription, Plan, PlanFeature, and Feature changes.
  Migrations are versioned but are not applied automatically at startup.
- Phase 18 adds validated `PlanFeature.quotaLimits` definitions and a
  `TenantQuotaService` decision contract. Server-defined resource keys are
  separate from Feature keys; the service always verifies entitlement first.
  `currentUsage` is validated decision input only, not authoritative usage, and
  is never accepted from a business-route client. There is no trusted usage
  source yet, so no quota guard is registered and no existing business route is
  quota-enforced. No counters, events, metering, cache, workers, or billing are
  added. The Phase 18 migration is versioned but has not been applied.
- Phase 19 adds only central-platform tenant staff profiles linked to existing
  active memberships and platform users. It does not add authentication
  identities, roles, clinical staff data, healthcare/business modules, or
  MongoDB data. Staff access uses tenant permissions and the trusted tenant
  context; the Phase 19 migration is versioned but has not been applied.
- Phase 20 adds tenant-wide role assignments to existing staff and tenant
  roles. Membership role grants remain an explicit authorization source;
  active staff-role grants are resolved additively through the existing tenant
  authorization service. Suspended/deactivated staff profiles fail closed.
  OWNER assignment remains owner-only and OWNER assignments cannot be removed
  through ordinary role management. No facility/branch role scope is added;
  the Phase 20 migration is versioned but has not been applied.
- Preserve `Controller → Service/Policy → Repository → Infrastructure`.
  Controllers and request channels must never select physical tenant storage.

## Phase 41 — medical encounters and clinical records

Phase 41 adds a tenant MongoDB `encounters` collection, a versioned draft /
completed / cancelled lifecycle, clinical-section validation, encounter
history, granular tenant permissions, a versioned API, and the Arabic RTL
workspace at `/encounters/`. Clinical content is not stored in central Prisma.
Encounter index provisioning is part of the existing explicit target
activation preflight; runtime reads and writes fail closed if the required
indexes or trusted tenant route are unavailable.

Encounter creation from an appointment requires both encounter-create and
appointment-read permission; direct creation is separately permissioned.
Appointment access does not grant clinical access. Existing `ADMIN` and
`MEMBER` roles do not automatically receive encounter permissions. The
workspace and route contract, lifecycle, indexes, privacy boundaries,
consistency limits, and test instructions are documented in
`docs/tenant-medical-encounters.md`. Completed/cancelled records are final in
this phase; no amendment/reopen workflow or standardized diagnosis-code system
is included.

## MongoDB development initialization

- Configure `PLATFORM_MONGO_URI` securely and set `PLATFORM_MONGO_DATABASE` to
  the explicitly approved development database. Replit development uses the
  shared layout, so clinic records use this same database and no second Mongo
  URI is required. Registered target names remain server-controlled. Do not
  request a MySQL URL.
- `npm run mongo:initialize:dev` creates/verifies central indexes and
  authorization reference catalogs without creating accounts. It requires
  `NODE_ENV=development` and a dev/test database name, and is idempotent.
- `npm run bootstrap:platform-admin:dev` securely prompts for the initial
  development administrator password. It does not reset an existing account
  or create a default password.
- `DOCKER_HOST=unix:///var/run/docker.sock bash scripts/test-phase65-replica-set.sh`
  verifies all Mongo suites and the compiled application/browser journey
  against disposable loopback-only test databases. `--runtime-only` reruns the
  application journey after isolated replica-set setup.
- Production initialization/migration requires separate approval, a source/target
  inventory, backup and recovery plan, and security/operational acceptance.

## Production backup and recovery approval gate

- The recovery implementation and evidence in this repository are disposable
  development/test exercises only. They do not define production RPO/RTO or
  approve a production backup service.
- Before any production backup is captured or stored outside test, the owner
  must approve the MongoDB topology and covered data, RPO/RTO, isolated restore
  destination, backup location and residency, retention/deletion rules, access
  controls, operational owner, encryption-key custody/recovery, security and
  privacy review, and spending limit. Record the decisions and approvers in
  `PHASE_63_DISPOSABLE_MONGO_RECOVERY_ACCEPTANCE.md`.
- The owner approved the objective values on 2026-12-08: RPO ≤ 1 hour, RTO ≤ 8
  hours, hourly recovery points, 35-day rolling retention, and quarterly restore
  drills. This does not approve a provider, schedule, production connection,
  off-test storage, or spending; the remaining operational/security/privacy
  approvals are tracked in the decision record.
- The owner specified Saudi Arabia as the desired recovery-copy country and
  named a technical operator on 2026-12-08. This is not a selected cloud
  provider, account, exact region, or configured restore target.
- Until those approvals are recorded, do not create a backup schedule, configure
  a production recovery source/target connection, store backup data outside
  disposable tests, or incur backup/recovery charges. Existing production
  runtime configuration is not approval to connect it to recovery tooling.

## Historical Prisma workflow — not current runtime instructions

```bash
npx prisma format                         # format the schema
npx prisma generate                       # regenerate the Prisma client
npx prisma migrate dev --name <name>      # approved non-production database only
npx prisma migrate deploy                 # production execution from the cPanel environment
```

The repository has no Prisma seed workflow. Required authorization baseline
data is embedded in versioned migrations. Never point Replit at the production
cPanel database; production migration execution and `DATABASE_URL`
configuration belong to the cPanel environment.

## Historical cPanel/SQL deployment notes — not current MongoDB instructions

- Set `DATABASE_URL`, `JWT_ACCESS_SECRET`, `AUTH_TRUSTED_PROXIES`, and `NODE_ENV=production` in the cPanel Node.js application environment.
- Historical isolated deployments use `TENANT_STORAGE_MONGO_URI`; the current
  shared layout uses `PLATFORM_MONGO_URI` and `PLATFORM_MONGO_DATABASE` for both
  platform and clinic records. Never put a Mongo URI in registry rows or source
  control.
- Database host is `localhost` on cPanel.
- Run `npx prisma migrate deploy` from the approved cPanel production environment for deployments that include new migrations.
- The `prepare` script uses `husky || true` to prevent build failures in CI/production.
- `JWT_ACCESS_SECRET` must be at least 32 characters in production — deployment exits immediately if it is missing or too short.

## User preferences

_None recorded yet._
