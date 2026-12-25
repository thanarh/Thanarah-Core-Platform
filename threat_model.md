# Threat Model

## Project Overview

Thanarah is a public multi-tenant healthcare SaaS control plane and clinic operations platform built with NestJS 11, Fastify 5, TypeScript, and MongoDB. It serves public marketing/catalog pages, authenticated customer and clinic workspaces, tenant-scoped clinical and operational APIs, platform administration, subscription and invoice workflows, and several telephony/WhatsApp/AI integrations. The production deployment is Replit Autoscale and is publicly reachable.

## Assets

- **Platform identities, sessions, and authorization relationships**: user records, password hashes, refresh sessions, access-token signing material, platform roles, tenant memberships, tenant roles, staff scopes, and invitation state. Compromise permits impersonation and cross-tenant clinical access.
- **Patient and clinical data**: demographics, identifiers, contact data, appointments, encounters, diagnoses, treatment plans, prescriptions, and clinical workflow state. Unauthorized disclosure or modification has privacy, safety, and regulatory impact.
- **Customer commercial records**: package orders, uploaded documents, invoices, transfer receipts, subscription and provisioning state, and customer account profiles. Manipulation can grant service without payment or expose sensitive customer files.
- **Clinic financial and inventory state**: prices, expenses, invoices, manual payments, stock batches, transfers, receiving, and inventory movements. Correctness and tenant isolation protect financial value and care delivery.
- **Integration credentials and sessions**: MongoDB URIs, JWT secret, OpenAI and Thanarah API keys, SMTP password, GitHub token, Render key, WhatsApp/Qirox OTP configuration, and persisted Baileys sessions. Exposure permits privileged external actions or data exfiltration.
- **Audit and security records**: platform and tenant audit trails, clinical access evidence, security events, and operation ledgers used for accountability and replay prevention.

## Trust Boundaries

- **Public internet to API**: includes public catalog/registration, patient-portal claims, public clinic websites and booking requests, public store endpoints, unsigned communication webhooks/telephony gateways, and public inquiries. Callers and all identifiers they supply are untrusted.
- **Browser to authenticated server APIs**: bearer access tokens are asserted by the client; server guards must authenticate the user and session and authorize each action. Tenant IDs, object IDs, roles, prices, statuses, idempotency keys, and host headers supplied by browsers are untrusted.
- **Platform user to tenant membership/role**: the server must resolve an active membership (or explicitly marked platform-support context), then tenant permissions and resource scope, before tenant data access. Route tenant IDs and object IDs are selectors, not authorization evidence.
- **Platform/shared persistence to tenant data**: the shared MongoDB layout stores many tenants in common collections. Every tenant-owned query must constrain trusted server-resolved tenant identity; direct IDs alone must not disclose data.
- **API to MongoDB**: query objects, update documents, regular expressions, and aggregation pipelines must preserve parameterization, tenant scoping, and expected schema types. Tenant MongoDB connection strings remain server secrets.
- **API to external providers**: SMTP, OpenAI, Qirox/Thanarah WhatsApp, GitHub, Render, and telephony/webhook providers. Requests must authenticate the provider and protect credentials; redirects, URLs, host values, provider responses, and callback payloads are untrusted.
- **Production to build/client artifacts**: everything under `public/`, browser source maps, and build-time configuration is public. Service credentials must remain behind authenticated server APIs.
- **Autoscale instance boundary**: production runs multiple stateless instances with ephemeral local disk. Durable records and security controls must not depend on one process or local filesystem.

## Scan Anchors

