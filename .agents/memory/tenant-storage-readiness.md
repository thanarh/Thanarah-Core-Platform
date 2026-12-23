---
name: Tenant storage readiness
description: The scope and safety expectations for tenant-storage health and recovery checks.
---

Use a provider-neutral health contract for application readiness and probe the shared configured adapter with a bounded service-level check. Do not enumerate and synchronously probe every tenant database on each readiness request. A healthy shared service does not imply every tenant registry entry is active or usable; target resolution must enforce that independently.

Keep liveness independent from dependency readiness and return generic diagnostics that reveal no tenant identifiers, credentials, connection strings, or provider exceptions. Production must fail closed when required persistent storage is missing or cannot establish readiness.

Recovery specifications must distinguish requirements from verified capabilities. Do not claim backups/restores exist or assign RPO/RTO, retention, topology, or consistency guarantees without approved evidence.

**Why:** Global probe cost and exposure should not scale with tenant count, and recovery claims require operational evidence rather than assumptions.

**How to apply:** When adding a storage provider, implement the shared health contract in its adapter and test healthy, unavailable, and recovery behavior without changing tenant-target authorization semantics.

Tenant-target provisioning diagnostics are separate from shared readiness. Preserve an allow-listed substage and safe driver error type/code across nested storage wrappers; do not replace a provider failure with a generic error before the correlated internal log can record it. Never include raw error messages, tenant identifiers, or connection details.

**Why:** A healthy shared service can coexist with a tenant-specific index-provisioning failure, and early sanitization erases the evidence needed to identify it.

**How to apply:** For tenant activation and index provisioning, test that nested driver error codes survive into internal diagnostics while public errors remain generic and safe.