- Production bootstrap: `src/main.ts`; module wiring: `src/app.module.ts`; environment validation: `src/config/env.schema.ts`.
- Platform authentication/authorization: `src/auth/**`; tenant context and authorization: `src/tenant/tenant-context.guard.ts`, `src/tenant/tenant-authorization.guard.ts`, and related services/repositories.
- Highest-risk tenant surfaces: `src/tenant/patient-portal*`, `src/tenant/*patient*`, `src/tenant/*appointment*`, `src/tenant/*encounter*`, `src/tenant/*finance*`, `src/tenant/*inventory*`, and `src/health-os/**`.
- Public/high-value customer flows: `src/customer-journey/**`, `src/customer-projects/**`, `src/commerce-studio/**`, `src/subscriptions/**`, `src/platform-mongo/mongo-subscription-payment.service.ts`.
- Public integration surfaces: `src/communications/communications.controller.ts`, `src/communications/voice-receptionist.service.ts`, `src/tenant/clinic-website.controller.ts`, `src/tenant/clinic-website*.service.ts`.
- Internal/platform operations: `src/internal-operations/**`, `src/platform-mongo/**`, `src/platform-security/**`.
- Static production clients: `public/**`; `artifacts/mockup-sandbox/**` is design/dev-only unless production reachability is demonstrated.

## Threat Categories

### Spoofing

Protected endpoints must validate the access token, active user, token version, and active session before establishing identity. Public OTP/claim, invitation, registration, refresh, webhook, telephony, and callback flows must bind evidence to the intended account, tenant, provider, purpose, and expiry. A tenant ID, phone number, host header, email address, unsigned webhook body, or client-provided session identifier is not proof of identity.

### Tampering

Order prices, payment state, subscription status, invoice balances, inventory quantities, clinical versions, roles, and tenant/object ownership must be enforced by authoritative server-side state transitions. State changes must validate current state and object scope, use idempotency or transactions where replay is possible, and avoid mixing untrusted request objects into persistence updates. Production starts on Autoscale, so security and business-state controls must be durable and cross-instance safe.

### Repudiation

Sensitive clinical, authorization, provisioning, payment, and administrative actions must record a trusted server-derived actor, tenant, object, timestamp, and reason where required. Client-supplied request IDs may correlate logs but must not control authorization. Audit records must remain tenant-scoped and must not expose credentials or raw sensitive errors.

### Information Disclosure

Every patient, document, invoice, order, call log, conversation, report, export, list endpoint, and nested resource must enforce the complete caller-to-object relationship server-side. Public catalogs, clinic sites, store pages, and health endpoints must return only intentional public fields. Browser assets, Swagger, logs, errors, source maps, and generated responses must not expose service credentials, private records, other tenants' data, or internal topology.

### Denial of Service

Public and ordinary-user endpoints must bound request bodies, multipart files and fields, page sizes, export ranges, expensive queries, outbound calls, and connection lifetimes. OTP, registration, login, inquiry, booking, webhook, voice, and AI paths require abuse controls beyond a simple request-rate limit. Security controls and queued work must not grow unbounded in process memory or depend on a single Autoscale instance.

### Elevation of Privilege

Authorization guards must run in the correct order and require explicit permissions; authentication alone is insufficient. Platform, customer-admin, internal-project, and tenant support paths need server-side role/permission checks in addition to membership. Tenant object lookups must include trusted tenant and, where applicable, membership, staff, facility, and branch scope. Public webhooks and gateways must not reach privileged mutations without provider authentication.

### Account and Value Flows

Registration must not claim an existing identity by unverified email or phone. OTP and invitation tokens must be random, expiring, single-use, purpose-bound, and tied to the intended account/tenant; reset/change flows must require current proof and revoke prior sessions. Password and second-factor protections must cover account recovery and privileged admin/value operations. Payment or subscription activation requires server-verified payment, not client redirect, amount, status, or an unconfigured-provider fallback. Registration, claims, invitations, order actions, invoice actions, and stock/status transitions must be replay-safe and enforce allowed state order.

### Cryptographic and Transport Requirements

Passwords use a memory-hard password KDF with bounded cost. Tokens and security identifiers use a CSPRNG. Sensitive outbound connections must validate TLS certificates and hostnames; production MongoDB validation must not be disabled. New application-controlled cryptographic designs should use CNSA 1.0/2.0-aligned primitives (`AES-256-GCM`, `SHA-384/512`, `ECDH P-384` or `ML-KEM-1024`, `ECDSA P-384` or `ML-DSA-87`) while preserving third-party protocol mandates at integration boundaries.